import { toast } from '../services/toast';
import { useAuth } from '../context/AuthContext';
import { usePreferences } from '../context/PreferencesContext';
import React, { useEffect, useState } from 'react';
import { useDraft } from '../hooks/useDraft';
import { Link, useParams } from 'react-router-dom';
import Layout from '../Components/Layout/Layout';
import api from '../services/apiClient';
import './Business.css';
import { typeLabels } from './businessShared';

const errorText = e => e.response?.data?.message || e.message || 'Không thể tải dữ liệu.';
export default function BusinessPlaces() {
  const { t } = usePreferences();
  const { user } = useAuth();
  const hasBusinessRole = user?.role === 2 || user?.role === 'business';
  const { id } = useParams();
  const scope = `business:review:${id}`;
  const [places, setPlaces] = useState([]);
  const [place, setPlace] = useState(null);
  const [visitId, setVisitId] = useDraft(scope, 'visitId', '');
  const [rating, setRating] = useDraft(scope, 'rating', 5);
  const [content, setContent] = useDraft(scope, 'content', '');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const load = async () => { const { data } = await api.get(id ? `/business/${id}` : '/business'); if (id) setPlace(data); else setPlaces(data); };
  useEffect(() => { api.get(id ? `/business/${id}` : '/business').then(({ data }) => { if (id) setPlace(data); else setPlaces(data); }).catch(e => setError(errorText(e))); }, [id]);
  const checkin = () => {
    setError(''); setBusy(true);
    if (!navigator.geolocation) { setError(t('Trình duyệt không hỗ trợ định vị.', "Your browser doesn’t support location access.")); setBusy(false); return; }
    navigator.geolocation.getCurrentPosition(async position => {
      try {
        const { data } = await api.post(`/business/${id}/checkins`, { latitude: position.coords.latitude, longitude: position.coords.longitude, accuracyMeters: position.coords.accuracy, capturedAt: new Date(position.timestamp).toISOString() });
        setVisitId(data.id); toast.success(`${data.reused ? t('Đã dùng lượt ghé gần đây.', "Your recent visit was used.") : t('Check-in thành công.', "Check-in successful.")} ${data.note}`);
      } catch (e) { toast.error(errorText(e)); } finally { setBusy(false); }
    }, e => { setError(t(`Không lấy được vị trí (${e.message}). Hãy cấp quyền và thử lại.`, `Could not find your location (${e.message}). Allow access and try again.`)); setBusy(false); }, { enableHighAccuracy: true, maximumAge: 0, timeout: 12000 });
  };
  const saveReview = async event => {
    event.preventDefault(); setBusy(true); setError('');
    try { await api.put(`/business/${id}/reviews/${visitId}`, { rating: Number(rating), content }); toast.success(t('Đã lưu đánh giá đã xác nhận ghé thăm.', "Review saved with a verified visit.")); await load(); }
    catch (e) { toast.error(errorText(e)); } finally { setBusy(false); }
  };
  return <Layout><div className="business-page"><header className="business-heading"><div><h1>{place?.name || t('Cơ sở du lịch', "Travel businesses")}</h1><p>{place?.address || t('Khám phá cơ sở ăn uống, lưu trú và tham quan.', "Discover places to eat, stay, and visit.")}</p></div><Link className="btn btn-outline" to={id ? '/business/places' : hasBusinessRole ? '/business/registration' : '/profile?business-role=1'}>{id ? t('Tất cả cơ sở', "All businesses") : hasBusinessRole ? t('Đăng ký doanh nghiệp', "Register a business") : t('Đăng ký vai trò Business', "Apply for the Business role")}</Link></header>
    {error && <p role="alert" className="business-alert">{error}</p>}
    {!id && <div className="business-place-grid">{places.map(p => <Link key={p.id} to={`/business/places/${p.id}`} className="business-place"><img className="business-place-image" src={p.imageUrl || '/images/place-placeholder.svg'} alt="" onError={event => { event.currentTarget.src = '/images/place-placeholder.svg'; }} /><strong>{p.name}</strong><span>{typeLabels[p.type] || p.type} · {p.address}</span><small>★ {p.averageRating ?? t('Chưa có dữ liệu', "No data")} · {p.priceMin ?? t('Chưa có giá', "Price unavailable")} {p.priceUnit || ''}</small></Link>)}{!places.length && <p>{t("Chưa có cơ sở được duyệt.", "No approved businesses yet.")}</p>}</div>}
    {place && <><section className="business-section"><p>{place.description || t('Chưa có mô tả.', "No description yet.")}</p><dl className="business-details"><dt>{t("Loại hình", "Category")}</dt><dd>{place.type}</dd><dt>{t("Liên hệ", "Contact")}</dt><dd>{place.contact || t('Chưa có dữ liệu', "No contact details")}</dd><dt>{t("Giờ mở cửa", "Opening hours")}</dt><dd>{place.openingHours || t('Chưa có dữ liệu', "Hours unavailable")}</dd><dt>{t("Giá", "Price")}</dt><dd>{place.priceMin ?? '—'}–{place.priceMax ?? '—'} {place.priceUnit || 'VND'}</dd><dt>{t("Đánh giá", "Rating")}</dt><dd>{place.averageRating ?? t('Chưa có dữ liệu', "No reviews yet")} ({place.reviewCount}{t(" lượt)", " reviews)")}</dd></dl><button type="button" className="business-primary-button" disabled={busy} onClick={checkin}>{t("Check-in bằng vị trí hiện tại", "Check in with current location")}</button><p>{t("GPS hỗ trợ xác nhận vị trí trong phạm vi cơ sở; không bảo đảm chống giả mạo tuyệt đối.", "GPS helps verify that you’re near the business.")}</p></section>
      <section className="business-section"><h2>{t("Đánh giá trải nghiệm", "Review your visit")}</h2>{visitId ? <form onSubmit={saveReview} className="business-form"><label className="business-field">{t("Điểm đánh giá", "Rating")}<select value={rating} onChange={e => setRating(e.target.value)}>{[1,2,3,4,5].map(n => <option key={n} value={n}>{n} sao</option>)}</select></label><label className="business-field business-wide">{t("Trải nghiệm của bạn", "Your experience")}<textarea value={content} onChange={e => setContent(e.target.value)} maxLength={5000} /></label><button className="business-primary-button" disabled={busy}>{t("Lưu đánh giá", "Save review")}</button></form> : <p>{t("Hãy check-in hợp lệ tại cơ sở để đánh giá. API cũng kiểm tra điều kiện này.", "Check in at this business before leaving a review.")}</p>}{place.reviews.map(r => <article key={r.id} className="business-review"><strong>{r.author?.name || t('Khách', "Guest")} · {r.rating}/5</strong><span>{r.verifiedVisit ? t('Đã xác nhận ghé thăm', "Verified visit") : t('Đánh giá cũ chưa xác nhận check-in', "Review without a verified check-in")}</span><p>{r.content}</p>{r.ownerReply && <blockquote>{t("Phản hồi của cơ sở: ", "Business reply: ")}{r.ownerReply}</blockquote>}</article>)}</section></>}
  </div></Layout>;
}
