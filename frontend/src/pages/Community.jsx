import { usePreferences } from '../context/PreferencesContext';
import { useEffect, useRef, useState } from 'react';
import { useClearDraft, useDraft } from '../hooks/useDraft';
import { Link, useLocation, useNavigate, useSearchParams } from 'react-router-dom';
import { ArrowUpRight, Copy, MapPin, MessageCircle, PenLine, Star, Trash2, Pencil, Loader2, Search } from 'lucide-react';
import Layout from '../Components/Layout/Layout';
import PlanDialog from '../Components/Layout/PlanDialog';
import { useAuth } from '../context/AuthContext';
import { useTrips } from '../context/TripContext';
import { communityService, communityImageUrl } from '../services/communityService';
import { itineraryService } from '../services/itineraryService';
import CommunityPlan from '../Components/CommunityPlan';
import CommunityComments from '../Components/CommunityComments';
import { prepareTripPhotos } from '../utils/tripPhotos';
import { destinationImage, handleImageError } from '../utils/destinationImages';
import { TRIP_PREFERENCES, TRIP_TRANSPORT } from '../utils/tripPreferences';
import './Community.css';

const today = () => new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Ho_Chi_Minh' }).format(new Date());
const errorText = error => error.response?.data?.message || 'Chưa kết nối được máy chủ. Vui lòng thử lại.';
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
  const [error, setError] = useState('');
  if (!post.plan) return null;
  if (!user) return <Link className="community-copy" to="/login" state={{ from: `/community?post=${post.id}` }}><Copy size={16} />{t(" Đăng nhập để sao chép", " Sign in to copy")}</Link>;
  const copy = async () => {
    if (copying) return;
    setCopying(true); setError('');
    try {
      const trip = await communityService.copy(post.id);
      addTrip(trip);
      navigate(`/trip/${trip.id}`);
    } catch (error) { setError(errorText(error)); setCopying(false); }
  };
  return <div className="community-copy-action"><button type="button" className="community-copy" disabled={copying} onClick={copy}>{copying ? <Loader2 size={16} className="animate-spin" /> : <Copy size={16} />}{copying ? t('Đang sao chép…', "Copying…") : t('Sao chép lịch trình', "Copy itinerary")}</button>{error && <p role="alert" className="community-error">{error}</p>}</div>;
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
  const previewPlan = selectedTrip ? { ...selectedTrip, budget: selectedTrip.budget > 0 ? selectedTrip.budget : null, items: (selectedTrip.items || []).map(stop => ({ name: stop.customName || stop.name || stop.location?.name || t('Điểm dừng', "Stop"), day: stop.day, startTime: stop.startTime, endTime: stop.endTime, durationMinutes: stop.durationMinutes, travelMinutes: stop.travelMinutes, address: stop.location?.address, latitude: stop.location?.latitude, longitude: stop.location?.longitude })) } : post?.plan;
  const change = event => setForm(current => ({ ...current, [event.target.name]: event.target.value }));
  const addPhotos = async event => {
    const files = [...event.target.files]; event.target.value = '';
    if (!files.length) return;
    setError(''); setProcessing(true);
    try {
      if (files.length + form.photos.length > 8) throw new Error(t('Mỗi bài viết được thêm tối đa 8 ảnh.', "You can attach up to 8 photos to each post."));
      const photos = [...form.photos, ...await prepareTripPhotos(files)];
      if (photos.reduce((size, photo) => size + (photo.startsWith('data:') ? photo.length * 0.75 : 0), 0) > 8 * 1024 * 1024) throw new Error(t('Tổng ảnh mới vượt quá 8 MB. Hãy bớt ảnh trước khi đăng.', "New photos exceed 8 MB. Remove a few before posting."));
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

function PostDetail({ id, user, onClose, onChange }) {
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
  return <PlanDialog title={post?.title || t('Kế hoạch được chia sẻ', "Shared itinerary")} onClose={onClose} className="community-post-dialog">
    <div className="community-detail">
      {!post && error && <p role="alert" className="community-error">{error}</p>}
      {!post && !error && <p role="status">{t("Đang tải câu chuyện…", "Loading story…")}</p>}
      {post && <>
        <p className="community-byline"><Link to={`/profile/${post.author.id}`}>{post.author.name}</Link> · {displayDate(post.traveledOn, locale)} · {post.destination}</p>
        <nav className="community-detail-nav" aria-label={t("Nội dung bài viết", "Post content")}>
          <button type="button" className="community-text-button" onClick={() => document.getElementById('community-ratings-heading')?.focus()}>{t("Đánh giá", "Ratings")}</button>
          <button type="button" className="community-text-button" onClick={() => document.getElementById('community-comments-heading')?.focus()}>{t("Bình luận", "Comments")}</button>
        </nav>
        {post.content && <p className="community-story-text">{post.content}</p>}
        {post.plan ? <CommunityPlan plan={post.plan} /> : !!post.itinerary.length && <section className="community-attached"><h3>{t("Những điểm đã ghé", "Places visited")}</h3><ol>{post.itinerary.map((stop, index) => <li key={index}>{stop.name}{stop.startTime && <time> · {new Date(stop.startTime).toLocaleString('vi-VN')}</time>}</li>)}</ol></section>}
        {post.plan && <div className="community-copy-detail"><CopyPlanButton post={post} user={user} /><p>{post.copyCount ?? 0}{t(" người đã sao chép", " travelers copied this")}</p></div>}
        {post.photos?.length ? <section className="community-trip-photos"><h3>{t("Ảnh từ chuyến đi (", "Trip photos (")}{post.photos.length})</h3><div className="community-photo-gallery">{post.photos.map((photo, index) => <a key={photo} href={communityImageUrl(photo)} target="_blank" rel="noreferrer" aria-label={t(`Mở ảnh chuyến đi ${index + 1}`, `Open trip photo ${index + 1}`)}><img src={communityImageUrl(photo)} alt={t(`Ảnh ${index + 1} trong chuyến đi ${post.destination} của ${post.author.name}`, `Photo ${index + 1} from the trip to ${post.destination} by ${post.author.name}`)} loading="lazy" onError={handleImageError} /></a>)}</div><p>{t("Mở ảnh để xem kích thước lớn.", "Open a photo to see it full size.")}</p></section> : <><img className="community-detail-cover" src={communityImageUrl(post.coverImage) || destinationImage(post.destination)} alt={post.coverImage ? t(`Ảnh chuyến đi ${post.destination}`, `Trip photo ${post.destination}`) : t(`Ảnh minh họa ${post.destination}`, `Photo of ${post.destination}`)} onError={handleImageError} referrerPolicy="no-referrer" />{!post.coverImage && <p className="community-photo-note">{t("Ảnh minh họa điểm đến", "Destination photo")}</p>}</>}
        <section className="community-ratings" aria-labelledby="community-ratings-heading">
          <h3 id="community-ratings-heading" tabIndex={-1}>{t("Đánh giá chuyến đi", "Rate the trip")}</h3><p>{ratingText(post, t)}</p>
          {error && <p role="alert" className="community-error">{error}</p>}
          {user && String(user.id) !== post.author.id && <>
            <div className="community-stars" role="group" aria-label={t("Chấm điểm chuyến đi", "Rate the trip")}>{[1, 2, 3, 4, 5].map(value => <button key={value} type="button" disabled={busy} aria-label={`${value} sao`} aria-pressed={post.myRating === value} onClick={() => rate(value)}><Star size={28} fill={value <= (post.myRating || 0) ? 'currentColor' : 'none'} /></button>)}</div>
            {post.myRating && <button className="community-text-button" disabled={busy} onClick={() => rate(null)}>{t("Gỡ đánh giá của tôi", "Remove my rating")}</button>}
          </>}
          {!user && <p><Link to="/login" state={{ from: location.pathname + location.search }}>{t("Đăng nhập", "Sign in")}</Link>{t(" để đánh giá chuyến đi.", " to rate this trip.")}</p>}
          {post.ratings?.length > 0 && <ul className="community-rating-list">{post.ratings.map(entry => <li key={entry.author.id}><strong>{entry.author.name}</strong><span><Star size={15} aria-hidden="true" /> {entry.rating}/5 sao</span></li>)}</ul>}
        </section>
        <CommunityComments post={post} user={user} onUpdate={(update, count) => {
          setPost(update);
          if (count != null) onChange({ id, commentCount: count });
        }} />
      </>}
    </div>
  </PlanDialog>;
}

function CommunityFeed({ user }) {
  const { t, locale } = usePreferences();
  const [params, setParams] = useSearchParams();
  const location = useLocation();
  const [posts, setPosts] = useState([]);
  const [cursor, setCursor] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [composer, setComposer] = useDraft(`community:composer:${params.get('share') || ''}`, 'open', user && params.get('share') ? {} : null);
  const [busy, setBusy] = useState(false);
  const [reload, setReload] = useState(0);
  const [filterDraft, setFilterDraft] = useDraft('community:filters', 'draft', emptyFilters);
  const [filters, setFilters] = useDraft('community:filters', 'applied', emptyFilters);
  const listVersion = useRef(0);
  const filtering = Object.values(filters).some(Boolean);
  useEffect(() => {
    let active = true;
    listVersion.current += 1;
    setLoading(true); setError(''); setPosts([]); setCursor(null); setBusy(false);
    communityService.list(undefined, filters).then(data => { if (active) { setPosts(data.posts); setCursor(data.nextCursor); setError(''); } }).catch(error => { if (active) setError(errorText(error)); }).finally(() => { if (active) setLoading(false); });
    return () => { active = false; };
  }, [reload, filters]);
  const changed = post => {
    if (filters.minRating && 'averageRating' in post) setReload(value => value + 1);
    else setPosts(current => current.map(item => item.id === post.id ? { ...item, ...post } : item));
  };
  const remove = async post => {
    if (busy || !window.confirm(t('Xóa bài viết và các bình luận, đánh giá của bài viết này?', "Delete this post along with its comments and ratings?"))) return;
    setBusy(true);
    try { await communityService.delete(post.id); setPosts(current => current.filter(item => item.id !== post.id)); }
    catch (error) { setError(errorText(error)); } finally { setBusy(false); }
  };
  const loadMore = async () => {
    if (busy || loading) return;
    const version = listVersion.current;
    setBusy(true);
    try { const data = await communityService.list(cursor, filters); if (version !== listVersion.current) return; setPosts(current => [...current, ...data.posts.filter(post => !current.some(item => item.id === post.id))]); setCursor(data.nextCursor); }
    catch (error) { if (version === listVersion.current) setError(errorText(error)); } finally { if (version === listVersion.current) setBusy(false); }
  };
  return <Layout><div className="community-page">
    <header className="community-hero"><div><h1>{t("Đi rồi,", "You went.")}<br />{t("kể nhau nghe.", "Tell us about it.")}</h1><p>{t("Khám phá kế hoạch đã được cộng đồng trải nghiệm: lịch trình từng ngày, điểm dừng và những bức ảnh từ chuyến đi.", "Explore real trips shared by the community, including daily itineraries, stops, and photos.")}</p>{user ? <button className="btn btn-primary" onClick={() => setComposer({})}><PenLine size={18} />{t(" Chia sẻ kế hoạch", " Share an itinerary")}</button> : <Link className="btn btn-primary" to="/login" state={{ from: '/community' }}>{t("Đăng nhập để chia sẻ", "Sign in to share")}</Link>}</div><img src="/images/destinations/hoi-an.jpg" alt={t("Phố cổ Hội An, nguồn cảm hứng cho hành trình mới", "Hội An Ancient Town, inspiration for a new trip")} width="960" height="640" onError={handleImageError} /></header>
    <div className="community-heading"><h2>{t("Bản tin chuyến đi", "Trip feed")}</h2><span>{t("Trải nghiệm từ cộng đồng PlanTravel", "Trips from the PlanTravel community")}</span></div>
    <form className="community-filters" aria-label={t("Lọc chuyến đi cộng đồng", "Filter community trips")} onSubmit={event => { event.preventDefault(); setFilters({ ...filterDraft, destination: filterDraft.destination.trim() }); }}>
      <label>{t("Điểm đến", "Destination")}<input type="search" maxLength={200} placeholder={t("Ví dụ: Hội An", "For example, Hội An")} value={filterDraft.destination} onChange={event => setFilterDraft(current => ({ ...current, destination: event.target.value }))} /></label>
      {tripFilters.map(([key, vi, en, options]) => <label key={key}>{t(vi, en)}<select value={filterDraft[key]} onChange={event => setFilterDraft(current => ({ ...current, [key]: event.target.value }))}><option value="">{t("Tất cả", "All")}</option>{options.map(([value, viName, enName]) => <option key={value} value={value}>{t(viName, enName)}</option>)}</select></label>)}
      <label>{t("Số ngày", "Days")}<input type="number" min="1" max="365" step="1" placeholder={t("Bất kỳ", "Any")} value={filterDraft.days} onChange={event => setFilterDraft(current => ({ ...current, days: event.target.value }))} /></label>
      <label>{t("Ngân sách tối đa (VNĐ)", "Maximum trip budget (VND)")}<input type="number" min="0" max="999999999999" step="1" placeholder={t("Cả chuyến", "Entire trip")} value={filterDraft.maxBudget} onChange={event => setFilterDraft(current => ({ ...current, maxBudget: event.target.value }))} /></label>
      <label>{t("Đánh giá", "Rating")}<select value={filterDraft.minRating} onChange={event => setFilterDraft(current => ({ ...current, minRating: event.target.value }))}><option value="">{t("Tất cả số sao", "Any rating")}</option>{[5, 4, 3, 2, 1].map(value => <option key={value} value={value}>{value === 5 ? t('5 sao', '5 stars') : t(`Từ ${value} sao`, `${value} stars or higher`)}</option>)}</select></label>
      <div className="community-filter-actions"><button type="submit" className="btn btn-primary"><Search size={17} />{t(" Lọc chuyến đi", " Filter trips")}</button><button type="button" className="community-text-button" onClick={() => { setFilterDraft(emptyFilters); setFilters(emptyFilters); }}>{t("Xóa bộ lọc", "Clear filters")}</button></div>
      <p>{t("Ngân sách tính cho cả chuyến; số sao là điểm trung bình của các đánh giá. Bài thiếu thông tin tương ứng sẽ không xuất hiện khi lọc.", "The budget covers the entire trip. Ratings are averages. Posts missing the details you filter by are hidden.")}</p>
    </form>
    {error && <div className="community-error" role="alert">{error} <button className="community-text-button" onClick={() => setReload(value => value + 1)}>{t("Thử lại", "Retry")}</button></div>}
    {loading && <p role="status">{t("Đang tải các câu chuyện…", "Loading stories…")}</p>}
    {!loading && !error && !posts.length && <div className="community-empty"><h3>{filtering ? t('Chưa có chuyến đi phù hợp.', "No matching trips.") : t('Mỗi chuyến đi đều có chuyện để kể.', "Every trip has a story.")}</h3><p>{filtering ? t('Hãy thử nới điều kiện hoặc xóa bộ lọc để xem thêm chuyến đi.', "Try broadening or clearing your filters.") : t('Chưa có bài viết nào. Hãy chia sẻ trải nghiệm đầu tiên của bạn với cộng đồng.', "There are no posts yet. Share your first trip with the community.")}</p></div>}
    {!loading && !error && posts.length > 0 && <p role="status" className="community-result-count">{t("Đã tìm thấy ", "Found ")}{posts.length}{cursor ? '+' : ''}{t(" chuyến đi", " trips")}{filtering ? t(' phù hợp', "matching your filters") : ''}.</p>}
    <div className="community-feed">{posts.map(post => <article className="community-post" key={post.id}>
      <div className="community-post-cover"><img src={communityImageUrl(post.photos?.[0] || post.coverImage) || destinationImage(post.destination)} alt={post.coverImage || post.photos?.length ? post.title : t(`Ảnh minh họa ${post.destination}`, `Photo of ${post.destination}`)} loading="lazy" width="960" height="640" onError={handleImageError} referrerPolicy="no-referrer" />{!post.coverImage && !post.photos?.length && <span>{t("Ảnh minh họa điểm đến", "Destination photo")}</span>}</div>
      <div className="community-post-body"><p className="community-byline"><Link to={`/profile/${post.author.id}`}>{post.author.name}</Link> · {displayDate(post.traveledOn, locale)}</p><h3>{post.title}</h3><p className="community-post-destination"><MapPin size={15} />{post.destination}{post.plan?.totalDays > 0 && t(` · ${post.plan.totalDays} ngày`, ` · ${post.plan.totalDays} days`)}</p>
        <div className="community-post-stats"><span><Star size={16} />{ratingText(post, t)}</span><span><MessageCircle size={16} />{post.commentCount}{t(" bình luận", " comments")}</span>{post.plan && <span><Copy size={16} />{post.copyCount ?? 0}{t(" người đã sao chép", " travelers copied this")}</span>}</div>
        <div className="community-post-actions"><button className="community-read" onClick={() => setParams({ post: post.id })}>{t("Xem chi tiết ", "View details ")}<ArrowUpRight size={18} /></button>{user && String(user.id) === post.author.id && <div><button aria-label={t(`Sửa bài ${post.title}`, `Edit post ${post.title}`)} onClick={() => setComposer(post)}><Pencil size={18} /></button><button disabled={busy} aria-label={t(`Xóa bài ${post.title}`, `Delete post ${post.title}`)} onClick={() => remove(post)}><Trash2 size={18} /></button></div>}</div>
      </div>
    </article>)}</div>
    {cursor && <button className="btn btn-outline community-load-more" disabled={busy} onClick={loadMore}>{busy ? t('Đang tải…', "Loading…") : t('Xem thêm chuyến đi', "See more trips")}</button>}
    {composer && user && <PostComposer user={user} post={composer.id ? composer : null} initialTripId={params.get('share') || ''} onClose={() => { setComposer(null); if (params.has('share')) setParams({}); }} onSaved={post => { if (filtering) setReload(value => value + 1); else setPosts(current => [post, ...current.filter(item => item.id !== post.id)]); setComposer(null); setParams({ post: post.id }); }} />}
    {params.get('post') && !composer && <PostDetail key={params.get('post')} id={params.get('post')} user={user} onClose={() => setParams({})} onChange={changed} />}
    {!user && <p className="community-guest-note">{t("Bạn đang xem bản tin công khai. ", "You’re viewing the public trip feed. ")}<Link to="/login" state={{ from: location.pathname + location.search }}>{t("Đăng nhập để cùng trò chuyện.", "Sign in to join the conversation.")}</Link></p>}
  </div></Layout>;
}

export default function Community() {
  const { user } = useAuth();
  return <CommunityFeed key={user?.id || 'guest'} user={user} />;
}
