import { useEffect, useState } from 'react';
import { createPortal } from 'react-dom';
import { CircleMarker, Popup, Tooltip, useMap } from 'react-leaflet';
import { fetchGeoapifyPlaces, MAP_PLACE_TYPES } from '../../services/geoapifyMap';
import { usePreferences } from '../../context/PreferencesContext';

export default function NearbyPlaces({ selectedLocations, onLocationAdd, controlsElement, viewportKey }) {
  const { t } = usePreferences();
  const map = useMap();
  const [places, setPlaces] = useState([]);
  const [request, setRequest] = useState(0);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [type, setType] = useState('explore');

  useEffect(() => {
    if (!viewportKey) return;
    const controller = new AbortController();
    const timer = setTimeout(() => {
      setLoading(true); setPlaces([]); setError('');
      fetchGeoapifyPlaces(map.getBounds().toBBoxString(), controller.signal, type)
      .then(results => {
        if (controller.signal.aborted) return;
        setPlaces(results);
      })
      .catch(error => {
        if (!controller.signal.aborted) setError(error.message);
      })
      .finally(() => { if (!controller.signal.aborted) setLoading(false); });
    }, 200);
    return () => { clearTimeout(timer); controller.abort(); };
  }, [map, request, viewportKey, type]);

  return <>
    {controlsElement && createPortal(<>
        <label className="trip-map-category">{t('Loại địa điểm', 'Place category')}
          <select value={type} onChange={event => { setType(event.target.value); setLoading(true); setPlaces([]); setError(''); }}>
            <option value="explore">{t('Khám phá tổng hợp', 'Explore all categories')}</option>
            {MAP_PLACE_TYPES.map(group => <option key={group.id} value={group.id}>{t(group.label, group.englishLabel)}</option>)}
          </select>
        </label>
        <p role="status">{!viewportKey ? t('Chọn điểm đến hoặc tìm địa điểm trên bản đồ.', 'Choose a destination or search the map.')
          : loading ? t('Đang tìm địa điểm…', 'Searching for places…')
          : error || (places.length ? t(`${places.length} địa điểm trong vùng`, `${places.length} places in this area`) : t('Chưa có địa điểm. Thử phóng to hoặc chuyển vùng.', 'No places found. Zoom in or try another area.'))}</p>
        <button type="button" disabled={!viewportKey || loading} onClick={() => {
          setLoading(true); setError(''); setRequest(value => value + 1);
        }}>{loading ? t('Đang tìm…', 'Searching…') : t('Tìm trong vùng bản đồ', 'Search this area')}</button>
    </>, controlsElement)}
    {places.filter(place => !selectedLocations.some(selected =>
      selected.id === place.id || (Math.abs(selected.lat - place.lat) < 0.00001 && Math.abs(selected.lng - place.lng) < 0.00001)
    )).map(place => <CircleMarker key={place.id} center={[place.lat, place.lng]} radius={7}
      pathOptions={{ color: '#fff', weight: 2, fillColor: '#2563eb', fillOpacity: 1 }} bubblingMouseEvents={false}>
      <Tooltip>{place.name}</Tooltip>
      <Popup keepInView autoPanPadding={[12, 12]}>
        <strong>{place.name}</strong>
        <p>{place.category}</p>
        <p>{place.address || t('Chưa có địa chỉ chi tiết', 'Address unavailable')}</p>
        {place.openingHours && <p>{t('Giờ mở cửa:', 'Hours:')} {place.openingHours}</p>}
        {place.phone && <p>{t('Điện thoại:', 'Phone:')} {place.phone}</p>}
        {typeof onLocationAdd === 'function' && <button type="button" className="btn btn-primary" onClick={event => {
          event.stopPropagation(); onLocationAdd(place); map.closePopup();
        }}>{t('Thêm vào lịch trình', 'Add to itinerary')}</button>}
      </Popup>
    </CircleMarker>)}
  </>;
}
