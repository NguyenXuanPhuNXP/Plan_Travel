import { usePreferences } from '../context/PreferencesContext';
import React, { useEffect, useState } from 'react';
import AdminLayout from '../Components/AdminLayout/AdminLayout';
import api from '../services/apiClient';
import { formatBusinessEventReason, getAdminApplicationAddress } from '../utils/businessEvents';
import './Business.css';
import { AdminBusinessDirectory } from './BusinessServices';
import { planName, planPrice } from '../utils/businessPlans';

const label = { pending: 'Chờ duyệt', draft: 'Nháp', checked: 'Đã đối chiếu', needs_info: 'Cần bổ sung', verification_required: 'Cần xác minh giai đoạn 2', verification_submitted: 'Đã gửi xác minh giai đoạn 2', approved: 'Đã duyệt', rejected: 'Từ chối', suspended: 'Đình chỉ' };
const methodLabel = { tax_code: 'Đăng ký bằng MST', location_info: 'Đăng ký bằng thông tin', new: 'Đăng ký bằng MST', claim: 'Yêu cầu quản lý cũ', change: 'Cập nhật hồ sơ' };
const errorText = e => e.response?.data?.message || e.message || 'Không thể tải dữ liệu.';
function AiReviewSuggestion({ selected, busy, analyze }) {
  const { t } = usePreferences();
  const extracted = selected?.aiResult?.extracted || {};
  const mismatches = Array.isArray(extracted.mismatches) ? extracted.mismatches : [];
  const checks = Array.isArray(extracted.adminChecks) ? extracted.adminChecks : [];
  return <section className="business-ai-suggestion"><h3>{t("Gợi ý xét duyệt của AI", "AI review suggestions")}</h3>{selected?.kind === 'location_info' && <button type="button" disabled={busy || selected.aiStatus === 'running'} onClick={analyze}>{busy ? t('Đang xử lý…', "Working…") : t('Phân tích hồ sơ bằng AI', "Analyze application with AI")}</button>}{selected?.aiResult ? <><p className="business-muted">{t("Kết quả chỉ mang tính tham khảo, Admin cần tự kiểm tra trước khi quyết định.", "Treat suggestions as guidance and verify the application before deciding.")}</p>{extracted.approvalRecommendation && <p><strong>{t("Gợi ý:", "Suggested decision:")}</strong> {extracted.approvalRecommendation}</p>}{extracted.riskLevel && <p><strong>{t("Mức rủi ro:", "Risk level:")}</strong> {extracted.riskLevel}</p>}<div className="business-ai-suggestion-grid"><div><strong>{t("Điểm cần lưu ý", "Points to review")}</strong>{mismatches.length ? <ul>{mismatches.map((item, index) => <li key={index}>{item}</li>)}</ul> : <p>{t("Không phát hiện điểm lệch.", "No discrepancies found.")}</p>}</div><div><strong>{t("Kiểm tra đề xuất", "Suggested checks")}</strong>{checks.length ? <ul>{checks.map((item, index) => <li key={index}>{item}</li>)}</ul> : <p>{t("Chưa có đề xuất bổ sung.", "No additional suggestions.")}</p>}</div></div></> : <p>{t("Chưa có gợi ý. Hãy dùng nút phân tích AI ở phần trên để nhận đề xuất.", "Run the AI analysis to get suggestions.")}</p>}</section>;
}
function BusinessDecisionActions({ selected, busy, reason, setReason, decide }) {
  const { t } = usePreferences();
  if (!['pending', 'checked', 'verification_submitted'].includes(selected?.status)) return null;
  return <div className="business-decisions business-decision-panel"><h3>{t("Xét duyệt Business", "Review business application")}</h3><label>{t("Lý do / yêu cầu bổ sung", "Reason or additional information requested")}<textarea value={reason} onChange={event => setReason(event.target.value)} /></label><div className="business-action-row"><button type="button" className="business-primary-button" disabled={busy} onClick={() => decide('approve')}>{t("Duyệt và cấp quyền", "Approve and grant access")}</button><button type="button" disabled={busy || !reason.trim()} onClick={() => decide('needs_info')}>{t("Yêu cầu bổ sung", "Request more information")}</button><button type="button" className="business-danger-button" disabled={busy || !reason.trim()} onClick={() => decide('reject')}>{t("Từ chối", "Reject")}</button></div></div>;
}
export default function AdminBusiness() {
  const { t } = usePreferences();
  const [stats, setStats] = useState(null);
  const [apps, setApps] = useState([]);
  const [businesses, setBusinesses] = useState([]);
  const [reports, setReports] = useState([]);
  const [selected, setSelected] = useState(null);
  const [reason, setReason] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [message, setMessage] = useState('');
  const [registrationMethod, setRegistrationMethod] = useState('');
  const [verificationTypes, setVerificationTypes] = useState(['business_license']);
  const [verificationReason, setVerificationReason] = useState('');
  const [verificationInstructions, setVerificationInstructions] = useState('');
  const [evidencePreviews, setEvidencePreviews] = useState({});
  const load = async () => {
    const [a, b, c, d] = await Promise.all([api.get('/admin/business/stats'), api.get('/admin/business/applications', { params: { registrationMethod: registrationMethod || undefined } }), api.get('/admin/business/businesses'), api.get('/admin/business/reports')]);
    setStats(a.data); setApps(b.data); setBusinesses(c.data); setReports(d.data);
    if (selected) setSelected(b.data.find(x => x.id === selected.id) || null);
  };
  useEffect(() => { load().catch(e => setError(errorText(e))); }, [registrationMethod]);
  useEffect(() => {
    let active = true;
    const urls = [];
    const images = (selected?.evidence || []).filter(e => e.mimeType?.startsWith('image/'));
    setEvidencePreviews({});
    Promise.all(images.map(async e => {
      const response = await api.get(`/admin/business/applications/${selected.id}/evidence/${e.id}`, { responseType: 'blob' });
      const url = URL.createObjectURL(response.data);
      urls.push(url);
      return [e.id, url];
    })).then(entries => {
      if (active) setEvidencePreviews(Object.fromEntries(entries));
    }).catch(() => { /* Ảnh lỗi vẫn có thể tải bằng nút bên dưới. */ });
    return () => {
      active = false;
      urls.forEach(url => URL.revokeObjectURL(url));
    };
  }, [selected?.id, selected?.evidence]);
  const run = async fn => { setBusy(true); setError(''); setMessage(''); try { await fn(); await load(); } catch (e) { setError(errorText(e)); } finally { setBusy(false); } };
  const decide = action => run(async () => {
    await api.post(`/admin/business/applications/${selected.id}/decision`, { action, reason });
    setMessage(t('Đã lưu quyết định và thông báo cho người nộp.', "Decision saved and applicant notified.")); setReason('');
  });
  const analyze = () => run(async () => { await api.post(`/admin/business/applications/${selected.id}/analyze`); setMessage(t('Đã lưu kết quả AI. Kết quả chỉ hỗ trợ xét duyệt.', "AI analysis saved to assist your review.")); });
  const requestVerification = () => run(async () => { await api.post(`/admin/business/applications/${selected.id}/request-verification`, { items: verificationTypes, reason: verificationReason, instructions: verificationInstructions }); setMessage(t('Đã gửi yêu cầu xác minh giai đoạn 2 cho người đăng ký.', "Stage 2 verification request sent to the applicant.")); setVerificationReason(''); setVerificationInstructions(''); });
  const toggleVerificationType = type => setVerificationTypes(old => old.includes(type) ? old.filter(item => item !== type) : [...old, type]);
  const download = async e => {
    try { const response = await api.get(`/admin/business/applications/${selected.id}/evidence/${e.id}`, { responseType: 'blob' }); const url = URL.createObjectURL(response.data); const a = document.createElement('a'); a.href = url; a.download = e.filename; a.click(); URL.revokeObjectURL(url); }
    catch (err) { setError(errorText(err)); }
  };
  return <AdminLayout><div className="business-page admin-business">
    <header className="business-heading"><div><h1>{t("Business và cơ sở", "Businesses and listings")}</h1><p>{t("Xét duyệt bằng chứng, quyền quản lý và phản ánh đánh giá.", "Review evidence, management access, and reports about business reviews.")}</p></div></header>
    {error && <p role="alert" className="business-alert">{error}</p>}{message && <p role="status" className="business-success">{message}</p>}
    {stats && <div className="business-metrics">{[[t('Tổng cơ sở', "Total listings"), stats.total], [t('Hồ sơ chờ duyệt', "Applications pending"), stats.pending], [t('Đang hoạt động', "Active listings"), stats.active], [t('Check-in hợp lệ', "Verified check-ins"), stats.checkins], [t('Đánh giá cơ sở', "Business reviews"), stats.reviews]].map(([name, value]) => <div key={name}><strong>{value}</strong><span>{name}</span></div>)}</div>}
    <div className="business-admin-grid"><section className="business-section"><div className="business-section-heading"><h2>{t("Hồ sơ đăng ký", "Applications")}</h2><select className="business-registration-filter" aria-label={t("Lọc phương thức đăng ký", "Filter by application method")} value={registrationMethod} onChange={event => setRegistrationMethod(event.target.value)}><option value="">{t("Tất cả phương thức", "All methods")}</option><option value="tax_code">{t("Đăng ký bằng MST", "Apply with tax ID")}</option><option value="location_info">{t("Đăng ký bằng thông tin", "Apply with place details")}</option></select></div><div className="business-list">{apps.map(a => <button type="button" key={a.id} className={selected?.id === a.id ? 'selected' : ''} aria-pressed={selected?.id === a.id} onClick={() => { setSelected(a); setReason(''); }}><strong>{a.payload.name}</strong><span>{methodLabel[a.kind] || a.kind} · {label[a.status] || a.status}</span><small>{a.payload.legalName || t('Chưa xác minh pháp lý', "Legal details unverified")} · {getAdminApplicationAddress(a).address}</small></button>)}{!apps.length && <p>{t("Chưa có hồ sơ.", "No applications yet.")}</p>}</div></section>
    <section className="business-section"><h2>{selected ? t(`Hồ sơ #${selected.id}`, `Application #${selected.id}`) : t('Chọn hồ sơ để xem', "Select an application")}</h2>{selected && <><dl className="business-details">{[[t('Trạng thái', "Status"), label[selected.status]], [t('Gói dịch vụ', "Service plan"), selected.servicePlan && planName(selected.servicePlan, t)], [t('Phí gói', "Plan price"), selected.servicePlan && planPrice(selected.servicePlan, t)], [t('Người nộp', "Applicant"), selected.applicantId], [t('Doanh nghiệp', "Business entity"), selected.payload.legalName], [t('Mã số thuế', "Tax ID"), selected.payload.taxCode], [t('Cơ sở', "Business listing"), selected.payload.name], [t('Địa chỉ', "Address"), getAdminApplicationAddress(selected).address], [t('Tọa độ', "Coordinates"), `${selected.payload.latitude}, ${selected.payload.longitude}`], [t('Loại hình', "Category"), selected.payload.type], [t('Liên hệ', "Contact"), selected.payload.contact], [t('Quyền đại diện', "Authority to represent"), selected.payload.representativeProof], [t('Khoảng giá', "Price range"), `${selected.payload.priceMin ?? '—'}–${selected.payload.priceMax ?? '—'} ${selected.payload.priceUnit}`]].map(([key, value]) => <React.Fragment key={key}><dt>{key}</dt><dd>{value || '—'}</dd></React.Fragment>)}</dl>{getAdminApplicationAddress(selected).recoveredFromCurrentBusiness && <p className="business-muted">{t("Địa chỉ hiển thị lấy từ bản ghi doanh nghiệp hiện tại.", "The address shown comes from the current business record.")}</p>}{selected.kind === 'tax_code' && <><h3>{t("Kết quả đối chiếu VietQR", "VietQR lookup result")}</h3><p>{t("Trạng thái: ", "Status: ")}<strong>{selected.matchingStatus || t('Chưa kiểm tra', "Not checked")}</strong>{t(" · Tra cứu lúc: ", " · Looked up: ")}{selected.taxLookup?.checkedAt ? new Date(selected.taxLookup.checkedAt).toLocaleString('vi-VN') : '—'}</p><div className="business-matching-list">{(selected.matchingResults || []).map(item => <div className={`business-matching-item ${item.status.toLowerCase()}`} key={item.id}><strong>{item.status} · {item.field}</strong><span>{t("Đăng ký: ", "Registration: ")}{item.submittedValue || '—'}</span><span>VietQR: {item.officialValue || '—'}</span><small>{item.explanation}</small></div>)}</div>{selected.matchingSummary && <pre>{JSON.stringify(selected.matchingSummary, null, 2)}</pre>}<div className="business-inline-form"><h4>{t("Yêu cầu xác minh giai đoạn 2", "Request stage 2 verification")}</h4><div className="business-verification-options">{[['business_license',t('Giấy phép kinh doanh', "Business license")],['business_license_ocr',t('OCR giấy phép', "License OCR")],['ekyc','eKYC'],['face_match',t('Xác minh khuôn mặt', "Face verification")],['liveness','Liveness'],['authorization',t('Giấy ủy quyền', "Letter of authorization")],['management_proof',t('Chứng minh quyền quản lý', "Proof of management rights")],['operation_photos',t('Ảnh thực tế', "Photos")],['email',t('Xác minh email', "Email verification")],['other',t('Tài liệu khác', "Other documents")]].map(([type, title]) => <label key={type}><input type="checkbox" checked={verificationTypes.includes(type)} onChange={() => toggleVerificationType(type)} /> {title}</label>)}</div><label>{t("Lý do *", "Reason *")}<textarea value={verificationReason} onChange={event => setVerificationReason(event.target.value)} /></label><label>{t("Hướng dẫn", "Instructions")}<textarea value={verificationInstructions} onChange={event => setVerificationInstructions(event.target.value)} /></label><button type="button" disabled={busy || !verificationReason.trim() || !verificationTypes.length} onClick={requestVerification}>{t("Yêu cầu xác minh giai đoạn 2", "Request stage 2 verification")}</button></div></> }<h3>{t("Bằng chứng", "Evidence")}</h3><div className="business-admin-evidence">{selected.evidence.map(e => <figure key={e.id} className="business-admin-evidence-item">{e.mimeType?.startsWith('image/') ? (evidencePreviews[e.id] ? <img src={evidencePreviews[e.id]} alt={e.filename} /> : <div className="business-admin-evidence-loading">{t("Đang tải ảnh…", "Loading photos…")}</div>) : <div className="business-admin-evidence-file">{e.mimeType || t('Tệp đính kèm', "Attachment")}</div>}<figcaption><strong>{e.filename}</strong><span>{e.kind}</span><button type="button" onClick={() => download(e)}>{t("Tải xuống", "Download")}</button></figcaption></figure>)}</div><h3>{t("Phân tích AI", "AI analysis")}</h3><p>{t("Đối chiếu nguồn thuế: ", "Tax records: ")}<strong>{selected.aiResult?.taxRegistryStatus || selected.taxLookup?.status || t('Chưa đối chiếu nguồn đăng ký', "Registration records unchecked")}</strong></p><p>{t("Trạng thái: ", "Status: ")}{selected.aiStatus}{selected.aiError && ` · ${selected.aiError}`}</p>{selected.aiResult && <pre>{JSON.stringify(selected.aiResult.extracted || selected.aiResult, null, 2)}</pre>}<button type="button" onClick={analyze} disabled={busy || selected.aiStatus === 'running'}>{busy ? t('Đang xử lý…', "Working…") : t('Phân tích lại hồ sơ bằng AI', "Reanalyze application with AI")}</button><h3>{t("Lịch sử xét duyệt", "Review history")}</h3><ul>{selected.events.map((event, index) => <li key={index}>{new Date(event.at).toLocaleString('vi-VN')} · {event.action}{t(" · người thực hiện #", " · reviewer #")}{event.actorId}{event.reason && <pre>{formatBusinessEventReason(event.reason)}</pre>}</li>)}</ul><h3>{t("Thuộc tính theo loại hình", "Category details")}</h3><pre>{JSON.stringify(selected.payload.attributes || {}, null, 2)}</pre></>}</section></div>
    {selected && <><AiReviewSuggestion selected={selected} busy={busy} analyze={analyze} /><BusinessDecisionActions selected={selected} busy={busy} reason={reason} setReason={setReason} decide={decide} /></>}
    <AdminBusinessDirectory businesses={businesses} busy={busy} onSuspend={(business, manager) => {
      const why = window.prompt(t('Lý do đình chỉ quyền quản lý', 'Reason for suspending management access'));
      if (why?.trim()) run(async () => {
        await api.post(`/admin/business/businesses/${business.id}/suspend`, { userId: manager.id, reason: why });
        setMessage(t('Đã đình chỉ quyền quản lý.', 'Management access suspended.'));
      });
    }} />
    <section className="business-section"><h2>{t("Báo cáo đánh giá", "Review reports")}</h2>{reports.length ? reports.map(r => <article className="business-review" key={r.id}><strong>{r.businessName} · {r.status}</strong><p>{r.reason}</p><blockquote>{r.review.content}</blockquote>{r.status === 'pending' && <><button type="button" disabled={busy} onClick={() => run(() => api.post(`/admin/business/reports/${r.id}/decision`, { action: 'hide' }))}>{t("Ẩn đánh giá", "Hide review")}</button><button type="button" disabled={busy} onClick={() => run(() => api.post(`/admin/business/reports/${r.id}/decision`, { action: 'dismiss' }))}>{t("Bỏ qua báo cáo", "Dismiss report")}</button></>}</article>) : <p>{t("Chưa có báo cáo.", "No reports yet.")}</p>}</section>
  </div></AdminLayout>;
}
