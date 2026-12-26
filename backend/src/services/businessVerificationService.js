import axios from 'axios';
import prisma from '../config/db.js';
import { createNotification } from './notificationService.js';
import { idOf } from './businessService.js';
import { reviewBusinessLocally } from './businessAiService.js';

const TAX_PROVIDER = 'vietqr';
const TAX_BASE_URL = (process.env.VIETQR_TAX_API_URL || 'https://api.vietqr.io/v2/business').replace(/\/$/, '');
const CASSO_BASE_URL = (process.env.CASSO_API_BASE_URL || 'https://openapi.casso.vn').replace(/\/$/, '');
const TAX_TIMEOUT = Number(process.env.VIETQR_TIMEOUT_MS || 8000);
const cache = new Map();
let cassoTokenCache = { value: null, expiresAt: 0 };
let cassoTokenRequest = null;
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

export function parseLegacyTaxResponse(status, body, key) {
  const code = String(body?.code ?? '');
  if (status === 429 || code === '429') throw { status: 429, code: 'TAX_LOOKUP_RATE_LIMITED', message: 'VietQR đang giới hạn lượt tra cứu. Vui lòng thử lại sau hoặc cấu hình Casso Open Platform để dùng hạn mức riêng.' };
  if (status >= 500 || !body) throw { status: 503, code: 'TAX_LOOKUP_UNAVAILABLE', message: 'Dịch vụ tra cứu MST tạm thời không khả dụng.' };
  if (code === '51') throw { status: 400, code: 'TAX_INVALID', message: 'Mã số thuế không hợp lệ.' };
  if (code === '52') throw { status: 404, code: 'TAX_NOT_FOUND', message: 'Không tìm thấy mã số thuế trên VietQR.' };
  if (code !== '00' || !body.data) throw { status: 503, code: 'TAX_LOOKUP_UNAVAILABLE', message: 'VietQR chưa trả về dữ liệu tra cứu hợp lệ.' };
  return { taxCode: body.data.id || key, name: body.data.name || null, internationalName: body.data.internationalName || null, shortName: body.data.shortName || null, address: body.data.address || null, raw: body.data };
}

async function getCassoToken(http) {
  const appId = text(process.env.CASSO_APP_ID);
  const appSecret = text(process.env.CASSO_APP_SECRET);
  if (!appId && !appSecret) return null;
  if (!appId || !appSecret) throw { status: 503, code: 'TAX_LOOKUP_CONFIG_REQUIRED', message: 'Cấu hình Casso chưa đầy đủ. Hãy khai báo cả CASSO_APP_ID và CASSO_APP_SECRET trong backend/.env.' };
  if (cassoTokenCache.value && cassoTokenCache.expiresAt > Date.now() + 60_000) return cassoTokenCache.value;
  if (cassoTokenRequest) return cassoTokenRequest;
  cassoTokenRequest = (async () => {
    let response;
    try { response = await http.post(`${CASSO_BASE_URL}/oauth/token`, { app_id: appId, app_secret: appSecret }, { timeout: TAX_TIMEOUT, validateStatus: () => true }); }
    catch { throw { status: 503, code: 'TAX_LOOKUP_UNAVAILABLE', message: 'Không kết nối được dịch vụ xác thực Casso.' }; }
    if (response.status === 429) throw { status: 429, code: 'TAX_LOOKUP_RATE_LIMITED', message: 'Casso đang giới hạn yêu cầu xác thực. Vui lòng thử lại sau.' };
    if (response.status === 401 || response.status === 403) throw { status: 503, code: 'TAX_LOOKUP_AUTH_FAILED', message: 'Casso không chấp nhận app_id/app_secret hoặc ứng dụng chưa có quyền tra cứu MST.' };
    if (response.status >= 500 || !response.data?.access_token) throw { status: 503, code: 'TAX_LOOKUP_UNAVAILABLE', message: 'Casso chưa cấp được token tra cứu MST.' };
    const expiresIn = Math.max(60, Number(response.data.expires_in) || 900);
    cassoTokenCache = { value: response.data.access_token, expiresAt: Date.now() + expiresIn * 1000 };
    return cassoTokenCache.value;
  })();
  try { return await cassoTokenRequest; } finally { cassoTokenRequest = null; }
}

export async function lookupTax(taxCode, http = axios) {
  const key = text(taxCode).replace(/[^0-9]/g, '');
  const cached = cache.get(key);
  if (cached && cached.expiresAt > Date.now()) return cached.value;
  const token = await getCassoToken(http);
  if (token) {
    const kind = key.length === 12 ? 'household' : 'business';
    let response;
    try { response = await http.get(`${CASSO_BASE_URL}/idkit/v1/${kind}/${encodeURIComponent(key)}`, { headers: { Authorization: `Bearer ${token}` }, timeout: TAX_TIMEOUT, validateStatus: () => true }); }
    catch { throw { status: 503, code: 'TAX_LOOKUP_UNAVAILABLE', message: 'Không kết nối được nguồn dữ liệu Casso.' }; }
    if (response.status === 401) { cassoTokenCache = { value: null, expiresAt: 0 }; throw { status: 503, code: 'TAX_LOOKUP_AUTH_FAILED', message: 'Token Casso hết hạn hoặc không hợp lệ. Hãy thử tra cứu lại.' }; }
    if (response.status === 429) throw { status: 429, code: 'TAX_LOOKUP_RATE_LIMITED', message: 'Casso đang giới hạn lượt tra cứu hoặc ứng dụng đã hết hạn mức.' };
    if (response.status === 403) throw { status: 503, code: 'TAX_LOOKUP_AUTH_FAILED', message: 'Ứng dụng Casso chưa có quyền tra cứu MST (scope idkit:business:read).' };
    if (response.status === 400) throw { status: 400, code: 'TAX_INVALID', message: 'Mã số thuế không đúng định dạng mà Casso hỗ trợ.' };
    if (response.status === 404) throw { status: 404, code: 'TAX_NOT_FOUND', message: 'Không tìm thấy mã số thuế trong dữ liệu Casso.' };
    if (response.status >= 500) throw { status: 503, code: 'TAX_LOOKUP_UNAVAILABLE', message: 'Nguồn dữ liệu Casso tạm thời không phản hồi.' };
    const data = response.data?.business || response.data?.household || response.data?.data?.business || response.data?.data?.household || response.data?.data || response.data;
    if (response.status >= 400 || !data || !(data.taxCode || data.id) || !(data.name || data.legalName)) throw { status: 503, code: 'TAX_LOOKUP_UNAVAILABLE', message: 'Casso chưa trả về thông tin MST đầy đủ.' };
    const value = { taxCode: data.taxCode || data.id || key, name: data.name || data.legalName || null, internationalName: data.internationalName || null, shortName: data.shortName || null, address: data.address || null, status: data.status || null, taxDepartment: data.taxDepartment || null, source: data.source || 'Casso Open Platform' };
    cache.set(key, { value, expiresAt: Date.now() + Number(process.env.VIETQR_CACHE_TTL_MS || 600000) });
    return value;
  }
  if (key.length === 12) throw { status: 503, code: 'TAX_LOOKUP_CONFIG_REQUIRED', message: 'Tra cứu mã số thuế hộ kinh doanh 12 số cần cấu hình Casso Open Platform trong backend/.env.' };
  let response;
  try {
    response = await http.get(`${TAX_BASE_URL}/${encodeURIComponent(key)}`, { timeout: TAX_TIMEOUT, validateStatus: () => true });
  } catch {
    throw { status: 503, code: 'TAX_LOOKUP_UNAVAILABLE', message: 'Không kết nối được dịch vụ tra cứu VietQR. Kiểm tra mạng backend rồi thử lại.' };
  }
  const value = parseLegacyTaxResponse(response.status, response.data, key);
  cache.set(key, { value, expiresAt: Date.now() + Number(process.env.VIETQR_CACHE_TTL_MS || 600000) });
  return value;
}

async function aiSummary({ submitted, official, results }) {
  const result = await reviewBusinessLocally({ task: 'vietqr_reconciliation_summary', submitted, official, backendComparisons: results });
  result.backendMismatchFields = results.filter(item => ['MISMATCHED', 'PARTIAL_MATCH'].includes(item.matchingStatus)).map(item => item.field);
  return result;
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
  if (!/^(?:\d{10}(?:\d{3})?|\d{12})$/.test(taxCode)) throw { status: 400, code: 'TAX_INVALID', message: 'Mã số thuế cần gồm 10 số, 10 số kèm 3 số chi nhánh, hoặc 12 số với hộ kinh doanh.' };
  const checkedAt = new Date();
  const taxProvider = text(process.env.CASSO_APP_ID) && text(process.env.CASSO_APP_SECRET) ? 'casso_open_platform' : TAX_PROVIDER;
  let official;
  try { official = await lookupTax(taxCode); } catch (error) {
    if (String(error.code || '').startsWith('TAX_LOOKUP_')) {
      const lookupStatus = error.code === 'TAX_LOOKUP_RATE_LIMITED' ? 'rate_limited' : error.code === 'TAX_LOOKUP_AUTH_FAILED' ? 'auth_failed' : error.code === 'TAX_LOOKUP_CONFIG_REQUIRED' ? 'config_required' : 'unavailable';
      await prisma.business_applications.update({ where: { id }, data: { tax_lookup_status: lookupStatus, tax_lookup_provider: taxProvider, tax_lookup_at: checkedAt, matching_status: 'NOT_CHECKED' } });
    }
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
    prisma.business_applications.update({ where: { id }, data: { tax_lookup_status: 'success', tax_lookup_provider: taxProvider, tax_lookup_data: official, tax_lookup_at: checkedAt, matching_status: matchingStatus, matching_summary: summary, matching_at: checkedAt, submitted_data_version: version, status: 'checked', ai_status: summary.provider === 'local_business_qwen' ? 'done' : 'failed', ai_result: summary, ai_error: summary.aiError || null } })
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
