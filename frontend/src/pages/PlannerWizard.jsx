import { toast } from '../services/toast';
import { usePreferences } from '../context/PreferencesContext';
import React, { useEffect, useMemo, useRef, useState } from 'react';
import Layout from '../Components/Layout/Layout';
import { useNavigate, useSearchParams } from 'react-router-dom';
import { motion, AnimatePresence } from 'framer-motion';
import {
  MapPin, Calendar, DollarSign, Sparkles, ChevronRight,
  ChevronLeft, Loader2, Save, Wand2, Tag, Users, Car, Plus, Minus, Check,
} from 'lucide-react';
import { locationService } from '../services/locationService';
import { itineraryService } from '../services/itineraryService';
import { friendService } from '../services/friendService';
import { useTrips } from '../context/TripContext';
import { useClearDraft, useDraft } from '../hooks/useDraft';
import DestinationPicker from './DestinationPicker';
import TripSetupForm from '../Components/Layout/TripSetupForm';
import PlannerIntro from '../Components/Layout/PlannerIntro';
import TimelineEditor from './TimelineEditor';
import MapComponent from '../Components/Map/MapComponent';
import { aiTripDates, aiPlanItems } from '../utils/aiPlan';
import { aiPlanDescription } from '../utils/aiPlanDetails';
import AiPlanOverview from '../Components/AiPlanOverview';
import './PlannerWizard.css';

const nullableCost = value => value == null || value === '' ? null : Number(value);
const isAccommodationStop = item => /khách sạn|khach san|hotel|hostel|resort|homestay|guest.?house|accommodation|nhà nghỉ|nha nghi|lưu trú|luu tru/i.test(`${item?.locationName || ''} ${item?.location?.name || ''} ${item?.location?.category || ''} ${item?.category || ''}`);
const stopName = item => item?.locationName || item?.location?.name || item?.customName || 'Điểm dừng';
const localTodayIso = () => { const now = new Date(); return `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(now.getDate()).padStart(2, '0')}`; };
const warningKey = warning => `${warning.day || 'all'}-${warning.locationId || warning.location || warning.reason}`;
const emptyList = [];
const emptyAcknowledgements = new Set();
const daysBetween = (startDate, endDate) => {
  if (!startDate || !endDate) return 0;
  return Math.max(0, Math.ceil((new Date(endDate) - new Date(startDate)) / (1000 * 60 * 60 * 24)) + 1);
};
const revisionNormalize = value => String(value || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().trim();
const revisionVisitKey = (item, dayNumber) => {
  const locationId = item?.locationId || item?.location?.id;
  if (locationId != null && /^\d+$/.test(String(locationId))) return `location:${String(locationId)}`;
  return `custom:${revisionNormalize(item?.customName || item?.locationName || item?.location?.name)}:${Number(dayNumber) || 1}`;
};
const hasCoordinates = location => Number.isFinite(Number(location?.lat ?? location?.latitude)) && Number.isFinite(Number(location?.lng ?? location?.longitude));
const locationIdentityKeys = entry => {
  const location = entry?.location || entry || {};
  const id = entry?.locationId ?? location.id ?? entry?.id;
  const externalId = location.externalId ?? location.external_id ?? entry?.externalId ?? entry?.external_id;
  return [id == null ? null : `id:${String(id)}`, externalId == null || externalId === '' ? null : `external:${String(externalId)}`].filter(Boolean);
};
const locationSuggestionKey = entry => locationIdentityKeys(entry).find(key => key.startsWith('external:')) || locationIdentityKeys(entry)[0];
const revisionMapLocation = (item, day, stopNumber) => {
  const location = item?.location || item || {};
  return {
    ...location,
    id: location.id || item?.locationId || item?.id,
    name: location.name || item?.locationName || item?.customName || 'Điểm dừng',
    address: location.address || item?.address,
    category: location.category || item?.category,
    rating: location.rating,
    reviewCount: location.reviewCount ?? location.ratingCount ?? location.reviewsCount,
    suggestedDuration: location.suggestedDuration || item?.durationMinutes,
    description: location.description,
    image: location.image || location.imageUrl,
    lat: location.lat ?? location.latitude,
    lng: location.lng ?? location.longitude,
    day: Number(day),
    stopNumber
  };
};

const PlannerWizard = () => {
  const { t } = usePreferences();
  const navigate = useNavigate();
  const [urlParams] = useSearchParams();
  const { addTrip, fetchTrips } = useTrips();
  const [lastSource, setLastSource] = useDraft('planner:ai', 'source', '');
  const source = urlParams.toString() || lastSource;
  const scope = `planner:ai:${source}`;
  useEffect(() => { if (urlParams.size) setLastSource(urlParams.toString()); }, [urlParams, setLastSource]);
  const clearDraft = useClearDraft(scope);
  const [step, setStep] = useDraft(scope, 'step', 1);
  const [loading, setLoading] = useDraft(scope, 'loading', false);
  const [saving, setSaving] = useDraft(scope, 'saving', false);

  // Step 1: Trip info - pre-fill destination from URL if available
  const sourceParams = useMemo(() => new URLSearchParams(source), [source]);
  const initialLocationId = sourceParams.get('locationId') || '';
  const initialSelectedLocationIds = useMemo(() => [...new Set((sourceParams.get('selectedLocationIds') || '').split(',').map(value => value.trim()).filter(value => /^\d+$/.test(value)))], [sourceParams]);
  const initialInfo = useMemo(() => {
    const params = sourceParams;
    const initialDestination = params.get('destination') || '';
    const initialBudget = params.get('budget') || '';
    const initialStartDate = params.get('startDate') || '';
    const initialEndDate = params.get('endDate') || '';
    const initialTravelerCount = Number(params.get('travelerCount') || 1);
    const initialTotalDays = Number(params.get('totalDays') || 3);
    const initialPrefs = (params.get('preferences') || '')
      .split(',')
      .map((p) => p.trim())
      .filter(Boolean);
    const initialRegion = params.get('region') || '';
    const initialStartLatitude = params.get('startLat');
    const initialStartLongitude = params.get('startLng');
    const initialStartLocation = initialStartLatitude?.trim() && initialStartLongitude?.trim() && Number.isFinite(Number(initialStartLatitude)) && Number.isFinite(Number(initialStartLongitude))
      ? { latitude: Number(initialStartLatitude), longitude: Number(initialStartLongitude), name: params.get('startName') || params.get('departure') || t('Nơi xuất phát', "Starting point"), address: params.get('departure') || params.get('startName') || t('Nơi xuất phát', "Starting point") }
      : null;

    return {
      destination: initialRegion || initialDestination,
      name: (initialRegion || initialDestination) ? t(`Du lịch ${initialRegion || initialDestination}`, `Trip to ${initialRegion || initialDestination}`) : '',
      startDate: initialStartDate,
      endDate: initialEndDate,
      totalDays: Number.isFinite(initialTotalDays) && initialTotalDays > 0 ? initialTotalDays : 3,
      budget: initialBudget,
      preferences: initialPrefs,
      travelerCount: Number.isInteger(initialTravelerCount) && initialTravelerCount > 0 ? initialTravelerCount : 1,
      departureTime: '08:00',
      maxStopsPerDay: 'auto',
      startLocation: initialStartLocation,
      transportMode: 'auto'
    };
  }, [sourceParams, t]);
  const [tripInfo, setTripInfo] = useDraft(scope, 'tripInfo', initialInfo);

  const [friendsList, setFriendsList] = useState([]);
  const [selectedFriendIds, setSelectedFriendIds] = useDraft(scope, 'friendIds', emptyList);

  useEffect(() => {
    friendService.getFriends().then(f => setFriendsList(f || [])).catch(() => { });
  }, []);

  // Step 2: Suggestions + selection
  const [suggestions, setSuggestions] = useDraft(scope, 'suggestions', emptyList);
  const [selectedLocations, setSelectedLocations] = useDraft(scope, 'selectedLocations', emptyList);
  const [preselectedLocationsLoading, setPreselectedLocationsLoading] = useState(initialSelectedLocationIds.length > 0 || Boolean(initialLocationId));

  // Step 3: Timeline plan
  const [_autoPlan, setAutoPlan] = useState(null);
  const [currentPlan, setCurrentPlan] = useDraft(scope, 'plan', null);
  const [planNotice, setPlanNotice] = useDraft(scope, 'planNotice', '');
  const [showEditTripInfo, setShowEditTripInfo] = useState(false);
  const [pendingAdjustment, setPendingAdjustment] = useDraft(scope, 'pendingAdjustment', null);
  const [adjustmentLoading, setAdjustmentLoading] = useDraft(scope, 'adjustmentLoading', false);
  const [optimizationLoading, setOptimizationLoading] = useState(false);
  const [optimizationPreview, setOptimizationPreview] = useState(null);
  const [optimizationFeedback, setOptimizationFeedback] = useState(null);
  const [showActualTimeAdjuster, setShowActualTimeAdjuster] = useState(false);
  const [actualTimeLoading, setActualTimeLoading] = useState(false);
  const [actualTimePreview, setActualTimePreview] = useState(null);
  const [actualTimeNotice, setActualTimeNotice] = useState(null);
  const [actualTimeForm, setActualTimeForm] = useState({ dayNumber: '1', itemIndex: '0', description: '' });
  const actualTimeRequestRef = useRef(false);
  const updateActualTimeForm = updater => {
    setActualTimeForm(previous => typeof updater === 'function' ? updater(previous) : updater);
    setActualTimePreview(null);
    setActualTimeNotice(null);
  };
  const optimizationRequestRef = useRef(false);
  const currentPlanRef = useRef(currentPlan);
  currentPlanRef.current = currentPlan;
  const [acknowledgedLongTravel, setAcknowledgedLongTravel] = useDraft(scope, 'acknowledgedLongTravel', emptyAcknowledgements);
  const [showRevision, setShowRevision] = useState(false);
  const [revisionDescription, setRevisionDescription] = useState('');
  const [revisionStates, setRevisionStates] = useState({});
  const [revisionPreview, setRevisionPreview] = useState(null);
  const [revisionLoading, setRevisionLoading] = useState(false);
  const [generationStatus, setGenerationStatus] = useState('');
  const [revisionDay, setRevisionDay] = useState('all');
  const [revisionActiveKey, setRevisionActiveKey] = useState(null);
  const [revisionFocusedLocation, setRevisionFocusedLocation] = useState(null);
  const [revisionAddedLocations, setRevisionAddedLocations] = useState([]);
  const revisionCloseRef = useRef(null);
  const autoRunStartedRef = useRef(null);

  useEffect(() => {
    if (!showRevision) return undefined;
    const previousOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    requestAnimationFrame(() => revisionCloseRef.current?.focus());
    const onKeyDown = event => {
      if (event.key === 'Escape') setShowRevision(false);
    };
    document.addEventListener('keydown', onKeyDown);
    return () => {
      document.body.style.overflow = previousOverflow;
      document.removeEventListener('keydown', onKeyDown);
    };
  }, [showRevision]);

  // Computed days from dates
  const { startDate, endDate } = tripInfo;
  const computeDays = () => daysBetween(startDate, endDate) || tripInfo.totalDays;

  useEffect(() => {
    const nextDays = daysBetween(startDate, endDate);
    if (nextDays) setTripInfo(prev => nextDays === prev.totalDays ? prev : { ...prev, totalDays: nextDays });
  }, [startDate, endDate, setTripInfo]);

  // Handle pre-selected location from Explore page
  useEffect(() => {
    let active = true;
    const fetchPreselectedLocation = async () => {
      const ids = [...new Set([...(initialLocationId ? [initialLocationId] : []), ...initialSelectedLocationIds])];
      if (!ids.length) { setPreselectedLocationsLoading(false); return; }
      setPreselectedLocationsLoading(true);
      try {
        const locations = (await Promise.all(ids.map(id => locationService.getLocationById(id).catch(() => null)))).filter(Boolean);
        if (!active) return;
        setSelectedLocations(previous => previous.length ? previous : locations);
        setSuggestions(previous => previous.length ? previous : locations);
        if (locations[0]) {
          setTripInfo(prev => prev.destination ? prev : ({ ...prev, destination: locations[0].region || locations[0].city || locations[0].name, name: prev.name || t(`Chuyến đi ${locations[0].name}`, `Trip to ${locations[0].name}`) }));
        }
      } catch (err) {
        console.error("Failed to fetch preselected locations:", err);
      } finally {
        if (active) setPreselectedLocationsLoading(false);
      }
    };
    fetchPreselectedLocation();
    return () => { active = false; };
  }, [initialLocationId, initialSelectedLocationIds, setSelectedLocations, setSuggestions, setTripInfo, t]);

  // Step 1: AI generates an initial editable plan
  const handleNextToStep2 = async (locationsOverride = null) => {
    if (loading) return;
    if (!tripInfo.startDate || !tripInfo.endDate) { toast.info(t('Hãy chọn ngày xuất phát và ngày kết thúc.', "Select a departure and return date.")); return; }
    if (tripInfo.startDate < localTodayIso()) { toast.error(t('Ngày xuất phát không thể trước ngày hiện tại.', "The departure date must be today or later.")); return; }
    try { aiTripDates(tripInfo.startDate, tripInfo.endDate, computeDays()); }
    catch (error) { toast.error(error.message); return; }
    if (!Number.isFinite(Number(tripInfo.budget || 0)) || Number(tripInfo.budget || 0) < 0) { toast.error(t('Ngân sách phải là số không âm.', "Enter a budget of zero or more.")); return; }
    if (!tripInfo.destination.trim()) {
      toast.info(t('Vui lòng nhập địa điểm bạn muốn đi!', "Enter a destination."));
      return;
    }

    await generatePlan(locationsOverride || selectedLocations);
  };

  const generatePlan = async (locations = []) => {
    if (loading) return;
    setLoading(true); setGenerationStatus('Đang dùng AI để phân tích địa điểm và sắp xếp lịch trình…');
    try {
      const travelerCount = Number(tripInfo.travelerCount);
      if (!Number.isInteger(travelerCount) || travelerCount < 1 || travelerCount > 100) throw new Error(t('Số người tham gia phải từ 1 đến 100.', "Enter a group size from 1 to 100."));
      if (!/^([01]\d|2[0-3]):[0-5]\d$/.test(String(tripInfo.departureTime || ''))) throw new Error(t('Giờ khởi hành phải theo định dạng HH:mm.', "Enter the departure time in HH:mm format."));
      if (tripInfo.maxStopsPerDay !== 'auto' && (!Number.isInteger(Number(tripInfo.maxStopsPerDay)) || Number(tripInfo.maxStopsPerDay) < 1 || Number(tripInfo.maxStopsPerDay) > 20)) throw new Error(t('Số điểm hoạt động mỗi ngày phải từ 1 đến 20.', "Enter 1 to 20 activities per day."));
      const start = tripInfo.startLocation;
      const hasValidStart = start && start.latitude != null && start.latitude !== '' && start.longitude != null && start.longitude !== ''
        && Number.isFinite(Number(start.latitude)) && Number(start.latitude) >= -90 && Number(start.latitude) <= 90
        && Number.isFinite(Number(start.longitude)) && Number(start.longitude) >= -180 && Number(start.longitude) <= 180;
      if (!hasValidStart) throw new Error(t('Hãy xác định vị trí khởi hành bằng GPS hoặc chọn thủ công trên bản đồ trước khi tạo lịch.', "Use GPS or select a starting point on the map to create an itinerary."));
      const selectedLocationIds = [];
      for (const location of locations) {
        const saved = /^\d+$/.test(String(location.id)) ? location : await locationService.createManual({
          name: location.name, address: location.address, region: tripInfo.destination,
          latitude: location.latitude ?? location.lat, longitude: location.longitude ?? location.lng,
          category: location.category, country: 'Vietnam'
        });
        if (!/^\d+$/.test(String(saved.id))) throw new Error(t(`Chưa lưu được địa điểm “${location.name}”. Hãy thử lại.`, `Could not save “${location.name}”. Try again.`));
        selectedLocationIds.push(String(saved.id));
      }
      const [plan, rankedSuggestionResult] = await Promise.all([locationService.getAutoPlan({
        region: tripInfo.destination.trim(), days: computeDays(), budget: getEffectiveBudget(),
        preferences: tripInfo.preferences, travelerCount,
        transportMode: tripInfo.transportMode, startDate: tripInfo.startDate, endDate: tripInfo.endDate,
        selectedLocationIds, departureTime: tripInfo.departureTime, maxStopsPerDay: tripInfo.maxStopsPerDay,
        startLocation: tripInfo.startLocation
      }), locationService.getSuggestions(tripInfo.destination.trim(), computeDays(), getEffectiveBudget(), tripInfo.preferences).catch(error => {
        console.warn('Planner suggestion ranking failed:', error.message);
        return { suggestions: [] };
      })]);
      if (!plan.days?.some(day => day.items?.length)) throw new Error(t('Chưa có dữ liệu địa điểm cho điểm đến này. Hãy thử lại sau.', "There are no places available for this destination yet. Try again later."));
      const stops = plan.days.flatMap(day => [...day.items, ...(day.unassignedItems || [])].map(item => item.location || item).filter(stop => stop && (stop.id || stop.name)));
      const uniqueStops = [...new Map(stops.map(stop => [String(stop.id || stop.name), stop])).values()];
      const rankedSuggestions = Array.isArray(rankedSuggestionResult?.suggestions) ? rankedSuggestionResult.suggestions : [];
      setSuggestions(previous => [...new Map([...previous, ...rankedSuggestions, ...uniqueStops]
        .filter(location => locationIdentityKeys(location).length)
        .map(location => [locationSuggestionKey(location), location])).values()]);
      setSelectedLocations(uniqueStops);
      setAutoPlan(plan);
      setCurrentPlan(plan);
      setAcknowledgedLongTravel(new Set());
      const recommendation = plan.recommendedStopsPerDay ? t(`AI gợi ý khoảng ${plan.recommendedStopsPerDay} điểm hoạt động mỗi ngày dựa trên thời lượng và thời gian di chuyển.`, `AI suggests about ${plan.recommendedStopsPerDay} activities per day based on trip length and travel time.`) : '';
      const isFallback = plan.generationMethod === 'rule-based';
      const methodNotice = isFallback
        ? t('Đang dùng chế độ dự phòng: dịch vụ AI chưa phản hồi, lịch trình được sắp xếp từ các địa điểm thực có sẵn.', 'The AI service didn’t respond. This itinerary uses the available places.')
        : t('Đã dùng AI để sắp xếp lịch trình.', 'AI arranged this itinerary.');
      setPlanNotice([methodNotice, !isFallback ? plan.description : '', recommendation].filter(Boolean).join(' '));
      setStep(3);
    } catch (error) {
      toast.error(error.response?.data?.message || error.message || t('Chưa lấy được dữ liệu địa điểm. Hãy thử lại.', 'Could not load places. Try again.'));
    } finally {
      setLoading(false);
      setGenerationStatus('');
    }
  };

  const handleNextToStep3 = () => generatePlan(selectedLocations);

  useEffect(() => {
    const token = urlParams.get('autoRunToken');
    if (urlParams.get('autoRun') !== '1' || !token || autoRunStartedRef.current === token || preselectedLocationsLoading) return;
    const storageKey = `plantravel:auto-run:${token}`;
    if (sessionStorage.getItem(storageKey)) return;
    sessionStorage.setItem(storageKey, 'started');
    autoRunStartedRef.current = token;
    handleNextToStep2(selectedLocations);
  }, [preselectedLocationsLoading, selectedLocations, urlParams]);

  const revisionEntries = currentPlan?.days?.flatMap(day => (day.items || []).map((item, index) => ({
    key: revisionVisitKey(item, day.dayNumber),
    uiKey: `revision:${day.dayNumber}:stop:${index + 1}`,
    day: day.dayNumber,
    item,
    name: stopName(item),
    category: item.location?.category || item.category || t('Điểm dừng', "Stop")
  }))) || [];
  const revisionDays = [...new Set(revisionEntries.map(entry => Number(entry.day)).filter(Number.isFinite))].sort((a, b) => a - b);
  const revisionMapEntries = (plan) => plan?.days?.flatMap(day => (day.items || []).map((item, index) => revisionMapLocation(item, day.dayNumber, index + 1))) || [];
  const currentRevisionMapLocations = revisionMapEntries(currentPlan);
  const previewRevisionMapLocations = revisionMapEntries(revisionPreview?.newPlan || currentPlan);
  const displayedRevisionLocations = revisionDay === 'all' ? previewRevisionMapLocations : previewRevisionMapLocations.filter(location => Number(location.day) === Number(revisionDay));
  const displayedCurrentRevisionLocations = revisionDay === 'all' ? currentRevisionMapLocations : currentRevisionMapLocations.filter(location => Number(location.day) === Number(revisionDay));
  const revisionAddedMapLocations = revisionAddedLocations.map((location, index) => revisionMapLocation({ ...location, location }, 1, displayedRevisionLocations.length + index + 1));
  const displayedRevisionLocationsWithAdded = [...displayedRevisionLocations, ...(!revisionPreview && (revisionDay === 'all' || Number(revisionDay) === 1) ? revisionAddedMapLocations : [])];
  const revisionLocationsWithCoordinates = displayedRevisionLocationsWithAdded.filter(hasCoordinates);
  const revisionCurrentWithCoordinates = displayedCurrentRevisionLocations.filter(hasCoordinates);
  const revisionActiveEntry = revisionEntries.find(entry => entry.uiKey === revisionActiveKey);
  const focusRevisionEntry = entry => {
    const location = revisionMapLocation(entry.item, entry.day, revisionEntries.filter(item => Number(item.day) === Number(entry.day)).indexOf(entry) + 1);
    if (hasCoordinates(location)) setRevisionFocusedLocation({ ...location, hasRealCoords: true });
  };
  const openRevision = () => {
    const next = {};
    revisionEntries.forEach(entry => { next[entry.uiKey] = 'normal'; });
    setRevisionStates(next);
    setRevisionDescription('');
    setRevisionPreview(null);
    setRevisionDay('all');
    setRevisionActiveKey(null);
    setRevisionFocusedLocation(null);
    setRevisionAddedLocations([]);
    setShowRevision(true);
  };
  const revisionExistingIds = new Set(revisionEntries.map(entry => String(entry.item?.locationId || entry.item?.location?.id || '')).filter(Boolean));
  const addRevisionLocation = location => {
    const id = location?.id == null ? '' : String(location.id);
    if (!id || revisionExistingIds.has(id) || revisionAddedLocations.some(item => String(item.id) === id)) return;
    setRevisionAddedLocations(previous => [...previous, location]);
    setRevisionPreview(null);
  };
  const removeRevisionLocation = locationId => {
    setRevisionAddedLocations(previous => previous.filter(item => String(item.id) !== String(locationId)));
    setRevisionPreview(null);
  };
  const requestRevision = async () => {
    if (revisionLoading || !currentPlan) return;
    if (!tripInfo.destination?.trim()) {
      toast.info(t('Vui lòng nhập địa điểm mới trước khi tạo lại kế hoạch.', 'Enter a new destination before regenerating.'));
      return;
    }
    setRevisionLoading(true); setGenerationStatus(t('Đang tạo bản xem trước theo yêu cầu đã chỉnh sửa…', 'Preparing a preview from your updated request…'));
    try {
      const statePriority = { normal: 1, similar: 2, keep: 3, drop: 4 };
      const statesForBackend = revisionEntries.reduce((result, entry) => {
        const state = revisionStates[entry.uiKey] || 'normal';
        if (!result[entry.key] || statePriority[state] > statePriority[result[entry.key]]) result[entry.key] = state;
        return result;
      }, {});
      const result = await locationService.reviseTrip({
        plan: currentPlan, region: tripInfo.destination, description: revisionDescription,
        preferences: tripInfo.preferences, states: statesForBackend, expectedUpdatedAt: currentPlan.revision?.expectedUpdatedAt || null,
        travelerCount: Number(tripInfo.travelerCount) || 1, departureTime: tripInfo.departureTime,
        startLocation: tripInfo.startLocation, addedLocationIds: revisionAddedLocations.map(location => String(location.id)), maxStopsPerDay: tripInfo.maxStopsPerDay === 'auto' ? 8 : Number(tripInfo.maxStopsPerDay),
        transportMode: tripInfo.transportMode, budget: getEffectiveBudget()
      });
      setRevisionPreview(result);
    } catch (error) {
      toast.error(error.response?.data?.message || t('Không thể tạo bản xem trước lập lại lịch trình. Lịch hiện tại vẫn được giữ.', "Could not preview the revised itinerary. Your current itinerary is still available."));
    } finally {
      setRevisionLoading(false);
      setGenerationStatus('');
    }
  };
  const applyRevision = () => {
    if (!revisionPreview?.newPlan) return;
    setCurrentPlan(revisionPreview.newPlan);
    const locations = revisionPreview.newPlan.days.flatMap(day => (day.items || []).map(item => item.location || item).filter(item => item?.id || item?.name));
    setSelectedLocations([...new Map(locations.map(item => [String(item.id || item.name), item])).values()]);
    const method = revisionPreview.newPlan.generationMethod === 'rule-based' ? t(' theo bộ quy tắc dự phòng', ' using fallback rules') : t(' bằng AI', ' with AI');
    setPlanNotice(t(`Đã áp dụng bản lập lại${method}: giữ ${revisionPreview.diff.kept.length}, thêm ${revisionPreview.diff.added.length}, bỏ ${revisionPreview.diff.removed.length} điểm.`, `Revision applied${method}: kept ${revisionPreview.diff.kept.length}, added ${revisionPreview.diff.added.length}, and removed ${revisionPreview.diff.removed.length} stops.`));
    setGenerationStatus('');
    setShowRevision(false); setRevisionPreview(null);
  };

  const getEffectiveBudget = () => {
    if (tripInfo.budget !== '') return Number(tripInfo.budget);
    return null;
  };

  const previewWarningAdjustment = async (warning, action) => {
    if (!currentPlan || adjustmentLoading) return;
    const matchingItem = (currentPlan.days?.[Number(warning.day) - 1]?.items || []).find(item => {
      const id = item.locationId || item.location?.id;
      const name = item.locationName || item.location?.name || item.customName;
      return warning.locationId != null ? String(id) === String(warning.locationId) : name === warning.location;
    });
    if (!matchingItem) return;
    setAdjustmentLoading(true);
    try {
      const revised = await locationService.reviseAutoPlan({
        plan: currentPlan,
        action,
        dayNumber: Number(warning.day),
        locationId: matchingItem.locationId || matchingItem.location?.id || null,
        locationName: matchingItem.locationName || matchingItem.location?.name || matchingItem.customName || null,
        travelerCount: Number(tripInfo.travelerCount) || 1,
        departureTime: tripInfo.departureTime,
        startLocation: tripInfo.startLocation,
        maxStopsPerDay: tripInfo.maxStopsPerDay === 'auto' ? 8 : Number(tripInfo.maxStopsPerDay),
        transportMode: currentPlan.transportMode || tripInfo.transportMode,
        budget: getEffectiveBudget()
      });
      setPendingAdjustment({ plan: revised, warning, action, itemName: matchingItem.locationName || matchingItem.location?.name || matchingItem.customName });
    } catch (error) {
      toast.error(error.response?.data?.message || error.message || t('Không thể tính trước phương án điều chỉnh.', "Could not preview the adjustment."));
    } finally {
      setAdjustmentLoading(false);
    }
  };

  const applyWarningAdjustment = () => {
    if (!pendingAdjustment?.plan) return;
    const revisedPlan = pendingAdjustment.plan;
    setCurrentPlan(revisedPlan);
    const revisedLocations = revisedPlan.days.flatMap(day => [...day.items, ...(day.unassignedItems || [])].map(item => item.location || item).filter(location => location && (location.id || location.name)));
    setSelectedLocations([...new Map(revisedLocations.map(location => [String(location.id || location.name), location])).values()]);
    setPendingAdjustment(null);
  };

  const optimizeCurrentPlan = async () => {
    if (!currentPlan || optimizationRequestRef.current) return;
    const snapshot = currentPlan;
    const fingerprint = JSON.stringify(snapshot);
    optimizationRequestRef.current = true;
    setOptimizationLoading(true);
    setOptimizationPreview(null);
    setOptimizationFeedback(null);
    setPlanNotice('');
    try {
      const result = await locationService.optimizeAutoPlan({
        plan: snapshot,
        region: tripInfo.destination,
        days: snapshot.days?.length || computeDays(),
        travelerCount: Number(tripInfo.travelerCount) || 1,
        departureTime: tripInfo.departureTime || snapshot.departureTime || '08:00',
        startLocation: tripInfo.startLocation || snapshot.startLocation || null,
        maxStopsPerDay: tripInfo.maxStopsPerDay === 'auto' ? 8 : Number(tripInfo.maxStopsPerDay),
        transportMode: snapshot.transportMode || tripInfo.transportMode || 'auto',
        budget: getEffectiveBudget(),
        preferences: tripInfo.preferences || []
      });
      if (JSON.stringify(currentPlanRef.current) !== fingerprint) {
        setPlanNotice(t('Lịch trình đã thay đổi trong lúc tối ưu. Kết quả cũ bị bỏ; hãy chạy lại trên bản mới.', 'The itinerary changed while optimization was running. The stale result was discarded; run it again on the latest plan.'));
        return;
      }
      if (!result?.plan || !result.changed) {
        if (result?.plan) {
          setOptimizationPreview({ plan: result.plan, changes: [], conflicts: result.conflicts || [],
            warnings: result.warnings || result.plan.warnings || [], warningSummary: result.warningSummary || null, fingerprint,
            routeEstimateCount: result.routeEstimateCount || 0, unchanged: true });
          setPlanNotice(result.conflicts?.length
            ? t(`Lịch hiện tại vẫn được giữ nguyên; ${result.conflicts.length} xung đột được liệt kê trong bản xem trước.`, `The current itinerary stays unchanged; ${result.conflicts.length} conflicts are listed in the preview.`)
            : t('Lịch hiện tại vẫn phù hợp, không cần đổi giờ hoặc thứ tự.', 'The current itinerary still fits; no time or order changes are needed.'));
        } else {
          setOptimizationFeedback(null);
          setPlanNotice(t('Không tìm thấy thay đổi khả thi. Lịch trình hiện tại được giữ nguyên.', 'No feasible improvement was found. The current itinerary was kept.'));
        }
        return;
      }
      setOptimizationPreview({ plan: result.plan, changes: result.changes || [], conflicts: result.conflicts || [],
        warnings: result.warnings || result.plan.warnings || [], warningSummary: result.warningSummary || null,
        fingerprint, routeEstimateCount: result.routeEstimateCount || 0 });
    } catch (error) {
      setPlanNotice(error.response?.data?.message || error.message || t('Không thể tối ưu lịch trình lúc này. Lịch hiện tại vẫn được giữ nguyên.', 'Could not optimize the itinerary. Your current plan was kept.'));
    } finally {
      optimizationRequestRef.current = false;
      setOptimizationLoading(false);
    }
  };

  const applyOptimizationPreview = () => {
    if (!optimizationPreview) return;
    if (JSON.stringify(currentPlanRef.current) !== optimizationPreview.fingerprint) {
      setOptimizationPreview(null);
      setPlanNotice(t('Lịch trình đã được chỉnh sửa sau khi xem trước. Phương án cũ không được áp dụng; hãy tối ưu lại.', 'The itinerary changed after this preview. The stale proposal was not applied; optimize again.'));
      return;
    }
    setCurrentPlan(optimizationPreview.plan);
    setOptimizationFeedback(null);
    setPlanNotice(t('Đã áp dụng phương án tối ưu. Các giờ bạn đã khóa được giữ nguyên; xung đột còn lại được đánh dấu trong lịch.', 'Optimization applied. Your locked times were preserved; remaining conflicts are marked in the itinerary.'));
    setOptimizationPreview(null);
  };

  const requestActualTimeAdjustment = async event => {
    event?.preventDefault();
    if (!currentPlan || actualTimeRequestRef.current) return;
    const snapshot = currentPlan;
    const fingerprint = JSON.stringify(snapshot);
    actualTimeRequestRef.current = true;
    setActualTimeLoading(true);
    setActualTimePreview(null);
    setActualTimeNotice(null);
    try {
      const result = await locationService.adjustAutoPlanToActualTime({
        plan: snapshot,
        adjustment: { dayNumber: Number(actualTimeForm.dayNumber), itemIndex: Number(actualTimeForm.itemIndex), description: actualTimeForm.description.trim() },
        travelerCount: Number(tripInfo.travelerCount) || 1,
        maxStopsPerDay: tripInfo.maxStopsPerDay === 'auto' ? 8 : Number(tripInfo.maxStopsPerDay),
        transportMode: snapshot.transportMode || tripInfo.transportMode || 'auto',
        startLocation: tripInfo.startLocation || snapshot.startLocation || null,
        budget: getEffectiveBudget()
      });
      if (JSON.stringify(currentPlanRef.current) !== fingerprint) {
        setActualTimeNotice(t('Lịch đã đổi trong lúc tính lại. Phương án cũ bị bỏ; hãy gửi yêu cầu trên lịch mới.', 'The itinerary changed during recalculation. The stale proposal was discarded; submit again on the latest plan.'));
        return;
      }
      if (!result?.plan || !result.changed) {
        setActualTimeNotice(t('Lịch hiện tại vẫn phù hợp; chưa có thay đổi cần áp dụng.', 'The current itinerary still works; there is no useful change to apply.'));
        return;
      }
      setActualTimePreview({ ...result, fingerprint, scenario: actualTimeForm.scenario });
    } catch (error) {
      setActualTimeNotice(error.response?.data?.message || error.message || t('Không thể tính lại lịch lúc này. Lịch hiện tại vẫn được giữ.', 'Could not recalculate the itinerary. Your current plan was kept.'));
    } finally {
      actualTimeRequestRef.current = false;
      setActualTimeLoading(false);
    }
  };

  const applyActualTimePreview = () => {
    if (!actualTimePreview) return;
    if (JSON.stringify(currentPlanRef.current) !== actualTimePreview.fingerprint) {
      setActualTimePreview(null);
      setActualTimeNotice(t('Lịch đã được sửa sau khi xem trước. Phương án cũ không được áp dụng; hãy tính lại.', 'The itinerary changed after preview. The stale proposal was not applied; recalculate it.'));
      return;
    }
    setCurrentPlan(actualTimePreview.plan);
    setActualTimeNotice(actualTimePreview.summary);
    setActualTimePreview(null);
  };

  const saveManualPlan = async () => {

    const itinerary = await itineraryService.create({
      name: tripInfo.name || t(`Du lịch ${tripInfo.destination}`, `Trip to ${tripInfo.destination}`),
      destination: tripInfo.destination,
      startDate: tripInfo.startDate || null,
      endDate: tripInfo.endDate || null,
      totalDays: computeDays(),
      budget: getEffectiveBudget(),
      travelerCount: Number(tripInfo.travelerCount) || 1,
      transportMode: tripInfo.transportMode || 'auto',
      startLocation: tripInfo.startLocation?.address || tripInfo.startLocation?.name || null,
      startLocationId: /^\d+$/.test(String(tripInfo.startLocation?.id || '')) ? tripInfo.startLocation.id : null,
      startLocationLatitude: tripInfo.startLocation?.latitude ?? null,
      startLocationLongitude: tripInfo.startLocation?.longitude ?? null,
      departureTime: tripInfo.departureTime,
      maxStopsPerDay: tripInfo.maxStopsPerDay === 'auto' ? 8 : Number(tripInfo.maxStopsPerDay),
      costScope: 'GROUP',

      preferences: tripInfo.preferences,
      packingItems: [],
      collaboratorIds: selectedFriendIds,
      description: null,
      items: selectedLocations
        .filter((loc) => loc?.id)
        .map((loc) => ({ locationId: loc.id }))
    });

    return itinerary;
  };

  const saveAIPlan = async (finalPlan) => {
    const dates = aiTripDates(tripInfo.startDate, tripInfo.endDate, computeDays());
    const allItems = aiPlanItems(finalPlan, dates.startDate);


    const itinerary = await itineraryService.create({
      name: tripInfo.name || finalPlan?.planName || t(`Du lịch ${tripInfo.destination}`, `Trip to ${tripInfo.destination}`),
      destination: tripInfo.destination,
      startDate: dates.startDate,
      endDate: dates.endDate,
      totalDays: computeDays(),
      budget: getEffectiveBudget(),
      travelerCount: Number(tripInfo.travelerCount) || 1,
      transportMode: finalPlan?.transportMode || tripInfo.transportMode || 'auto',
      startLocation: tripInfo.startLocation?.address || tripInfo.startLocation?.name || null,
      startLocationId: /^\d+$/.test(String(tripInfo.startLocation?.id || '')) ? tripInfo.startLocation.id : null,
      startLocationLatitude: tripInfo.startLocation?.latitude ?? null,
      startLocationLongitude: tripInfo.startLocation?.longitude ?? null,
      departureTime: tripInfo.departureTime,
      maxStopsPerDay: tripInfo.maxStopsPerDay === 'auto' ? 8 : Number(tripInfo.maxStopsPerDay),
      costScope: 'GROUP',
      costTransport: nullableCost(finalPlan?.costSummary?.transport ?? finalPlan?.costAllocation?.transport),
      costMeals: nullableCost(finalPlan?.costSummary?.meals ?? finalPlan?.costAllocation?.meals),
      costAttractions: nullableCost(finalPlan?.costSummary?.attractions ?? finalPlan?.costAllocation?.attractions),
      costAccommodation: nullableCost(finalPlan?.costSummary?.accommodation ?? finalPlan?.costAllocation?.accommodation),
      costContingency: nullableCost(finalPlan?.costSummary?.contingency ?? finalPlan?.costAllocation?.contingency),
      costEstimates: finalPlan?.costEstimates || { isEstimated: true, unknownCategories: [], currency: 'VND' },

      preferences: tripInfo.preferences,
      packingItems: [],
      collaboratorIds: selectedFriendIds,
      description: aiPlanDescription({ ...finalPlan, costAllocation: null }) + (finalPlan?.warnings?.length ? `\n\nCảnh báo cần xác nhận:\n${finalPlan.warnings.map(item => t(`Ngày ${item.day}: ${item.reason}`, `Day ${item.day}: ${item.reason}`)).join('\n')}` : ''),
      plannerProof: finalPlan.plannerProof || '',
      items: allItems
    });

    return itinerary;
  };

  // Save itinerary
  const handleSave = async (finalPlan) => {
    if (saving) return;
    setSaving(true);
    try {
      const hasAIPlan = Boolean(finalPlan?.days?.length);
      const itinerary = hasAIPlan ? await saveAIPlan(finalPlan) : await saveManualPlan();
      if (itinerary) {
        addTrip(itinerary);
      }
      await fetchTrips();
      clearDraft();
      setLastSource(current => current === source ? '' : current);
      navigate(`/trip/${itinerary.id}`);
    } catch (error) {
      console.error('Save error:', error);
      const detail = error.response?.data?.message || error.response?.data?.error || error.message;
      toast.error(detail ? t(`Không thể lưu kế hoạch: ${detail}`, `Could not save the itinerary: ${detail}`) : t('Có lỗi khi lưu. Vui lòng thử lại.', "Something went wrong while saving. Try again."));
    } finally {
      setSaving(false);
    }
  };

  const handleLongTravelAction = (warning, action) => {
    const key = warningKey(warning);
    if (action === 'continue') setAcknowledgedLongTravel(previous => new Set([...previous, key]));
    if (action === 'change_dates') { setCurrentPlan(null); setAutoPlan(null); setStep(1); }
    if (action === 'change_locations') setStep(2);
    if (action === 'cancel') { setCurrentPlan(null); setStep(1); }
  };

  const visiblePlanWarnings = (() => {
    const warnings = (currentPlan?.warnings || []).filter(warning => !warning.location || warning.longTravel);
    return [...new Map(warnings.map(warning => [
      warning.longTravel ? `long-travel-${warning.day || 'all'}-${warning.reason}` : warningKey(warning),
      warning
    ])).values()];
  })();

  return (
    <Layout>
      <div className="wizard-container">
        {step > 1 && <header className="wizard-result-heading"><h1>{step === 2 ? t('Chọn những điểm muốn ghé.', "Pick the places you want to visit.") : t('Hành trình của bạn.', "Your itinerary.")}</h1><p>{tripInfo.destination}{t(" · Mỗi điểm dừng đều có thể điều chỉnh.", " · You can adjust each stop.")}</p></header>}
        {generationStatus && (
          <div className="card" role="status" aria-live="polite" style={{ padding: '0.75rem 1rem', marginBottom: '1rem' }}>
            <Loader2 size={16} className="animate-spin" aria-hidden="true" /> {generationStatus}
          </div>
        )}
        {/* Progress Steps */}
        <div className="wizard-progress">
          {[
            { num: 1, label: t('Thông tin', "Trip details"), icon: MapPin },
            { num: 2, label: t('Chọn địa điểm', "Choose places"), icon: Sparkles },
            { num: 3, label: t('Lịch trình', "Itinerary"), icon: Calendar }
          ].map(({ num, label, icon: Icon }) => (
            <div key={num} className={`wizard-step-indicator ${step >= num ? 'active' : ''} ${step === num ? 'current' : ''}`}>
              <div className="wizard-step-circle">
                {step > num ? <Check size={18} /> : <Icon size={18} />}
              </div>
              <span className="wizard-step-label">{label}</span>
              {num < 3 && <ChevronRight size={16} className="wizard-step-arrow" />}
            </div>
          ))}
        </div>

        {/* Step Content */}
        <AnimatePresence mode="wait">
          {step === 1 && (
            <motion.div
              key="step1"
              initial={{ opacity: 0, x: 30 }}
              animate={{ opacity: 1, x: 0 }}
              exit={{ opacity: 0, x: -30 }}
              className="wizard-step-content planner-start-layout"
            >
              <PlannerIntro destination={tripInfo.destination} />
              <form className="wizard-form-card planner-start-form" onSubmit={event => { event.preventDefault(); handleNextToStep2(); }}>
                <header className="wizard-setup-heading"><h2>{t("Bắt đầu hành trình", "Start your trip")}</h2><p>{t("Chọn điểm đến, ngày đi và bạn cùng lập kế hoạch.", "Choose where to go, when to travel, and who to plan with.")}</p></header>
                <TripSetupForm info={tripInfo} onChange={setTripInfo} friends={friendsList} selectedFriendIds={selectedFriendIds} onFriendsChange={setSelectedFriendIds} />
                <footer className="wizard-setup-footer"><button type="button" className="btn btn-outline" onClick={() => navigate(`/planner/map?destination=${encodeURIComponent(tripInfo.destination)}`)}><MapPin size={16} />{t(" Tự lập lịch trình", " Plan manually")}</button><button className="btn btn-primary" disabled={loading}>{loading ? <Loader2 size={16} className="animate-spin" /> : <Wand2 size={16} />} {loading ? t('Đang lấy địa điểm và lập lịch…', "Finding places and building your itinerary…") : t('Tạo lịch trình', "Create itinerary")} <ChevronRight size={16} /></button></footer>
              </form>
            </motion.div>
          )}

          {step === 2 && (
            <motion.div
              key="step2"
              initial={{ opacity: 0, x: 30 }}
              animate={{ opacity: 1, x: 0 }}
              exit={{ opacity: 0, x: -30 }}
              className="wizard-step-content"
            >
              <DestinationPicker
                suggestions={suggestions}
                selectedLocations={selectedLocations}
                onSelect={(loc) => setSelectedLocations(prev => {
                  const exists = prev.some((l) => String(l._clientKey || l.id) === String(loc._clientKey || loc.id));
                  if (exists) return prev;
                  return [...prev, loc];
                })}
                onDeselect={(locId) => setSelectedLocations(prev => prev.filter(l => String(l._clientKey || l.id) !== String(locId)))}
                destination={tripInfo.destination}
              />
              <div className="wizard-nav-buttons">
                <button onClick={() => setStep(1)} className="btn btn-outline wizard-back-btn">
                  <ChevronLeft size={18} />{t(" Quay lại", " Back")}
                </button>
                <button
                  onClick={handleNextToStep3}
                  disabled={loading || selectedLocations.length === 0}
                  className="btn btn-primary wizard-next-btn"
                >
                  {loading ? (
                    <><Loader2 className="animate-spin" size={18} />{t(" AI đang tạo lịch trình...", " AI is building your itinerary…")}</>
                  ) : (
                    <>{t("Tạo lại lịch trình ", "Regenerate itinerary ")}<ChevronRight size={18} /></>
                  )}
                </button>
              </div>
            </motion.div>
          )}

          {step === 3 && (
            <motion.div
              key="step3"
              initial={{ opacity: 0, x: 30 }}
              animate={{ opacity: 1, x: 0 }}
              exit={{ opacity: 0, x: -30 }}
              className="wizard-step-content"
            >
              <div className="wizard-nav-buttons" style={{ justifyContent: 'flex-start', marginBottom: '.75rem' }}>
                <button type="button" className="btn btn-outline" onClick={() => { setShowActualTimeAdjuster(value => !value); setActualTimePreview(null); setActualTimeNotice(null); }} aria-expanded={showActualTimeAdjuster}>
                  {t('Điều chỉnh theo giờ thực tế', 'Adjust for actual timing')}
                </button>
                <button type="button" className="btn btn-primary" onClick={optimizeCurrentPlan} disabled={optimizationLoading || adjustmentLoading} aria-busy={optimizationLoading}>
                  {optimizationLoading ? <Loader2 size={16} className="animate-spin" /> : <Sparkles size={16} />}
                  {optimizationLoading ? t(' Đang tối ưu lịch…', ' Optimizing itinerary…') : t(' Tối ưu lịch trình', ' Optimize itinerary')}
                </button>
              </div>
              {showActualTimeAdjuster && <section className="card actual-time-adjuster" aria-label={t('Điều chỉnh lịch theo giờ thực tế', 'Adjust itinerary for actual timing')}>
                <h3>{t('Điều gì đã thay đổi?', 'What changed?')}</h3>
                <p>{t('Mô tả điều đã thay đổi hoặc điểm bạn muốn ưu tiên. AI sẽ hiểu câu của bạn rồi sắp lại phần lịch còn lại; ngày trước và điểm trước mốc vẫn được giữ nguyên.', 'Describe what changed or which stop you prefer. AI will interpret your request and rearrange the remaining schedule; earlier days and stops before the anchor stay unchanged.')}</p>
                <form onSubmit={requestActualTimeAdjustment}>
                  <label>{t('Ngày', 'Day')}<select disabled={actualTimeLoading} value={actualTimeForm.dayNumber} onChange={event => updateActualTimeForm(previous => ({ ...previous, dayNumber: event.target.value, itemIndex: '0' }))}>{(currentPlan?.days || []).map((day, index) => <option key={day.dayNumber || index} value={index + 1}>{t(`Ngày ${index + 1}`, `Day ${index + 1}`)}</option>)}</select></label>
                  <label>{t('Điểm mặc định nếu câu chưa nêu điểm', 'Default stop if not named in your message')}<select disabled={actualTimeLoading} value={actualTimeForm.itemIndex} onChange={event => updateActualTimeForm(previous => ({ ...previous, itemIndex: event.target.value }))}>{(currentPlan?.days?.[Number(actualTimeForm.dayNumber) - 1]?.items || []).map((item, index) => <option key={`${item.locationId || item.location?.id || item.locationName}-${index}`} value={index}>{item.locationName || item.location?.name || item.customName || t('Địa điểm', 'Place')} · {item.startTime || t('chưa đặt giờ', 'unscheduled')}</option>)}</select></label>
                  <label className="actual-time-description">{t('Tình huống hoặc mong muốn', 'Situation or preference')}<textarea disabled={actualTimeLoading} rows={3} maxLength={500} value={actualTimeForm.description} onChange={event => updateActualTimeForm(previous => ({ ...previous, description: event.target.value }))} placeholder={t('Ví dụ: Trễ 30 phút; tôi thích điểm thứ 3; không thích điểm này; đến điểm thứ 2 lúc 14:00; không thể đến điểm này.', 'For example: I am 30 minutes late; I like stop 3; I do not like this stop; reach stop 2 at 2 pm; I cannot visit this stop.')} required /></label>
                  <button type="submit" className="btn btn-primary" disabled={actualTimeLoading || !actualTimeForm.description.trim() || !currentPlan?.days?.[Number(actualTimeForm.dayNumber) - 1]?.items?.length} aria-busy={actualTimeLoading}>{actualTimeLoading ? <Loader2 size={16} className="animate-spin" /> : null}{actualTimeLoading ? t('Đang phân tích và sắp lại…', 'Understanding and rescheduling…') : t('Xem trước lịch mới', 'Preview updated itinerary')}</button>
                </form>
                {actualTimeNotice && <p className="actual-time-notice" role="status">{actualTimeNotice}</p>}
                {actualTimePreview && <div className="actual-time-preview" aria-live="polite">
                  <strong>{actualTimePreview.summary}</strong>
                  <ol>{actualTimePreview.plan.days[Number(actualTimeForm.dayNumber) - 1]?.items.map((item, index) => <li key={`${item.locationId || item.location?.id || item.locationName}-${index}`}><b>{item.startTime || t('Chưa xếp giờ', 'Time unavailable')}–{item.endTime || '—'}</b> · {item.locationName || item.location?.name || item.customName || t('Địa điểm', 'Place')} · {item.durationMinutes ? t(`${item.durationMinutes} phút`, `${item.durationMinutes} min`) : t('thời lượng chưa rõ', 'duration unknown')}{item.travelMinutesFromPrevious != null && <small> · {t('Di chuyển: ', 'Travel: ')}{item.travelMinutesFromPrevious}{t(' phút', ' min')}{item.travelIsEstimated && t(' (ước tính)', ' (estimated)')}</small>}{item.scheduleConflict && <span> · {t('Cần kiểm tra: ', 'Please check: ')}{item.scheduleConflict}</span>}</li>)}</ol>
                  {actualTimePreview.changes?.length > 0 && <ul className="actual-time-change-list">{actualTimePreview.changes.map((change, index) => <li key={`${change.name}-${index}`}><strong>{change.reordered ? t('Đổi thứ tự', 'Order changed') : t('Đổi giờ', 'Time changed')}</strong> · {change.name}: {change.fromStart || t('chưa đặt giờ', 'unscheduled')} → {change.toStart || t('chưa xếp được', 'unscheduled')} — {change.reason}</li>)}</ul>}
                  {actualTimePreview.skipped?.map((item, index) => <p key={`skip-${index}`}><strong>{t('Có thể bỏ qua:', 'May skip:')}</strong> {item.name} — {item.reason}</p>)}
                  {actualTimePreview.missingData?.length > 0 && <p>{actualTimePreview.missingData.join(' ')}</p>}
                  <div className="wizard-nav-buttons"><button type="button" className="btn btn-primary" onClick={applyActualTimePreview}>{t('Áp dụng lịch này', 'Apply this itinerary')}</button><button type="button" className="btn btn-outline" onClick={() => { setActualTimePreview(null); setActualTimeNotice(t('Lịch hiện tại được giữ nguyên.', 'The current itinerary was kept.')); }}>{t('Giữ lịch hiện tại', 'Keep current itinerary')}</button></div>
                </div>}
              </section>}
              {planNotice && <p role="status" className="card" style={{ padding: '1rem', marginBottom: '1rem' }}>{planNotice}</p>}
              {optimizationFeedback && <section className="card" style={{ padding: '1rem', marginBottom: '1rem' }} aria-label={t('Xung đột chưa giải quyết', 'Unresolved conflicts')}>
                <ul>{optimizationFeedback.map((conflict, index) => <li key={`${conflict.day}-${conflict.name}-${index}`}>{t(`Ngày ${conflict.day}`, `Day ${conflict.day}`)} · {conflict.name}: {conflict.reason} {conflict.suggestion}</li>)}</ul>
              </section>}
              {optimizationPreview && <section className="card" style={{ padding: '1rem', marginBottom: '1rem', border: '1px solid var(--color-primary, #6f7f57)' }} aria-label={t('Xem trước tối ưu lịch trình', 'Itinerary optimization preview')}>
                <strong>{t('Xem trước phương án tối ưu', 'Preview optimization')}</strong>
                <p>{optimizationPreview.unchanged
                  ? t('Lịch hiện tại vẫn được giữ nguyên vì chưa có cách cải thiện khả thi. Các xung đột còn lại được liệt kê bên dưới.', 'The current itinerary stays unchanged because no feasible improvement was found. Remaining conflicts are listed below.')
                  : optimizationPreview.changes.some(change => change.removed)
                    ? t(`Đề xuất điều chỉnh ${optimizationPreview.changes.length} điểm; ${optimizationPreview.changes.filter(change => change.removed).length} điểm không thể xếp trong ngày cuối sẽ được lược bỏ nếu bạn áp dụng.`, `The proposal changes ${optimizationPreview.changes.length} stops; ${optimizationPreview.changes.filter(change => change.removed).length} infeasible final-day stops will be removed if you apply it.`)
                    : t(`Đề xuất thay đổi ${optimizationPreview.changes.length} điểm về thứ tự, ngày hoặc giờ. Không có địa điểm nào bị xóa; xem lại trước khi áp dụng.`, `The proposal changes the order, day, or time of ${optimizationPreview.changes.length} stops. No locations are removed; review before applying.`)}</p>
                <p role="status">{optimizationPreview.routeEstimateCount > 0
                  ? t(`Có dữ liệu tuyến cho ${optimizationPreview.routeEstimateCount} chặng; các chặng còn lại dùng thời gian ước tính.`, `Route data is available for ${optimizationPreview.routeEstimateCount} legs; remaining legs use estimated travel times.`)
                  : t('Chưa có dữ liệu tuyến đường; thời gian di chuyển dùng ước tính và được đánh dấu trong lịch.', 'Route data is unavailable; travel times are estimates and are marked in the itinerary.')}</p>
                {optimizationPreview.warningSummary && <p role="status">{t(
                  `Đã kiểm tra ${optimizationPreview.warningSummary.checked} cảnh báo trước tối ưu; ${optimizationPreview.warningSummary.noLongerReported} cảnh báo không còn xuất hiện sau khi xếp lại. Còn ${optimizationPreview.warningSummary.remaining} cảnh báo trong phương án.`,
                  `Rechecked ${optimizationPreview.warningSummary.checked} prior warnings; ${optimizationPreview.warningSummary.noLongerReported} no longer appear after rescheduling. ${optimizationPreview.warningSummary.remaining} warnings remain in the proposal.`
                )}</p>}
                {optimizationPreview.warningSummary?.resolutions?.length > 0 && <div><strong>{t('Cách xử lý từng cảnh báo', 'How each warning was handled')}</strong><ul>{optimizationPreview.warningSummary.resolutions.map((resolution, index) => <li key={`${resolution.day}-${resolution.location || resolution.status}-${index}`}>
                  <strong>{resolution.status === 'removed' ? t('Đã lược bỏ', 'Removed') : resolution.status === 'rescheduled' ? t('Đã xếp lại', 'Rescheduled') : resolution.status === 'remaining' ? t('Còn cần xử lý', 'Still needs attention') : t('Đã kiểm tra lại', 'Rechecked')}</strong> · {resolution.message}
                </li>)}</ul></div>}
                {optimizationPreview.warnings?.length > 0 && <div><strong>{t('Cảnh báo sau khi tối ưu', 'Warnings after optimization')}</strong><ul>{optimizationPreview.warnings.slice(0, 20).map((warning, index) => <li key={`${warning.day}-${warning.locationId || warning.location}-${index}`}>
                  {warning.day ? t(`Ngày ${warning.day}`, `Day ${warning.day}`) : t('Toàn chuyến', 'Full trip')}{warning.location ? ` · ${warning.location}` : ''}: {warning.reason}
                </li>)}</ul>{optimizationPreview.warnings.length > 20 && <p>{t(`Còn ${optimizationPreview.warnings.length - 20} cảnh báo khác.`, `${optimizationPreview.warnings.length - 20} more warnings.`)}</p>}</div>}
                {optimizationPreview.changes.length > 0 && <ul>{optimizationPreview.changes.slice(0, 30).map((change, index) => <li key={`${change.name}-${index}`}>
                  {change.removed
                    ? <>{change.name}: {t(`Đề xuất lược bỏ khỏi Ngày ${change.fromDay} vì không thể xếp lịch.`, `Proposed removal from Day ${change.fromDay} because it cannot be scheduled.`)} {change.removalReason}</>
                    : <>{change.name}: {change.fromDay !== change.toDay ? t(`Ngày ${change.fromDay} → ${change.toDay}`, `Day ${change.fromDay} → ${change.toDay}`) : t(`Ngày ${change.toDay}`, `Day ${change.toDay}`)}
                      {change.fromPosition !== change.toPosition && t(` · điểm ${change.fromPosition} → ${change.toPosition}`, ` · stop ${change.fromPosition} → ${change.toPosition}`)}
                      {` · ${change.fromStart || t('chưa đặt giờ', 'unscheduled')}–${change.fromEnd || '—'} → ${change.toStart || t('chưa đặt giờ', 'unscheduled')}–${change.toEnd || '—'}`}
                      {change.userTimeLocked && t(' · giờ người dùng đã khóa', ' · user-locked time')}</>}
                </li>)}</ul>}
                {optimizationPreview.changes.length > 30 && <p>{t(`Còn ${optimizationPreview.changes.length - 30} thay đổi khác.`, `${optimizationPreview.changes.length - 30} more changes.`)}</p>}
                {optimizationPreview.conflicts.length > 0 && <div><strong>{t('Xung đột còn lại', 'Remaining conflicts')}</strong><ul>{optimizationPreview.conflicts.slice(0, 20).map((conflict, index) => <li key={`${conflict.day}-${conflict.name}-${index}`}>{t(`Ngày ${conflict.day}`, `Day ${conflict.day}`)} · {conflict.name}: {conflict.reason} {conflict.suggestion}</li>)}</ul></div>}
                <div className="wizard-nav-buttons" style={{ justifyContent: 'flex-start' }}>
                  <button type="button" className="btn btn-primary" onClick={applyOptimizationPreview}>{optimizationPreview.unchanged ? t('Áp dụng lịch trình', 'Apply itinerary') : t('Áp dụng phương án', 'Apply proposal')}</button>
                  <button type="button" className="btn btn-outline" onClick={() => setOptimizationPreview(null)}>{t('Hủy, giữ lịch hiện tại', 'Cancel and keep current plan')}</button>
                </div>
              </section>}
              {visiblePlanWarnings.length > 0 && <section className="card" style={{ padding: '1rem', marginBottom: '1rem' }} role="alert"><strong>{t("Lịch trình cần bạn xác nhận", "Review your itinerary")}</strong>{visiblePlanWarnings.map((warning, index) => {
                if (warning.longTravel && acknowledgedLongTravel.has(warningKey(warning))) return null;
                const dayItems = currentPlan.days?.find(day => Number(day.dayNumber) === Number(warning.day))?.items || [];
                const affectedItem = dayItems.find(item => {
                  const itemId = item.locationId || item.location?.id;
                  const itemName = item.locationName || item.location?.name || item.customName;
                  return warning.locationId != null ? String(itemId) === String(warning.locationId) : itemName === warning.location;
                });
                return <div key={`${warning.day}-${index}`} style={{ marginTop: '.65rem' }}>
                  <p style={{ margin: 0 }}><strong>{warning.longTravel ? t('Cảnh báo thời gian di chuyển quá dài:', 'Travel time exceeds the recommended limit:') : <>{warning.day ? t(`Ngày ${warning.day}`, `Day ${warning.day}`) : t('Toàn chuyến', 'Full trip')}{warning.location ? ` · ${warning.location}` : ''}:</>}</strong> {warning.reason}. {warning.longTravel && warning.suggestedTransport ? <>{t('Gợi ý: cân nhắc ', 'Consider traveling by ')}{warning.suggestedTransport === 'flight' ? t('máy bay', 'plane') : warning.suggestedTransport === 'train' ? t('tàu hỏa', 'train') : warning.suggestedTransport}.</> : t(`Gợi ý: ${warning.suggestions?.join(' · ') || ''}`, `Tip: ${warning.suggestions?.join(' · ') || ''}`)}</p>
                  {warning.longTravel && <div className="wizard-nav-buttons" style={{ justifyContent: 'flex-start', marginTop: '.5rem' }}>
                    <button type="button" className="btn btn-outline" onClick={() => handleLongTravelAction(warning, 'change_dates')}>{t("Đổi ngày", "Change dates")}</button>
                    <button type="button" className="btn btn-outline" onClick={() => handleLongTravelAction(warning, 'change_locations')}>{t("Đổi địa điểm", "Change destination")}</button>
                    <button type="button" className="btn btn-outline" onClick={() => handleLongTravelAction(warning, 'continue')}>{t("Tiếp tục", "Continue")}</button>
                    <button type="button" className="btn btn-outline" onClick={() => handleLongTravelAction(warning, 'cancel')}>{t("Hủy tạo lịch", "Cancel planning")}</button>
                  </div>}
                  {affectedItem && <div className="wizard-nav-buttons" style={{ justifyContent: 'flex-start', marginTop: '.5rem' }}>
                    <button type="button" className="btn btn-outline" disabled={adjustmentLoading} onClick={() => previewWarningAdjustment(warning, 'remove_item')}>{adjustmentLoading ? t('Đang tính…', "Calculating…") : t('Xem trước bỏ điểm này', "Preview removal")}</button>
                    {Number(warning.day) < currentPlan.days.length && <button type="button" className="btn btn-outline" disabled={adjustmentLoading} onClick={() => previewWarningAdjustment(warning, 'move_item_next_day')}>{t("Xem trước chuyển sang ngày sau", "Preview moving to the next day")}</button>}
                  </div>}
                  {!affectedItem && !warning.day && warning.reason.toLowerCase().includes(t('vượt ngân sách', "Over budget")) && <ul aria-label={t("Chọn điểm để xem trước điều chỉnh chi phí", "Choose a stop to preview a budget adjustment")}>{currentPlan.days.flatMap(day => day.items.filter(item => !isAccommodationStop(item)).map(item => ({ day, item }))).map(({ day, item }, itemIndex) => <li key={`${day.dayNumber}-${itemIndex}`}>{t("Ngày ", "Day ")}{day.dayNumber} · {stopName(item)} <button type="button" className="btn btn-outline" disabled={adjustmentLoading} onClick={() => previewWarningAdjustment({ ...warning, day: day.dayNumber, locationId: item.locationId || item.location?.id || null, location: stopName(item) }, 'remove_item')}>{t("Xem trước bỏ điểm này", "Preview removal")}</button></li>)}</ul>}
                </div>;
              })}</section>}
              {pendingAdjustment && <section className="card" style={{ padding: '1rem', marginBottom: '1rem', border: '1px solid #d7a66b' }} aria-label={t("Xem trước phương án điều chỉnh", "Preview adjustment")}>
                <strong>{t("Xem trước phương án", "Preview adjustment")}</strong>
                <p>{pendingAdjustment.action === 'remove_item' ? t(`Bỏ “${pendingAdjustment.itemName}” khỏi lịch trình.`, `Remove “${pendingAdjustment.itemName}” from the itinerary.`) : t(`Chuyển “${pendingAdjustment.itemName}” sang ngày ${Number(pendingAdjustment.warning.day) + 1}.`, `Move “${pendingAdjustment.itemName}” to day ${Number(pendingAdjustment.warning.day) + 1}.`)}{t(" Lịch trình, thời gian di chuyển, chi phí và cảnh báo đã được tính lại.", " The preview includes updated travel times, costs, and warnings.")}</p>
                <p>{pendingAdjustment.plan.days.map(day => t(`Ngày ${day.dayNumber}: ${day.items.filter(item => !isAccommodationStop(item)).length} điểm hoạt động`, `Day ${day.dayNumber}: ${day.items.filter(item => !isAccommodationStop(item)).length} activities`)).join(' · ')} · {pendingAdjustment.plan.warnings.length}{t(" cảnh báo · ", " warnings · ")}{pendingAdjustment.plan.costSummary?.total == null ? t('Tổng chi phí chưa xác định đủ', "The total cost is still unknown") : t(`Tổng dự kiến ${Number(pendingAdjustment.plan.costSummary.total).toLocaleString('vi-VN')} VNĐ`, `Estimated total: ${Number(pendingAdjustment.plan.costSummary.total).toLocaleString('vi-VN')} VND`)}</p>
                <div className="wizard-nav-buttons" style={{ justifyContent: 'flex-start' }}><button type="button" className="btn btn-primary" onClick={applyWarningAdjustment}>{t("Áp dụng phương án", "Apply adjustment")}</button><button type="button" className="btn btn-outline" onClick={() => setPendingAdjustment(null)}>{t("Giữ lịch hiện tại", "Keep current itinerary")}</button></div>
              </section>}
              <details className="wizard-trip-advice"><summary>{t("Gợi ý di chuyển, lưu trú & chuẩn bị", "Transport, lodging, and packing tips")}</summary><AiPlanOverview plan={currentPlan} budget={getEffectiveBudget()} showCosts={false} /></details>
              <TimelineEditor
                key={scope}
                plan={currentPlan}
                selectedLocations={selectedLocations}
                suggestionLocations={suggestions}
                totalDays={computeDays()}
                maxStopsPerDay={tripInfo.maxStopsPerDay === 'auto' ? 8 : Number(tripInfo.maxStopsPerDay)}
                destination={tripInfo.destination}
                onPlanChange={setCurrentPlan}
                acknowledgedLongTravel={acknowledgedLongTravel}
                onLongTravelAction={handleLongTravelAction}
                onAddCustomLocation={(loc) => {
                  setSelectedLocations((prev) => {
                    const exists = prev.some((l) => String(l._clientKey || l.id) === String(loc._clientKey || loc.id));
                    if (exists) return prev;
                    return [...prev, loc];
                  });
                }}
              />
              <section className="card planner-revision-panel" aria-labelledby="planner-revision-heading">
                <div className="planner-revision-panel-copy">
                  <span className="planner-section-kicker">{t("Điều chỉnh bằng AI", "Adjust with AI")}</span>
                  <h3 id="planner-revision-heading">{t("Lập kế hoạch lại theo nhu cầu mới", "Revise your itinerary")}</h3>
                  <p>{t("Giữ lại điểm yêu thích, bỏ điểm không phù hợp hoặc tìm lựa chọn tương tự. Bạn cũng có thể mô tả mong muốn mới.", "Keep the stops you like, remove others, or find similar places. You can also describe what you’d like to change.")}</p>
                </div>
                <button type="button" className="btn btn-primary planner-revision-trigger" onClick={openRevision}><Wand2 size={16} />{t(" Lập kế hoạch lại", " Revise itinerary")}</button>
              </section>
              <div className="wizard-nav-buttons">
                <button onClick={() => setStep(2)} className="btn btn-outline wizard-back-btn">
                  <ChevronLeft size={18} />{t(" Chỉnh danh sách địa điểm", " Edit places")}
                </button>
                <button onClick={() => setShowEditTripInfo(true)} className="btn btn-outline">
                  {t("Sửa thông tin", "Edit trip details")}
                </button>
                <button
                  onClick={() => handleSave(currentPlan)}
                  disabled={saving}
                  className="btn btn-primary wizard-save-btn"
                >
                  {saving ? (
                    <><Loader2 className="animate-spin" size={18} />{t(" Đang lưu...", " Saving…")}</>
                  ) : (
                    <><Save size={18} />{t(" Lưu kế hoạch", " Save itinerary")}</>
                  )}
                </button>
              </div>

              <AnimatePresence>
                {showRevision && <div className="trip-details-modal-overlay planner-revision-overlay" role="dialog" aria-modal="true" aria-labelledby="planner-revision-modal-title">
                  <motion.div initial={{ opacity: 0, scale: 0.95 }} animate={{ opacity: 1, scale: 1 }} className="card trip-details-modal-card planner-revision-modal" tabIndex={-1}>
                    <div className="trip-details-modal-header"><div><span className="planner-section-kicker">{t("Bản xem trước", "Preview")}</span><h2 id="planner-revision-modal-title" className="trip-details-modal-title">{t("Lập kế hoạch lại", "Revise itinerary")}</h2></div><button ref={revisionCloseRef} type="button" onClick={() => setShowRevision(false)} className="trip-details-modal-close" aria-label={t("Đóng cửa sổ lập kế hoạch lại", "Close itinerary revision")}>×</button></div>
                    <div className="trip-details-modal-body planner-revision-modal-body">
                      <div className="planner-revision-main">
                        <div className="planner-revision-list-column">
                          <p className="planner-revision-intro">
                            {t('Yêu cầu hiện tại: ', 'Current request: ')}<strong>{currentPlan?.region || tripInfo.destination}</strong>
                            {t('. Chọn điểm dừng và cập nhật địa điểm hoặc mô tả để xem trước thay đổi.', '. Choose stops or update the destination or description to preview your changes.')}
                          </p>
                          <label className="wizard-label" htmlFor="revision-destination"><span>{t('Địa điểm mới', 'New destination')}</span><small>{t('Giữ nguyên nếu không đổi', 'Leave as is to keep it')}</small></label>
                          <input id="revision-destination" className="wizard-input" value={tripInfo.destination} onChange={event => { setTripInfo(previous => ({ ...previous, destination: event.target.value })); setRevisionPreview(null); }} placeholder={t('Ví dụ: Đà Nẵng', 'For example, Đà Nẵng')} aria-describedby="revision-destination-help" />
                          <small id="revision-destination-help" className="planner-revision-help">{t('Nếu đổi địa điểm, các điểm dừng của điểm đến cũ sẽ không được trộn vào kế hoạch mới.', 'Changing the destination starts a new list of stops.')}</small>
                          <div className="revision-day-filter" role="group" aria-label={t("Lọc điểm dừng theo ngày", "Filter stops by day")}>
                            <button type="button" className={revisionDay === 'all' ? 'active' : ''} aria-pressed={revisionDay === 'all'} onClick={() => { setRevisionDay('all'); setRevisionFocusedLocation(null); }}>{t("Tất cả", "All")}</button>
                            {revisionDays.map(day => <button type="button" key={day} className={Number(revisionDay) === day ? 'active' : ''} aria-pressed={Number(revisionDay) === day} onClick={() => { setRevisionDay(day); const firstEntry = revisionEntries.find(entry => Number(entry.day) === day); if (firstEntry) focusRevisionEntry(firstEntry); }}>{t(`Ngày ${day}`, `Day ${day}`)}</button>)}
                          </div>
                          <div className="revision-stop-list" aria-label={t("Danh sách điểm dừng hiện tại", "Current stops")}>{revisionEntries.length > 0 ? revisionEntries.map(entry => {
                            const details = entry.item?.location || entry.item || {};
                            const entryLocation = revisionMapLocation(entry.item, entry.day, revisionEntries.filter(item => Number(item.day) === Number(entry.day)).indexOf(entry) + 1);
                            const isOpen = revisionActiveKey === entry.uiKey;
                            const suggestedDuration = typeof (details.suggestedDuration || entry.item?.durationMinutes) === 'number' ? t(`${details.suggestedDuration || entry.item.durationMinutes} phút`, `${details.suggestedDuration || entry.item.durationMinutes} min`) : (details.suggestedDuration || entry.item?.durationMinutes);
                            return <div className={`revision-stop-row ${isOpen ? 'is-inspected' : ''}`} key={entry.uiKey} onMouseEnter={() => { setRevisionActiveKey(entry.uiKey); focusRevisionEntry(entry); }} onMouseLeave={() => setRevisionActiveKey(null)}>
                              <div className="revision-stop-info-wrap">
                                <button type="button" className="revision-stop-info" aria-expanded={isOpen} onFocus={() => { setRevisionActiveKey(entry.uiKey); focusRevisionEntry(entry); }} onClick={() => { setRevisionActiveKey(current => current === entry.uiKey ? null : entry.uiKey); focusRevisionEntry(entry); }}>
                                  <strong>{entry.name}</strong><small>{t("Ngày ", "Day ")}{entry.day} · {entry.category}{hasCoordinates(entryLocation) ? t(' · Có vị trí trên bản đồ', "· On the map") : t(' · Chưa có tọa độ', "· No map coordinates")}</small>
                                </button>
                                {isOpen && <div className="revision-place-popover" role="dialog" aria-label={t(`Thông tin ${entry.name}`, `About ${entry.name}`)} onMouseEnter={() => setRevisionActiveKey(entry.uiKey)} onMouseLeave={() => setRevisionActiveKey(null)}>
                                  {details.image && <img src={details.image} alt="" />}
                                  <div className="revision-place-popover-content"><strong>{entry.name}</strong>{details.address && <span>{details.address}</span>}{details.category && <span>{t("Loại: ", "Category: ")}{details.category}</span>}{details.rating != null && <span>{t("Đánh giá: ", "Rating: ")}{details.rating}{details.reviewCount != null ? t(` · ${details.reviewCount} lượt đánh giá`, `· ${details.reviewCount} reviews`) : ''}</span>}{suggestedDuration && <span>{t("Thời lượng gợi ý: ", "Suggested duration: ")}{suggestedDuration}</span>}{details.description && <p>{details.description}</p>}</div>
                                </div>}
                              </div>
                              <div className="revision-stop-actions" role="group" aria-label={t(`Tùy chọn cho ${entry.name}`, `Options for ${entry.name}`)}>{[['keep', t('Giữ', "Keep")], ['drop', t('Bỏ', "Remove")], ['similar', t('Tương tự', "Find similar")], ['normal', t('Bình thường', "No preference")]].map(([value, label]) => <button type="button" key={value} className={revisionStates[entry.uiKey] === value ? 'active' : ''} aria-pressed={revisionStates[entry.uiKey] === value} onClick={() => { setRevisionStates(previous => ({ ...previous, [entry.uiKey]: value })); setRevisionPreview(null); }}>{label}</button>)}</div>
                            </div>;
                          }) : <p className="planner-revision-empty">{t("Kế hoạch hiện tại chưa có điểm dừng để điều chỉnh.", "There are no stops to revise.")}</p>}</div>
                          <label className="wizard-label" htmlFor="revision-description"><span>{t("Mô tả nhu cầu mới", "Describe what to change")}</span><small>{t("Tùy chọn", "Optional")}</small></label>
                          <textarea id="revision-description" className="wizard-input" rows={4} maxLength={2000} value={revisionDescription} onChange={event => { setRevisionDescription(event.target.value); setRevisionPreview(null); }} placeholder={t("Ví dụ: bỏ bảo tàng, ưu tiên quán ăn địa phương…", "For example, skip museums and prioritize local restaurants…")} aria-describedby="revision-description-help" />
                          <small id="revision-description-help" className="planner-revision-help">{t('Tối đa 2.000 ký tự. Bạn có thể để trống mục này.', 'Up to 2,000 characters. You can leave this field blank.')}</small>
                          {revisionAddedLocations.length > 0 && <div className="revision-added-list" aria-label={t("Địa điểm thêm từ bản đồ", "Places added from the map")}><strong>{t("Địa điểm thêm từ bản đồ", "Places added from the map")}</strong>{revisionAddedLocations.map(location => <div className="revision-added-row" key={location.id}><span>{location.name}</span><button type="button" onClick={() => removeRevisionLocation(location.id)}>{t("Bỏ", "Remove")}</button></div>)}</div>}
                          {revisionPreview && <div className="revision-preview-summary" aria-live="polite" aria-label={t("So sánh bản xem trước", "Compare preview")}><strong>{t("Thay đổi dự kiến", "Proposed changes")}</strong><div className="revision-preview-counts"><span className="is-kept">{t("Giữ ", "Keep ")}<b>{revisionPreview.diff.kept.length}</b></span><span className="is-added">{t("Thêm ", "Add ")}<b>{revisionPreview.diff.added.length}</b></span><span className="is-removed">{t("Bỏ ", "Remove ")}<b>{revisionPreview.diff.removed.length}</b></span></div>{revisionPreview.newPlan.warnings?.length > 0 && <p role="alert">{t("Có ", "There are ")}{revisionPreview.newPlan.warnings.length}{t(" cảnh báo cần điều chỉnh.", " warnings to review.")}</p>}</div>}
                        </div>
                        <section className="planner-revision-map-column" aria-labelledby="planner-revision-map-title">
                          <div className="planner-revision-map-heading"><div><span className="planner-section-kicker">{t("Đối chiếu vị trí", "Compare locations")}</span><h3 id="planner-revision-map-title">{t("Bản đồ hành trình", "Itinerary map")}</h3></div><span>{revisionDay === 'all' ? t('Toàn chuyến', "All days") : t(`Ngày ${revisionDay}`, `Day ${revisionDay}`)}</span></div>
                          <div className="planner-revision-map-legend"><span><i className="legend-dot legend-dot-preview" />{t("Bản xem trước", "Preview")}</span>{revisionPreview && <span><i className="legend-dot legend-dot-current" />{t("Hiện tại", "Current")}</span>}</div>
                          <div className="planner-revision-map-canvas">
                            {revisionLocationsWithCoordinates.length > 0 || revisionCurrentWithCoordinates.length > 0 ? <MapComponent selectedLocations={revisionLocationsWithCoordinates} comparisonLocations={revisionPreview ? revisionCurrentWithCoordinates : []} comparisonLabel={t("Kế hoạch hiện tại", "Current itinerary")} startLocation={null} onLocationAdd={addRevisionLocation} addedLocationIds={revisionAddedLocations.map(location => location.id)} existingLocationIds={[...revisionExistingIds]} showRoute={revisionLocationsWithCoordinates.length > 1} numberMarkers searchContext={tripInfo.destination} focusedLocation={revisionFocusedLocation} /> : <div className="planner-revision-map-empty" role="status"><MapPin size={22} /><strong>{t("Chưa có vị trí để hiển thị", "No locations to show")}</strong><p>{t("Điểm dừng thiếu tọa độ vẫn được giữ trong danh sách. Khi có vị trí hợp lệ, chúng sẽ xuất hiện trên bản đồ.", "Stops without coordinates stay on the itinerary. They appear on the map when coordinates are available.")}</p></div>}
                          </div>
                          {revisionActiveEntry && !hasCoordinates(revisionMapLocation(revisionActiveEntry.item, revisionActiveEntry.day, 1)) && <p className="planner-revision-map-note">“{revisionActiveEntry.name}{t("” chưa có tọa độ nên không được vẽ ghim.", "” has no coordinates for a map pin.")}</p>}
                        </section>
                      </div>
                    </div>
                    <div className="trip-details-modal-footer"><button type="button" onClick={() => setShowRevision(false)} className="btn btn-outline">{t("Hủy", "Cancel")}</button>{revisionPreview ? <><button type="button" onClick={applyRevision} className="btn btn-primary">{t("Áp dụng kế hoạch mới", "Apply new itinerary")}</button><button type="button" onClick={requestRevision} className="btn btn-outline" disabled={revisionLoading}>{revisionLoading ? t('Đang tạo…', "Creating…") : t('Tạo kế hoạch mới', "Create revised itinerary")}</button></> : <button type="button" onClick={requestRevision} className="btn btn-primary" disabled={revisionLoading}>{revisionLoading ? t('Đang tạo…', "Creating…") : t('Tạo kế hoạch mới', "Create revised itinerary")}</button>}</div>
                  </motion.div>
                </div>}
                {showEditTripInfo && (
                  <div className="trip-details-modal-overlay">
                    <motion.div
                      initial={{ opacity: 0, scale: 0.95 }}
                      animate={{ opacity: 1, scale: 1 }}
                      exit={{ opacity: 0, scale: 0.95 }}
                      className="card trip-details-modal-card"
                    >
                      <div className="trip-details-modal-header">
                        <h2 className="trip-details-modal-title">{t("Sửa thông tin kế hoạch", "Edit trip details")}</h2>
                        <button onClick={() => setShowEditTripInfo(false)} className="trip-details-modal-close">×</button>
                      </div>
                      <div className="trip-details-modal-body">
                        <label className="wizard-label"><Tag size={16} />{t(" Tên chuyến đi", " Trip name")}</label>
                        <input className="wizard-input" value={tripInfo.name} onChange={(e) => setTripInfo((p) => ({ ...p, name: e.target.value }))} />
                        <label className="wizard-label" style={{ marginTop: '0.75rem' }}><MapPin size={16} />{t(" Địa điểm", " Destination")}</label>
                        <input className="wizard-input" value={tripInfo.destination} onChange={(e) => setTripInfo((p) => ({ ...p, destination: e.target.value }))} />
                        <div className="wizard-field-row" style={{ marginTop: '0.75rem' }}>
                          <div className="wizard-field">
                            <label className="wizard-label"><Calendar size={16} />{t(" Ngày đi", " Departure date")}</label>
                            <input type="date" className="wizard-input" min={localTodayIso()} value={tripInfo.startDate} onChange={(e) => { const startDate = e.target.value < localTodayIso() ? localTodayIso() : e.target.value; setTripInfo((p) => ({ ...p, startDate, endDate: p.endDate && p.endDate < startDate ? startDate : p.endDate })); }} />
                          </div>
                          <div className="wizard-field">
                            <label className="wizard-label"><Calendar size={16} />{t(" Ngày về", " Return date")}</label>
                            <input type="date" className="wizard-input" min={tripInfo.startDate || localTodayIso()} value={tripInfo.endDate} onChange={(e) => setTripInfo((p) => ({ ...p, endDate: e.target.value }))} />
                          </div>
                          <div className="wizard-field wizard-field-small">
                            <label className="wizard-label">{t("Số ngày", "Days")}</label>
                            <input type="number" min="1" max="30" className="wizard-input" value={tripInfo.totalDays} onChange={(e) => setTripInfo((p) => ({ ...p, totalDays: Number(e.target.value) }))} />
                          </div>
                        </div>
                        <label className="wizard-label" style={{ marginTop: '0.75rem' }}><DollarSign size={16} />{t(" Tổng ngân sách cả chuyến đi (VNĐ)", " Total trip budget (VND)")}</label>
                        <input type="number" min="0" max="999999999999" className="wizard-input" value={tripInfo.budget} onChange={(e) => setTripInfo((p) => ({ ...p, budget: e.target.value }))} />
                      </div>
                      <div className="trip-details-modal-footer">
                        <button onClick={() => setShowEditTripInfo(false)} className="btn btn-outline trip-details-modal-btn">{t("Đóng", "Close")}</button>
                        <button onClick={() => setShowEditTripInfo(false)} className="btn btn-primary trip-details-modal-btn trip-details-modal-btn-confirm">{t("Lưu", "Save")}</button>
                      </div>
                    </motion.div>
                  </div>
                )}
              </AnimatePresence>
            </motion.div>
          )}
        </AnimatePresence>
      </div>
    </Layout>
  );
};

export default PlannerWizard;
