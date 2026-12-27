import { usePreferences } from '../context/PreferencesContext';
import { useEffect, useState } from 'react';
import { ArrowUpRight, CalendarDays, Ellipsis, History, Share2 } from 'lucide-react';
import { Link } from 'react-router-dom';
import PlanDialog from './Layout/PlanDialog';
import CommunityPlan from './CommunityPlan';
import ProfileVisibilityOptions from './ProfileVisibilityOptions';
import AccountPresence from './AccountPresence';
import BusinessProfileBadge from './BusinessProfileBadge';
import ProfileFriendActions from './ProfileFriendActions';
import { PublicAchievementShowcase } from './ProfileAchievements';
import { ProfileRankLabel } from './ProfileRank';
import { itineraryService } from '../services/itineraryService';
import { toast } from '../services/toast';
import { destinationImage, handleImageError } from '../utils/destinationImages';
import '../pages/Community.css';

const date = new Intl.DateTimeFormat('vi-VN', { timeZone: 'Asia/Ho_Chi_Minh' });
const errorText = (error, fallback) => error.response?.data?.message || fallback;
const visibilityLabel = { private: 'Riêng tư', friend: 'Bạn bè', public: 'Công khai' };

function ShareItinerary({ profileId, item, onClose }) {
  const { t } = usePreferences();
  const url = new URL(`/profile/${profileId}`, window.location.origin);
  url.searchParams.set('plan', item.id);

  return <PlanDialog title={t("Chia sẻ kế hoạch", "Share itinerary")} onClose={onClose}>
    <div className="profile-share-body">
      <p><strong>{item.name}</strong></p>
      <p>{item.profileVisibility === 'friend' ? t('Bạn bè đã kết nối có thể mở liên kết này khi đăng nhập.', "Friends can open this link after signing in.") : t('Mọi người có liên kết đều có thể xem lịch trình.', "Anyone with the link can view the itinerary.")}</p>
      <label>{t("Liên kết lịch trình", "Itinerary link")}<input readOnly value={url.href} onFocus={event => event.target.select()} /></label>
      <button type="button" className="btn btn-primary" onClick={async () => {
        try {
          await navigator.clipboard.writeText(url.href);
          toast.success(t('Đã sao chép liên kết.', "Link copied."));
        } catch { toast.info(t('Hãy chọn và sao chép liên kết trong ô phía trên.', "Select and copy the link in the field above.")); }
      }}>{t("Sao chép liên kết", "Copy link")}</button>
    </div>
  </PlanDialog>;
}

function ItineraryCard({ item, manage, canUsePlanner, saving, onView, onShare, onVisibility }) {
  const { t } = usePreferences();
  const cover = destinationImage(item.destination);
  const shareable = item.profileVisibility === 'public' || item.profileVisibility === 'friend';
  const start = item.startDate && new Date(item.startDate);
  const dates = start && (item.endDate ? date.formatRange(start, new Date(item.endDate)) : date.format(start));
  return <li>
    <article className="profile-itinerary-card">
      <div className="profile-itinerary-cover">
        <img src={cover} alt="" loading="lazy" onError={handleImageError} width="600" height="400" />
        <div className="profile-itinerary-overlay">
          {shareable && <button type="button" aria-label={t(`Chia sẻ ${item.name}`, `Share ${item.name}`)} onClick={onShare}>
            <Share2 size={16} aria-hidden="true" />{t(" Chia sẻ", " Share")}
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
            <summary aria-label={t(`Thao tác với ${item.name}`, `Options for ${item.name}`)}><Ellipsis size={20} aria-hidden="true" /></summary>
            <div className="profile-itinerary-menu-body">
              {item.profileVisibility && <label>{t("Quyền xem trên hồ sơ", "Profile visibility")}
                <select className="profile-itinerary-select" aria-label={t(`Quyền xem trên hồ sơ của ${item.name}`, `Profile visibility for ${item.name}`)} value={item.profileVisibility} disabled={saving}
                  onChange={event => onVisibility(event.target.value)}><ProfileVisibilityOptions /></select>
              </label>}
              {canUsePlanner && <Link to={`/trip/${item.id}`}>{t("Mở kế hoạch ", "Open itinerary ")}<ArrowUpRight size={16} aria-hidden="true" /></Link>}
            </div>
          </details>}
        </div>
      </div>
      <h3><button type="button" className="profile-itinerary-open" aria-label={t(`Xem lịch trình ${item.name}`, `View itinerary ${item.name}`)} onClick={onView}>{item.name}</button></h3>
      <p className="profile-itinerary-meta">
        {item.destination && <span>{item.destination}</span>}
        {dates && <span>{dates}</span>}
      </p>
      <p className="profile-itinerary-meta">
        {Number.isInteger(item.stopCount) && <span>{item.stopCount}{t(" điểm dừng", " stops")}</span>}
        {manage && <span>{visibilityLabel[item.profileVisibility] || t('Chỉ mình bạn trên hồ sơ', "Visible only to you on your profile")}</span>}
      </p>
    </article>
  </li>;
}

function ItineraryPreview({ profileId, item, canOpenTrip, onClose }) {
  const { t } = usePreferences();
  const [result, setResult] = useState(null);
  useEffect(() => {
    let active = true;
    itineraryService.getProfilePlan(profileId, item.id)
      .then(plan => { if (active) setResult({ plan }); })
      .catch(error => { if (active) setResult({ error: errorText(error, t('Không thể tải lịch trình.', "Could not load the itinerary.")) }); });
    return () => { active = false; };
  }, [profileId, item.id, t]);

  return <PlanDialog title={item.name} className="community-post-dialog" onClose={onClose}>
    <div className="community-detail">
      {!result && <p role="status">{t("Đang tải lịch trình…", "Loading itinerary…")}</p>}
      {result?.error && <p className="profile-error" role="alert">{result.error}</p>}
      {result?.plan && <>
        {canOpenTrip && <Link className="btn btn-outline" to={`/trip/${item.id}`}>{t("Mở kế hoạch ", "Open itinerary ")}<ArrowUpRight size={16} /></Link>}
        <CommunityPlan plan={result.plan} heading={t("Lịch trình chuyến đi", "Trip itinerary")} showName={false} />
      </>}
    </div>
  </PlanDialog>;
}

export default function ProfileItineraries({ profileId, viewerId, manage = false, canUsePlanner = false, linkedPlanId, onCloseLinkedPlan }) {
  const { t } = usePreferences();
  const [result, setResult] = useState(null);
  const [reload, setReload] = useState(0);
  const [selected, setSelected] = useState(null);
  const [sharing, setSharing] = useState(null);
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    let active = true;
    itineraryService.getProfilePlans(profileId)
      .then(data => { if (active) setResult(data); })
      .catch(error => { if (active) setResult({ error: errorText(error, t('Không thể tải lịch trình trên hồ sơ.', "Could not load itineraries from this profile.")) }); });
    return () => { active = false; };
  }, [profileId, reload, t]);

  useEffect(() => {
    if (manage || !viewerId) return;
    const refresh = () => setReload(value => value + 1);
    window.addEventListener('friends:updated', refresh);
    window.addEventListener('focus', refresh);
    return () => {
      window.removeEventListener('friends:updated', refresh);
      window.removeEventListener('focus', refresh);
    };
  }, [manage, viewerId]);

  async function changeVisibility(plan, value) {
    if (saving || plan.profileVisibility === value) return;
    setSaving(true);
    try {
      const { profileVisibility } = await itineraryService.setProfileVisibility(plan.id, value);
      setResult(current => ({ ...current, plans: current.plans.map(item => item.id === plan.id ? { ...item, profileVisibility } : item) }));
      toast.success(t('Đã cập nhật quyền xem trên hồ sơ.', "Profile visibility updated."));
    } catch (error) {
      toast.error(errorText(error, t('Không thể cập nhật quyền xem. Hãy thử lại.', "Could not update profile visibility. Try again.")));
    } finally { setSaving(false); }
  }

  const linked = result?.plans?.find(item => item.id === linkedPlanId);
  const activePlan = selected || linked;

  return <>
    {!manage && result?.profile && <>
      <header className="profile-public-header">
        <div className="profile-itinerary-person">
          <img src={result.profile.avatarUrl || '/avatars/traveler.svg'} alt="" referrerPolicy="no-referrer"
            onError={event => { if (!event.currentTarget.src.endsWith('/avatars/traveler.svg')) event.currentTarget.src = '/avatars/traveler.svg'; }} />
          <div className="profile-person-label">
            <h1>{result.profile.name}</h1>
            {result.profile.isBusiness && <BusinessProfileBadge />}
            <ProfileRankLabel rank={result.profile.rank} />
            <AccountPresence profileId={profileId} />
          </div>
        </div>
        <ProfileFriendActions profileId={result.profile.id} viewerId={viewerId} status={result.requestStatus}
          onChange={requestStatus => setResult(current => current?.profile ? { ...current, requestStatus } : current)}
          onRetry={() => setReload(value => value + 1)} />
      </header>
      <PublicAchievementShowcase codes={result.achievementCodes} />
    </>}
    <section className="profile-itineraries" aria-labelledby="profile-itineraries-heading">
      <header className="profile-itinerary-heading">
        <h2 id="profile-itineraries-heading"><CalendarDays size={20} aria-hidden="true" />{t(" Kế hoạch chuyến đi", " Trip itineraries")}</h2>
        {manage && <Link to={`/profile/${profileId}`} className="profile-itinerary-link">{t("Mở hồ sơ chia sẻ ", "Open public profile ")}<ArrowUpRight size={16} aria-hidden="true" /></Link>}
      </header>
      {manage && canUsePlanner && <Link to="/history" className="profile-itinerary-history"><History size={17} aria-hidden="true" />{t(" Lịch sử chuyến đi", " Trip history")}</Link>}
      {!result && <p role="status">{t("Đang tải lịch trình…", "Loading itineraries…")}</p>}
      {result?.error && <p role="alert" className="profile-error">{result.error} <button type="button" className="profile-itinerary-link" onClick={() => { setResult(null); setReload(value => value + 1); }}>{t("Thử lại", "Retry")}</button></p>}
      {linkedPlanId && result?.plans && !linked && <p role="status" className="profile-itinerary-meta">{t("Lịch trình trong liên kết hiện không khả dụng với bạn.", "This linked itinerary is unavailable to you.")}</p>}
      {result?.plans?.length === 0 && <p className="profile-itinerary-meta">
        {manage ? t('Bạn chưa tạo kế hoạch nào.', "You haven’t made a plan yet.") : t('Chưa có lịch trình được chia sẻ.', "No shared itineraries yet.")}
        {manage && canUsePlanner && <Link className="profile-itinerary-link" to="/planner/map">{t("Lập kế hoạch thủ công", "Plan manually")}</Link>}
      </p>}
      {result?.plans?.length > 0 && <>
        <ul className="profile-itinerary-list">
          {result.plans.map(item => <ItineraryCard key={item.id} item={item} manage={manage} canUsePlanner={canUsePlanner} saving={saving}
            onView={() => setSelected(item)} onShare={() => setSharing(item)} onVisibility={value => changeVisibility(item, value)} />)}
        </ul>
      </>}
    </section>
    {activePlan && <ItineraryPreview key={activePlan.id} profileId={profileId} item={activePlan} canOpenTrip={manage && canUsePlanner}
      onClose={() => { if (selected) setSelected(null); else onCloseLinkedPlan?.(); }} />}
    {sharing && <ShareItinerary key={sharing.id} profileId={profileId} item={sharing} onClose={() => setSharing(null)} />}
  </>;
}
