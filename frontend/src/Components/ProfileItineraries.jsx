import { useEffect, useState } from 'react';
import { ArrowUpRight, CalendarDays, Ellipsis, History, Share2 } from 'lucide-react';
import { Link } from 'react-router-dom';
import PlanDialog from './Layout/PlanDialog';
import CommunityPlan from './CommunityPlan';
import ProfileVisibilityOptions from './ProfileVisibilityOptions';
import { itineraryService } from '../services/itineraryService';
import { destinationImage, handleImageError, DESTINATION_PLACEHOLDER } from '../utils/destinationImages';
import '../pages/Community.css';

const date = new Intl.DateTimeFormat('vi-VN', { timeZone: 'Asia/Ho_Chi_Minh' });
const errorText = (error, fallback) => error.response?.data?.message || fallback;
const visibilityLabel = { private: 'Riêng tư', friend: 'Bạn bè', public: 'Công khai' };

function ShareItinerary({ profileId, item, onClose }) {
  const url = new URL(`/profile/${profileId}`, window.location.origin);
  url.searchParams.set('plan', item.id);
  const [feedback, setFeedback] = useState('');

  return <PlanDialog title="Chia sẻ kế hoạch" onClose={onClose}>
    <div className="profile-share-body">
      <p><strong>{item.name}</strong></p>
      <p>{item.profileVisibility === 'friend' ? 'Bạn bè đã kết nối có thể mở liên kết này khi đăng nhập.' : 'Mọi người có liên kết đều có thể xem lịch trình.'}</p>
      <label>Liên kết lịch trình<input readOnly value={url.href} onFocus={event => event.target.select()} /></label>
      {feedback && <p role="status">{feedback}</p>}
      <button type="button" className="btn btn-primary" onClick={async () => {
        try {
          await navigator.clipboard.writeText(url.href);
          setFeedback('Đã sao chép liên kết.');
        } catch { setFeedback('Hãy chọn và sao chép liên kết trong ô phía trên.'); }
      }}>Sao chép liên kết</button>
    </div>
  </PlanDialog>;
}

function ItineraryCard({ item, manage, canUsePlanner, saving, onView, onShare, onVisibility }) {
  const cover = destinationImage(item.destination);
  const shareable = item.profileVisibility === 'public' || item.profileVisibility === 'friend';
  const start = item.startDate && new Date(item.startDate);
  const dates = start && (item.endDate ? date.formatRange(start, new Date(item.endDate)) : date.format(start));
  return <li>
    <article className="profile-itinerary-card">
      <div className="profile-itinerary-cover">
        <img src={cover} alt="" loading="lazy" onError={handleImageError} width="600" height="400" />
        <div className="profile-itinerary-overlay">
          {shareable && <button type="button" aria-label={`Chia sẻ ${item.name}`} onClick={onShare}>
            <Share2 size={16} aria-hidden="true" /> Chia sẻ
          </button>}
          {manage && (item.profileVisibility || canUsePlanner) && <details className="profile-itinerary-menu" name="profile-itinerary-menu"
            onBlur={event => {
              if (event.relatedTarget && !event.currentTarget.contains(event.relatedTarget)) event.currentTarget.open = false;
            }}
            onKeyDown={event => {
              if (event.key !== 'Escape' || !event.currentTarget.open) return;
              event.currentTarget.open = false;
              event.currentTarget.querySelector('summary').focus();
            }}>
            <summary aria-label={`Thao tác với ${item.name}`}><Ellipsis size={20} aria-hidden="true" /></summary>
            <div className="profile-itinerary-menu-body">
              {item.profileVisibility && <label>Quyền xem trên hồ sơ
                <select className="profile-itinerary-select" aria-label={`Quyền xem trên hồ sơ của ${item.name}`} value={item.profileVisibility} disabled={saving}
                  onChange={event => onVisibility(event.target.value)}><ProfileVisibilityOptions /></select>
              </label>}
              {canUsePlanner && <Link to={`/trip/${item.id}`}>Mở kế hoạch <ArrowUpRight size={16} aria-hidden="true" /></Link>}
            </div>
          </details>}
        </div>
      </div>
      <h3><button type="button" className="profile-itinerary-open" aria-label={`Xem lịch trình ${item.name}`} onClick={onView}>{item.name}</button></h3>
      <p className="profile-itinerary-meta">
        {item.destination && <span>{item.destination}</span>}
        {dates && <span>{dates}</span>}
      </p>
      <p className="profile-itinerary-meta">
        {Number.isInteger(item.stopCount) && <span>{item.stopCount} điểm dừng</span>}
        {manage && <span>{visibilityLabel[item.profileVisibility] || 'Chỉ mình bạn trên hồ sơ'}</span>}
      </p>
    </article>
  </li>;
}

function ItineraryPreview({ profileId, item, canOpenTrip, onClose }) {
  const [result, setResult] = useState(null);
  useEffect(() => {
    let active = true;
    itineraryService.getProfilePlan(profileId, item.id)
      .then(plan => { if (active) setResult({ plan }); })
      .catch(error => { if (active) setResult({ error: errorText(error, 'Không thể tải lịch trình.') }); });
    return () => { active = false; };
  }, [profileId, item.id]);

  return <PlanDialog title={item.name} className="community-post-dialog" onClose={onClose}>
    <div className="community-detail">
      {!result && <p role="status">Đang tải lịch trình…</p>}
      {result?.error && <p className="profile-error" role="alert">{result.error}</p>}
      {result?.plan && <>
        {canOpenTrip && <Link className="btn btn-outline" to={`/trip/${item.id}`}>Mở kế hoạch <ArrowUpRight size={16} /></Link>}
        <CommunityPlan plan={result.plan} heading="Lịch trình chuyến đi" showName={false} />
      </>}
    </div>
  </PlanDialog>;
}

export default function ProfileItineraries({ profileId, manage = false, canUsePlanner = false, linkedPlanId, onCloseLinkedPlan }) {
  const [result, setResult] = useState(null);
  const [reload, setReload] = useState(0);
  const [selected, setSelected] = useState(null);
  const [sharing, setSharing] = useState(null);
  const [saving, setSaving] = useState(false);
  const [feedback, setFeedback] = useState(null);

  useEffect(() => {
    let active = true;
    itineraryService.getProfilePlans(profileId)
      .then(data => { if (active) setResult(data); })
      .catch(error => { if (active) setResult({ error: errorText(error, 'Không thể tải lịch trình trên hồ sơ.') }); });
    return () => { active = false; };
  }, [profileId, reload]);

  async function changeVisibility(plan, value) {
    if (saving || plan.profileVisibility === value) return;
    setSaving(true);
    setFeedback(null);
    try {
      const { profileVisibility } = await itineraryService.setProfileVisibility(plan.id, value);
      setResult(current => ({ ...current, plans: current.plans.map(item => item.id === plan.id ? { ...item, profileVisibility } : item) }));
      setFeedback({ message: 'Đã cập nhật quyền xem trên hồ sơ.' });
    } catch (error) {
      setFeedback({ error: errorText(error, 'Không thể cập nhật quyền xem. Hãy thử lại.') });
    } finally { setSaving(false); }
  }

  const linked = result?.plans?.find(item => item.id === linkedPlanId);
  const activePlan = selected || linked;

  return <>
    {!manage && result?.profile && <header className="profile-itinerary-person">
      <img src={result.profile.avatarUrl || '/avatars/traveler.svg'} alt="" referrerPolicy="no-referrer"
        onError={event => { if (!event.currentTarget.src.endsWith('/avatars/traveler.svg')) event.currentTarget.src = '/avatars/traveler.svg'; }} />
      <h1>{result.profile.name}</h1>
    </header>}
    <section className="profile-itineraries" aria-labelledby="profile-itineraries-heading">
      <header className="profile-itinerary-heading">
        <h2 id="profile-itineraries-heading"><CalendarDays size={20} aria-hidden="true" /> Kế hoạch chuyến đi</h2>
        {manage && <Link to={`/profile/${profileId}`} className="profile-itinerary-link">Mở hồ sơ chia sẻ <ArrowUpRight size={16} aria-hidden="true" /></Link>}
      </header>
      {manage && canUsePlanner && <Link to="/history" className="profile-itinerary-history"><History size={17} aria-hidden="true" /> Lịch sử chuyến đi</Link>}
      {!result && <p role="status">Đang tải lịch trình…</p>}
      {result?.error && <p role="alert" className="profile-error">{result.error} <button type="button" className="profile-itinerary-link" onClick={() => { setResult(null); setReload(value => value + 1); }}>Thử lại</button></p>}
      {linkedPlanId && result?.plans && !linked && <p role="status" className="profile-itinerary-meta">Lịch trình trong liên kết hiện không khả dụng với bạn.</p>}
      {result?.plans?.length === 0 && <p className="profile-itinerary-meta">
        {manage ? 'Bạn chưa tạo kế hoạch nào.' : 'Chưa có lịch trình được chia sẻ.'}
        {manage && canUsePlanner && <Link className="profile-itinerary-link" to="/planner/map">Lập kế hoạch thủ công</Link>}
      </p>}
      {result?.plans?.length > 0 && <>
        <ul className="profile-itinerary-list">
          {result.plans.map(item => <ItineraryCard key={item.id} item={item} manage={manage} canUsePlanner={canUsePlanner} saving={saving}
            onView={() => setSelected(item)} onShare={() => setSharing(item)} onVisibility={value => changeVisibility(item, value)} />)}
        </ul>
        {result.plans.some(item => destinationImage(item.destination) !== DESTINATION_PLACEHOLDER) && <a href="/images/credits.html" className="profile-itinerary-link profile-itinerary-credits">Nguồn ảnh minh họa</a>}
      </>}
      {feedback?.message && <p role="status" className="profile-itinerary-meta">{feedback.message}</p>}
      {feedback?.error && <p role="alert" className="profile-error">{feedback.error}</p>}
    </section>
    {activePlan && <ItineraryPreview key={activePlan.id} profileId={profileId} item={activePlan} canOpenTrip={manage && canUsePlanner}
      onClose={() => { if (selected) setSelected(null); else onCloseLinkedPlan?.(); }} />}
    {sharing && <ShareItinerary key={sharing.id} profileId={profileId} item={sharing} onClose={() => setSharing(null)} />}
  </>;
}
