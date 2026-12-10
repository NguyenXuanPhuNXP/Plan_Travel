import React, { useCallback, useEffect, useRef } from 'react';
import { Clock3, Users } from 'lucide-react';
import { useGeolocation } from '../../hooks/useGeolocation';
import StartLocationPicker from './StartLocationPicker';

export default function AiPlannerDetails({ info, onChange }) {
  const initialGpsPending = useRef(true);
  const { location, error: gpsError, loading: gpsLoading, getLocation } = useGeolocation();
  const startLocation = info.startLocation;
  const change = useCallback((key, value) => onChange(previous => ({ ...previous, [key]: value })), [onChange]);

  useEffect(() => { if (!startLocation && initialGpsPending.current) getLocation(); }, [getLocation, startLocation]);
  useEffect(() => {
    if (!location || startLocation || !initialGpsPending.current) return;
    initialGpsPending.current = false;
    change('startLocation', { latitude: location.lat, longitude: location.lng, name: 'Vị trí hiện tại', address: 'Vị trí hiện tại' });
  }, [change, location, startLocation]);

  return <section className="ai-planner-details" aria-label="Thông tin bổ sung cho chuyến đi">
    <h3><Clock3 size={17} /> Thông tin bổ sung cho chuyến đi</h3>
    <div className="trip-setup-row">
      <label className="trip-setup-field"><span><Users size={17} /> Số người tham gia</span><input type="number" min="1" max="100" value={info.travelerCount} onChange={event => change('travelerCount', event.target.value)} /></label>
      <label className="trip-setup-field"><span>Số địa điểm mong muốn mỗi ngày</span><input type="number" min="1" max="20" placeholder="Để AI đề xuất" value={info.maxStopsPerDay === 'auto' ? '' : info.maxStopsPerDay} onChange={event => change('maxStopsPerDay', event.target.value === '' ? 'auto' : event.target.value)} /><small>AI sẽ cân nhắc thời lượng, giờ mở cửa và thời gian di chuyển.</small></label>
      <label className="trip-setup-field"><span><Clock3 size={17} /> Giờ khởi hành</span><input type="time" value={info.departureTime} onChange={event => change('departureTime', event.target.value)} /></label>
      <label className="trip-setup-field"><span>Chi phí dự kiến cả chuyến (VNĐ)</span><input type="number" min="0" max="999999999999" placeholder="Không bắt buộc" value={info.budget} onChange={event => change('budget', event.target.value)} /><small>Được gửi cho AI để cân đối lịch trình và dịch vụ.</small></label>
    </div>
    <div className="trip-setup-field ai-start-location-field">
      <span>Vị trí khởi hành</span>
      <StartLocationPicker value={startLocation} onConfirm={point => change('startLocation', point)} buttonLabel="Chọn trên bản đồ (mặc định: chưa xác định)" />
      {gpsLoading && <small>Đang xác định vị trí hiện tại…</small>}
      {gpsError && <p role="alert" className="trip-map-error">{gpsError}</p>}
    </div>
  </section>;
}
