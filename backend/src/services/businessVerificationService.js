import axios from 'axios';
import prisma from '../config/db.js';
import { createNotification } from './notificationService.js';
import { generateGeminiContent, idOf } from './businessService.js';

const TAX_PROVIDER = 'vietqr';
const TAX_BASE_URL = (process.env.VIETQR_TAX_API_URL || 'https://api.vietqr.io/v2/business').replace(/\/$/, '');
const TAX_TIMEOUT = Number(process.env.VIETQR_TIMEOUT_MS || 8000);
const cache = new Map();
const verificationTypes = {
  business_license: ['Giấy chứng nhận đăng ký kinh doanh', 'Bổ sung ảnh hoặc PDF giấy chứng nhận đăng ký kinh doanh.'],
  business_license_ocr: ['OCR giấy đăng ký kinh doanh', 'Gửi tài liệu rõ nét để hệ thống đọc và đối chiếu nội dung.'],
  ekyc: ['Xác minh giấy tờ định danh bằng eKYC', 'Thực hiện eKYC theo hướng dẫn của nhà cung cấp.'],
  face_match: ['Xác minh khuôn mặt', 'Thực hiện chụp khuôn mặt khi hệ thống cung cấp điều kiện kỹ thuật.'],
  liveness: ['Liveness Detection', 'Thực hiện kiểm tra người thật theo hướng dẫn.'],
  authorization: ['Giấy ủy quyền', 'Bổ sung giấy ủy quyền hoặc tài liệu chứng minh quyền đại diện.'],
  management_proof: ['Tài liệu chứng minh quyền quản lý địa điểm', 'Bổ sung tài liệu chứng minh quyền quản lý địa điểm.'],
  operation_photos: ['Hình ảnh thực tế', 'Bổ sung hình ảnh mặt tiền, không gian và hoạt động.'],
  email: ['Xác minh email liên hệ', 'Xác minh email liên hệ của hồ sơ.'],
  other: ['Tài liệu bổ sung khác', 'Thực hiện yêu cầu bổ sung của Admin.']
};

const text = value => String(value ?? '').trim();
export const normalizeBusinessText = value => text(value).normalize('NFD').replace(/\p{M}/gu, '').toLowerCase()
  .replace(/\b(cong ty|cty)\b/g, 'cong ty').replace(/\b(trach nhiem huu han|tnhh)\b/g, 'tnhh')
  .replace(/\b(co phan|cp)\b/g, 'cp').replace(/[^a-z0-9]+/g, ' ').trim().replace(/\s+/g, ' ');

function exactResult(field, submittedValue, officialValue) {
  const submitted = text(submittedValue);
  const official = text(officialValue);
  if (!official) return { field, submittedValue: submitted || null, officialValue: null, matchingStatus: 'NOT_AVAILABLE', matchingMethod: 'SOURCE_MISSING', explanation: 'Nguồn VietQR không cung cấp trường này.', suggestedValue: null };
  if (normalizeBusinessText(submitted) === normalizeBusinessText(official)) return { field, submittedValue: submitted, officialValue: official, matchingStatus: 'MATCHED', matchingMethod: 'NORMALIZED_EXACT', explanation: 'Thông tin trùng khớp sau khi chuẩn hóa.', suggestedValue: null };
  const submittedNormalized = normalizeBusinessText(submitted);
  const officialNormalized = normalizeBusinessText(official);
  const partial = submittedNormalized && officialNormalized && (submittedNormalized.includes(officialNormalized) || officialNormalized.includes(submittedNormalized));
  return { field, submittedValue: submitted, officialValue: official, matchingStatus: partial ? 'PARTIAL_MATCH' : 'MISMATCHED', matchingMethod: partial ? 'NORMALIZED_CONTAINS' : 'NORMALIZED_COMPARE', explanation: partial ? 'Có điểm tương đồng nhưng cần Admin kiểm tra thêm.' : 'Thông tin không trùng khớp sau khi chuẩn hóa.', suggestedValue: official };
}

async function lookupTax(taxCode) {
  const key = text(taxCode).replace(/[^0-9]/g, '');
  const cached = cache.get(key);
  if (cached && cached.expiresAt > Date.now()) return cached.value;
  let response;
  try {
    response = await axios.get(`${TAX_BASE_URL}/${encodeURIComponent(key)}`, { timeout: TAX_TIMEOUT, validateStatus: () => true });
  } catch (error) {
    throw { status: 503, code: 'TAX_LOOKUP_UNAVAILABLE', message: 'Dịch vụ tra cứu MST tạm thời không khả dụng. Bạn có thể thử lại hoặc gửi Admin kiểm tra thủ công.', cause: error };
  }
  if (response.status === 429) throw { status: 429, code: 'TAX_LOOKUP_RATE_LIMITED', message: 'Dịch vụ tra cứu MST đang giới hạn lượt gọi. Vui lòng thử lại sau.' };
  if (response.status >= 500 || !response.data) throw { status: 503, code: 'TAX_LOOKUP_UNAVAILABLE', message: 'Dịch vụ tra cứu MST tạm thời không khả dụng.' };
  const body = response.data;
  if (body.code === '51') throw { status: 400, code: 'TAX_INVALID', message: 'Mã số thuế không hợp lệ.' };
  if (body.code === '52') throw { status: 404, code: 'TAX_NOT_FOUND', message: 'Không tìm thấy mã số thuế trên VietQR.' };
  if (body.code !== '00' || !body.data) throw { status: 503, code: 'TAX_LOOKUP_UNAVAILABLE', message: 'VietQR chưa trả về dữ liệu tra cứu hợp lệ.' };
  const value = { taxCode: body.data.id || key, name: body.data.name || null, internationalName: body.data.internationalName || null, shortName: body.data.shortName || null, address: body.data.address || null, raw: body.data };
  cache.set(key, { value, expiresAt: Date.now() + Number(process.env.VIETQR_CACHE_TTL_MS || 600000) });
  return value;
}

async function aiSummary({ submitted, official, results }) {
  if (!process.env.GEMINI_API_KEY) return { provider: 'backend_rules', advisoryOnly: true, summary: 'Đối chiếu bằng logic Backend; AI chưa được cấu hình.', risks: results.filter(item => ['MISMATCHED', 'PARTIAL_MATCH'].includes(item.matchingStatus)).map(item => item.field) };
  try {
    const prompt = `Bạn là trợ lý đối chiếu hồ sơ Business. Chỉ phân tích dữ liệu JSON dưới đây, không tự tạo dữ liệu, không kết luận quyền sở hữu hay pháp lý. Trả JSON gồm summary, risks (mảng), suggestedChecks (mảng). Dữ liệu đăng ký: ${JSON.stringify(submitted)}. Dữ liệu VietQR: ${JSON.stringify(official)}. Kết quả Backend: ${JSON.stringify(results)}.`;
    const response = await generateGeminiContent(prompt, Number(process.env.BUSINESS_AI_TIMEOUT_MS || 15000));
    const parsed = JSON.parse(response.response.text().replace(/^```(?:json)?\s*|\s*```$/g, '').trim());
    return { provider: 'gemini', advisoryOnly: true, ...parsed };
  } catch (error) {
    return { provider: 'backend_rules', advisoryOnly: true, summary: 'AI không khả dụng; kết quả Backend được giữ nguyên để Admin kiểm tra thủ công.', aiError: text(error.message).slice(0, 500) };
  }
}

export function verificationRequestView(request) {
  return { id: String(request.id), applicationId: String(request.application_id), userId: String(request.user_id), reason: request.reason, instructions: request.instructions, status: request.status, dueAt: request.due_at, createdAt: request.created_at, completedAt: request.completed_at, items: (request.items || []).map(item => ({ id: String(item.id), type: item.verification_type, title: item.title, description: item.description, required: item.is_required, status: item.status, resultReference: item.result_reference, submittedAt: item.submitted_at, reviewNote: item.review_note })) };
}

export async function checkBusinessInformation(applicationId, userId) {
  const id = idOf(applicationId);
  const app = await prisma.business_applications.findUnique({ where: { id }, include: { matching_results: true } });
  if (!app || app.applicant_id !== idOf(userId)) throw { status: 404, message: 'Không tìm thấy hồ sơ.' };
  if (app.kind !== 'tax_code') throw { status: 400, message: 'Chỉ hồ sơ đăng ký bằng MST mới được đối chiếu VietQR.' };
  const taxCode = text(app.payload?.taxCode).replace(/[^0-9]/g, '');
  if (!/^\d{10}(\d{3})?$/.test(taxCode)) throw { status: 400, code: 'TAX_INVALID', message: 'Mã số thuế phải gồm 10 hoặc 13 chữ số.' };
  const checkedAt = new Date();
  let official;
  try { official = await lookupTax(taxCode); } catch (error) {
    if (error.code === 'TAX_LOOKUP_UNAVAILABLE' || error.code === 'TAX_LOOKUP_RATE_LIMITED') await prisma.business_applications.update({ where: { id }, data: { tax_lookup_status: 'unavailable', tax_lookup_provider: TAX_PROVIDER, tax_lookup_at: checkedAt, matching_status: 'NOT_CHECKED' } });
    throw error;
  }
  const submitted = { taxCode: app.payload.taxCode, legalName: app.payload.legalName, address: app.payload.address };
  const results = [
    exactResult('tax_code', submitted.taxCode, official.taxCode),
    exactResult('business_name', submitted.legalName, official.name),
    { field: 'business_address', submittedValue: submitted.address || null, officialValue: official.address || null, matchingStatus: 'NOT_CHECKED', matchingMethod: 'SEMANTICALLY_DIFFERENT_FIELD', explanation: 'Địa chỉ cơ sở kinh doanh không được so sánh với địa chỉ trụ sở đăng ký.', suggestedValue: null }
  ];
  const summary = await aiSummary({ submitted, official, results });
  const mismatched = results.some(item => item.matchingStatus === 'MISMATCHED');
  const partial = results.some(item => item.matchingStatus === 'PARTIAL_MATCH');
  const matchingStatus = mismatched ? 'MISMATCHED' : partial ? 'PARTIAL_MATCH' : 'CHECKED';
  const version = (app.submitted_data_version || 0) + 1;
  await prisma.$transaction([
    prisma.business_matching_results.deleteMany({ where: { application_id: id } }),
    prisma.business_matching_results.createMany({ data: results.map(item => ({ application_id: id, field_name: item.field, submitted_value: item.submittedValue, official_value: item.officialValue, matching_status: item.matchingStatus, matching_method: item.matchingMethod, explanation: item.explanation, suggested_value: item.suggestedValue, data_version: version })) }),
    prisma.business_applications.update({ where: { id }, data: { tax_lookup_status: 'success', tax_lookup_provider: TAX_PROVIDER, tax_lookup_data: official, tax_lookup_at: checkedAt, matching_status: matchingStatus, matching_summary: summary, matching_at: checkedAt, submitted_data_version: version, status: 'checked', ai_status: summary.provider === 'gemini' ? 'done' : 'failed', ai_result: summary, ai_error: summary.aiError || null } })
  ]);
  return prisma.business_applications.findUnique({ where: { id }, include: { evidence: true, events: { orderBy: { created_at: 'asc' } }, matching_results: true } });
}

export async function createVerificationRequest({ applicationId, adminId, reason, instructions, items, dueAt }) {
  const id = idOf(applicationId);
  const app = await prisma.business_applications.findUnique({ where: { id } });
  if (!app || app.kind !== 'tax_code') throw { status: 404, message: 'Không tìm thấy hồ sơ MST.' };
  if (!['pending', 'under_review', 'verification_submitted'].includes(app.status)) throw { status: 409, message: 'Hồ sơ chưa ở trạng thái phù hợp để yêu cầu xác minh giai đoạn 2.' };
  const existing = await prisma.business_verification_requests.findFirst({ where: { application_id: id, status: { in: ['OPEN', 'IN_PROGRESS'] } } });
  if (existing) throw { status: 409, message: 'Hồ sơ đang có một yêu cầu xác minh chưa hoàn tất.' };
  if (!text(reason)) throw { status: 400, message: 'Admin phải nhập lý do yêu cầu xác minh.' };
  const selected = [...new Set((Array.isArray(items) ? items : []).map(text).filter(item => verificationTypes[item]))];
  if (!selected.length) throw { status: 400, message: 'Hãy chọn ít nhất một hình thức xác minh.' };
  const request = await prisma.$transaction(async tx => {
    const created = await tx.business_verification_requests.create({ data: { application_id: id, user_id: app.applicant_id, requested_by: idOf(adminId), reason: text(reason), instructions: text(instructions) || null, due_at: dueAt ? new Date(dueAt) : null, items: { create: selected.map(type => ({ verification_type: type, title: verificationTypes[type][0], description: verificationTypes[type][1] })) } }, include: { items: true } });
    await tx.business_applications.update({ where: { id }, data: { status: 'verification_required', stage_two_required: true, current_verification_stage: 2, verification_status: 'REQUIRED' } });
    await tx.business_application_events.create({ data: { application_id: id, actor_id: idOf(adminId), action: 'verification_requested', reason: text(reason) } });
    return created;
  });
  await createNotification({ userId: app.applicant_id, type: 'business_verification', title: 'Yêu cầu xác minh bổ sung hồ sơ Business', message: 'Quản trị viên đã kiểm tra hồ sơ và yêu cầu bổ sung thông tin xác minh. Vui lòng truy cập hồ sơ để hoàn thành các yêu cầu.' });
  return verificationRequestView(request);
}

export { verificationTypes };
