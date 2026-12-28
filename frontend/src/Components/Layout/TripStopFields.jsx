import { usePreferences } from '../../context/PreferencesContext';
import { ArrowDown, ArrowUp, Trash2 } from 'lucide-react';

export default function TripStopFields({ item, startDate, onChange, onRemove, onMove }) {
  const { t } = usePreferences();
  const currentDate = item.startTime?.slice(0, 10) || (startDate ? (() => {
    const date = new Date(startDate); date.setDate(date.getDate() + Number(item.day || 1) - 1);
    return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}-${String(date.getDate()).padStart(2, '0')}`;
  })() : '');
  const clock = item.startTime?.includes('T') ? item.startTime.split('T')[1].slice(0, 5) : '';
  const changeDay = value => {
    const update = { day: value };
    if (startDate && item.startTime) {
      const date = new Date(startDate); date.setDate(date.getDate() + Math.max(1, Number(value) || 1) - 1);
      const day = `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}-${String(date.getDate()).padStart(2, '0')}`;
      update.startTime = `${day}T${clock || '08:00'}`;
      if (item.endTime) update.endTime = `${day}T${item.endTime.split('T')[1]}`;
    }
    onChange(update);
  };
  return <div className="trip-stop-fields" onClick={event => event.stopPropagation()}>
    <div className="trip-stop-inputs">
      <label>{t("Ngày thứ", "Day")}<input aria-label={t("Ngày của điểm dừng", "Day of stop")} type="number" min={1} max={365} value={item.day || 1} onChange={event => changeDay(event.target.value)} /></label>
      {!currentDate && <label>{t("Ngày hoạt động", "Activity date")}<input aria-label={t("Ngày hoạt động", "Activity date")} type="date" onChange={event => onChange({ startTime: event.target.value ? `${event.target.value}T08:00` : '' })} /></label>}
      <label>{t("Bắt đầu", "Start")}<input aria-label={t("Giờ bắt đầu", "Start time")} type="time" disabled={!currentDate} value={clock} onChange={event => onChange({ startTime: event.target.value ? `${currentDate}T${event.target.value}` : '' })} /></label>
      <label>{t("Thời lượng (phút)", "Duration (min)")}<input aria-label={t("Thời lượng hoạt động", "Activity duration")} type="number" min={0} value={item.durationMinutes ?? ''} onChange={event => onChange({ durationMinutes: event.target.value })} /></label>
      <label>{t("Di chuyển (phút)", "Travel time (min)")}<input aria-label={t("Thời gian di chuyển", "Travel time")} type="number" min={0} value={item.travelMinutes ?? ''} onChange={event => onChange({ travelMinutes: event.target.value })} /></label>
      <label>{t("Kết thúc (tùy chọn)", "End (optional)")}<input aria-label={t("Thời điểm kết thúc", "End time")} type="datetime-local" value={item.endTime || ''} onChange={event => onChange({ endTime: event.target.value })} /></label>
    </div>
    <input className="trip-stop-note" aria-label={t("Ghi chú điểm dừng", "Stop notes")} placeholder={t("Ghi chú cho hoạt động…", "Add notes for this activity…")} value={item.note || ''} maxLength={470} onChange={event => onChange({ note: event.target.value })} />
    <div className="trip-stop-actions"><button type="button" className="btn btn-outline" onClick={() => onMove(-1)}><ArrowUp size={14} />{t(" Lên", " Move up")}</button><button type="button" className="btn btn-outline" onClick={() => onMove(1)}><ArrowDown size={14} />{t(" Xuống", " Move down")}</button><button type="button" className="btn btn-outline" onClick={onRemove}><Trash2 size={14} />{t(" Xóa điểm", " Remove stop")}</button></div>
  </div>;
}
