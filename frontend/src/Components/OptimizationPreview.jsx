import { ArrowRight, Check, LockKeyhole, Route, TriangleAlert } from 'lucide-react';
import { usePreferences } from '../context/PreferencesContext';

export default function OptimizationPreview({ preview, onApply, onCancel }) {
  const { t } = usePreferences();
  const { changes, conflicts, routeEstimateCount } = preview;
  const timeLabel = (start, end) => {
    if (start && end) return `${start} – ${end}`;
    return start || end || t('Chưa đặt giờ', 'Unscheduled');
  };
  const renderChange = (change, index) => (
    <li className="optimization-stop" key={index}>
      <div className="optimization-stop-heading">
        <strong>{change.name}</strong>
        {change.userTimeLocked && <span><LockKeyhole size={14} aria-hidden="true" />{t('Giờ đã khóa', 'Time locked')}</span>}
      </div>
      <div className="optimization-comparison">
        <dl>
          <dt>{t('Lịch hiện tại', 'Current schedule')}</dt>
          <dd>{t(`Ngày ${change.fromDay} · Điểm ${change.fromPosition}`, `Day ${change.fromDay} · Stop ${change.fromPosition}`)}</dd>
          <dd>{timeLabel(change.fromStart, change.fromEnd)}</dd>
        </dl>
        <ArrowRight size={18} aria-hidden="true" />
        <dl>
          <dt>{t('Lịch đề xuất', 'Proposed schedule')}</dt>
          <dd>{t(`Ngày ${change.toDay} · Điểm ${change.toPosition}`, `Day ${change.toDay} · Stop ${change.toPosition}`)}</dd>
          <dd>{timeLabel(change.toStart, change.toEnd)}</dd>
        </dl>
      </div>
    </li>
  );

  return (
    <section id="optimization-preview" className="optimization-preview" aria-labelledby="optimization-heading">
      <header className="optimization-header">
        <Route size={23} aria-hidden="true" />
        <div>
          <h2 id="optimization-heading">{t('Xem trước phương án tối ưu', 'Preview optimization')}</h2>
          <p role="status">
            {t(`Đề xuất thay đổi ${changes.length} điểm dừng. Giữ lại tất cả địa điểm.`,
              `${changes.length} ${changes.length === 1 ? 'stop changes' : 'stops change'}. All locations are kept.`)}
          </p>
        </div>
      </header>
      <p className="optimization-route-note">{routeEstimateCount > 0
        ? t(`Có dữ liệu tuyến cho ${routeEstimateCount} chặng. Các chặng thiếu dữ liệu dùng thời gian ước tính.`,
          `Route data covers ${routeEstimateCount} ${routeEstimateCount === 1 ? 'leg' : 'legs'}. Legs without route data use estimated travel times.`)
        : t('Thời gian di chuyển được ước tính do thiếu dữ liệu tuyến đường.', 'Travel times are estimated because route data is unavailable.')}</p>
      {changes.length > 0 && <ul className="optimization-stops">{changes.slice(0, 4).map(renderChange)}</ul>}
      {changes.length > 4 && <details className="optimization-more">
        <summary>{t(`Xem thêm ${changes.length - 4} điểm thay đổi`, `View ${changes.length - 4} more ${changes.length === 5 ? 'changed stop' : 'changed stops'}`)}</summary>
        <ul className="optimization-stops">{changes.slice(4).map(renderChange)}</ul>
      </details>}
      {conflicts.length > 0 && <details className="optimization-conflicts">
        <summary><TriangleAlert size={16} aria-hidden="true" />{t(`Còn ${conflicts.length} xung đột cần xem lại`, `${conflicts.length} remaining ${conflicts.length === 1 ? 'conflict' : 'conflicts'} to review`)}</summary>
        <ul>{conflicts.map((conflict, index) => <li key={index}>
          <strong>{t(`Ngày ${conflict.day}`, `Day ${conflict.day}`)} · {conflict.name}</strong>
          <p>{conflict.reason} {conflict.suggestion}</p>
        </li>)}</ul>
      </details>}
      <footer className="optimization-actions">
        <button type="button" className="btn btn-outline" onClick={onCancel}>{t('Giữ lịch hiện tại', 'Keep current itinerary')}</button>
        <button type="button" className="btn btn-primary" onClick={onApply}><Check size={16} aria-hidden="true" />{t('Áp dụng phương án', 'Apply proposal')}</button>
      </footer>
    </section>
  );
}
