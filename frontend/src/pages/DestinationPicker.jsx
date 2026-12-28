import { usePreferences } from '../context/PreferencesContext';
import React, { useState, useMemo } from 'react';
import { motion } from 'framer-motion';
import {
  MapPin, Star, Clock, DollarSign, Check,
  Filter, Search, Sparkles, ChevronDown
} from 'lucide-react';
import MapComponent from '../Components/Map/MapComponent';
import { DESTINATION_PLACEHOLDER, handleImageError } from '../utils/destinationImages';
import './DestinationPicker.css';

const CATEGORY_FILTERS = [
  { value: 'all', label: 'Tất cả', english: 'All' },
  { value: 'tourism', label: 'Du lịch', english: 'Sightseeing' },
  { value: 'catering', label: 'Ăn uống', english: 'Food & drink' },
  { value: 'entertainment', label: 'Giải trí', english: 'Entertainment' },
  { value: 'accommodation', label: 'Lưu trú', english: 'Lodging' },
  { value: 'natural', label: 'Tự nhiên', english: 'Nature' },
];

const DestinationPicker = ({ suggestions = [], selectedLocations = [], onSelect, onDeselect, destination }) => {
  const { t } = usePreferences();
  const [searchFilter, setSearchFilter] = useState('');
  const [categoryFilter, setCategoryFilter] = useState('all');
  const [showMap, _setShowMap] = useState(true);

  const getLocKey = (loc) => String(loc?.id || `${loc?.name || ''}_${loc?.latitude || loc?.lat}_${loc?.longitude || loc?.lng}`);
  const isSelected = (loc) => selectedLocations.some(l => getLocKey(l) === getLocKey(loc));

  const filteredSuggestions = useMemo(() => {
    return suggestions.filter(loc => {
      const matchSearch = !searchFilter ||
        loc.name?.toLowerCase().includes(searchFilter.toLowerCase()) ||
        loc.address?.toLowerCase().includes(searchFilter.toLowerCase());

      const matchCategory = categoryFilter === 'all' ||
        loc.category?.includes(categoryFilter);

      return matchSearch && matchCategory;
    });
  }, [suggestions, searchFilter, categoryFilter]);

  // Map locations for MapComponent
  const mapSelectedLocations = selectedLocations.map(loc => ({
    ...loc,
    id: loc.id,
    name: loc.name,
    address: loc.address || '',
    lat: loc.latitude ?? loc.lat,
    lng: loc.longitude ?? loc.lng,
    image: loc.imageUrl || DESTINATION_PLACEHOLDER
  }));

  const handleToggle = (loc) => {
    const key = getLocKey(loc);
    if (isSelected(loc)) {
      onDeselect(key);
    } else {
      onSelect({ ...loc, _clientKey: key });
    }
  };

  const getCostLabel = (cost) => {
    if (!cost || cost === 0) return t('Miễn phí', "Free");
    return t(`${Number(cost).toLocaleString()}đ`, `${Number(cost).toLocaleString()} VND`);
  };

  return (
    <div className="picker-container">
      {/* Header */}
      <div className="picker-header">
        <div className="picker-header-left">
          <h2 className="picker-title">
            <Sparkles size={22} className="picker-title-icon" />
            {t("Gợi ý cho ", "Suggestions for ")}<span className="picker-destination">{destination}</span>
          </h2>
          <p className="picker-subtitle">
            {t("AI đã tìm thấy ", "AI found ")}<strong>{suggestions.length}</strong>{t(" địa điểm. Đã chọn ", " places. Selected ")}<strong>{selectedLocations.length}</strong>.
          </p>
        </div>
      </div>

      {/* Filters */}
      <div className="picker-filters">
        <div className="picker-search-wrap">
          <Search size={16} />
          <input
            type="text"
            placeholder={t("Lọc theo tên...", "Filter by name…")}
            className="picker-search-input"
            value={searchFilter}
            onChange={(e) => setSearchFilter(e.target.value)}
          />
        </div>
        <div className="picker-category-filters">
          {CATEGORY_FILTERS.map(cat => (
            <button
              key={cat.value}
              className={`picker-cat-btn ${categoryFilter === cat.value ? 'active' : ''}`}
              onClick={() => setCategoryFilter(cat.value)}
            >
              {t(cat.label, cat.english)}
            </button>
          ))}
        </div>
      </div>
      {selectedLocations.length > 0 && (
        <div className="card" style={{ marginBottom: '1rem' }}>
          <strong>{t("Đã chọn (", "Selected (")}{selectedLocations.length}): </strong>
          {selectedLocations.map((loc) => loc.name).join(', ')}
        </div>
      )}

      <div className="picker-content">
        {/* Cards Grid */}
        <div className="picker-cards-panel">
          <div className="picker-cards-grid">
            {filteredSuggestions.map((loc, idx) => (
              <motion.div
                key={`${getLocKey(loc)}_${idx}`}
                initial={{ opacity: 0, y: 20 }}
                animate={{ opacity: 1, y: 0 }}
                transition={{ delay: idx * 0.03 }}
                className={`picker-card ${isSelected(loc) ? 'selected' : ''}`}
                onClick={() => handleToggle(loc)}
              >
                {/* Selection indicator */}
                <div className={`picker-card-check ${isSelected(loc) ? 'checked' : ''}`}>
                  <Check size={14} />
                </div>

                {/* AI Score Badge */}
                {loc.aiScore && (
                  <div className="picker-card-score" title={`AI Score: ${loc.aiScore}/10`}>
                    <Sparkles size={10} />
                    <span>{loc.aiScore.toFixed(1)}</span>
                  </div>
                )}

                {/* Card image */}
                <div className="picker-card-img-wrap">
                  {loc.imageUrl ? (
                    <img src={loc.imageUrl} alt={loc.name} className="picker-card-img" onError={handleImageError} />
                  ) : (
                    <div className="picker-card-img-placeholder">
                      <MapPin size={28} />
                    </div>
                  )}
                </div>

                {/* Card body */}
                <div className="picker-card-body">
                  <h4 className="picker-card-name">{loc.name}</h4>

                  {loc.address && (
                    <p className="picker-card-address">
                      <MapPin size={12} /> {loc.address.substring(0, 60)}{loc.address.length > 60 ? '...' : ''}
                    </p>
                  )}

                  <div className="picker-card-meta">
                    {loc.suggestedDuration && (
                      <span className="picker-card-tag">
                        <Clock size={12} /> {loc.suggestedDuration}
                      </span>
                    )}
                    <span className="picker-card-tag">
                      <DollarSign size={12} /> {getCostLabel(loc.estimatedCost)}
                    </span>
                    {loc.rating && (
                      <span className="picker-card-tag picker-card-tag-rating">
                        <Star size={12} /> {Number(loc.rating).toFixed(1)}
                      </span>
                    )}
                  </div>

                  {loc.aiReason && (
                    <div className="picker-card-reason-box">
                      <div className="picker-card-reason-header">
                        <Sparkles size={10} /> <span>{t("Gợi ý từ AI", "AI suggestions")}</span>
                      </div>
                      <p className="picker-card-reason-text">
                        {loc.aiReason}
                      </p>
                    </div>
                  )}
                </div>
              </motion.div>
            ))}

            {filteredSuggestions.length === 0 && (
              <div className="picker-empty">
                <Search size={48} className="picker-empty-icon" />
                <p>{t("Không tìm thấy địa điểm phù hợp", "No matching places")}</p>
              </div>
            )}
          </div>
        </div>

        {/* Map Panel */}
        {showMap && (
          <div className="picker-map-panel">
            <MapComponent
              searchContext={destination}
              selectedLocations={mapSelectedLocations}
              suggestedLocations={filteredSuggestions.map(loc => ({
                id: getLocKey(loc),
                name: loc.name,
                address: loc.address || '',
                lat: loc.latitude,
                lng: loc.longitude,
                image: loc.imageUrl || DESTINATION_PLACEHOLDER,
                isSuggested: !isSelected(loc)
              }))}
              onLocationAdd={(loc) => {
                const matched = suggestions.find(s =>
                  s.latitude === loc.lat && s.longitude === loc.lng
                );
                const place = matched || loc;
                if (!isSelected(place)) {
                  onSelect({ ...place, latitude: place.latitude ?? place.lat, longitude: place.longitude ?? place.lng, _clientKey: getLocKey(place) });
                }
              }}
              onLocationRemove={(locId) => onDeselect(String(locId))}
            />
          </div>
        )}
      </div>
    </div>
  );
};

export default DestinationPicker;
