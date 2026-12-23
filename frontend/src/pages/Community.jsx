import { usePreferences } from '../context/PreferencesContext';
import { useEffect, useRef, useState } from 'react';
import { useClearDraft, useDraft } from '../hooks/useDraft';
import { Link, useLocation, useNavigate, useSearchParams } from 'react-router-dom';
import { ArrowUpRight, Copy, MapPin, MapPinned, MessageCircle, PenLine, Star, Trash2, Pencil, Loader2, Search } from 'lucide-react';
import Layout from '../Components/Layout/Layout';
import PlanDialog from '../Components/Layout/PlanDialog';
import { useAuth } from '../context/AuthContext';
import { useTrips } from '../context/TripContext';
import { communityService, communityImageUrl } from '../services/communityService';
import { itineraryService } from '../services/itineraryService';
import { toast } from '../services/toast';
import CommunityPlan from '../Components/CommunityPlan';
import CommunityComments from '../Components/CommunityComments';
import { CommunityPostText, PostLike, SharePostLink, StatusComposer } from '../Components/CommunitySocial';
import { addCommunityPhotos, communityErrorText as errorText, itineraryPreview } from '../utils/communityPosts';
import { destinationImage, handleImageError } from '../utils/destinationImages';
import { TRIP_PREFERENCES, TRIP_TRANSPORT } from '../utils/tripPreferences';
import './Community.css';

const today = () => new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Ho_Chi_Minh' }).format(new Date());
const displayDate = (value, locale) => new Date(value).toLocaleDateString(locale, { timeZone: 'Asia/Ho_Chi_Minh' });
const ratingText = (post, t) => post.ratingCount ? `${Number(post.averageRating).toFixed(1)}/5 (${post.ratingCount})` : t('Chưa có đánh giá', 'No ratings yet');
const emptyFilters = { destination: '', preference: '', companions: '', transportMode: '', days: '', maxBudget: '', minRating: '' };
const tripFilters = [
  ['preference', 'Sở thích', 'Interests', TRIP_PREFERENCES],
  ['companions', 'Người đồng hành', 'Travel companions', [['solo', 'Đi một mình', 'Solo'], ['group', 'Đi nhóm', 'Group']]],
  ['transportMode', 'Phương tiện', 'Transport', TRIP_TRANSPORT],
];

function CopyPlanButton({ post, user }) {
  const { t } = usePreferences();
  const navigate = useNavigate();
  const { addTrip } = useTrips();
  const [copying, setCopying] = useState(false);
  if (!post.plan) return null;
  if (!user) return <Link className="community-copy" to="/login" state={{ from: `/community?post=${post.id}` }}><Copy size={16} />{t(" Đăng nhập để sao chép", " Sign in to copy")}</Link>;
  const copy = async () => {
    if (copying) return;
    setCopying(true);
    try {
      const trip = await communityService.copy(post.id);
      addTrip(trip);
      toast.success(t('Đã sao chép lịch trình vào chuyến đi của bạn.', 'Itinerary copied to your trips.'));
      navigate(`/trip/${trip.id}`);
    } catch (error) { toast.error(errorText(error)); setCopying(false); }
  };
  return <div className="community-copy-action"><button type="button" className="community-copy" disabled={copying} onClick={copy}>{copying ? <Loader2 size={16} className="animate-spin" /> : <Copy size={16} />}{copying ? t('Đang sao chép…', "Copying…") : t('Sao chép lịch trình', "Copy itinerary")}</button></div>;
}

const tripFields = trip => {
  const date = trip.endDate || trip.tripDate || trip.startDate;
  const day = date ? new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Ho_Chi_Minh' }).format(new Date(date)) : '';
  return { title: trip.title || trip.name, destination: trip.destination || '', traveledOn: day && day <= today() ? day : '' };
};

function PostComposer({ user, post, initialTripId = '', onClose, onSaved }) {
  const { t } = usePreferences();
  const scope = `community:post:${post?.id ?? `new:${initialTripId}`}`;
  const clearDraft = useClearDraft(scope);
  const [trips, setTrips] = useState([]);
  const initialTrip = trips.find(trip => String(trip.id) === initialTripId);
  const [form, setForm] = useDraft(scope, 'form', { title: post?.title || '', destination: post?.destination || '', content: post?.content || '', traveledOn: post?.traveledOn || '', coverImage: post?.coverImage?.startsWith('http') ? post.coverImage : '', itineraryId: initialTrip ? initialTripId : '', photos: post?.photos || [], ...(initialTrip ? tripFields(initialTrip) : {}) });
  const [tripError, setTripError] = useState('');
  const [error, setError] = useState('');
  const [saving, setSaving] = useDraft(scope, 'saving', false);
  const [processing, setProcessing] = useDraft(scope, 'processing', false);
  const [loadingTrips, setLoadingTrips] = useState(!post?.plan);
  const [tripReload, setTripReload] = useState(0);
  useEffect(() => {
    if (post?.plan) return;
    let active = true;
    setLoadingTrips(true); setTripError('');
    itineraryService.getAll().then(rows => {
      if (!active) return;
      const own = rows.filter(trip => String(trip.userId) === String(user.id));
      setTrips(own);
      if (initialTripId && !own.some(trip => String(trip.id) === initialTripId)) setTripError(t('Không tìm thấy kế hoạch này trong các chuyến đi của bạn.', "This itinerary isn’t in your trips."));
    }).catch(() => { if (active) setTripError(t('Chưa tải được kế hoạch đã lưu. Hãy thử tải lại.', "Could not load saved itineraries. Try refreshing.")); }).finally(() => { if (active) setLoadingTrips(false); });
    return () => { active = false; };
  }, [user.id, post, initialTripId, tripReload, t]);
  const selectTrip = id => {
    const trip = trips.find(item => String(item.id) === id);
    setForm(current => ({ ...current, itineraryId: id, ...(trip ? tripFields(trip) : { destination: '' }) }));
  };
  const selectedTrip = trips.find(trip => String(trip.id) === form.itineraryId);
  const previewPlan = selectedTrip ? itineraryPreview(selectedTrip, t('Điểm dừng', 'Stop')) : post?.plan;
  const change = event => setForm(current => ({ ...current, [event.target.name]: event.target.value }));
  const addPhotos = async event => {
    const files = [...event.target.files]; event.target.value = '';
    if (!files.length) return;
    setError(''); setProcessing(true);
    try {
      const photos = await addCommunityPhotos(form.photos, files, t);
      setForm(current => ({ ...current, photos }));
    } catch (error) { setError(error.message); } finally { setProcessing(false); }
  };
  const save = async event => {
    event.preventDefault();
    if (saving || processing || !previewPlan) return;
    setSaving(true); setError('');
    try { const saved = post ? await communityService.update(post.id, form) : await communityService.create(form); clearDraft(); onSaved(saved); }
    catch (error) { setError(errorText(error)); }
    finally { setSaving(false); }
  };
  return <PlanDialog title={post ? t('Sửa kế hoạch chia sẻ', "Edit shared itinerary") : t('Chia sẻ kế hoạch đã trải nghiệm', "Share a trip you took")} onClose={() => { clearDraft(); onClose(); }} busy={saving || processing} className="community-share-dialog">
    <form className="community-form" onSubmit={save}>
      <fieldset disabled={saving || processing} className="community-form-fields">
      <p>{t("Chọn kế hoạch bạn đã tạo để mọi người xem lịch trình từng ngày, ngân sách dự kiến và ảnh chụp từ chuyến đi. Ghi chú riêng, chi tiêu thực tế, thành viên và trò chuyện không được đính kèm.", "Choose an itinerary to share its daily stops, estimated budget, and trip photos. Private notes, actual expenses, members, and chat stay private.")}</p>
      {!post?.plan && <label>{t("Kế hoạch đã tạo", "Created itineraries")}<select required disabled={loadingTrips} value={form.itineraryId} onChange={event => selectTrip(event.target.value)}><option value="">{loadingTrips ? t('Đang tải kế hoạch…', "Loading itineraries…") : t('Chọn kế hoạch của bạn', "Choose your itinerary")}</option>{trips.map(trip => <option key={trip.id} value={trip.id}>{trip.title || trip.name}</option>)}</select></label>}
      {tripError && <p role="alert">{tripError} <button type="button" className="community-text-button" onClick={() => setTripReload(value => value + 1)}>{t("Tải lại kế hoạch", "Reload itineraries")}</button></p>}
      {!post?.plan && !loadingTrips && !tripError && !trips.length && <p>{t("Bạn chưa có kế hoạch nào. ", "You haven’t made a trip plan yet. ")}<Link className="community-text-button" to="/planner">{t("Tạo kế hoạch trước khi chia sẻ", "Create an itinerary to share")}</Link>.</p>}
      <label>{t("Tiêu đề", "Title")}<input name="title" required maxLength={200} value={form.title} onChange={change} placeholder={t("Một cuối tuần đáng nhớ ở Hội An", "A weekend to remember in Hội An")} /></label>
      <div className="community-form-row"><label>{t("Điểm đến", "Destination")}<input name="destination" required readOnly={!!previewPlan?.destination} value={form.destination} onChange={change} placeholder={t("Điểm đến của kế hoạch", "Itinerary destination")} /></label><label>{t("Ngày đã trải nghiệm", "Trip date")}<input name="traveledOn" required type="date" max={today()} value={form.traveledOn} onChange={change} /></label></div>
      <label>{t("Cảm nhận & kinh nghiệm (tùy chọn)", "Trip notes and tips (optional)")}<textarea name="content" maxLength={10000} rows={5} value={form.content} onChange={change} placeholder={t("Điều gì trong lịch trình này hữu ích? Bạn có lưu ý nào muốn chia sẻ với người đi sau?", "What worked well? What tips would you share with future travelers?")} /></label>
      <label>{t("Ảnh chụp từ chuyến đi", "Trip photos")}<input type="file" multiple accept="image/jpeg,image/png,image/webp" aria-describedby="community-photo-help" onChange={addPhotos} /></label>
      <p id="community-photo-help">{t("Tối đa 8 ảnh JPG, PNG hoặc WebP; ảnh được tự động thu nhỏ trước khi đăng. Ảnh đầu tiên làm ảnh bìa.", "Up to 8 JPG, PNG, or WebP photos. Photos are resized before posting. The first one is the cover.")}</p>
      {processing && <p role="status">{t("Đang chuẩn bị ảnh…", "Preparing photos…")}</p>}
      {!!form.photos.length && <div className="community-photo-preview">{form.photos.map((photo, index) => <figure key={index}><img src={communityImageUrl(photo)} alt={t(`Ảnh chuyến đi ${index + 1}`, `Trip photo ${index + 1}`)} /><button type="button" aria-label={t(`Bỏ ảnh ${index + 1}`, `Remove photo ${index + 1}`)} onClick={() => setForm(current => ({ ...current, photos: current.photos.filter((_, photoIndex) => photoIndex !== index) }))}><Trash2 size={15} />{t(" Bỏ ảnh", " Remove photo")}</button></figure>)}</div>}
      {previewPlan && <div className="community-plan-preview"><CommunityPlan plan={previewPlan} /></div>}
      {error && <p role="alert" className="community-error">{error}</p>}
      <button className="btn btn-primary" disabled={saving || processing || !previewPlan}>{saving ? <Loader2 size={18} className="animate-spin" /> : <PenLine size={18} />}{saving ? t('Đang lưu…', "Saving…") : post ? t('Lưu thay đổi', "Save changes") : t('Chia sẻ kế hoạch', "Share itinerary")}</button>
      </fieldset>
    </form>
  </PlanDialog>;
}

function PostDetail({ id, user, initialSection, onClose, onChange }) {
  const { t, locale } = usePreferences();
  const location = useLocation();
  const [post, setPost] = useState(null);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    let active = true;
    communityService.get(id).then(data => { if (active) setPost(data); }).catch(error => { if (active) setError(errorText(error)); });
    return () => { active = false; };
  }, [id]);
  const ready = Boolean(post);
  useEffect(() => {
    if (ready && initialSection === 'comments') document.getElementById('community-comments-heading')?.focus();
  }, [ready, initialSection]);
  const rate = async rating => {
    if (busy) return;
    setBusy(true);
    setError('');
    try {
      const next = await (rating ? communityService.rate(id, rating) : communityService.removeRating(id));
      const { averageRating, ratingCount, myRating, ratings } = next;
      setPost(current => ({ ...current, averageRating, ratingCount, myRating, ratings }));
      onChange({ id, averageRating, ratingCount, myRating });
    } catch (error) { setError(errorText(error)); }
    finally { setBusy(false); }
  };
  const status = post?.kind === 'status';
  return <PlanDialog title={status ? t('Bài viết của cộng đồng', 'Community post') : post?.title || t('Bài viết của cộng đồng', "Community post")} onClose={onClose} className="community-post-dialog">
    <div className="community-detail">
      {!post && error && <p role="alert" className="community-error">{error}</p>}
      {!post && !error && <p role="status">{t("Đang tải câu chuyện…", "Loading story…")}</p>}
      {post && <>
        <p className="community-byline"><Link to={`/profile/${post.author.id}`}>{post.author.name}</Link> · {displayDate(post.traveledOn || post.createdAt, locale)}{post.destination && ` · ${post.destination}`}</p>
        <nav className="community-detail-nav" aria-label={t("Nội dung bài viết", "Post content")}>
          {!status && <button type="button" className="community-text-button" onClick={() => document.getElementById('community-ratings-heading')?.focus()}>{t("Đánh giá", "Ratings")}</button>}
          <button type="button" className="community-text-button" onClick={() => document.getElementById('community-comments-heading')?.focus()}>{t("Bình luận", "Comments")}</button>
          <PostLike post={post} user={user} onChange={next => { setPost(current => ({ ...current, ...next })); onChange(next); }} />
          <SharePostLink post={post} />
        </nav>
        {post.content && <p className="community-story-text"><CommunityPostText content={post.content} /></p>}
        {post.plan ? <CommunityPlan plan={post.plan} heading={status ? t('Kế hoạch đính kèm', 'Attached itinerary') : undefined} /> : !!post.itinerary.length && <section className="community-attached"><h3>{t("Những điểm đã ghé", "Places visited")}</h3><ol>{post.itinerary.map((stop, index) => <li key={index}>{stop.name}{stop.startTime && <time> · {new Date(stop.startTime).toLocaleString('vi-VN')}</time>}</li>)}</ol></section>}
        {post.plan && <div className="community-copy-detail"><CopyPlanButton post={post} user={user} /><p>{post.copyCount ?? 0}{t(" người đã sao chép", " travelers copied this")}</p></div>}
        {post.photos?.length ? <section className="community-trip-photos"><h3>{t("Ảnh đính kèm (", "Attached photos (")}{post.photos.length})</h3><div className="community-photo-gallery">{post.photos.map((photo, index) => <a key={photo} href={communityImageUrl(photo)} target="_blank" rel="noreferrer" aria-label={t(`Mở ảnh ${index + 1}`, `Open photo ${index + 1}`)}><img src={communityImageUrl(photo)} alt={t(`Ảnh ${index + 1} của ${post.author.name}`, `Photo ${index + 1} by ${post.author.name}`)} loading="lazy" onError={handleImageError} /></a>)}</div></section> : !status && <><img className="community-detail-cover" src={communityImageUrl(post.coverImage) || destinationImage(post.destination)} alt={post.coverImage ? t(`Ảnh chuyến đi ${post.destination}`, `Trip photo ${post.destination}`) : t(`Ảnh minh họa ${post.destination}`, `Photo of ${post.destination}`)} onError={handleImageError} referrerPolicy="no-referrer" />{!post.coverImage && <p className="community-photo-note">{t("Ảnh minh họa điểm đến", "Destination photo")}</p>}</>}
        {!status && <section className="community-ratings" aria-labelledby="community-ratings-heading">
          <h3 id="community-ratings-heading" tabIndex={-1}>{t("Đánh giá chuyến đi", "Rate the trip")}</h3><p>{ratingText(post, t)}</p>
          {error && <p role="alert" className="community-error">{error}</p>}
          {user && String(user.id) !== post.author.id && <>
            <div className="community-stars" role="group" aria-label={t("Chấm điểm chuyến đi", "Rate the trip")}>{[1, 2, 3, 4, 5].map(value => <button key={value} type="button" disabled={busy} aria-label={`${value} sao`} aria-pressed={post.myRating === value} onClick={() => rate(value)}><Star size={28} fill={value <= (post.myRating || 0) ? 'currentColor' : 'none'} /></button>)}</div>
            {post.myRating && <button className="community-text-button" disabled={busy} onClick={() => rate(null)}>{t("Gỡ đánh giá của tôi", "Remove my rating")}</button>}
          </>}
          {!user && <p><Link to="/login" state={{ from: location.pathname + location.search }}>{t("Đăng nhập", "Sign in")}</Link>{t(" để đánh giá chuyến đi.", " to rate this trip.")}</p>}
          {post.ratings?.length > 0 && <ul className="community-rating-list">{post.ratings.map(entry => <li key={entry.author.id}><strong>{entry.author.name}</strong><span><Star size={15} aria-hidden="true" /> {entry.rating}/5 sao</span></li>)}</ul>}
        </section>}
        <CommunityComments post={post} user={user} onUpdate={(update, count) => {
          setPost(update);
          if (count != null) onChange({ id, commentCount: count });
        }} />
      </>}
    </div>
  </PlanDialog>;
}

function FeedPost({ post, user, busy, onOpen, onChange, onEdit, onDelete }) {
  const { t, locale } = usePreferences();
  const status = post.kind === 'status';
  const photo = post.photos?.[0] || post.coverImage;
  const author = post.author;
  return <article className="community-post">
    <div className="community-post-body">
      <header className="community-post-header">
        <span className="community-avatar" aria-hidden="true">{author.avatarUrl ? <img src={author.avatarUrl} alt="" referrerPolicy="no-referrer" /> : author.name.trim().slice(0, 1).toLocaleUpperCase(locale)}</span>
        <div className="community-byline"><Link to={`/profile/${author.id}`}>{author.name}</Link><time dateTime={post.traveledOn || post.createdAt}>{displayDate(post.traveledOn || post.createdAt, locale)}</time></div>
        {user && String(user.id) === author.id && <div className="community-owner-actions">
          <button type="button" className="community-social-action" aria-label={t('Sửa bài viết', 'Edit post')} onClick={onEdit}><Pencil size={17} /></button>
          <button type="button" className="community-social-action" aria-label={t('Xóa bài viết', 'Delete post')} disabled={busy} onClick={onDelete}><Trash2 size={17} /></button>
        </div>}
      </header>
      {!status && <div className="community-trip-summary">
        <div className="community-post-cover"><img src={communityImageUrl(photo) || destinationImage(post.destination)} alt={photo ? post.title : t(`Ảnh minh họa ${post.destination}`, `Photo of ${post.destination}`)} loading="lazy" width="96" height="72" onError={handleImageError} referrerPolicy="no-referrer" /></div>
        <div>
          <h3><button type="button" onClick={() => onOpen()}>{post.title}</button></h3>
          <p className="community-post-destination"><MapPin size={15} />{post.destination}{post.plan?.totalDays > 0 && t(` · ${post.plan.totalDays} ngày`, ` · ${post.plan.totalDays} days`)}</p>
          <div className="community-post-stats"><span><Star size={16} />{ratingText(post, t)}</span>{post.copyCount > 0 && <span><Copy size={16} />{post.copyCount}{t(' lượt sao chép', ' copies')}</span>}</div>
        </div>
      </div>}
      {status && post.content && <p className="community-status-text"><CommunityPostText content={post.content} /></p>}
      {status && photo && <button type="button" className={`community-status-photo${post.plan ? ' community-plan-photo' : ''}`} onClick={() => onOpen()} aria-label={t('Xem ảnh đính kèm', 'View attached photos')}><img src={communityImageUrl(photo)} alt="" loading="lazy" /></button>}
      {status && post.plan && <button type="button" className="community-plan-link" onClick={() => onOpen()}>
        <MapPinned size={22} aria-hidden="true" /><span><strong>{post.plan.name}</strong><small>{[post.plan.destination, post.plan.totalDays && t(`${post.plan.totalDays} ngày`, `${post.plan.totalDays} days`)].filter(Boolean).join(' · ')}</small></span><ArrowUpRight size={18} aria-hidden="true" />
      </button>}
      <div className="community-social-actions">
        <PostLike post={post} user={user} onChange={onChange} />
        <button type="button" className="community-social-action" onClick={() => onOpen('comments')}><MessageCircle size={17} aria-hidden="true" />{t('Bình luận', 'Comments')}{post.commentCount > 0 && ` (${post.commentCount})`}</button>
        <SharePostLink post={post} />
      </div>
    </div>
  </article>;
}

const feedKinds = [['discussion', 'Thảo luận', 'Discussions'], ['plans', 'Chia sẻ chuyến đi', 'Shared trips']];

function CommunityFeed({ user }) {
  const { t } = usePreferences();
  const [params, setParams] = useSearchParams();
  const location = useLocation();
  const [posts, setPosts] = useState([]);
  const [cursor, setCursor] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const sharedTrip = params.get('share');
  const sharedPlan = params.get('sharePlan');
  const plans = Boolean(sharedPlan || sharedTrip || ['plans', 'trip'].includes(params.get('kind')));
  const kind = plans ? 'plans' : 'discussion';
  const [composer, setComposer] = useDraft(`community:composer:${sharedTrip || ''}:${sharedPlan || ''}`, 'open', user && (sharedTrip || sharedPlan) ? { kind: sharedPlan ? 'status' : 'trip' } : null);
  const [busy, setBusy] = useState(false);
  const [reload, setReload] = useState(0);
  const [filterDraft, setFilterDraft] = useDraft('community:filters', 'draft', emptyFilters);
  const [filters, setFilters] = useDraft('community:filters', 'applied', emptyFilters);
  const listVersion = useRef(0);
  const filtering = plans && Object.values(filters).some(Boolean);
  const listFilters = plans ? filters : emptyFilters;
  useEffect(() => {
    let active = true;
    listVersion.current += 1;
    setLoading(true); setError(''); setPosts([]); setCursor(null); setBusy(false);
    communityService.list(undefined, { ...listFilters, kind }).then(data => { if (active) { setPosts(data.posts); setCursor(data.nextCursor); setError(''); } }).catch(error => { if (active) setError(errorText(error)); }).finally(() => { if (active) setLoading(false); });
    return () => { active = false; };
  }, [reload, kind, listFilters]);
  const changed = post => {
    if (plans && filters.minRating && 'averageRating' in post) setReload(value => value + 1);
    else setPosts(current => current.map(item => item.id === post.id ? { ...item, ...post } : item));
  };
  const remove = async post => {
    if (busy || !window.confirm(t('Xóa bài viết và các bình luận, đánh giá của bài viết này?', "Delete this post along with its comments and ratings?"))) return;
    setBusy(true);
    try {
      await communityService.delete(post.id);
      setPosts(current => current.filter(item => item.id !== post.id));
      toast.success(t('Đã xóa bài viết.', 'Post deleted.'));
    } catch (error) { toast.error(errorText(error)); } finally { setBusy(false); }
  };
  const loadMore = async () => {
    if (busy || loading) return;
    const version = listVersion.current;
    setBusy(true);
    try { const data = await communityService.list(cursor, { ...listFilters, kind }); if (version !== listVersion.current) return; setPosts(current => [...current, ...data.posts.filter(post => !current.some(item => item.id === post.id))]); setCursor(data.nextCursor); }
    catch (error) { if (version === listVersion.current) setError(errorText(error)); } finally { if (version === listVersion.current) setBusy(false); }
  };
  const feedParams = plans ? { kind: 'plans' } : {};
  const Composer = composer?.kind === 'status' ? StatusComposer : PostComposer;
  return <Layout><div className="community-page">
    <header className="community-hero"><div><h1>{t('Diễn đàn du lịch', 'Travel forum')}</h1><p>{t('Hỏi đáp về điểm đến, kể chuyện chuyến đi và chia sẻ lịch trình với cộng đồng.', 'Ask about destinations, share travel stories and exchange itineraries.')}</p></div><img src="/images/destinations/hoi-an.jpg" alt={t('Phố cổ Hội An', 'Hội An Ancient Town')} width="960" height="640" onError={handleImageError} /></header>
    <nav className="community-feed-tabs" aria-label={t('Loại bài viết', 'Post type')}>{feedKinds.map(([value, vi, en]) => <button key={value} type="button" aria-pressed={kind === value} onClick={() => setParams(value === 'discussion' ? {} : { kind: value })}>{t(vi, en)}</button>)}</nav>
    <div className="community-composer-bar">
      {user ? plans ? <>
        <button type="button" className="btn btn-outline" onClick={() => setComposer({ kind: 'status', attachPlan: true })}><MapPinned size={17} />{t('Chia sẻ kế hoạch', 'Share an itinerary')}</button>
        <button type="button" className="community-text-button" onClick={() => setComposer({ kind: 'trip' })}>{t('Kể về chuyến đi đã trải nghiệm', 'Share a trip you took')}</button>
      </> : <button type="button" className="community-compose-prompt" onClick={() => setComposer({ kind: 'status' })}><PenLine size={19} />{t('Bạn muốn chia sẻ điều gì?', 'What would you like to share?')}</button>
        : <Link className="btn btn-primary" to="/login" state={{ from: location.pathname + location.search }}>{t('Đăng nhập để đăng bài', 'Sign in to post')}</Link>}
    </div>
    {plans && <details className="community-filters-panel"><summary><Search size={17} />{filtering ? t('Bộ lọc đang áp dụng', 'Filters applied') : t('Lọc chuyến đi', 'Filter trips')}</summary><form className="community-filters" aria-label={t("Lọc chuyến đi cộng đồng", "Filter community trips")} onSubmit={event => { event.preventDefault(); setFilters({ ...filterDraft, destination: filterDraft.destination.trim() }); }}>
      <label>{t("Điểm đến", "Destination")}<input type="search" maxLength={200} placeholder={t("Ví dụ: Hội An", "For example, Hội An")} value={filterDraft.destination} onChange={event => setFilterDraft(current => ({ ...current, destination: event.target.value }))} /></label>
      {tripFilters.map(([key, vi, en, options]) => <label key={key}>{t(vi, en)}<select value={filterDraft[key]} onChange={event => setFilterDraft(current => ({ ...current, [key]: event.target.value }))}><option value="">{t("Tất cả", "All")}</option>{options.map(([value, viName, enName]) => <option key={value} value={value}>{t(viName, enName)}</option>)}</select></label>)}
      <label>{t("Số ngày", "Days")}<input type="number" min="1" max="365" step="1" placeholder={t("Bất kỳ", "Any")} value={filterDraft.days} onChange={event => setFilterDraft(current => ({ ...current, days: event.target.value }))} /></label>
      <label>{t("Ngân sách tối đa (VNĐ)", "Maximum trip budget (VND)")}<input type="number" min="0" max="999999999999" step="1" placeholder={t("Cả chuyến", "Entire trip")} value={filterDraft.maxBudget} onChange={event => setFilterDraft(current => ({ ...current, maxBudget: event.target.value }))} /></label>
      <label>{t("Đánh giá", "Rating")}<select value={filterDraft.minRating} onChange={event => setFilterDraft(current => ({ ...current, minRating: event.target.value }))}><option value="">{t("Tất cả số sao", "Any rating")}</option>{[5, 4, 3, 2, 1].map(value => <option key={value} value={value}>{value === 5 ? t('5 sao', '5 stars') : t(`Từ ${value} sao`, `${value} stars or higher`)}</option>)}</select></label>
      <div className="community-filter-actions"><button type="submit" className="btn btn-primary"><Search size={17} />{t(" Lọc chuyến đi", " Filter trips")}</button><button type="button" className="community-text-button" onClick={() => { setFilterDraft(emptyFilters); setFilters(emptyFilters); }}>{t("Xóa bộ lọc", "Clear filters")}</button></div>
      <p>{t("Ngân sách tính cho cả chuyến; số sao là điểm trung bình của các đánh giá. Bài thiếu thông tin tương ứng sẽ không xuất hiện khi lọc.", "The budget covers the entire trip. Ratings are averages. Posts missing the details you filter by are hidden.")}</p>
    </form></details>}
    {error && <div className="community-error" role="alert">{error} <button className="community-text-button" onClick={() => setReload(value => value + 1)}>{t("Thử lại", "Retry")}</button></div>}
    {loading && <p role="status">{t("Đang tải các câu chuyện…", "Loading stories…")}</p>}
    {!loading && !error && !posts.length && <div className="community-empty"><h3>{plans ? t('Chưa có chuyến đi phù hợp', 'No matching trips') : t('Chưa có bài thảo luận', 'No discussions yet')}</h3><p>{filtering ? t('Hãy thử thay đổi hoặc xóa bộ lọc.', 'Try changing or clearing your filters.') : plans ? t('Chia sẻ một lịch trình để mọi người cùng tham khảo.', 'Share an itinerary with the community.') : t('Bạn có thể mở đầu bằng một câu hỏi về điểm đến.', 'Start with a question about a destination.')}</p></div>}
    <div className="community-feed">{posts.map(post => <FeedPost key={post.id} post={post} user={user} busy={busy} onOpen={section => setParams({ ...feedParams, post: post.id, ...(section ? { section } : {}) })} onChange={changed} onEdit={() => setComposer(post)} onDelete={() => remove(post)} />)}</div>
    {cursor && <button className="btn btn-outline community-load-more" disabled={busy} onClick={loadMore}>{busy ? t('Đang tải…', 'Loading…') : t('Xem thêm bài viết', 'See more posts')}</button>}
    {composer && user && <Composer user={user} post={composer.id ? composer : null} initialTripId={sharedPlan || sharedTrip || ''} attachPlan={composer.attachPlan} onClose={() => { setComposer(null); if (sharedPlan || sharedTrip) setParams(feedParams); }} onSaved={post => {
      toast.success(composer.id ? t('Đã cập nhật bài viết.', 'Post updated.') : t('Đã đăng bài viết.', 'Post published.'));
      setComposer(null);
      setReload(value => value + 1);
      setParams({ ...(post.kind === 'trip' || post.plan ? { kind: 'plans' } : {}), post: post.id });
    }} />}
    {params.get('post') && !composer && <PostDetail key={params.get('post')} id={params.get('post')} user={user} initialSection={params.get('section')} onClose={() => setParams(feedParams)} onChange={changed} />}
  </div></Layout>;
}

export default function Community() {
  const { user } = useAuth();
  return <CommunityFeed key={user?.id || 'guest'} user={user} />;
}
