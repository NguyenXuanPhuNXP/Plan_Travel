import { usePreferences } from '../../context/PreferencesContext';
import React, { useState, useEffect, useRef } from 'react';
import { 
  MapContainer, 
  TileLayer, 
  Marker, 
  Popup, 
  useMap,
  Polyline, 
  ZoomControl 
} from 'react-leaflet';
import L from 'leaflet';
import 'leaflet/dist/leaflet.css';
import { itineraryPinColor } from '../../utils/itineraryDayColors';
import { ratingMarkerStyle } from '../../utils/ratingMarker';
import { mapCoordinates } from '../../utils/mapCoordinates';
import PlaceSearch from './PlaceSearch';
import NearbyPlaces from './NearbyPlaces';
import './MapComponent.css';
import { searchMapPlaces } from '../../services/tripPlaceSearch';
import { Thermometer, CloudRain } from 'lucide-react';
import { WeatherService } from '../../services/WeatherService';
import { geoapifyKey, geoapifyTileUrl, geoapifyAttribution, fetchGeoapifyRoute, resolveMapDestination } from '../../services/geoapifyMap';
import { DESTINATION_PLACEHOLDER, handleImageError } from '../../utils/destinationImages';

// Fix Leaflet icon issue
import markerIcon from 'leaflet/dist/images/marker-icon.png';
import markerIcon2x from 'leaflet/dist/images/marker-icon-2x.png';
import markerShadow from 'leaflet/dist/images/marker-shadow.png';

let DefaultIcon = L.icon({
  iconUrl: markerIcon,
  iconRetinaUrl: markerIcon2x,
  shadowUrl: markerShadow,
  iconSize: [25, 41],
  iconAnchor: [12, 41],
  popupAnchor: [1, -34],
  shadowSize: [41, 41]
});
L.Marker.prototype.options.icon = DefaultIcon;

function MapViewport({ coordinates, departureLocation, focusedLocation, destinationLocation, searchedLocation, suggestionPreview }) {
  const map = useMap();
  const previousDestination = useRef(null);
  useEffect(() => {
    if (suggestionPreview) return;
    map.invalidateSize();
    if (destinationLocation && previousDestination.current !== destinationLocation.name) {
      previousDestination.current = destinationLocation.name;
      map.setView([destinationLocation.lat, destinationLocation.lng], 12, { animate: false });
      return;
    }
    const points = coordinates ? coordinates.split(';').map(point => point.split(',').map(Number).reverse()) : [];
    if (departureLocation) points.push([departureLocation.lat, departureLocation.lng]);
    if (points.length) map.fitBounds(points, { padding: [48, 48], maxZoom: 13 });
    else if (destinationLocation) map.setView([destinationLocation.lat, destinationLocation.lng], 12);
  }, [map, coordinates, departureLocation, destinationLocation, suggestionPreview]);
  useEffect(() => {
    if (!suggestionPreview && focusedLocation?.hasRealCoords) map.setView([focusedLocation.lat, focusedLocation.lng], 15);
  }, [map, focusedLocation, suggestionPreview]);
  useEffect(() => {
    if (!suggestionPreview && searchedLocation) map.setView([searchedLocation.latitude, searchedLocation.longitude], 14);
  }, [map, searchedLocation, suggestionPreview]);
  useEffect(() => {
    if (!suggestionPreview) return;
    map.stop();
    map.invalidateSize({ pan: false });
    map.setView([suggestionPreview.lat, suggestionPreview.lng], Math.max(14, map.getZoom()), { animate: false });
  }, [map, suggestionPreview]);
  useEffect(() => {
    const observer = new ResizeObserver(() => {
      map.invalidateSize({ pan: !suggestionPreview });
      if (suggestionPreview) {
        map.setView([suggestionPreview.lat, suggestionPreview.lng], map.getZoom(), { animate: false });
      }
    });
    observer.observe(map.getContainer());
    return () => observer.disconnect();
  }, [map, suggestionPreview]);
  return null;
}

const MapComponent = ({ selectedLocations = [], comparisonLocations = [], suggestionLocations = [], suggestionPreview, onSuggestionSelect, startLocation = null, onLocationAdd, onSuggestionAdd = onLocationAdd, onLocationRemove, addedLocationIds = [], existingLocationIds = [], showRoute = true, focusedLocation, numberMarkers = false, searchContext = '', comparisonLabel: providedComparisonLabel }) => {
  const { t } = usePreferences();
  const comparisonLabel = providedComparisonLabel ?? t('Kế hoạch hiện tại', 'Current itinerary');
  const [weatherData, setWeatherData] = useState({});
  const [controlsElement, setControlsElement] = useState(null);
  const [destinationResult, setDestinationResult] = useState(null);
  const [searchResult, setSearchResult] = useState(null);
  const destinationLocation = destinationResult?.query === searchContext ? destinationResult.place : null;
  const searchedLocation = searchResult?.context === searchContext ? searchResult.place : null;
  useEffect(() => {
    const controller = new AbortController();
    resolveMapDestination(searchContext, controller.signal)
      .then(place => { if (!controller.signal.aborted) setDestinationResult({ query: searchContext, place }); })
      .catch(error => { if (!controller.signal.aborted) setDestinationResult({ query: searchContext, error: error.message }); });
    return () => controller.abort();
  }, [searchContext]);

  // Filter only valid locations with finite lat/lng to prevent Leaflet LatLng crash
  const validLocations = (Array.isArray(selectedLocations) ? selectedLocations : [])
    .map((loc, index) => loc && ({ ...loc, stopNumber: loc.stopNumber ?? index + 1 }))
    .filter((loc) => loc && (loc.lat ?? loc.latitude) != null && (loc.lng ?? loc.longitude) != null && Number.isFinite(Number(loc.lat ?? loc.latitude)) && Number.isFinite(Number(loc.lng ?? loc.longitude)))
    .map((loc) => ({
      ...loc,
      placeId: loc.locationId ?? loc.id,
      id: loc.tripLocId || loc.id,
      image: loc.image || loc.imageUrl,
      lat: Number(loc.lat ?? loc.latitude),
      lng: Number(loc.lng ?? loc.longitude)
    }));
  const validComparisonLocations = (Array.isArray(comparisonLocations) ? comparisonLocations : [])
    .map((loc, index) => loc && ({ ...loc, id: loc.tripLocId || loc.id || `comparison_${index}`, image: loc.image || loc.imageUrl, lat: Number(loc.lat ?? loc.latitude), lng: Number(loc.lng ?? loc.longitude) }))
    .filter(loc => loc && Number.isFinite(loc.lat) && Number.isFinite(loc.lng));
  const previewId = suggestionPreview ? String(suggestionPreview.id) : null;
  const routePreviewIndex = previewId == null ? -1 : validLocations.findIndex(loc => String(loc.placeId) === previewId);
  const suggestionMarkers = new Map();
  for (const place of suggestionLocations) {
    const coords = mapCoordinates(place);
    if (coords) suggestionMarkers.set(String(place.id), { ...place, ...coords });
  }
  if (suggestionPreview) suggestionMarkers.set(previewId, suggestionPreview);
  const routePlaceIds = new Set(validLocations.map(loc => String(loc.placeId)));
  const visibleSuggestions = [...suggestionMarkers.values()].filter(place => !routePlaceIds.has(String(place.id)));
  const addedIds = new Set((Array.isArray(addedLocationIds) ? addedLocationIds : []).map(id => String(id)));
  const existingIds = new Set((Array.isArray(existingLocationIds) ? existingLocationIds : []).map(id => String(id)));
  const renderAddAction = (loc, onAdd = onLocationAdd) => {
    if (typeof onAdd !== 'function' || loc?.id == null) return null;
    const id = String(loc.id);
    const alreadyExists = existingIds.has(id);
    const alreadyAdded = addedIds.has(id);
    return <button type="button" className="btn btn-primary map-popup-add-button" disabled={alreadyExists || alreadyAdded} onClick={event => { event.stopPropagation(); if (!alreadyExists && !alreadyAdded) onAdd(loc); }}>{alreadyExists ? t('Đã có trong kế hoạch', "Already on the itinerary") : alreadyAdded ? t('Đã thêm', "Added") : t('Thêm vào kế hoạch', "Add to itinerary")}</button>;
  };
  const departureLocation = startLocation && Number.isFinite(Number(startLocation.latitude ?? startLocation.lat)) && Number.isFinite(Number(startLocation.longitude ?? startLocation.lng))
    ? { ...startLocation, lat: Number(startLocation.latitude ?? startLocation.lat), lng: Number(startLocation.longitude ?? startLocation.lng) }
    : null;

  const center = validLocations.length > 0
    ? [validLocations[0].lat, validLocations[0].lng]
    : validComparisonLocations.length > 0 ? [validComparisonLocations[0].lat, validComparisonLocations[0].lng]
    : departureLocation ? [departureLocation.lat, departureLocation.lng] : [16.05, 108.2];

  const fetchWeatherForLocation = async (id, lat, lng) => {
    if (!id || !Number.isFinite(lat) || !Number.isFinite(lng) || weatherData[id]) return;
    try {
      const data = await WeatherService.getWeather(lat, lng);
      setWeatherData(prev => ({ ...prev, [id]: data }));
    } catch {
      // silent
    }
  };

  const [routeGeometry, setRouteGeometry] = useState({ coordinates: '', points: [] });
  const [mapError, setMapError] = useState('');

  // Depend on coordinate values, not a new array allocated on every render.
  const routeCoordinates = validLocations.map(loc => `${loc.lng},${loc.lat}`).join(';');
  const viewportCoordinates = [...validLocations, ...validComparisonLocations].map(loc => `${loc.lng},${loc.lat}`).join(';');

  useEffect(() => {
    const controller = new AbortController();
    if (!showRoute || !routeCoordinates.includes(';')) return;

    const fetchRoute = async () => {
      try {
        const points = await fetchGeoapifyRoute(routeCoordinates, controller.signal);
        if (!controller.signal.aborted) {
          setRouteGeometry({ coordinates: routeCoordinates, points });
        }
      } catch (err) {
        if (!controller.signal.aborted) setRouteGeometry({ coordinates: routeCoordinates, points: [], error: err.message });
      }
    };

    fetchRoute();
    return () => controller.abort();
  }, [routeCoordinates, showRoute]);

  const mapMessage = !geoapifyKey ? t('Chưa cấu hình khóa bản đồ Geoapify.', "The Geoapify map key is missing.") : mapError || (destinationResult?.query === searchContext && destinationResult.error) || (showRoute && routeGeometry.coordinates === routeCoordinates ? routeGeometry.error : '');
  const cameraKey = suggestionPreview ? `suggestion:${previewId}:${suggestionPreview.lat},${suggestionPreview.lng}` :
    searchedLocation ? `search:${searchedLocation.latitude},${searchedLocation.longitude}` :
    focusedLocation?.hasRealCoords ? `focus:${focusedLocation.lat},${focusedLocation.lng}` : routeCoordinates || (destinationLocation ? `destination:${destinationLocation.lat},${destinationLocation.lng}` : '');
  const viewportKey = (suggestionPreview || searchedLocation || destinationLocation || (!searchContext && viewportCoordinates)) ? `${searchContext}|${cameraKey}` : '';

  return (
    <div className="trip-map">
      <div className="trip-map-search"><PlaceSearch searchPlaces={searchMapPlaces} placeholder={t("Tìm địa điểm trên bản đồ…", "Search for a place on the map…")} onSelect={place => {
        onSuggestionSelect?.(null);
        setSearchResult({ context: searchContext, place });
      }} /></div>
      <div className="trip-map-canvas">
      {mapMessage && <p role="alert" className="trip-map-error">{mapMessage}</p>}

      <MapContainer 
        center={center} 
        zoom={validLocations.length ? 13 : 6}
        zoomControl={false}
        style={{ height: '100%', width: '100%' }}
      >
        <TileLayer
          attribution={geoapifyAttribution}
          url={geoapifyTileUrl}
          maxZoom={20}
          eventHandlers={{ tileerror: () => setMapError(t('Không tải được bản đồ Geoapify. Kiểm tra kết nối, khóa API và hạn mức.', "Could not load the Geoapify map. Check your connection, API key, and usage limit.")) }}
        />
        
        <ZoomControl position="bottomright" />
        <MapViewport coordinates={viewportCoordinates} departureLocation={departureLocation} focusedLocation={focusedLocation} destinationLocation={destinationLocation} searchedLocation={searchedLocation} suggestionPreview={suggestionPreview} />
        {departureLocation && <Marker position={[departureLocation.lat, departureLocation.lng]}>
          <Popup><strong>{t("Điểm khởi hành", "Starting point")}</strong><p>{departureLocation.address || departureLocation.name || `${departureLocation.lat}, ${departureLocation.lng}`}</p></Popup>
        </Marker>}
        {validComparisonLocations.map((loc, idx) => (
          <Marker
            key={`comparison_${loc.id}_${idx}`}
            position={[loc.lat, loc.lng]}
            title={`${comparisonLabel}: ${loc.name || ''}`}
            icon={L.divIcon({ className: 'trip-map-comparison-marker', html: `<span>${Number(loc.stopNumber) || idx + 1}</span>`, iconSize: [38, 38], iconAnchor: [19, 19] })}
          >
            <Popup><strong>{comparisonLabel}</strong><p>{Number(loc.day) > 0 ? t(`Ngày ${loc.day} · `, `Day ${loc.day} ·`) : ''}{loc.name || t('Điểm dừng', "Stop")}</p></Popup>
          </Marker>
        ))}
        <NearbyPlaces selectedLocations={[...validLocations, ...visibleSuggestions]} onLocationAdd={onLocationAdd} controlsElement={controlsElement} viewportKey={viewportKey} />
        {searchedLocation && <Marker position={[searchedLocation.latitude, searchedLocation.longitude]}>
          <Popup closeOnClick={false}><strong>{searchedLocation.name}</strong><p>{searchedLocation.address}</p>{renderAddAction(searchedLocation)}</Popup>
        </Marker>}
        {visibleSuggestions.map(loc => {
          const highlighted = String(loc.id) === previewId;
          return <Marker
            key={`suggestion_${loc.id}`}
            position={[loc.lat, loc.lng]}
            title={loc.name}
            zIndexOffset={highlighted ? 1000 : 0}
            icon={L.divIcon({ className: `trip-map-suggestion-marker${highlighted ? ' trip-map-marker-highlighted' : ''}`, html: '<span>+</span>', iconSize: [30, 30], iconAnchor: [15, 15] })}
            eventHandlers={{ click: () => onSuggestionSelect?.(loc) }}
          >
            <Popup closeOnClick={false} autoPan={!onSuggestionSelect}><strong>{loc.name}</strong><p>{loc.address}</p><p>{t("Đánh giá: ", "Rating: ")}{ratingMarkerStyle(loc.rating).label}</p>{renderAddAction(loc, onSuggestionAdd)}</Popup>
          </Marker>;
        })}

        {validLocations.map((loc, idx) => (
          <Marker 
            key={`${loc.id || 'stop'}_${idx}`}
            position={idx === routePreviewIndex ? [suggestionPreview.lat, suggestionPreview.lng] : [loc.lat, loc.lng]}
            zIndexOffset={idx === routePreviewIndex ? 1000 : 0}
            title={`${Number(loc.day) > 0 ? t(`Ngày ${Number(loc.day)} · `, `Day ${Number(loc.day)} · `) : ''}${t('Điểm', 'Stop')} ${Number(loc.stopNumber) || idx + 1}: ${loc.name || ''}`}
            icon={numberMarkers ? L.divIcon({
              className: `trip-map-number${idx === routePreviewIndex ? ' trip-map-marker-highlighted' : ''}`,
              html: `<div class="trip-stop-pin" style="--pin-color:${itineraryPinColor(loc.day)}">${Number(loc.stopNumber) || idx + 1}</div>`,
              iconSize: [28, 35],
              iconAnchor: [14, 34],
              popupAnchor: [0, -30],
            }) : L.divIcon({
              className: `trip-map-rating-marker${idx === routePreviewIndex ? ' trip-map-marker-highlighted' : ''}`,
              html: `<span style="background:${ratingMarkerStyle(loc.rating).background};border-color:${ratingMarkerStyle(loc.rating).border};width:100%;height:100%;display:grid;place-items:center">•</span>`,
              iconSize: [32, 32],
              iconAnchor: [16, 16]
            })}
            eventHandlers={{
              mouseover: event => event.target.openPopup(),
              click: () => {
                const suggestion = suggestionMarkers.get(String(loc.placeId));
                if (suggestion) onSuggestionSelect?.(suggestion);
                fetchWeatherForLocation(loc.id, loc.lat, loc.lng);
              }
            }}
          >
            <Popup closeOnClick={false} autoPan={!suggestionMarkers.has(String(loc.placeId))}>
              <div style={{ padding: '0.5rem' }}>
                <img src={loc.image || DESTINATION_PLACEHOLDER} onError={handleImageError} alt={loc.name} style={{ width: '100%', height: '100px', objectFit: 'cover', borderRadius: '4px', marginBottom: '0.5rem' }} />
                {Number(loc.day) > 0 && <p><strong>{t("Ngày ", "Day ")}{Number(loc.day)}{t(" · Điểm ", " · Stop ")}{loc.stopNumber}</strong></p>}
                <h4 style={{ margin: '0 0 0.25rem 0' }}>{loc.name}</h4>
                <p style={{ fontSize: '0.75rem', fontWeight: 700, color: ratingMarkerStyle(loc.rating).border, margin: '0 0 0.5rem' }}>{t("Đánh giá: ", "Rating: ")}{ratingMarkerStyle(loc.rating).label}</p>
                <p style={{ fontSize: '0.75rem', color: 'var(--text-muted)', margin: '0 0 0.5rem 0' }}>{loc.address}</p>
                {renderAddAction(suggestionMarkers.get(String(loc.placeId)) || loc)}
                
                {weatherData[loc.id] && (
                  <div style={{ 
                    display: 'flex', 
                    alignItems: 'center', 
                    gap: '1rem', 
                    padding: '0.5rem', 
                    background: '#f8fafc', 
                    borderRadius: '4px', 
                    marginBottom: '0.5rem', 
                    fontSize: '0.8rem' 
                  }}>
                    <div style={{ display: 'flex', alignItems: 'center', gap: '0.25rem' }}>
                      <Thermometer size={14} color="var(--accent)" />
                      {weatherData[loc.id].temp}°C
                    </div>
                    <div style={{ display: 'flex', alignItems: 'center', gap: '0.25rem' }}>
                      <CloudRain size={14} color="var(--primary)" />
                      {weatherData[loc.id].condition}
                    </div>
                  </div>
                )}
                
                {typeof onLocationRemove === 'function' && (
                  <button 
                    onClick={() => onLocationRemove(loc.id)}
                    style={{ 
                      width: '100%', 
                      padding: '0.4rem', 
                      background: '#fee2e2', 
                      color: '#dc2626', 
                      fontSize: '0.75rem', 
                      fontWeight: 600, 
                      borderRadius: '4px' 
                    }}
                  >
                    {t("Xóa khỏi lịch trình", "Remove from itinerary")}
                  </button>
                )}
              </div>
            </Popup>
          </Marker>
        ))}

        {showRoute && routeGeometry.coordinates === routeCoordinates && routeGeometry.points.length > 0 && (
          <Polyline positions={routeGeometry.points} color="var(--primary)" weight={5} opacity={0.8} />
        )}
      </MapContainer>
      </div>
      <div className="trip-map-footer" ref={setControlsElement} />
    </div>
  );
};

export default MapComponent;
