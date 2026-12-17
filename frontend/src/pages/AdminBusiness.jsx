import React, { useEffect, useState } from 'react';
import AdminLayout from '../Components/AdminLayout/AdminLayout';
import api from '../services/apiClient';
import { formatBusinessEventReason, getAdminApplicationAddress } from '../utils/businessEvents';
import './Business.css';

const label = { pending: 'Chờ duyệt', draft: 'Nháp', checked: 'Đã đối chiếu', needs_info: 'Cần bổ sung', verification_required: 'Cần xác minh giai đoạn 2', verification_submitted: 'Đã gửi xác minh giai đoạn 2', approved: 'Đã duyệt', rejected: 'Từ chối', suspended: 'Đình chỉ' };
const methodLabel = { tax_code: 'Đăng ký bằng MST', location_info: 'Đăng ký bằng thông tin', new: 'Đăng ký bằng MST', claim: 'Yêu cầu quản lý cũ', change: 'Cập nhật hồ sơ' };
const errorText = e => e.response?.data?.message || e.message || 'Không thể tải dữ liệu.';
function AiReviewSuggestion({ selected, busy, analyze }) {
  const extracted = selected?.aiResult?.extracted || {};
  const mismatches = Array.isArray(extracted.mismatches) ? extracted.mismatches : [];
  const checks = Array.isArray(extracted.adminChecks) ? extracted.adminChecks : [];
  return <section className="business-ai-suggestion"><h3>Gợi ý xét duyệt của AI</h3>{selected?.kind === 'location_info' && <button type="button" disabled={busy || selected.aiStatus === 'running'} onClick={analyze}>{busy ? 'Đang xử lý…' : 'Phân tích hồ sơ bằng AI'}</button>}{selected?.aiResult ? <><p className="business-muted">Kết quả chỉ mang tính tham khảo, Admin cần tự kiểm tra trước khi quyết định.</p>{extracted.approvalRecommendation && <p><strong>Gợi ý:</strong> {extracted.approvalRecommendation}</p>}{extracted.riskLevel && <p><strong>Mức rủi ro:</strong> {extracted.riskLevel}</p>}<div className="business-ai-suggestion-grid"><div><strong>Điểm cần lưu ý</strong>{mismatches.length ? <ul>{mismatches.map((item, index) => <li key={index}>{item}</li>)}</ul> : <p>Không phát hiện điểm lệch.</p>}</div><div><strong>Kiểm tra đề xuất</strong>{checks.length ? <ul>{checks.map((item, index) => <li key={index}>{item}</li>)}</ul> : <p>Chưa có đề xuất bổ sung.</p>}</div></div></> : <p>Chưa có gợi ý. Hãy dùng nút phân tích AI ở phần trên để nhận đề xuất.</p>}</section>;
}
function BusinessDecisionActions({ selected, busy, reason, setReason, decide }) {
  if (!['pending', 'checked', 'verification_submitted'].includes(selected?.status)) return null;
  return <div className="business-decisions business-decision-panel"><h3>Xét duyệt Business</h3><label>Lý do / yêu cầu bổ sung<textarea value={reason} onChange={event => setReason(event.target.value)} /></label><div className="business-action-row"><button type="button" className="business-primary-button" disabled={busy} onClick={() => decide('approve')}>Duyệt và cấp quyền</button><button type="button" disabled={busy || !reason.trim()} onClick={() => decide('needs_info')}>Yêu cầu bổ sung</button><button type="button" className="business-danger-button" disabled={busy || !reason.trim()} onClick={() => decide('reject')}>Từ chối</button></div></div>;
}
export default function AdminBusiness() {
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
    setMessage('Đã lưu quyết định và thông báo cho người nộp.'); setReason('');
  });
  const analyze = () => run(async () => { await api.post(`/admin/business/applications/${selected.id}/analyze`); setMessage('Đã lưu kết quả AI. Kết quả chỉ hỗ trợ xét duyệt.'); });
  const requestVerification = () => run(async () => { await api.post(`/admin/business/applications/${selected.id}/request-verification`, { items: verificationTypes, reason: verificationReason, instructions: verificationInstructions }); setMessage('Đã gửi yêu cầu xác minh giai đoạn 2 cho người đăng ký.'); setVerificationReason(''); setVerificationInstructions(''); });
  const toggleVerificationType = type => setVerificationTypes(old => old.includes(type) ? old.filter(item => item !== type) : [...old, type]);
  const download = async e => {
    try { const response = await api.get(`/admin/business/applications/${selected.id}/evidence/${e.id}`, { responseType: 'blob' }); const url = URL.createObjectURL(response.data); const a = document.createElement('a'); a.href = url; a.download = e.filename; a.click(); URL.revokeObjectURL(url); }
    catch (err) { setError(errorText(err)); }
  };
  return <AdminLayout><div className="business-page admin-business">
    <header className="business-heading"><div><h1>Business và cơ sở</h1><p>Xét duyệt bằng chứng, quyền quản lý và phản ánh đánh giá.</p></div></header>
    {error && <p role="alert" className="business-alert">{error}</p>}{message && <p role="status" className="business-success">{message}</p>}
    {stats && <div className="business-metrics">{[['Tổng cơ sở', stats.total], ['Hồ sơ chờ duyệt', stats.pending], ['Đang hoạt động', stats.active], ['Check-in hợp lệ', stats.checkins], ['Đánh giá cơ sở', stats.reviews]].map(([name, value]) => <div key={name}><strong>{value}</strong><span>{name}</span></div>)}</div>}
    <div className="business-admin-grid"><section className="business-section"><div className="business-section-heading"><h2>Hồ sơ đăng ký</h2><select className="business-registration-filter" aria-label="Lọc phương thức đăng ký" value={registrationMethod} onChange={event => setRegistrationMethod(event.target.value)}><option value="">Tất cả phương thức</option><option value="tax_code">Đăng ký bằng MST</option><option value="location_info">Đăng ký bằng thông tin</option></select></div><div className="business-list">{apps.map(a => <button type="button" key={a.id} className={selected?.id === a.id ? 'selected' : ''} aria-pressed={selected?.id === a.id} onClick={() => setSelected(a)}><strong>{a.payload.name}</strong><span>{methodLabel[a.kind] || a.kind} · {label[a.status] || a.status}</span><small>{a.payload.legalName || 'Chưa xác minh pháp lý'} · {getAdminApplicationAddress(a).address}</small></button>)}{!apps.length && <p>Chưa có hồ sơ.</p>}</div></section>
    <section className="business-section"><h2>{selected ? `Hồ sơ #${selected.id}` : 'Chọn hồ sơ để xem'}</h2>{selected && <><dl className="business-details">{[['Trạng thái', label[selected.status]], ['Người nộp', selected.applicantId], ['Doanh nghiệp', selected.payload.legalName], ['Mã số thuế', selected.payload.taxCode], ['Cơ sở', selected.payload.name], ['Địa chỉ', getAdminApplicationAddress(selected).address], ['Tọa độ', `${selected.payload.latitude}, ${selected.payload.longitude}`], ['Loại hình', selected.payload.type], ['Liên hệ', selected.payload.contact], ['Quyền đại diện', selected.payload.representativeProof], ['Khoảng giá', `${selected.payload.priceMin ?? '—'}–${selected.payload.priceMax ?? '—'} ${selected.payload.priceUnit}`]].map(([key, value]) => <React.Fragment key={key}><dt>{key}</dt><dd>{value || '—'}</dd></React.Fragment>)}</dl>{getAdminApplicationAddress(selected).recoveredFromCurrentBusiness && <p className="business-muted">Địa chỉ hồ sơ lưu: {getAdminApplicationAddress(selected).submittedAddress}. Địa chỉ phía trên lấy từ bản ghi Business hiện tại.</p>}{selected.kind === 'tax_code' && <><h3>Kết quả đối chiếu VietQR</h3><p>Trạng thái: <strong>{selected.matchingStatus || 'Chưa kiểm tra'}</strong> · Tra cứu lúc: {selected.taxLookup?.checkedAt ? new Date(selected.taxLookup.checkedAt).toLocaleString('vi-VN') : '—'}</p><div className="business-matching-list">{(selected.matchingResults || []).map(item => <div className={`business-matching-item ${item.status.toLowerCase()}`} key={item.id}><strong>{item.status} · {item.field}</strong><span>Đăng ký: {item.submittedValue || '—'}</span><span>VietQR: {item.officialValue || '—'}</span><small>{item.explanation}</small></div>)}</div>{selected.matchingSummary && <pre>{JSON.stringify(selected.matchingSummary, null, 2)}</pre>}<div className="business-inline-form"><h4>Yêu cầu xác minh giai đoạn 2</h4><div className="business-verification-options">{[['business_license','Giấy phép kinh doanh'],['business_license_ocr','OCR giấy phép'],['ekyc','eKYC'],['face_match','Xác minh khuôn mặt'],['liveness','Liveness'],['authorization','Giấy ủy quyền'],['management_proof','Chứng minh quyền quản lý'],['operation_photos','Ảnh thực tế'],['email','Xác minh email'],['other','Tài liệu khác']].map(([type, title]) => <label key={type}><input type="checkbox" checked={verificationTypes.includes(type)} onChange={() => toggleVerificationType(type)} /> {title}</label>)}</div><label>Lý do *<textarea value={verificationReason} onChange={event => setVerificationReason(event.target.value)} /></label><label>Hướng dẫn<textarea value={verificationInstructions} onChange={event => setVerificationInstructions(event.target.value)} /></label><button type="button" disabled={busy || !verificationReason.trim() || !verificationTypes.length} onClick={requestVerification}>Yêu cầu xác minh giai đoạn 2</button></div></> }<h3>Bằng chứng</h3><div className="business-admin-evidence">{selected.evidence.map(e => <figure key={e.id} className="business-admin-evidence-item">{e.mimeType?.startsWith('image/') ? (evidencePreviews[e.id] ? <img src={evidencePreviews[e.id]} alt={e.filename} /> : <div className="business-admin-evidence-loading">Đang tải ảnh…</div>) : <div className="business-admin-evidence-file">{e.mimeType || 'Tệp đính kèm'}</div>}<figcaption><strong>{e.filename}</strong><span>{e.kind}</span><button type="button" onClick={() => download(e)}>Tải xuống</button></figcaption></figure>)}</div><h3>Phân tích AI</h3><p>Đối chiếu nguồn thuế: <strong>{selected.aiResult?.taxRegistryStatus || selected.taxLookup?.status || 'Chưa đối chiếu nguồn đăng ký'}</strong></p><p>Trạng thái: {selected.aiStatus}{selected.aiError && ` · ${selected.aiError}`}</p>{selected.aiResult && <pre>{JSON.stringify(selected.aiResult.extracted || selected.aiResult, null, 2)}</pre>}<button type="button" onClick={analyze} disabled={busy || selected.aiStatus === 'running'}>{busy ? 'Đang xử lý…' : 'Phân tích lại hồ sơ bằng AI'}</button><h3>Lịch sử xét duyệt</h3><ul>{selected.events.map((event, index) => <li key={index}>{new Date(event.at).toLocaleString('vi-VN')} · {event.action} · người thực hiện #{event.actorId}{formatBusinessEventReason(event.reason) && <pre>{formatBusinessEventReason(event.reason)}</pre>}</li>)}</ul><h3>Thuộc tính theo loại hình</h3><pre>{JSON.stringify(selected.payload.attributes || {}, null, 2)}</pre></>}</section></div>
    {selected && <><AiReviewSuggestion selected={selected} busy={busy} analyze={analyze} /><BusinessDecisionActions selected={selected} busy={busy} reason={reason} setReason={setReason} decide={decide} /></>}<section className="business-section"><h2>Cơ sở và người quản lý</h2><div className="business-table-wrap"><table><thead><tr><th>Cơ sở</th><th>Loại</th><th>Trạng thái</th><th>Người quản lý</th></tr></thead><tbody>{businesses.map(b => <tr key={b.id}><td>{b.name}</td><td>{b.type}</td><td>{b.isActive ? 'Hoạt động' : 'Tạm ngừng'}</td><td>{b.managers.map(m => <div key={m.id}>{m.name} ({m.status}) {m.status === 'active' && <button type="button" disabled={busy} onClick={() => { const why = window.prompt('Lý do đình chỉ quyền quản lý:'); if (why) run(async () => { await api.post(`/admin/business/businesses/${b.id}/suspend`, { userId: m.id, reason: why }); setMessage('Đã đình chỉ quyền quản lý.'); }); }}>Đình chỉ</button>}</div>)}</td></tr>)}</tbody></table></div></section>
    <section className="business-section"><h2>Báo cáo đánh giá</h2>{reports.length ? reports.map(r => <article className="business-review" key={r.id}><strong>{r.businessName} · {r.status}</strong><p>{r.reason}</p><blockquote>{r.review.content}</blockquote>{r.status === 'pending' && <><button type="button" disabled={busy} onClick={() => run(() => api.post(`/admin/business/reports/${r.id}/decision`, { action: 'hide' }))}>Ẩn đánh giá</button><button type="button" disabled={busy} onClick={() => run(() => api.post(`/admin/business/reports/${r.id}/decision`, { action: 'dismiss' }))}>Bỏ qua báo cáo</button></>}</article>) : <p>Chưa có báo cáo.</p>}</section>
  </div></AdminLayout>;
}
