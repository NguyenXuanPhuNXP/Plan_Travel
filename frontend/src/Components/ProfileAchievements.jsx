import { useEffect, useId, useRef, useState } from 'react';
import {
  ArrowUpRight, Award, Bookmark, CalendarCheck, Check, Compass, Flag, Globe2,
  Images, Landmark, Layers, LayersPlus, LockKeyhole, Luggage, MapPin,
  MessagesSquare, Mountain, PencilLine, Footprints, Sparkles, ThumbsUp, Trophy, Waves,
} from 'lucide-react';
import { usePreferences } from '../context/PreferencesContext';
import PlanDialog from './Layout/PlanDialog';
import ProfileRank from './ProfileRank';
import apiClient from '../services/apiClient';
import './ProfileAchievements.css';

const groups = [
  {
    id: 'planning',
    name: ['Lập kế hoạch', 'Trip planning'],
    badges: [
      [MapPin, 'Bản đồ đầu tiên', 'First map', 'Tạo kế hoạch hợp lệ đầu tiên', 'Create your first valid plan', 'first-plan'],
      [CalendarCheck, 'Tự tay lên lịch', 'Handmade itinerary', 'Lập kế hoạch thủ công với 3 điểm đến', 'Manually plan a trip with 3 destinations', 'manual-plan'],
      [Sparkles, 'Đũa thần AI', 'AI magic wand', 'Tạo và chỉnh sửa kế hoạch bằng AI', 'Create and edit a plan with AI', 'ai-plan'],
      [Luggage, 'Sẵn sàng lên đường', 'Ready to go', 'Hoàn thiện lịch trình từ 3 ngày', 'Finalize an itinerary of at least 3 days', 'three-day-plan'],
      [LayersPlus, 'Bậc thầy lịch trình', 'Itinerary master', 'Hoàn thiện 10 lịch trình', 'Finalize 10 itineraries', 'ten-plans'],
    ],
  },
  {
    id: 'places',
    name: ['Khám phá điểm đến', 'Discover destinations'],
    badges: [
      [Bookmark, 'Chấm yêu thích', 'First favorite', 'Lưu địa điểm đầu tiên', 'Save your first place', 'first-save'],
      [Layers, 'Bộ sưu tập', 'The collection', 'Lưu 15 địa điểm', 'Save 15 places', 'place-collection'],
      [Compass, 'La bàn bốn phương', 'Four-point compass', 'Lưu địa điểm thuộc 5 tỉnh thành', 'Save places across 5 provinces or cities', 'five-provinces'],
      [Landmark, 'Dấu xưa', 'Echoes of history', 'Thêm 3 địa điểm văn hóa, lịch sử vào lịch trình', 'Add 3 cultural or historical sites to your itineraries', 'heritage'],
      [Waves, 'Hẹn với biển', 'Meet me by the sea', 'Lên lịch khám phá 3 bãi biển hoặc đảo', 'Plan a visit to 3 beaches or islands', 'coast'],
    ],
  },
  {
    id: 'trips',
    name: ['Hành trình du lịch', 'Travel journeys'],
    badges: [
      [Flag, 'Chuyến đi đầu tiên', 'First trip', 'Hoàn thành chuyến đi đầu tiên', 'Complete your first trip', 'first-trip'],
      [Footprints, 'Đôi giày rong ruổi', 'Wandering feet', 'Ghé thăm 10 địa điểm khác nhau', 'Visit 10 different places', 'ten-visits'],
      [Mountain, 'Chạm đỉnh', 'Reach the summit', 'Hoàn thành một trải nghiệm leo núi', 'Complete a mountain hike', 'summit'],
      [Globe2, 'Qua biên giới', 'Across borders', 'Khám phá ít nhất 2 quốc gia', 'Explore at least 2 countries', 'two-countries'],
      [Trophy, 'Cúp lữ hành', 'Travel trophy', 'Hoàn thành 10 chuyến đi', 'Complete 10 trips', 'ten-trips'],
    ],
  },
  {
    id: 'community',
    name: ['Diễn đàn và cộng đồng', 'Forum and community'],
    badges: [
      [PencilLine, 'Lời chào đầu tiên', 'First hello', 'Đăng bài viết đầu tiên', 'Publish your first post', 'first-post'],
      [MessagesSquare, 'Bạn đường', 'Travel companion', 'Bình luận tại 5 chủ đề khác nhau của người khác', 'Comment on 5 different topics started by other people', 'five-topics'],
      [Images, 'Bút ký du lịch', 'Travel journal', 'Chia sẻ trải nghiệm về 3 chuyến đi', 'Share experiences from 3 trips', 'trip-journal'],
      [ThumbsUp, 'Lời khuyên hay', 'Good advice', 'Nhận lượt thích bình luận từ 10 người', 'Receive comment likes from 10 people', 'comment-likes'],
      [Award, 'Truyền cảm hứng', 'Inspire others', 'Một bài viết được 25 người yêu thích', 'Receive likes from 25 people on one post', 'post-likes'],
    ],
  },
];

function Emblem({ icon: Icon }) {
  return <span className="achievement-emblem" aria-hidden="true"><Icon size={24} strokeWidth={1.75} /></span>;
}

function earnedBadges(codes) {
  return groups.flatMap(group => group.badges.filter(badge => codes.has(badge[5])).map(badge => ({ group, badge })));
}

function EarnedBadgeList({ earned, onOpen }) {
  const { t } = usePreferences();
  return <ul className="achievement-preview">
    {earned.map(({ group, badge: [Icon, nameVi, nameEn, , , code] }) => {
      const label = t(nameVi, nameEn);
      const badge = <><Emblem icon={Icon} /><span>{label}</span></>;
      return <li key={code} data-achievement-group={group.id}>
        {onOpen ? <button type="button" aria-haspopup="dialog" onClick={event => onOpen(event, group.id)}>{badge}</button>
          : <div className="achievement-display-badge">{badge}</div>}
      </li>;
    })}
  </ul>;
}

export function PublicAchievementShowcase({ codes = [] }) {
  const { t } = usePreferences();
  const headingId = useId();
  const earned = earnedBadges(new Set(codes));
  return <section className="profile-achievements" aria-labelledby={headingId}>
    <div className="achievement-heading"><h2 id={headingId}>{t('Thành tựu', 'Achievements')}</h2></div>
    {earned.length ? <EarnedBadgeList earned={earned} />
      : <p className="achievement-message">{t('Chưa có huy hiệu nào được mở khóa.', 'No badges unlocked yet.')}</p>}
  </section>;
}

export default function ProfileAchievements() {
  const { t } = usePreferences();
  const headingId = useId();
  const [selection, setSelection] = useState(null);
  const [result, setResult] = useState(null);
  const [attempt, setAttempt] = useState(0);
  const opener = useRef(null);
  const title = t('Thành tựu', 'Achievements');
  const data = result?.attempt === attempt ? result.data : null;
  const failed = result?.attempt === attempt && !data;
  const progress = new Map(data?.badges?.map(badge => [badge.code, badge]));
  const earned = earnedBadges(new Set(data?.badges.filter(badge => badge.unlockedAt).map(badge => badge.code)));

  useEffect(() => {
    const controller = new AbortController();
    apiClient.post('/auth/achievements/sync', {}, { signal: controller.signal }).then(({ data }) => {
      if (!controller.signal.aborted) setResult({ attempt, data: Array.isArray(data?.badges) ? data : null });
    }).catch(() => {
      if (!controller.signal.aborted) setResult({ attempt, data: null });
    });
    return () => controller.abort();
  }, [attempt]);

  function openCatalog(event, group) {
    opener.current = event.currentTarget;
    setSelection(group);
  }

  function closeCatalog() {
    setSelection(null);
    requestAnimationFrame(() => opener.current?.focus());
  }

  return (
    <>
    {data && <ProfileRank data={data} />}
    <section className="profile-achievements" aria-labelledby={headingId}>
      <div className="achievement-heading">
        <div>
          <h2 id={headingId}>{title}</h2>
          {data && <p>{t(`${earned.length}/${data.badges.length} đã mở khóa`, `${earned.length}/${data.badges.length} unlocked`)} · {data.achievementXp ?? data.totalXp} XP</p>}
        </div>
        {data && <button type="button" className="achievement-catalog-button" aria-haspopup="dialog" onClick={event => openCatalog(event, 'all')}>
          {t('Xem tất cả', 'View all')}<ArrowUpRight size={16} aria-hidden="true" />
        </button>}
      </div>
      {failed ? <div className="achievement-message">
        <p role="alert">{t('Không thể tải thành tựu.', 'Could not load achievements.')}</p>
        <button type="button" className="achievement-catalog-button" onClick={() => setAttempt(current => current + 1)}>{t('Thử lại', 'Try again')}</button>
      </div> : !data ? <p className="achievement-message" role="status">{t('Đang kiểm tra thành tựu…', 'Checking achievements…')}</p>
        : earned.length === 0 ? <p className="achievement-message">{t('Bạn chưa mở khóa huy hiệu nào. Xem danh mục để biết cách nhận huy hiệu đầu tiên.', 'View the catalog to see how to earn your first badge.')}</p>
        : <EarnedBadgeList earned={earned} onOpen={openCatalog} />}
      {data && selection !== null && (
        <PlanDialog title={title} onClose={closeCatalog} className="achievement-dialog">
          <div className="achievement-filters" role="group" aria-label={t('Lọc theo nhóm', 'Filter by group')}>
            <button type="button" aria-pressed={selection === 'all'} onClick={() => setSelection('all')}>{t('Tất cả', 'All')}</button>
            {groups.map(group => (
              <button type="button" key={group.id} aria-pressed={selection === group.id} onClick={() => setSelection(group.id)}>{t(...group.name)}</button>
            ))}
          </div>
          <p className="achievement-catalog-note">{t('Hoàn thành điều kiện để tự động mở khóa huy hiệu và nhận XP.', 'Meet each requirement to automatically unlock its badge and earn XP.')}</p>
          {groups.filter(group => selection === 'all' || selection === group.id).map(group => (
            <section key={group.id} className="achievement-group" data-achievement-group={group.id}>
              <h3>{t(...group.name)}</h3>
              <ul className="achievement-list">
                {group.badges.map(([Icon, nameVi, nameEn, ruleVi, ruleEn, code]) => {
                  const badge = progress.get(code);
                  const unlocked = Boolean(badge?.unlockedAt);
                  return (
                    <li key={code} data-unlocked={unlocked}>
                      <span className="achievement-emblem-wrap">
                        <Emblem icon={Icon} />
                        {!unlocked && <span className="achievement-lock"><LockKeyhole size={11} aria-hidden="true" /></span>}
                      </span>
                      <div>
                        <h4>{t(nameVi, nameEn)}</h4>
                        <p>{t(ruleVi, ruleEn)}</p>
                        <p className="achievement-state">
                          {unlocked ? <><Check size={14} aria-hidden="true" />{t('Đã mở khóa', 'Unlocked')}</>
                            : <>{t('Đang khóa', 'Locked')}{badge && <span>{badge.progress}/{badge.target}</span>}</>}
                        </p>
                      </div>
                      {badge && <span className="achievement-xp">+{badge.xp} XP</span>}
                    </li>
                  );
                })}
              </ul>
            </section>
          ))}
        </PlanDialog>
      )}
    </section>
    </>
  );
}
