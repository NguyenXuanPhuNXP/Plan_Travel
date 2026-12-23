import { usePreferences } from '../../context/PreferencesContext';
import React, { useEffect, useRef, useState } from 'react';
import { MapContainer, Marker, TileLayer, useMap, useMapEvents } from 'react-leaflet';
import { LocateFixed, MapPin } from 'lucide-react';
import { geoapifyAttribution, geoapifyKey, geoapifyTileUrl, fetchGeoapify } from '../../services/geoapifyMap';
import { useGeolocation } from '../../hooks/useGeolocation';

function CenterOnSelection({ value }) {
  const map = useMap();
  useEffect(() => {
    if (value) map.setView([value.latitude, value.longitude], Math.max(map.getZoom(), 14));
  }, [map, value]);
  return null;
}

function MapClickHandler({ onSelect }) {
  useMapEvents({ click: event => onSelect({ latitude: event.latlng.lat, longitude: event.latlng.lng }) });
  return null;
}

function validPoint(point) {
  return point && Number.isFinite(Number(point.latitude)) && Number(point.latitude) >= -90 && Number(point.latitude) <= 90
    && Number.isFinite(Number(point.longitude)) && Number(point.longitude) >= -180 && Number(point.longitude) <= 180;
}

export default function StartLocationPicker({ value = null, onConfirm, buttonLabel }) {
  const { t } = usePreferences();
  const [open, setOpen] = useState(false);
  const [draft, setDraft] = useState(null);
  const [manualLatitude, setManualLatitude] = useState('');
  const [manualLongitude, setManualLongitude] = useState('');
  const [mapError, setMapError] = useState('');
  const requestRef = useRef(0);
  const { location, error: gpsError, loading: gpsLoading, getLocation } = useGeolocation();

  const selectPoint = async point => {
    if (!validPoint(point)) {
      setMapError(t('Tọa độ vị trí không hợp lệ.', "Enter valid coordinates."));
      return;
    }
    const latitude = Number(point.latitude);
    const longitude = Number(point.longitude);
    const requestId = ++requestRef.current;
    const fallback = `${latitude.toFixed(5)}, ${longitude.toFixed(5)}`;
    setMapError('');
    setManualLatitude(String(latitude));
    setManualLongitude(String(longitude));
    setDraft({ latitude, longitude, name: fallback, address: fallback });
    let address = fallback;
    if (geoapifyKey) {
      try {
        const data = await fetchGeoapify('geocode/reverse', { lat: latitude, lon: longitude, format: 'json', lang: 'vi', limit: 1 });
        address = data.results?.[0]?.formatted || fallback;
      } catch {
        setMapError(t('Không lấy được địa chỉ; bạn vẫn có thể xác nhận bằng tọa độ.', "Address unavailable. You can confirm using the coordinates."));
      }
    } else {
      setMapError(t('Chưa cấu hình dịch vụ địa chỉ; bạn vẫn có thể xác nhận bằng tọa độ.', "Address lookup is unavailable. You can confirm using the coordinates."));
    }
    if (requestId === requestRef.current) setDraft({ latitude, longitude, name: address, address });
  };

  const openPicker = () => {
    setDraft(value || null);
    setManualLatitude(value?.latitude == null ? '' : String(value.latitude));
    setManualLongitude(value?.longitude == null ? '' : String(value.longitude));
    setMapError('');
    setOpen(true);
  };
  const closePicker = () => { requestRef.current += 1; setOpen(false); setMapError(''); };
  const useCurrentLocation = () => {
    if (location) selectPoint({ latitude: location.lat, longitude: location.lng });
    else getLocation();
  };

  useEffect(() => {
    if (open && location && !draft && gpsLoading === false) {
      queueMicrotask(() => selectPoint({ latitude: location.lat, longitude: location.lng }));
    }
  }, [draft, gpsLoading, location, open]);

  return <>
    <button type="button" className="btn btn-outline ai-start-location-button" onClick={openPicker}>
      <MapPin size={15} /> {value?.address || value?.name || buttonLabel || t('Chọn trên bản đồ', 'Choose on the map')}
    </button>
    {open && <div className="ai-start-map-modal" role="dialog" aria-modal="true" aria-label={t("Chọn vị trí khởi hành", "Choose a starting location")}>
      <div className="ai-start-map-toolbar">
        <strong>{t("Chọn vị trí khởi hành", "Choose a starting location")}</strong>
        <div className="ai-start-map-actions">
          <button type="button" className="btn btn-outline" onClick={useCurrentLocation} disabled={gpsLoading}><LocateFixed size={15} /> {gpsLoading ? t('Đang lấy vị trí…', "Finding your location…") : t('Lấy vị trí hiện tại', "Use current location")}</button>
          <label>{t("Vĩ độ ", "Latitude ")}<input type="number" min="-90" max="90" step="any" value={manualLatitude} onChange={event => setManualLatitude(event.target.value)} /></label>
          <label>{t("Kinh độ ", "Longitude ")}<input type="number" min="-180" max="180" step="any" value={manualLongitude} onChange={event => setManualLongitude(event.target.value)} /></label>
          <button type="button" className="btn btn-outline" onClick={() => selectPoint({ latitude: Number(manualLatitude), longitude: Number(manualLongitude) })} disabled={!manualLatitude || !manualLongitude}>{t("Đặt ghim", "Place pin")}</button>
          <button type="button" className="btn btn-outline" onClick={closePicker}>{t("Hủy", "Cancel")}</button>
          <button type="button" className="btn btn-primary" disabled={!draft} onClick={() => { onConfirm(draft); setOpen(false); }}>{t("Xác nhận vị trí", "Confirm location")}</button>
        </div>
      </div>
      {(gpsError || mapError) && <p role="alert" className="trip-map-error">{gpsError || mapError}</p>}
      <div className="ai-start-map"><MapContainer center={draft ? [draft.latitude, draft.longitude] : [16.05, 108.2]} zoom={draft ? 14 : 6} style={{ height: '100%', width: '100%' }}>
        <TileLayer attribution={geoapifyAttribution} url={geoapifyTileUrl} />
        <CenterOnSelection value={draft} />
        <MapClickHandler onSelect={selectPoint} />
        {draft && <Marker position={[draft.latitude, draft.longitude]} draggable eventHandlers={{ dragend: event => { const point = event.target.getLatLng(); selectPoint({ latitude: point.lat, longitude: point.lng }); } }} />}
      </MapContainer></div>
    </div>}
  </>;
}
