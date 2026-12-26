import axios from 'axios';

const localUrl = () => process.env.BUSINESS_AI_LOCAL_URL || `${process.env.AI_V2_URL || 'http://127.0.0.1:8002'}/business/review`;
const requestTimeout = () => Number(process.env.BUSINESS_AI_TIMEOUT_MS) || 25000;

export async function reviewBusinessLocally(payload) {
  try {
    const endpoint = new URL(localUrl());
    if (!['127.0.0.1', 'localhost', '[::1]', '::1'].includes(endpoint.hostname)) throw new Error('BUSINESS_MODEL_MUST_RUN_ON_LOOPBACK');
    const { data } = await axios.post(endpoint.toString(), payload, { timeout: requestTimeout(), maxContentLength: 18 * 1024 * 1024, maxBodyLength: 18 * 1024 * 1024 });
    const extractionValid = data?.extracted && ['legalName', 'taxCode', 'address'].every(key => Object.hasOwn(data.extracted, key) && (data.extracted[key] === null || typeof data.extracted[key] === 'string'));
    const listsValid = ['mismatches', 'risks', 'adminChecks'].every(key => Array.isArray(data?.[key]) && data[key].every(value => typeof value === 'string'));
    if (!data || data.advisoryOnly !== true || data.decisionOwner !== 'admin' || !['evidence_ocr_review', 'vietqr_reconciliation_summary'].includes(data.task) || !extractionValid || !['approve', 'needs_info', 'reject', 'manual_review'].includes(data.approvalRecommendation) || !['low', 'medium', 'high'].includes(data.riskLevel) || (data.riskLevel === 'high' && data.approvalRecommendation !== 'manual_review') || !listsValid || typeof data.summary !== 'string' || !data.summary.trim()) {
      throw new Error('LOCAL_BUSINESS_MODEL_INVALID_SCHEMA');
    }
    return { ...data, provider: 'local_business_qwen', advisoryOnly: true };
  } catch (error) {
    const status = error.code === 'ECONNABORTED' ? 504 : error.response?.status || 503;
    const result = { provider: 'backend_rules', advisoryOnly: true, decisionOwner: 'admin', aiError: status === 504 ? 'Model local hết thời gian chờ.' : error.message || 'Model local chưa sẵn sàng.',
      summary: 'Model Business local chưa trả kết quả; Admin cần kiểm tra bằng chứng gốc và tự quyết định.', risks: ['Chưa có gợi ý AI đã xác minh.'], suggestedChecks: ['Mở và kiểm tra bằng chứng gốc.', 'Đối chiếu dữ liệu đăng ký và VietQR thủ công.'], approvalRecommendation: 'manual_review', riskLevel: 'medium' };
    if (error.response?.data?.detail?.code === 'LOCAL_OCR_UNAVAILABLE') result.aiError = 'OCR cục bộ chưa đọc được ảnh; Admin cần kiểm tra thủ công.';
    return result;
  }
}
