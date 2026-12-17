import { usePreferences } from '../../context/PreferencesContext';
import React, { useCallback, useEffect, useRef } from 'react';
import { Clock3, Users } from 'lucide-react';
import { useGeolocation } from '../../hooks/useGeolocation';
import StartLocationPicker from './StartLocationPicker';

export default function AiPlannerDetails({ info, onChange }) {
  const { t } = usePreferences();
  const initialGpsPending = useRef(true);
  const { location, error: gpsError, loading: gpsLoading, getLocation } = useGeolocation();
  const startLocation = info.startLocation;
  const change = useCallback((key, value) => onChange(previous => ({ ...previous, [key]: value })), [onChange]);

  useEffect(() => { if (!startLocation && initialGpsPending.current) getLocation(); }, [getLocation, startLocation]);
  useEffect(() => {
    if (!location || startLocation || !initialGpsPending.current) return;
    initialGpsPending.current = false;
    change('startLocation', { latitude: location.lat, longitude: location.lng, name: t('Vị trí hiện tại', "Current location"), address: t('Vị trí hiện tại', "Current location") });
  }, [change, location, startLocation, t]);

  return <section className="ai-planner-details" aria-label={t("Thông tin bổ sung cho chuyến đi", "More trip details")}>
    <h3><Clock3 size={17} />{t(" Thông tin bổ sung cho chuyến đi", " More trip details")}</h3>
    <div className="trip-setup-row">
      <label className="trip-setup-field"><span><Users size={17} />{t(" Số người tham gia", " Number of travelers")}</span><input type="number" min="1" max="100" value={info.travelerCount} onChange={event => change('travelerCount', event.target.value)} /></label>
      <label className="trip-setup-field"><span>{t("Số địa điểm mong muốn mỗi ngày", "Preferred stops per day")}</span><input type="number" min="1" max="20" placeholder={t("Để AI đề xuất", "Let AI suggest")} value={info.maxStopsPerDay === 'auto' ? '' : info.maxStopsPerDay} onChange={event => change('maxStopsPerDay', event.target.value === '' ? 'auto' : event.target.value)} /><small>{t("AI sẽ cân nhắc thời lượng, giờ mở cửa và thời gian di chuyển.", "AI considers visit duration, opening hours, and travel time.")}</small></label>
      <label className="trip-setup-field"><span><Clock3 size={17} />{t(" Giờ khởi hành", " Departure time")}</span><input type="time" value={info.departureTime} onChange={event => change('departureTime', event.target.value)} /></label>
      <label className="trip-setup-field"><span>{t("Chi phí dự kiến cả chuyến (VNĐ)", "Estimated trip cost (VND)")}</span><input type="number" min="0" max="999999999999" placeholder={t("Không bắt buộc", "Optional")} value={info.budget} onChange={event => change('budget', event.target.value)} /><small>{t("Được gửi cho AI để cân đối lịch trình và dịch vụ.", "AI uses this to plan within your budget.")}</small></label>
    </div>
    <div className="trip-setup-field ai-start-location-field">
      <span>{t("Vị trí khởi hành", "Starting location")}</span>
      <StartLocationPicker value={startLocation} onConfirm={point => change('startLocation', point)} buttonLabel={t("Chọn trên bản đồ (mặc định: chưa xác định)", "Choose on the map (optional)")} />
      {gpsLoading && <small>{t("Đang xác định vị trí hiện tại…", "Finding your location…")}</small>}
      {gpsError && <p role="alert" className="trip-map-error">{gpsError}</p>}
    </div>
  </section>;
}
