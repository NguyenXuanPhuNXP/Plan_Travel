import { usePreferences } from '../context/PreferencesContext';
import { MapPin } from 'lucide-react';
import { normalizeTripPreferences, tripPreferenceLabel, tripTransportLabel } from '../utils/tripPreferences';

export default function CommunityPlan({ plan, heading, showName = true }) {
  const { t, locale, language } = usePreferences();
  const date = value => new Date(value).toLocaleDateString(locale, { timeZone: 'Asia/Ho_Chi_Minh' });
  const clock = value => new Date(value).toLocaleTimeString(locale, { timeZone: 'Asia/Ho_Chi_Minh', hour: '2-digit', minute: '2-digit' });
  const calendarDay = value => new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Ho_Chi_Minh' }).format(new Date(value));
  const firstDay = plan.startDate ? Date.parse(`${calendarDay(plan.startDate)}T00:00:00Z`) : null;
  const count = Math.min(365, Math.max(1, Number(plan.totalDays) || 1));
  const days = new Map(Array.from({ length: count }, (_, index) => [index + 1, []]));
  for (const item of plan.items || []) {
    const offset = firstDay != null && item.startTime ? Math.round((Date.parse(calendarDay(item.startTime)) - firstDay) / 86400000) + 1 : 0;
    const key = Number(item.day) || Math.max(0, offset);
    if (!days.has(key)) days.set(key, []);
    days.get(key).push(item);
  }
  return <section className="community-plan" id="community-itinerary">
    <h3>{heading ?? t('Kế hoạch đã trải nghiệm', 'Trip itinerary')}</h3>{showName && <h4 className="community-plan-name">{plan.name || plan.title}</h4>}
    <dl className="community-plan-meta">
      <div><dt>{t("Điểm đến", "Destination")}</dt><dd>{plan.destination || t('Chưa có điểm đến', "No destination")}</dd></div>
      <div><dt>{t("Thời gian", "Dates")}</dt><dd>{plan.startDate ? date(plan.startDate) : t('Chưa chọn ngày', "Dates undecided")}{plan.endDate && ` – ${date(plan.endDate)}`}{plan.totalDays > 0 && t(` · ${plan.totalDays} ngày`, `· ${plan.totalDays} days`)}</dd></div>
      <div><dt>{t("Người đi & phương tiện", "Travelers and transport")}</dt><dd>{plan.travelerCount || 1}{t(" người", " travelers")}{plan.transportMode && ` · ${tripTransportLabel(plan.transportMode, language)}`}</dd></div>
      {plan.budget != null && <div><dt>{t("Ngân sách dự kiến cả chuyến", "Estimated trip budget")}</dt><dd>{Number(plan.budget).toLocaleString(locale)}{t(" VNĐ", " VND")}</dd></div>}
      {Array.isArray(plan.preferences) && plan.preferences.length > 0 && <div><dt>{t("Sở thích", "Interests")}</dt><dd>{normalizeTripPreferences(plan.preferences).map(value => tripPreferenceLabel(value, language)).join(', ')}</dd></div>}
    </dl>
    {[...days].sort(([a], [b]) => (a || Infinity) - (b || Infinity)).map(([day, items]) => <div className="community-plan-day" key={day}>
      <h4>{day ? t(`Ngày ${day}${firstDay == null ? '' : ` · ${date(firstDay + (day - 1) * 86400000)}`}`, `Day ${day}${firstDay == null ? '' : ` · ${date(firstDay + (day - 1) * 86400000)}`}`) : t('Các điểm chưa xếp ngày', "Unscheduled stops")}</h4>
      {!items.length && <p>{t("Chưa có điểm dừng được lưu cho ngày này.", "No stops saved for this day.")}</p>}
      <ol>{items.map((stop, index) => <li key={index}>
        <time>{stop.startTime ? clock(stop.startTime) : t('Chưa xếp giờ', "Time undecided")}{stop.endTime && <span>– {clock(stop.endTime)}</span>}</time>
        <div><strong>{stop.name}</strong>{stop.address && <p>{stop.address}</p>}<div className="community-stop-meta">{stop.durationMinutes > 0 && <span>{t("Tham quan ", "Visit ")}{stop.durationMinutes}{t(" phút", " min")}</span>}{stop.travelMinutes > 0 && <span>{t("Di chuyển tiếp ", "Next transfer ")}{stop.travelMinutes}{t(" phút", " min")}</span>}</div>
          <a href={`https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(stop.latitude != null && stop.longitude != null ? `${stop.latitude},${stop.longitude}` : [stop.name, stop.address, plan.destination, t('Việt Nam', "Vietnam")].filter(Boolean).join(', '))}`} target="_blank" rel="noreferrer" aria-label={t(`Xem ${stop.name} trên bản đồ`, `See ${stop.name} on the map`)}><MapPin size={15} aria-hidden="true" />{t(" Xem bản đồ", " View map")}</a>
        </div>
      </li>)}</ol>
    </div>)}
  </section>;
}
