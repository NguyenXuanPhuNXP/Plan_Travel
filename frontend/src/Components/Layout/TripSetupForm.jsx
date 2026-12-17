import { usePreferences } from '../../context/PreferencesContext';
import { MapPin, CalendarDays, Users, Tag, Sparkles, Plane, Bus, TrainFront, Bike, Car, Footprints, Waves, Mountain, Utensils, Landmark, Trees, ShoppingBag, Moon, Tent, Armchair, Camera, Check } from 'lucide-react';
import './TripSetupForm.css';
import DestinationInput from '../Map/DestinationInput';
import { VIETNAM_DESTINATIONS, suggestVietnamDestinations } from '../../utils/vietnamDestinations';
import { TRIP_PREFERENCES, TRIP_TRANSPORT } from '../../utils/tripPreferences';
import AiPlannerDetails from './AiPlannerDetails';

const TRANSPORT = [['auto', 'AI đề xuất', 'Let AI suggest'], ...TRIP_TRANSPORT];
const transportIcons = { auto: Sparkles, flight: Plane, coach: Bus, train: TrainFront, motorbike: Bike, car: Car, other: Footprints };
const preferenceIcons = { beach: Waves, mountain: Mountain, food: Utensils, culture: Landmark, nature: Trees, shopping: ShoppingBag, nightlife: Moon, adventure: Tent, relax: Armchair, photography: Camera };

export default function TripSetupForm({ info, onChange, friends = [], selectedFriendIds = [], onFriendsChange, manual = false }) {
  const { t } = usePreferences();
  const now = new Date();
  const todayIso = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(now.getDate()).padStart(2, '0')}`;
  const destinationSuggestions = info.destination.trim() ? suggestVietnamDestinations(info.destination).slice(0, 6) : VIETNAM_DESTINATIONS.slice(0, 6);
  const change = (key, value) => onChange({ ...info, [key]: value });
  const toggleFriend = id => {
    const next = selectedFriendIds.includes(id) ? selectedFriendIds.filter(value => value !== id) : [...selectedFriendIds, id];
    onFriendsChange(next);
    if (!manual) change('travelerCount', Math.max(Number(info.travelerCount) || 1, next.length + 1));
  };
  return <div className="trip-setup-form">
    <div className="trip-setup-destination">
      <label className="trip-setup-field"><span><MapPin size={17} />{t(" Địa điểm muốn đi", " Destination")}</span><DestinationInput required maxLength={200} nativeSuggestions={false} placeholder={t("Ví dụ: Đà Nẵng, Hội An…", "Try Đà Nẵng or Hội An…")} value={info.destination} onChange={event => change('destination', event.target.value)} /></label>
      <div className="trip-setup-destination-suggestions" role="group" aria-label={t("Gợi ý điểm du lịch", "Suggested destinations")}>
        <p>{info.destination.trim() ? destinationSuggestions.length ? t('Điểm đến phù hợp', "Matching destinations") : t('Bạn vẫn có thể nhập điểm đến khác ở Việt Nam.', "You can enter any destination in Vietnam.") : t('Gợi ý điểm du lịch', "Suggested destinations")}</p>
        <div className="trip-setup-choices">{destinationSuggestions.map(name => <button type="button" key={name} onClick={() => change('destination', name)}>{name}</button>)}</div>
      </div>
    </div>
    <div className="trip-setup-row">
      <label className="trip-setup-field"><span><CalendarDays size={17} />{t(" Ngày xuất phát", " Departure date")}</span><input required type="date" min={todayIso} value={info.startDate} onChange={event => { const startDate = event.target.value < todayIso ? todayIso : event.target.value; onChange({ ...info, startDate, endDate: info.endDate && info.endDate < startDate ? startDate : info.endDate }); }} /></label>
      <label className="trip-setup-field"><span><CalendarDays size={17} />{t(" Ngày kết thúc", " Return date")}</span><input required type="date" min={info.startDate || todayIso} value={info.endDate} onChange={event => change('endDate', event.target.value)} /></label>
    </div>
    <section className="trip-setup-companions"><h3><Users size={17} />{t(" Bạn cùng lập kế hoạch", " Plan with friends")}</h3><p>{t("Bạn có thể mời thêm người và lập ngân sách chung sau.", "You can invite more people and set a shared budget later.")}</p>
      {friends.length ? <div className="trip-setup-choices">{friends.map(friend => { const id = String(friend.id); const selected = selectedFriendIds.includes(id); return <button type="button" key={id} aria-pressed={selected} onClick={() => toggleFriend(id)}><Users size={16} />{friend.fullName || friend.name || friend.email}{selected && <Check size={15} />}</button>; })}</div> : <p className="text-muted">{t("Chưa có bạn bè để mời. Bạn vẫn có thể bắt đầu một mình.", "No friends to invite yet. You can start on your own.")}</p>}
    </section>
    {!manual && <>
      <details className="trip-setup-more"><summary>{t("Tên chuyến đi, phương tiện & sở thích", "Trip name, transport, and interests")}</summary>
        <div className="trip-setup-row"><label className="trip-setup-field"><span><Tag size={17} />{t(" Tên chuyến đi (tùy chọn)", " Trip name (optional)")}</span><input maxLength={200} value={info.name} placeholder={info.destination ? t(`Chuyến đi ${info.destination}`, `Trip to ${info.destination}`) : t('Chuyến đi của bạn', 'Your trip')} onChange={event => change('name', event.target.value)} /></label>
        <label className="trip-setup-field"><span><Users size={17} />{t(" Tổng số người đi", " Total travelers")}</span><input type="number" min={selectedFriendIds.length + 1} max={100} value={info.travelerCount} onChange={event => change('travelerCount', event.target.value)} /></label></div>
        <fieldset><legend>{t("Phương tiện", "Transport")}</legend><div className="trip-setup-choices">{TRANSPORT.map(([value, vi, en]) => {
          const Icon = transportIcons[value];
          return <button type="button" key={value} aria-pressed={info.transportMode === value} onClick={() => change('transportMode', value)}><Icon size={17} />{t(vi, en)}</button>;
        })}</div></fieldset>
        <fieldset><legend>{t("Sở thích", "Interests")}</legend><div className="trip-setup-choices">{TRIP_PREFERENCES.map(([value, vi, en]) => {
          const Icon = preferenceIcons[value];
          return <button type="button" key={value} aria-pressed={info.preferences.includes(value)} onClick={() => change('preferences', info.preferences.includes(value) ? info.preferences.filter(item => item !== value) : [...info.preferences, value])}><Icon size={17} />{t(vi, en)}</button>;
        })}</div></fieldset>
      </details>
      <AiPlannerDetails info={info} onChange={onChange} />
    </>}
  </div>;
}
