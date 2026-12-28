import { toast } from '../services/toast';
import { usePreferences } from '../context/PreferencesContext';
import React, { useCallback, useEffect, useRef, useState } from 'react';
import AdminLayout from '../Components/AdminLayout/AdminLayout';
import api from '../services/apiClient';
import { formatBusinessEventReason, getAdminApplicationAddress } from '../utils/businessEvents';
import './Business.css';
import { AdminBusinessDirectory, AdminBusinessPayments, AdminBusinessRoleRequests, ApplicationStatus } from './BusinessServices';

const methodLabel = { tax_code: 'Đăng ký bằng MST', location_info: 'Đăng ký bằng thông tin', new: 'Đăng ký bằng MST', claim: 'Yêu cầu quản lý cũ', change: 'Cập nhật hồ sơ' };
const verificationOptions = [
  ['business_license', 'Giấy phép kinh doanh', 'Business license'],
  ['business_license_ocr', 'OCR giấy phép', 'License OCR'],
  ['ekyc', 'eKYC', 'eKYC'],
  ['face_match', 'Xác minh khuôn mặt', 'Face verification'],
  ['liveness', 'Liveness', 'Liveness'],
  ['authorization', 'Giấy ủy quyền', 'Letter of authorization'],
  ['management_proof', 'Chứng minh quyền quản lý', 'Proof of management rights'],
  ['operation_photos', 'Ảnh thực tế', 'Photos'],
  ['email', 'Xác minh email', 'Email verification'],
  ['other', 'Tài liệu khác', 'Other documents'],
];
const reviewFieldLabels = { legalName: ['Tên doanh nghiệp', 'Business name'], taxCode: ['Mã số thuế', 'Tax ID'], address: ['Địa chỉ', 'Address'] };
const reviewRecommendationLabels = { approve: ['Có thể xem xét thông qua', 'May be considered for approval'], needs_info: ['Nên yêu cầu bổ sung', 'Consider requesting more information'], reject: ['Cần xem xét từ chối', 'Consider rejection'], manual_review: ['Cần Admin kiểm tra thủ công', 'Admin should review manually'] };
const riskLabels = { low: ['Thấp', 'Low'], medium: ['Cần lưu ý', 'Needs attention'], high: ['Cao', 'High'] };
const matchStatusLabels = { CHECKED: ['Đã đối chiếu', 'Compared'], MISMATCHED: ['Có thông tin chưa khớp', 'Some details do not match'], PARTIAL_MATCH: ['Khớp một phần', 'Partial match'], MATCHED: ['Khớp', 'Matched'], NOT_CHECKED: ['Chưa đối chiếu', 'Not compared'] };
const matchFieldLabels = { tax_code: ['Mã số thuế', 'Tax ID'], business_name: ['Tên doanh nghiệp', 'Business name'], business_address: ['Địa chỉ trụ sở', 'Registered address'] };
const errorText = e => e.response?.data?.message || e.message || 'Không thể tải dữ liệu.';
function AiReviewSuggestion({ selected, busy, analyze }) {
  const { t } = usePreferences();
  const result = selected?.aiResult || {};
  const extracted = result.extracted || {};
  const mismatches = Array.isArray(result.mismatches) ? result.mismatches : Array.isArray(extracted.mismatches) ? extracted.mismatches : [];
  const risks = Array.isArray(result.risks) ? result.risks : Array.isArray(extracted.risks) ? extracted.risks : [];
  const checks = Array.isArray(result.adminChecks) ? result.adminChecks : Array.isArray(extracted.adminChecks) ? extracted.adminChecks : [];
  const extractedFields = Object.entries(reviewFieldLabels).filter(([key]) => extracted[key] !== undefined && extracted[key] !== null && String(extracted[key]).trim());
  const recommendation = result.approvalRecommendation || extracted.approvalRecommendation;
  const riskLevel = result.riskLevel || extracted.riskLevel;
  const summary = extractedFields.length
    ? t(`Mình đã đọc được ${extractedFields.length} thông tin từ hồ sơ. ${mismatches.length || risks.length ? 'Có một vài điểm cần Admin kiểm tra thêm bên dưới.' : 'Bạn hãy đối chiếu các thông tin này với bằng chứng gốc trước khi quyết định.'}`, `I extracted ${extractedFields.length} fields from the application. ${mismatches.length || risks.length ? 'Please review the items below.' : 'Please compare these fields with the original evidence before deciding.'}`)
    : t('Mình chưa trích xuất đủ thông tin để đưa ra nhận xét đáng tin cậy. Admin vui lòng kiểm tra hồ sơ và bằng chứng gốc.', 'I could not extract enough information for a reliable assessment. Please review the application and original evidence.');
  const humanRecommendation = reviewRecommendationLabels[recommendation] || [recommendation, recommendation];
  const humanRisk = riskLabels[riskLevel] || [riskLevel, riskLevel];
  return <section className="business-ai-suggestion"><h3>{t("Gợi ý xét duyệt của AI", "AI review suggestions")}</h3><button type="button" disabled={busy || selected.aiStatus === 'running'} onClick={analyze}>{busy ? t('Đang đọc hồ sơ…', "Reviewing application…") : t('Phân tích hồ sơ bằng AI', "Analyze application with AI")}</button>{result && Object.keys(result).length ? <><p className="business-muted">{t("Mình đã xem thông tin trong hồ sơ. Đây chỉ là gợi ý; Admin vẫn là người kiểm tra và quyết định.", "I reviewed the application details. This is guidance only; the Admin remains responsible for verification and the decision.")}</p><p>{summary}</p>{result.aiError && <p role="status">{t('Lần phân tích này chưa hoàn tất:', 'This analysis did not complete:')} {result.aiError}</p>}{extractedFields.length > 0 && <div className="business-review-extracted"><strong>{t('Thông tin AI đọc được', 'Information extracted by AI')}</strong><dl>{extractedFields.map(([key, [vi, en]]) => <React.Fragment key={key}><dt>{t(vi, en)}</dt><dd>{String(extracted[key])}</dd></React.Fragment>)}</dl></div>}{recommendation && <p><strong>{t("Gợi ý tham khảo:", "Advisory suggestion:")}</strong> {t(...humanRecommendation)}</p>}{riskLevel && <p><strong>{t("Mức cần lưu ý:", "Risk level:")}</strong> {t(...humanRisk)}</p>}<div className="business-ai-suggestion-grid"><div><strong>{t("Điểm cần đối chiếu", "Items to verify")}</strong>{mismatches.length ? <ul>{mismatches.map((item, index) => <li key={index}>{item}</li>)}</ul> : <p>{t("AI chưa thấy trường thông tin nào lệch. Điều này không thay thế việc kiểm tra giấy tờ gốc.", "The AI found no field mismatch. This does not replace checking the original documents.")}</p>}{risks.length > 0 && <><strong>{t('Cảnh báo', 'Warnings')}</strong><ul>{risks.map((item, index) => <li key={`risk-${index}`}>{item}</li>)}</ul></>}</div><div><strong>{t("Admin nên kiểm tra", "Admin checks")}</strong>{checks.length ? <ul>{checks.map((item, index) => <li key={index}>{item}</li>)}</ul> : <p>{t("Hãy đối chiếu thông tin với nguồn độc lập và bằng chứng gốc.", "Compare the details with independent sources and original evidence.")}</p>}</div></div></> : <p>{t("Chưa có kết quả phân tích. Hãy chạy AI để nhận gợi ý tham khảo.", "No analysis is available yet. Run AI to get advisory suggestions.")}</p>}</section>;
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
  const [registrationMethod, setRegistrationMethod] = useState('');
  const [verificationTypes, setVerificationTypes] = useState(['business_license']);
  const [verificationReason, setVerificationReason] = useState('');
  const [verificationInstructions, setVerificationInstructions] = useState('');
  const [evidencePreviews, setEvidencePreviews] = useState({});
  const detailHeading = useRef(null);
  const load = useCallback(async signal => {
    const [a, b, c, d] = await Promise.all([
      api.get('/admin/business/stats', { signal }),
      api.get('/admin/business/applications', { signal, params: { registrationMethod: registrationMethod || undefined } }),
      api.get('/admin/business/businesses', { signal }),
      api.get('/admin/business/reports', { signal }),
    ]);
    if (signal?.aborted) return;
    setStats(a.data); setApps(b.data); setBusinesses(c.data); setReports(d.data);
    setSelected(current => current ? b.data.find(application => application.id === current.id) || null : null);
  }, [registrationMethod]);
  useEffect(() => {
    const controller = new AbortController();
    load(controller.signal).catch(e => { if (!controller.signal.aborted) setError(errorText(e)); });
    return () => controller.abort();
  }, [load]);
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
  const run = async fn => { setBusy(true); setError(''); try { await fn(); await load(); } catch (e) { toast.error(errorText(e)); } finally { setBusy(false); } };
  const decide = action => run(async () => {
    await api.post(`/admin/business/applications/${selected.id}/decision`, { action, reason });
    toast.success(t('Đã lưu quyết định và thông báo cho người nộp.', "Decision saved and applicant notified.")); setReason('');
  });
  const analyze = () => run(async () => { await api.post(`/admin/business/applications/${selected.id}/analyze`); toast.success(t('AI đã phân tích xong. Gợi ý tham khảo được cập nhật bên dưới; Admin vẫn là người quyết định.', "AI analysis is ready. Advisory guidance is below; the Admin remains responsible for the decision.")); });
  const requestVerification = () => run(async () => { await api.post(`/admin/business/applications/${selected.id}/request-verification`, { items: verificationTypes, reason: verificationReason, instructions: verificationInstructions }); toast.success(t('Đã gửi yêu cầu xác minh giai đoạn 2 cho người đăng ký.', "Stage 2 verification request sent to the applicant.")); setVerificationReason(''); setVerificationInstructions(''); });
  const toggleVerificationType = type => setVerificationTypes(old => old.includes(type) ? old.filter(item => item !== type) : [...old, type]);
  const download = async e => {
    try { const response = await api.get(`/admin/business/applications/${selected.id}/evidence/${e.id}`, { responseType: 'blob' }); const url = URL.createObjectURL(response.data); const a = document.createElement('a'); a.href = url; a.download = e.filename; a.click(); URL.revokeObjectURL(url); }
    catch (err) { toast.error(errorText(err)); }
  };
  const selectApplication = application => {
    setSelected(application);
    setReason('');
    setVerificationReason('');
    setVerificationInstructions('');
    setVerificationTypes(['business_license']);
    requestAnimationFrame(() => {
      detailHeading.current?.focus({ preventScroll: true });
      detailHeading.current?.scrollIntoView({ block: 'nearest' });
    });
  };
  const applicationAddress = selected ? getAdminApplicationAddress(selected) : null;
  const payload = selected?.payload;
  const price = [payload?.priceMin, payload?.priceMax].filter(value => value != null).join('–');
  const details = selected ? [
    [t('Trạng thái', 'Status'), <ApplicationStatus status={selected.status} />],
    [t('Người nộp', 'Applicant'), selected.applicantId],
    [t('Doanh nghiệp', 'Business entity'), payload.legalName || null],
    [t('Mã số thuế', 'Tax ID'), payload.taxCode || null],
    [t('Cơ sở', 'Business listing'), payload.name],
    [t('Địa chỉ', 'Address'), applicationAddress.address],
    [t('Tọa độ', 'Coordinates'), payload.latitude != null && payload.longitude != null ? `${payload.latitude}, ${payload.longitude}` : null],
    [t('Loại hình', 'Category'), payload.type],
    [t('Liên hệ', 'Contact'), payload.contact || null],
    [t('Quyền đại diện', 'Authority to represent'), payload.representativeProof || null],
    [t('Khoảng giá', 'Price range'), price ? [price, payload.priceUnit].filter(Boolean).join(' ') : null],
  ] : [];
  return <AdminLayout><div className="business-page admin-business">
    <header className="business-heading"><div><h1>{t("Business và cơ sở", "Businesses and listings")}</h1><p>{t("Xét duyệt bằng chứng, quyền quản lý và phản ánh đánh giá.", "Review evidence, management access, and reports about business reviews.")}</p></div></header>
    {error && <p role="alert" className="business-alert">{error}</p>}
    {stats && <div className="business-metrics">{[[t('Tổng cơ sở', "Total listings"), stats.total], [t('Hồ sơ chờ duyệt', "Applications pending"), stats.pending], [t('Đang hoạt động', "Active listings"), stats.active], [t('Check-in hợp lệ', "Verified check-ins"), stats.checkins], [t('Đánh giá cơ sở', "Business reviews"), stats.reviews]].map(([name, value]) => <div key={name}><strong>{value}</strong><span>{name}</span></div>)}</div>}
    <div className="business-admin-grid">
      <section className="business-section" aria-labelledby="admin-application-list-title">
        <div className="business-section-heading">
          <h2 id="admin-application-list-title">{t('Hồ sơ đăng ký doanh nghiệp', 'Business listing applications')}</h2>
          <select className="business-registration-filter" aria-label={t('Lọc phương thức đăng ký', 'Filter by application method')}
            value={registrationMethod} onChange={event => setRegistrationMethod(event.target.value)}>
            <option value="">{t('Tất cả phương thức', 'All methods')}</option>
            <option value="tax_code">{t('Đăng ký bằng MST', 'Apply with tax ID')}</option>
            <option value="location_info">{t('Đăng ký bằng thông tin', 'Apply with place details')}</option>
          </select>
        </div>
        <div className="business-list admin-application-list">
          {apps.map(application => <button type="button" key={application.id} className={selected?.id === application.id ? 'selected' : ''}
            aria-pressed={selected?.id === application.id} onClick={() => selectApplication(application)}>
            <strong>{application.payload.name}</strong>
            <span className="admin-application-meta">
              <ApplicationStatus status={application.status} />
              <span>{methodLabel[application.kind] || application.kind}</span>
            </span>
            <small>{application.payload.legalName || t('Chưa xác minh pháp lý', 'Legal details unverified')}</small>
            <small>{getAdminApplicationAddress(application).address}</small>
          </button>)}
          {!apps.length && <p>{t('Chưa có hồ sơ.', 'No applications yet.')}</p>}
        </div>
      </section>

      <section className="business-section admin-application-detail" aria-labelledby="admin-application-detail-title">
        <h2 id="admin-application-detail-title" ref={detailHeading} tabIndex={-1}>
          {selected ? t('Hồ sơ #' + selected.id, 'Application #' + selected.id) : t('Chọn hồ sơ để xem', 'Select an application')}
        </h2>
        {selected && <>
          <dl className="business-details">
            {details.map(([key, value]) => <div key={key}>
              <dt>{key}</dt><dd>{value ?? '—'}</dd>
            </div>)}
          </dl>
          {applicationAddress.recoveredFromCurrentBusiness && <p className="business-muted">
            {t('Địa chỉ hiển thị lấy từ bản ghi doanh nghiệp hiện tại.', 'The address shown comes from the current business record.')}
          </p>}

          {selected.kind === 'tax_code' && <>
            <h3>{t('Kết quả đối chiếu VietQR', 'VietQR lookup result')}</h3>
            <p>{t('Trạng thái ', 'Status ')}<strong>
              {selected.matchingStatus ? t(...(matchStatusLabels[selected.matchingStatus] || [selected.matchingStatus, selected.matchingStatus])) : t('Chưa kiểm tra', 'Not checked')}
            </strong> · {t('Tra cứu lúc ', 'Looked up ')}{selected.taxLookup?.checkedAt ? new Date(selected.taxLookup.checkedAt).toLocaleString('vi-VN') : '—'}</p>
            <div className="business-matching-list">
              {(selected.matchingResults || []).map(item => <div className={'business-matching-item ' + item.status.toLowerCase()} key={item.id}>
                <strong>{t(...(matchStatusLabels[item.status] || [item.status, item.status]))} · {t(...(matchFieldLabels[item.field] || [item.field, item.field]))}</strong>
                <span>{t('Đăng ký ', 'Registration ')}{item.submittedValue || '—'}</span>
                <span>VietQR {item.officialValue || '—'}</span>
                <small>{item.explanation}</small>
              </div>)}
            </div>
            {selected.matchingSummary && <div className="business-ai-suggestion">
              <p>{selected.matchingStatus === 'CHECKED'
                ? t('MST và tên doanh nghiệp đã được đối chiếu với VietQR. Địa chỉ cơ sở và địa chỉ trụ sở là hai trường riêng.', 'The tax ID and business name were compared with VietQR. The listing and registered office addresses are separate fields.')
                : selected.matchingStatus === 'MISMATCHED'
                  ? t('Có thông tin chưa khớp. Hãy đối chiếu các trường bên trên với bằng chứng gốc.', 'Some details differ. Compare the fields above with the original evidence.')
                  : t('Kết quả tra cứu chưa đủ để kết luận. Hãy kiểm tra các trường bên trên và bằng chứng gốc.', 'The lookup is inconclusive. Review the fields above and the original evidence.')}</p>
              {Array.isArray(selected.matchingSummary.mismatches) && selected.matchingSummary.mismatches.length > 0 && <div>
                <strong>{t('Điểm cần đối chiếu', 'Fields to review')}</strong>
                <ul>{selected.matchingSummary.mismatches.map((item, index) => <li key={index}>{item}</li>)}</ul>
              </div>}
              {Array.isArray(selected.matchingSummary.adminChecks) && selected.matchingSummary.adminChecks.length > 0 && <div>
                <strong>{t('Việc Admin nên kiểm tra', 'Suggested Admin checks')}</strong>
                <ul>{selected.matchingSummary.adminChecks.map((item, index) => <li key={index}>{item}</li>)}</ul>
              </div>}
            </div>}
            <div className="business-inline-form">
              <h4>{t('Yêu cầu xác minh giai đoạn 2', 'Request stage 2 verification')}</h4>
              <div className="business-verification-options">
                {verificationOptions.map(([type, vi, en]) => <label key={type}>
                  <input type="checkbox" checked={verificationTypes.includes(type)} onChange={() => toggleVerificationType(type)} />
                  <span>{t(vi, en)}</span>
                </label>)}
              </div>
              <label>{t('Lý do *', 'Reason *')}<textarea value={verificationReason} onChange={event => setVerificationReason(event.target.value)} /></label>
              <label>{t('Hướng dẫn', 'Instructions')}<textarea value={verificationInstructions} onChange={event => setVerificationInstructions(event.target.value)} /></label>
              <button type="button" disabled={busy || !verificationReason.trim() || !verificationTypes.length} onClick={requestVerification}>
                {t('Yêu cầu xác minh giai đoạn 2', 'Request stage 2 verification')}
              </button>
            </div>
          </>}

          <h3>{t('Bằng chứng', 'Evidence')}</h3>
          {(selected.evidence || []).length ? <div className="business-admin-evidence">
            {selected.evidence.map(e => <figure key={e.id} className="business-admin-evidence-item">
              {e.mimeType?.startsWith('image/') && (evidencePreviews[e.id]
                ? <img src={evidencePreviews[e.id]} alt={e.filename} />
                : <div className="business-admin-evidence-loading">{t('Đang tải ảnh…', 'Loading photo…')}</div>)}
              <figcaption>
                <strong title={e.filename}>{e.filename}</strong>
                <span>{e.mimeType || t('Tệp đính kèm', 'Attachment')}</span>
                <button type="button" onClick={() => download(e)}>{t('Tải xuống', 'Download')}</button>
              </figcaption>
            </figure>)}
          </div> : <p className="business-muted">{t('Chưa có bằng chứng.', 'No evidence uploaded.')}</p>}

          <h3>{t('Phân tích AI', 'AI analysis')}</h3>
          <p>{t('Đối chiếu nguồn thuế ', 'Tax records ')}<strong>
            {selected.aiResult?.taxRegistryStatus || selected.aiResult?.taxLookup?.status || t('Chưa đối chiếu nguồn đăng ký', 'Tax records unchecked')}
          </strong></p>
          {(selected.aiStatus || selected.aiError) && <p>
            {selected.aiStatus}{selected.aiError && <span> · {selected.aiError}</span>}
          </p>}
          <AiReviewSuggestion selected={selected} busy={busy} analyze={analyze} />
          <BusinessDecisionActions selected={selected} busy={busy} reason={reason} setReason={setReason} decide={decide} />

          <details className="admin-application-history">
            <summary>{t('Lịch sử xét duyệt', 'Review history')}</summary>
            {selected.events?.length ? <ul>
              {selected.events.map((event, index) => <li key={index}>
                {new Date(event.at).toLocaleString('vi-VN')} · {event.action}{t(' · người thực hiện #', ' · reviewer #')}{event.actorId}
                {event.reason && <pre>{formatBusinessEventReason(event.reason)}</pre>}
              </li>)}
            </ul> : <p className="business-muted">{t('Chưa có lịch sử xét duyệt.', 'No review history yet.')}</p>}
          </details>
          <details className="admin-application-history">
            <summary>{t('Thuộc tính theo loại hình', 'Category details')}</summary>
            <pre>{JSON.stringify(selected.payload.attributes || {}, null, 2)}</pre>
          </details>
        </>}
      </section>
    </div>
    <AdminBusinessDirectory businesses={businesses} busy={busy} onSuspend={(business, manager) => {
      const why = window.prompt(t('Lý do đình chỉ quyền quản lý', 'Reason for suspending management access'));
      if (why?.trim()) run(async () => {
        await api.post(`/admin/business/businesses/${business.id}/suspend`, { userId: manager.id, reason: why });
        toast.success(t('Đã đình chỉ quyền quản lý.', 'Management access suspended.'));
      });
    }} />
    <AdminBusinessRoleRequests />
    <AdminBusinessPayments />
    <section className="business-section"><h2>{t("Báo cáo đánh giá", "Review reports")}</h2>{reports.length ? reports.map(r => <article className="business-review" key={r.id}><strong>{r.businessName} · {r.status}</strong><p>{r.reason}</p><blockquote>{r.review.content}</blockquote>{r.status === 'pending' && <><button type="button" disabled={busy} onClick={() => run(() => api.post(`/admin/business/reports/${r.id}/decision`, { action: 'hide' }))}>{t("Ẩn đánh giá", "Hide review")}</button><button type="button" disabled={busy} onClick={() => run(() => api.post(`/admin/business/reports/${r.id}/decision`, { action: 'dismiss' }))}>{t("Bỏ qua báo cáo", "Dismiss report")}</button></>}</article>) : <p>{t("Chưa có báo cáo.", "No reports yet.")}</p>}</section>
  </div></AdminLayout>;
}
