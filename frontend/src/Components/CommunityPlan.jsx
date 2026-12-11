import { MapPin } from 'lucide-react';

const date = value => new Date(value).toLocaleDateString('vi-VN', { timeZone: 'Asia/Ho_Chi_Minh' });
const clock = value => new Date(value).toLocaleTimeString('vi-VN', { timeZone: 'Asia/Ho_Chi_Minh', hour: '2-digit', minute: '2-digit' });
const modes = { flight: 'Máy bay', coach: 'Xe khách', train: 'Tàu hỏa', motorbike: 'Xe máy', car: 'Ô tô', other: 'Đi bộ / Khác' };
const preferences = { beach: 'Biển', mountain: 'Núi rừng', food: 'Ẩm thực', culture: 'Văn hóa', nature: 'Thiên nhiên', shopping: 'Mua sắm', nightlife: 'Về đêm', adventure: 'Mạo hiểm', relax: 'Nghỉ dưỡng', photography: 'Chụp ảnh' };

export default function CommunityPlan({ plan, heading = 'Kế hoạch đã trải nghiệm', showName = true }) {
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
    <h3>{heading}</h3>{showName && <h4 className="community-plan-name">{plan.name || plan.title}</h4>}
    <dl className="community-plan-meta">
      <div><dt>Điểm đến</dt><dd>{plan.destination || 'Chưa có điểm đến'}</dd></div>
      <div><dt>Thời gian</dt><dd>{plan.startDate ? date(plan.startDate) : 'Chưa chọn ngày'}{plan.endDate && ` – ${date(plan.endDate)}`}{plan.totalDays > 0 && ` · ${plan.totalDays} ngày`}</dd></div>
      <div><dt>Người đi & phương tiện</dt><dd>{plan.travelerCount || 1} người{plan.transportMode && ` · ${modes[plan.transportMode] || plan.transportMode}`}</dd></div>
      {plan.budget != null && <div><dt>Ngân sách dự kiến cả chuyến</dt><dd>{Number(plan.budget).toLocaleString('vi-VN')} VNĐ</dd></div>}
      {Array.isArray(plan.preferences) && plan.preferences.length > 0 && <div><dt>Sở thích</dt><dd>{plan.preferences.map(value => preferences[value] || value).join(', ')}</dd></div>}
    </dl>
    {[...days].sort(([a], [b]) => (a || Infinity) - (b || Infinity)).map(([day, items]) => <div className="community-plan-day" key={day}>
      <h4>{day ? `Ngày ${day}${firstDay == null ? '' : ` · ${date(firstDay + (day - 1) * 86400000)}`}` : 'Các điểm chưa xếp ngày'}</h4>
      {!items.length && <p>Chưa có điểm dừng được lưu cho ngày này.</p>}
      <ol>{items.map((stop, index) => <li key={index}>
        <time>{stop.startTime ? clock(stop.startTime) : 'Chưa xếp giờ'}{stop.endTime && <span>– {clock(stop.endTime)}</span>}</time>
        <div><strong>{stop.name}</strong>{stop.address && <p>{stop.address}</p>}<div className="community-stop-meta">{stop.durationMinutes > 0 && <span>Tham quan {stop.durationMinutes} phút</span>}{stop.travelMinutes > 0 && <span>Di chuyển tiếp {stop.travelMinutes} phút</span>}</div>
          <a href={`https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(stop.latitude != null && stop.longitude != null ? `${stop.latitude},${stop.longitude}` : [stop.name, stop.address, plan.destination, 'Việt Nam'].filter(Boolean).join(', '))}`} target="_blank" rel="noreferrer" aria-label={`Xem ${stop.name} trên bản đồ`}><MapPin size={15} aria-hidden="true" /> Xem bản đồ</a>
        </div>
      </li>)}</ol>
    </div>)}
  </section>;
}
