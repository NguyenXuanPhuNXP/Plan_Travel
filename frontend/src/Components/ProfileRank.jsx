import { useId, useRef, useState } from 'react';
import { ArrowUpRight, Compass, Gem, MapPinned, Mountain } from 'lucide-react';
import { usePreferences } from '../context/PreferencesContext';
import PlanDialog from './Layout/PlanDialog';
import './ProfileRank.css';

const ranks = {
  bronze: { title: ['Đồng', 'Bronze'], description: ['Người dùng mới', 'New explorer'], icon: Compass },
  silver: { title: ['Bạc', 'Silver'], description: ['Người dùng có kinh nghiệm', 'Experienced explorer'], icon: MapPinned },
  gold: { title: ['Vàng', 'Gold'], description: ['Nhà lữ hành tích cực', 'Active traveler'], icon: Mountain },
  diamond: { title: ['Kim cương', 'Diamond'], description: ['Nhà lữ hành kỳ cựu', 'Veteran traveler'], icon: Gem },
};

const activities = {
  manual_plan: ['Tạo kế hoạch thủ công hợp lệ', 'Create a valid manual plan'],
  ai_plan: ['Tạo và lưu kế hoạch AI hợp lệ', 'Create and save a valid AI plan'],
  post: ['Đăng bài viết hợp lệ', 'Publish a valid post'],
  comment: ['Bình luận bài viết', 'Comment on a post'],
  post_like: ['Nhận lượt thích bài viết', 'Receive a post like'],
  comment_like: ['Nhận lượt thích bình luận', 'Receive a comment like'],
  trip_start: ['Bắt đầu chuyến đi hợp lệ', 'Start a valid trip', 'Mỗi chuyến', 'Per trip'],
  trip_day: ['Hoàn thành lịch trình một ngày', 'Complete a day itinerary', 'Mỗi ngày trong chuyến', 'Per trip day'],
  trip_finish: ['Hoàn thành chuyến đi', 'Complete a trip', 'Mỗi chuyến', 'Per trip'],
  favorite: ['Lưu địa điểm yêu thích', 'Save a favorite place'],
  location_review: ['Viết đánh giá địa điểm', 'Review a place'],
  business_review: ['Đánh giá cơ sở du lịch', 'Review a tourism business'],
  visit: ['Xác nhận đã ghé thăm địa điểm', 'Confirm a place visit', 'Mỗi địa điểm khác nhau', 'Per distinct place'],
};

function RankEmblem({ rank }) {
  const Icon = ranks[rank].icon;
  return <span className="rank-emblem" aria-hidden="true"><Icon strokeWidth={1.55} /></span>;
}

export function ProfileRankLabel({ rank }) {
  const { t } = usePreferences();
  if (!ranks[rank]) return null;
  return <span className="profile-rank-label" data-rank={rank}>
    <RankEmblem rank={rank} />{t(...ranks[rank].title)}
  </span>;
}

export default function ProfileRank({ data }) {
  const { t, locale } = usePreferences();
  const heading = useId();
  const opener = useRef(null);
  const [showGuide, setShowGuide] = useState(false);
  if (!ranks[data.rank] || !Array.isArray(data.rankLevels) || !data.xpRules) return null;

  const { rank, rankLevels, totalXp, activityXp, achievementXp, xpRules } = data;
  const format = amount => amount.toLocaleString(locale);
  const level = rankLevels.findIndex(item => item.id === rank);
  const current = rankLevels[level];
  const next = rankLevels[level + 1];

  return <section className="profile-rank" data-rank={rank} aria-labelledby={heading}>
    <div className="rank-header">
      <h2 id={heading}>{t('Hạng lữ hành', 'Traveler rank')}</h2>
      <button ref={opener} type="button" className="achievement-catalog-button" aria-haspopup="dialog" onClick={() => setShowGuide(true)}>
        {t('Hạng & XP', 'Ranks & XP')} <ArrowUpRight size={15} aria-hidden="true" />
      </button>
    </div>
    <div className="rank-overview">
      <RankEmblem rank={rank} />
      <div className="rank-summary">
        <div className="rank-current"><h3>{t(...ranks[rank].title)}</h3><strong>{format(totalXp)} XP</strong></div>
        {next ? <>
          <progress className="rank-progress" value={totalXp - current.minXp} max={next.minXp - current.minXp}
            aria-label={t('Tiến độ lên hạng tiếp theo', 'Progress to the next rank')} />
          <p className="rank-next">
            {t(`Còn ${format(next.minXp - totalXp)} XP để lên ${ranks[next.id].title[0]}`,
              `${format(next.minXp - totalXp)} XP to ${ranks[next.id].title[1]}`)}
          </p>
        </> : <p className="rank-next">{t('Bạn đã đạt hạng cao nhất', 'You’ve reached the highest rank')}</p>}
      </div>
    </div>
    {showGuide && <PlanDialog title={t('Hạng & XP', 'Ranks & XP')} className="achievement-dialog" onClose={() => {
      setShowGuide(false);
      requestAnimationFrame(() => opener.current?.focus());
    }}>
      <ol className="rank-levels" aria-label={t('Các hạng lữ hành', 'Traveler ranks')}>
        {rankLevels.map((item, index) => {
          const upper = rankLevels[index + 1]?.minXp;
          const range = upper ? `${format(item.minXp)}–${format(upper - 1)} XP`
            : t(`Từ ${format(item.minXp)} XP`, `From ${format(item.minXp)} XP`);
          return <li key={item.id} data-rank={item.id} aria-current={item.id === rank ? 'step' : undefined}>
            <RankEmblem rank={item.id} />
            <span><strong>{t(...ranks[item.id].title)}</strong><small>{range}</small>
              <small>{t(...ranks[item.id].description)}</small>
            </span>
          </li>;
        })}
      </ol>
      <p className="rank-guide-summary">{t('XP hoạt động', 'Activity XP')} <strong>{format(activityXp)} XP</strong><br />
        {t('XP thành tựu', 'Achievement XP')} <strong>{format(achievementXp)} XP</strong></p>
      <table className="rank-xp-table">
        <thead><tr><th scope="col">{t('Hoạt động', 'Activity')}</th><th scope="col">XP</th><th scope="col">{t('Giới hạn', 'Limit')}</th></tr></thead>
        <tbody>{Object.entries(activities).map(([code, [vi, en, limitVi, limitEn]]) => {
          const rule = xpRules[code];
          return <tr key={code}><th scope="row">{t(vi, en)}</th><td>+{rule.xp}</td>
            <td>{rule.daily ? t(`${rule.daily} lần/ngày`, `${rule.daily}/day`) : t(limitVi, limitEn)}</td></tr>;
        })}</tbody>
      </table>
      <p className="rank-guide-summary">{t('Giới hạn ngày làm mới lúc 00:00 giờ Việt Nam.', 'Daily limits reset at midnight in Vietnam.')}</p>
    </PlanDialog>}
  </section>;
}
