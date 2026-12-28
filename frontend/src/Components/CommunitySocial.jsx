import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { ImagePlus, MapPinned, Share2, ThumbsUp, Trash2 } from 'lucide-react';
import PlanDialog from './Layout/PlanDialog';
import CommunityPlan from './CommunityPlan';
import { usePreferences } from '../context/PreferencesContext';
import { useClearDraft, useDraft } from '../hooks/useDraft';
import { communityImageUrl, communityService } from '../services/communityService';
import { itineraryService } from '../services/itineraryService';
import { toast } from '../services/toast';
import { addCommunityPhotos, communityErrorText, itineraryPreview, postPath } from '../utils/communityPosts';

export function CommunityPostText({ content }) {
  const links = /(https?:\/\/[^\s<>"']+|\/community\?post=[1-9]\d{0,18}(?!\d)(?:&kind=plans)?)/gi;
  return content.split(links).map((part, index) => {
    if (index % 2 === 0) return part;
    const href = part.replace(/[.,;!?)\]]+$/, '');
    const suffix = part.slice(href.length);
    let url;
    try { url = new URL(href, window.location.origin); } catch { return part; }
    const postId = url.searchParams.get('post');
    if (url.origin === window.location.origin && url.pathname === '/community' && /^[1-9]\d{0,18}$/.test(postId || '')) {
      return <span key={index}><Link to={postPath(postId, url.searchParams.get('kind') === 'plans')}>{href}</Link>{suffix}</span>;
    }
    if (!['http:', 'https:'].includes(url.protocol) || url.username || url.password) return part;
    return <span key={index}><a href={url.href} target="_blank" rel="noreferrer">{href}</a>{suffix}</span>;
  });
}

export function PostLike({ post, user, onChange }) {
  const { t } = usePreferences();
  const [busy, setBusy] = useState(false);
  const label = <><ThumbsUp size={17} aria-hidden="true" />{t('Thích', 'Like')}{post.likeCount > 0 && ` (${post.likeCount})`}</>;
  if (!user) return <Link className="community-social-action" to="/login" state={{ from: postPath(post.id, post.kind === 'trip' || Boolean(post.plan)) }}>{label}</Link>;
  async function like() {
    setBusy(true);
    try { onChange({ id: post.id, ...await communityService.like(post.id, !post.liked) }); }
    catch (err) { toast.error(communityErrorText(err)); }
    finally { setBusy(false); }
  }
  return <button type="button" className="community-social-action" disabled={busy} aria-pressed={Boolean(post.liked)} onClick={like}>{label}</button>;
}

export function SharePostLink({ post }) {
  const { t } = usePreferences();
  const [manualUrl, setManualUrl] = useState('');
  const copy = async () => {
    const url = new URL(postPath(post.id, post.kind === 'trip' || Boolean(post.plan)), window.location.origin).href;
    try {
      await navigator.clipboard.writeText(url);
      setManualUrl('');
      toast.success(t('Đã sao chép liên kết.', 'Link copied.'));
    } catch {
      setManualUrl(url);
      toast.info(t('Hãy sao chép liên kết trong ô vừa mở.', 'Copy the link from the field that opened.'));
    }
  };
  return <>
    <button className="community-social-action" type="button" onClick={copy}><Share2 size={17} aria-hidden="true" />{t('Chia sẻ', 'Share')}</button>
    {manualUrl && <input className="community-link-field" aria-label={t('Liên kết bài viết', 'Post link')} value={manualUrl} onFocus={event => event.target.select()} autoFocus readOnly />}
  </>;
}

export function StatusComposer({ user, post, initialTripId, attachPlan, onClose, onSaved }) {
  const { t } = usePreferences();
  const scope = `community:status:${post?.id || initialTripId || 'new'}`;
  const clearDraft = useClearDraft(scope);
  const [content, setContent] = useDraft(scope, 'content', post?.content || '');
  const [photos, setPhotos] = useDraft(scope, 'photos', post?.photos || []);
  const [tripId, setTripId] = useDraft(scope, 'tripId', post?.plan ? 'keep' : initialTripId || '');
  const [showTrips, setShowTrips] = useState(Boolean(attachPlan || initialTripId || post?.plan));
  const [trips, setTrips] = useState(null);
  const [tripError, setTripError] = useState(false);
  const [retry, setRetry] = useState(0);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  useEffect(() => {
    if (!showTrips) return;
    let active = true;
    itineraryService.getAll().then(rows => {
      if (active) setTrips(rows.filter(trip => String(trip.userId) === String(user.id)));
    }).catch(() => { if (active) setTripError(true); });
    return () => { active = false; };
  }, [showTrips, retry, user.id]);

  const trip = trips?.find(row => String(row.id) === tripId);
  const preview = tripId === 'keep' ? post.plan : trip && itineraryPreview(trip, t('Điểm dừng', 'Stop'));
  const unresolvedTrip = Boolean(tripId && !preview);
  const sharingPlan = Boolean(attachPlan || initialTripId);
  const canSave = !busy && !unresolvedTrip && (sharingPlan ? Boolean(preview) : Boolean(content.trim() || photos.length || preview));

  async function save(event) {
    event.preventDefault();
    if (!canSave) return;
    setBusy(true);
    setError('');
    try {
      const input = { kind: 'status', content, photos, ...(tripId === 'keep' ? {} : { itineraryId: tripId || null }) };
      const saved = await (post ? communityService.update(post.id, input) : communityService.create(input));
      clearDraft();
      onSaved(saved);
    } catch (err) { setError(communityErrorText(err)); }
    finally { setBusy(false); }
  }

  async function upload(event) {
    const files = Array.from(event.target.files);
    event.target.value = '';
    if (!files.length) return;
    setBusy(true);
    setError('');
    try { setPhotos(await addCommunityPhotos(photos, files, t)); }
    catch (err) { setError(err.message); }
    finally { setBusy(false); }
  }

  const close = () => { clearDraft(); onClose(); };
  return <PlanDialog title={post ? t('Sửa bài viết', 'Edit post') : sharingPlan ? t('Chia sẻ kế hoạch', 'Share an itinerary') : t('Đăng bài viết', 'Write a post')} onClose={close} busy={busy} className="community-share-dialog">
    <form className="community-form" onSubmit={save}>
      <fieldset className="community-form-fields" disabled={busy}>
        <label>{t('Nội dung', 'Post text')}<textarea rows={4} maxLength={10000} value={content} onChange={event => setContent(event.target.value)} placeholder={t('Hỏi về một điểm đến, kể chuyện chuyến đi hoặc dán liên kết kế hoạch…', 'Ask about a destination, tell a travel story or paste an itinerary link…')} /></label>
        <label>{t('Ảnh đính kèm', 'Photos')}<input type="file" multiple accept="image/jpeg,image/png,image/webp" onChange={upload} /></label>
        {photos.length > 0 && <div className="community-photo-preview">{photos.map((photo, index) => <figure key={index}>
          <img src={communityImageUrl(photo)} alt={t(`Ảnh đính kèm ${index + 1}`, `Attachment ${index + 1}`)} />
          <button type="button" onClick={() => setPhotos(current => current.filter((_, i) => i !== index))}><Trash2 size={16} />{t(`Bỏ ảnh ${index + 1}`, `Remove photo ${index + 1}`)}</button>
        </figure>)}</div>}
        {!showTrips && <button type="button" className="community-social-action" onClick={() => setShowTrips(true)}><MapPinned size={18} />{t('Đính kèm kế hoạch của tôi', 'Attach my itinerary')}</button>}
        {showTrips && <>
          <label>{t('Kế hoạch đính kèm', 'Attached itinerary')}<select value={tripId} onChange={event => setTripId(event.target.value)}>
            <option value="">{sharingPlan ? t('Chọn kế hoạch của bạn', 'Choose your itinerary') : t('Không đính kèm', 'No attachment')}</option>
            {post?.plan && <option value="keep">{post.plan.name}</option>}
            {unresolvedTrip && <option value={tripId} disabled>{trips ? t('Không tìm thấy kế hoạch', 'Itinerary unavailable') : t('Đang chọn kế hoạch…', 'Finding itinerary…')}</option>}
            {trips?.map(row => <option key={row.id} value={row.id}>{row.name || row.title}</option>)}
          </select></label>
          {tripError && <p role="alert">{t('Chưa tải được các kế hoạch của bạn.', 'Could not load your itineraries.')} <button type="button" className="community-text-button" onClick={() => { setTripError(false); setRetry(value => value + 1); }}>{t('Thử lại', 'Retry')}</button></p>}
          {!trips && !tripError && <p role="status">{t('Đang tải kế hoạch…', 'Loading itineraries…')}</p>}
          {trips?.length === 0 && <p>{t('Bạn chưa có kế hoạch để đính kèm.', 'You have no itineraries to attach.')}</p>}
          {preview && <>
            <p>{t('Người có liên kết bài viết có thể xem bản lịch trình bên dưới. Ghi chú riêng, chi tiêu thực tế và thành viên được giữ riêng.', 'Anyone with the post link can view the itinerary preview below. Private notes, actual expenses and members stay private.')}</p>
            <details className="community-plan-preview"><summary>{t('Xem trước kế hoạch công khai', 'Preview public itinerary')}</summary><CommunityPlan plan={preview} heading={t('Kế hoạch đính kèm', 'Attached itinerary')} /></details>
          </>}
        </>}
        {error && <p role="alert" className="community-error">{error}</p>}
        <button className="btn btn-primary" disabled={!canSave}>{busy ? t('Đang xử lý…', 'Working…') : post ? t('Lưu thay đổi', 'Save changes') : t('Đăng bài công khai', 'Publish post')}</button>
      </fieldset>
    </form>
  </PlanDialog>;
}
