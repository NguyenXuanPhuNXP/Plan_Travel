import { usePreferences } from '../context/PreferencesContext';
import React, { useState, useEffect, useRef } from 'react';
import { useDraft } from '../hooks/useDraft';
import { useNavigate, useSearchParams } from 'react-router-dom';
import Layout from '../Components/Layout/Layout';
import { TRENDING_DESTINATIONS, PREFERENCE_TAGS } from '../utils/mockData';
import { locationService } from '../services/locationService';
import { ArrowUpRight, Clock, DollarSign, LoaderCircle, MapPin, Search, Sparkles, Sun, Users, X } from 'lucide-react';
import './Explore.css';
import { destinationImage, handleImageError } from '../utils/destinationImages';
import { destinationHighlights } from '../utils/destinationHighlights';

const CATEGORY_TO_VIBE_TAGS = {
  tourism: ['culture'],
  entertainment: ['culture'],
  catering: ['food'],
  cafe: ['food'],
  restaurant: ['food'],
  accommodation: ['relax'],
  beach: ['beach'],
  mountain: ['mountain'],
  nature: ['nature'],
  photography: ['photography'],
  shopping: ['shopping'],
  nightlife: ['nightlife'],
  adventure: ['adventure'],
  relax: ['relax'],
  'du-lich': ['culture'],
  'quan-an': ['food'],
  'bao-tang': ['culture'],
  'khach-san': ['relax'],
  bien: ['beach'],
  nui: ['mountain'],
  ho: ['nature'],
  'mua-sam': ['shopping'],
  'tham-quan': ['culture']
};

const normalizeVibeTags = (tags = [], category = '') => {
  const rawTags = Array.isArray(tags) ? tags : String(tags || '').split(',');
  const mapped = rawTags.flatMap((tag) => {
    const normalized = String(tag || '').trim();
    if (!normalized) return [];
    if (PREFERENCE_TAGS[normalized]) return [normalized];
    return CATEGORY_TO_VIBE_TAGS[normalized] || [];
  });

  String(category || '').split(/[.,_\s]+/).forEach((part) => {
    if (PREFERENCE_TAGS[part]) mapped.push(part);
    if (CATEGORY_TO_VIBE_TAGS[part]) mapped.push(...CATEGORY_TO_VIBE_TAGS[part]);
  });

  return [...new Set(mapped)].filter((tag) => PREFERENCE_TAGS[tag]);
};

const normalizeDestinationName = (value = '') => String(value)
  .normalize('NFD')
  .replace(/[\u0300-\u036f]/g, '')
  .replace(/đ/gi, 'd')
  .toLowerCase()
  .trim();

const matchesDestination = (dest, query) => normalizeDestinationName([
  dest.name, dest.region, dest.city, dest.province
].filter(Boolean).join(' ')).includes(query);

const getDestinationTemplate = (name) => TRENDING_DESTINATIONS.find((dest) => (
  normalizeDestinationName(dest.name) === normalizeDestinationName(name)
));

const normalizeExploreDestination = (loc, fallbackPlanCount = 0) => {
  const template = getDestinationTemplate(loc.name);
  const tags = normalizeVibeTags(loc.tags?.length ? loc.tags : template?.tags, loc.category);
  const planCount = Number(loc.planCount ?? loc.trips ?? fallbackPlanCount) || 0;
  const locationCost = Number(loc.estimatedCost ?? loc.estimated_cost ?? loc.avgCost ?? 0) || 0;
  return {
    ...template,
    ...loc,
    id: String(loc.id),
    image: destinationImage(loc.name, loc.imageUrl || loc.image_url || loc.image),
    planCount,
    trips: planCount,
    latitude: loc.latitude ?? loc.lat ?? template?.latitude,
    longitude: loc.longitude ?? loc.lng ?? template?.longitude,
    bestSeason: loc.bestSeason || template?.bestSeason || 'Quanh năm',
    avgCost: locationCost || template?.avgCost || 0,
    idealDays: loc.suggestedDuration || loc.suggested_duration || loc.idealDays || template?.idealDays || '2-4 giờ',
    tags: tags.length ? tags : ['culture'],
    description: loc.description || template?.description || loc.address || 'Địa điểm đang được đồng bộ từ khu vực quản trị.'
  };
};

const Explore = () => {
  const { t, locale } = usePreferences();
  const navigate = useNavigate();
  const [searchParams] = useSearchParams();
  const queryParam = searchParams.get('q') || '';
  const locationIdParam = searchParams.get('locationId') || '';
  const scope = `explore:${queryParam}`;
  const [searchQuery, setSearchQuery] = useDraft(scope, 'query', queryParam);
  const [activeTag, setActiveTag] = useDraft(scope, 'tag', 'all');
  const [searchResponse, setSearchResponse] = useState(null);
  const [hotDestinations, setHotDestinations] = useState(null);
  const [selectedDestination, setSelectedDestination] = useState(null);
  const [detailLoadingId, setDetailLoadingId] = useState(null);
  const dialogRef = useRef(null);
  const searchInputRef = useRef(null);
  const keyword = searchQuery.trim();
  const hasFilters = Boolean(keyword || activeTag !== 'all');
  const hasDestination = Boolean(selectedDestination);
  const highlights = selectedDestination ? destinationHighlights(selectedDestination.name) : null;

  useEffect(() => {
    let cancelled = false;
    locationService.getHotLocations(12).then((locations) => {
      if (cancelled) return;
      const destinations = locationService.mergeDestinationLocations(locations || []);
      setHotDestinations(destinations.map((loc) => normalizeExploreDestination(loc)));
    }).catch(() => {
      if (!cancelled) setHotDestinations([]);
    });
    return () => { cancelled = true; };
  }, []);

  useEffect(() => {
    const dialog = dialogRef.current;
    if (hasDestination && !dialog.open) dialog.showModal();
    if (!hasDestination && dialog.open) dialog.close();
  }, [hasDestination]);

  useEffect(() => {
    if (!locationIdParam) return undefined;

    let cancelled = false;
    const loadDestinationDetail = async () => {
      setDetailLoadingId(String(locationIdParam));
      try {
        const location = await locationService.getLocationById(locationIdParam);
        if (!cancelled) {
          const destinationName = queryParam || location.region || location.city || location.province || location.name;
          setSelectedDestination(normalizeExploreDestination({
            ...location,
            id: `destination-${String(locationIdParam)}`,
            primaryLocationId: String(locationIdParam),
            name: destinationName,
            region: location.region || destinationName
          }));
        }
      } catch (err) {
        console.error('Failed to load destination detail:', err);
      } finally {
        if (!cancelled) {
          setDetailLoadingId(null);
        }
      }
    };

    loadDestinationDetail();
    return () => {
      cancelled = true;
    };
  }, [locationIdParam, queryParam]);

  useEffect(() => {
    if (keyword.length < 3) return undefined;
    let cancelled = false;
    const timeout = setTimeout(async () => {
      try {
        const results = await locationService.searchDestinations(keyword);
        if (!cancelled) setSearchResponse({ keyword, items: results.map((loc) => normalizeExploreDestination(loc)) });
      } catch (err) {
        console.error('Destination search error:', err);
        if (!cancelled) setSearchResponse({ keyword, items: [] });
      }
    }, 500);

    return () => {
      cancelled = true;
      clearTimeout(timeout);
    };
  }, [keyword]);

  const activeSearch = keyword.length >= 3;
  const searchResults = activeSearch && searchResponse?.keyword === keyword ? searchResponse.items : null;
  const isSearching = activeSearch && searchResults === null;
  const normalizedKeyword = normalizeDestinationName(keyword);
  const matchingDestinations = searchResults?.length ? searchResults : (hotDestinations || []).filter(
    (dest) => matchesDestination(dest, normalizedKeyword)
  );
  const displayItems = matchingDestinations.filter(dest => (
    activeTag === 'all' || dest.tags.includes(activeTag)
  ));
  const isLoading = isSearching || (!hotDestinations && !searchResults?.length);

  const openDestinationDetail = async (dest) => {
    setSelectedDestination(dest);
    const detailId = dest?.primaryLocationId || dest?.locationId || dest?.id;
    if (!detailId || String(detailId).startsWith('destination-')) return;

    setDetailLoadingId(String(detailId));
    try {
      const location = await locationService.getLocationById(detailId);
      setSelectedDestination(current => current?.id === dest.id ? normalizeExploreDestination({
        ...dest,
        ...location,
        id: dest.id,
        primaryLocationId: detailId,
        name: dest.name,
        region: dest.region || location.region || dest.name
      }) : current);
    } catch (err) {
      console.error('Failed to refresh destination detail:', err);
    } finally {
      setDetailLoadingId(current => current === String(detailId) ? null : current);
    }
  };

  const handlePlanWithAI = (dest) => {
    if (!dest) return;
    const destName = dest.name;
    const destId = dest.primaryLocationId || dest.locationId || dest.id;
    const destRegion = dest.region || dest.city || dest.province || dest.name || '';
    
    const params = new URLSearchParams({
      destination: destName,
      locationId: destId,
      region: destRegion,
      preferences: dest.tags.join(',')
    });
    
    navigate(`/planner?${params.toString()}`);
  };

  const allTags = Object.entries(PREFERENCE_TAGS);

  const clearSearch = () => {
    setSearchQuery('');
    searchInputRef.current?.focus();
  };

  return (
    <Layout className="explore-page">
      <div className="explore-container">
        <header className="explore-hero">
          <figure className="explore-hero-scene">
            <img src="/images/destinations/ha-long.jpg" alt="" fetchPriority="high" />
            <figcaption><MapPin size={15} aria-hidden="true" />{t(" Vịnh Hạ Long, Quảng Ninh", " Hạ Long Bay, Quảng Ninh")}</figcaption>
          </figure>
          <div className="explore-hero-content">
            <h1>{t("Khám phá", "Explore")}<br />{t("điểm đến", "destinations")}</h1>
            <p>{t("Tìm cảm hứng cho chuyến đi tiếp theo.", "Find inspiration for your next trip.")}</p>
            <div className="explore-search-bar" role="search">
              <span className="explore-search-icon"><Search size={20} aria-hidden="true" /></span>
              <input
                ref={searchInputRef}
                type="search"
                aria-label={t("Tìm điểm đến", "Search destinations")}
                placeholder={t("Thử Đà Nẵng, Hội An…", "Try Đà Nẵng or Hội An…")}
                value={searchQuery}
                onChange={(event) => setSearchQuery(event.target.value)}
              />
              {searchQuery && (
                <button type="button" className="explore-search-clear" onClick={clearSearch} aria-label={t("Xóa từ khóa", "Clear search")}>
                  <X size={18} aria-hidden="true" />
                </button>
              )}
            </div>
          </div>
        </header>

        <section className="explore-results" aria-labelledby="explore-results-title">
          <div className="explore-filters" role="group" aria-label={t("Lọc theo sở thích", "Filter by interest")}>
            <button type="button" aria-pressed={activeTag === 'all'} onClick={() => setActiveTag('all')}>
              {t("Tất cả", "All")}
            </button>
            {allTags.map(([key, tag]) => (
              <button key={key} type="button" aria-pressed={activeTag === key} onClick={() => setActiveTag(key)}>
                {tag.label.slice(tag.label.indexOf(' ') + 1)}
              </button>
            ))}
          </div>

          <div className="explore-results-heading">
            <h2 id="explore-results-title">{hasFilters ? t('Kết quả khám phá', "Search results") : t('Điểm đến nổi bật', "Featured destinations")}</h2>
            {!isLoading && <span>{displayItems.length.toLocaleString(locale)}{t(" điểm đến", " destinations")}</span>}
          </div>

          {isLoading ? (
            <div className="explore-status" role="status">
              <LoaderCircle size={21} className="explore-spinner" aria-hidden="true" />
              {isSearching ? t('Đang tìm điểm đến…', "Searching for destinations…") : t('Đang tải điểm đến…', "Loading destinations…")}
            </div>
          ) : displayItems.length ? (
            <div className="explore-grid">
              {displayItems.map((dest, index) => (
                <article className="explore-card" key={dest.id}>
                  <h3 className="explore-card-heading">
                    <button type="button" className="explore-card-cover" onClick={() => openDestinationDetail(dest)} aria-label={`Xem ${dest.name}`}>
                      <img src={dest.image} alt="" loading={index < 2 ? 'eager' : 'lazy'} onError={handleImageError} />
                      <span className="explore-card-caption">
                        <span className="explore-card-name">{dest.name}</span>
                        <span className="explore-card-arrow"><ArrowUpRight size={21} aria-hidden="true" /></span>
                      </span>
                    </button>
                  </h3>
                  <div className="explore-card-body">
                    <p>{dest.description}</p>
                    <div className="explore-card-footer">
                      <span><Clock size={16} aria-hidden="true" /> {dest.idealDays}</span>
                      <button type="button" className="explore-card-action" onClick={() => handlePlanWithAI(dest)} aria-label={t(`Lên kế hoạch AI cho ${dest.name}`, `Plan a trip to ${dest.name} with AI`)}>
                        <Sparkles size={16} aria-hidden="true" />{t(" Lên kế hoạch AI", " Plan with AI")}
                      </button>
                    </div>
                  </div>
                </article>
              ))}
            </div>
          ) : (
            <div className="explore-status explore-empty">
              <Search size={26} aria-hidden="true" />
              <h3>{hasFilters ? t('Không tìm thấy điểm đến phù hợp', "No matching destinations") : t('Chưa có điểm đến để hiển thị', "No destinations to show")}</h3>
              {hasFilters && (
                <button type="button" onClick={() => { setActiveTag('all'); clearSearch(); }}>{t("Xóa bộ lọc", "Clear filters")}</button>
              )}
            </div>
          )}
        </section>

        <dialog
          ref={dialogRef}
          className="explore-modal-card"
          aria-labelledby="explore-modal-title"
          onClose={() => setSelectedDestination(null)}
          onClick={(event) => { if (event.target === event.currentTarget) event.currentTarget.close(); }}
        >
          {selectedDestination && (
            <div className="explore-modal-content">
              <div className="explore-modal-hero">
                <img
                  src={selectedDestination.image}
                  alt={selectedDestination.name}
                  className="explore-modal-img"
                  onError={handleImageError}
                />
                <button
                  type="button"
                  className="explore-modal-close"
                  onClick={() => dialogRef.current.close()}
                  aria-label={t("Đóng chi tiết điểm đến", "Close destination details")}
                >
                  <X size={18} />
                </button>
                <div className="explore-modal-title">
                  <h2 id="explore-modal-title">{selectedDestination.name}</h2>
                  {(selectedDestination.region || selectedDestination.city || selectedDestination.province || selectedDestination.address) && (
                    <div className="explore-modal-location">
                      <MapPin size={15} />
                      <span>
                        {selectedDestination.region || selectedDestination.city || selectedDestination.province || selectedDestination.address}
                      </span>
                    </div>
                  )}
                </div>
              </div>

              <div className="explore-modal-body">
                <p className="explore-modal-desc">{selectedDestination.description}</p>
                {highlights && (
                  <section className="explore-highlights">
                    <h3>{t("Những nơi không nên bỏ lỡ", "Places worth visiting")}</h3>
                    <ul>
                      {highlights.places.map(([name, description]) => (
                        <li key={name}>
                          <div><strong>{name}</strong><p>{description}</p></div>
                          <a
                            href={`https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(t(`${name}, ${highlights.destination}, Việt Nam`, `${name}, ${highlights.destination}, Vietnam`))}`}
                            target="_blank"
                            rel="noreferrer"
                            aria-label={t(`Xem ${name} trên bản đồ`, `See ${name} on the map`)}
                          >
                            <MapPin size={19} aria-hidden="true" />
                          </a>
                        </li>
                      ))}
                    </ul>
                    <a className="explore-highlight-source" href={highlights.source} target="_blank" rel="noreferrer">{t("Tham khảo thông tin du lịch", "Travel information")}</a>
                  </section>
                )}

                {selectedDestination.address && (
                  <div className="explore-modal-address">
                    <MapPin size={16} />
                    <span>{selectedDestination.address}</span>
                  </div>
                )}

                <div className="explore-modal-meta-grid">
                  <div className="explore-modal-meta-item">
                    <Sun size={17} />
                    <div>
                      <span>{t("Mùa đẹp", "Best season")}</span>
                      <strong>{selectedDestination.bestSeason}</strong>
                    </div>
                  </div>
                  <div className="explore-modal-meta-item">
                    <DollarSign size={17} />
                    <div>
                      <span>{t("Chi phí TB", "Average cost")}</span>
                      <strong>{selectedDestination.avgCost ? `${selectedDestination.avgCost.toLocaleString(locale)} ₫` : t('Chưa có dữ liệu', "No data available")}</strong>
                    </div>
                  </div>
                  <div className="explore-modal-meta-item">
                    <Clock size={17} />
                    <div>
                      <span>{t("Thời gian", "Visit duration")}</span>
                      <strong>{selectedDestination.idealDays}</strong>
                    </div>
                  </div>
                  <div className="explore-modal-meta-item">
                    <Users size={17} />
                    <div>
                      <span>{t("Kế hoạch", "Itineraries")}</span>
                      <strong>{selectedDestination.planCount.toLocaleString(locale)}</strong>
                    </div>
                  </div>
                </div>

                <div className="explore-modal-tags">
                  {selectedDestination.tags.map((tag) => (
                    <span key={tag}>{PREFERENCE_TAGS[tag].label}</span>
                  ))}
                </div>

                {(selectedDestination.category || selectedDestination.subcategory) && (
                  <div className="explore-modal-type">
                    {[selectedDestination.category, selectedDestination.subcategory].filter(Boolean).join(' / ')}
                  </div>
                )}

                <button
                  type="button"
                  className="explore-modal-action"
                  onClick={() => handlePlanWithAI(selectedDestination)}
                >
                  <Sparkles size={17} />
                  {t("Lên kế hoạch bằng AI", "Plan with AI")}
                </button>
                {detailLoadingId === String(selectedDestination.primaryLocationId || selectedDestination.locationId || selectedDestination.id) && (
                  <p className="explore-modal-loading" role="status">{t("Đang cập nhật thông tin…", "Updating information…")}</p>
                )}
              </div>
            </div>
          )}
        </dialog>
      </div>
    </Layout>
  );
};

export default Explore;
