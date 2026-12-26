import { toast } from '../services/toast';
import { usePreferences } from '../context/PreferencesContext';
import React, { useState, useEffect, useRef } from 'react';
import Layout from '../Components/Layout/Layout';
import { useParams, Link } from 'react-router-dom';
import TripEdit from './TripEdit';
import TripBudget from '../Components/Layout/TripBudget';
import PlaceSearch from '../Components/Map/PlaceSearch';
import PlanDialog from '../Components/Layout/PlanDialog';
import PackingDraftPicker from '../Components/Layout/PackingDraftPicker';
import TripStopFields from '../Components/Layout/TripStopFields';
import { useTrips } from '../context/TripContext';
import { itineraryService } from '../services/itineraryService';
import { locationService } from '../services/locationService';
import { useGeolocation } from '../hooks/useGeolocation';
import { WeatherService } from '../services/WeatherService';
import MapComponent from '../Components/Map/MapComponent';
import { motion, AnimatePresence, Reorder } from 'framer-motion';
import {
  Calendar,
  MapPin,
  DollarSign,
  StickyNote,
  CheckCircle,
  Clock,
  ChevronDown,
  ChevronRight,
  ArrowLeft,
  Thermometer,
  CloudRain,
  Navigation,
  Loader2,
  AlertTriangle,
  X,
  Users,
  UserPlus,
  Trash2,
  Briefcase,
  CheckSquare,
  Square,
  Car,
  MessageCircle,
  Plus,
  Search,
  ImagePlus,
  Check,
  Edit3,
  Sparkles,
  Route
} from 'lucide-react';
import { format, differenceInCalendarDays, addDays } from 'date-fns';
import { sharingService } from '../services/sharingService';
import { friendService } from '../services/friendService';
import { useAuth } from '../context/AuthContext';
import './TripDetails.css';
import './TripWorkspace.css';
import { tripStatusLabel } from '../utils/tripStatus';
import { itineraryDayStyle, itineraryPinColor } from '../utils/itineraryDayColors';
import { normalizeTripPreferences, tripPreferenceLabel } from '../utils/tripPreferences';
import { completeItineraryDays } from '../utils/itineraryDays';
import { mapCoordinates } from '../utils/mapCoordinates';
import { destinationImage, handleImageError, DESTINATION_PLACEHOLDER } from '../utils/destinationImages';

function formatSuggestionPrice(price) {
  if (!price) return 'Giá chưa xác minh';
  const format = value => value.toLocaleString('vi-VN');
  const units = { person: 'người', night: 'đêm', ticket: 'vé', total: 'tổng' };
  const range = price.min == null ? `đến ${format(price.max)}`
    : price.max == null ? `từ ${format(price.min)}`
    : price.min === price.max ? format(price.min) : `${format(price.min)}–${format(price.max)}`;
  return `${range} ${price.currency}/${units[price.unit] || price.unit}`;
}



const TripDetails = () => {
  const { t, language } = usePreferences();
  const { id } = useParams();
  const editorRef = useRef(null);
  const [plannerBusy, setPlannerBusy] = useState(false);
  const runManualPlannerAction = async (action, dayNumber = null) => {
    if (plannerBusy) return;
    setPlannerBusy(true);
    try {
      if (action === 'optimize') await editorRef.current?.optimizeItinerary();
      else await editorRef.current?.autoFillDay(Number(dayNumber));
    } finally { setPlannerBusy(false); }
  };
  const mapRef = useRef(null);
  const weatherRef = useRef(null);
  const [liveDraft, setLiveDraft] = useState(null);
  const [showPackingPicker, setShowPackingPicker] = useState(false);
  const { getTripById, fetchTrips } = useTrips();
  const [statusSaving, setStatusSaving] = useState(false);
  const { user } = useAuth();
  const { location: _currentPos, error: geoError, loading: geoLoading, getLocation } = useGeolocation();

  const contextTrip = getTripById(id);
  const [dbTrip, setDbTrip] = useState(null);
  const trip = dbTrip || contextTrip;
  const [isLoadingTrip, setIsLoadingTrip] = useState(!trip);
  const [savedPackingItems, setPackingItems] = useState(trip?.packingItems || []);
  const packingItems = liveDraft?.packingItems || savedPackingItems;
  const [collapsedDays, setCollapsedDays] = useState([]);
  const [selectedDayTab, setSelectedDayTab] = useState('all');
  const [mapDay, setMapDay] = useState('all');
  const [focusedLocation, setFocusedLocation] = useState(null);
  const [editingStopKey, setEditingStopKey] = useState(null);
  const [addingDay, setAddingDay] = useState(null);
  const [suggestionQuery, setSuggestionQuery] = useState('');
  const [suggestionResult, setSuggestionResult] = useState(null);
  const [suggestionLoading, setSuggestionLoading] = useState(false);
  const [suggestionFeedback, setSuggestionFeedback] = useState(null);
  const [selectedSuggestion, setSelectedSuggestion] = useState(null);
  const suggestionRequestRef = useRef(0);
  const selectedSuggestionButtonRef = useRef(null);

  useEffect(() => {
    async function loadFreshTrip() {
      if (!id) return;
      try {
        const fresh = await itineraryService.getById(id);
        if (fresh && fresh.id) {
          setDbTrip(fresh);
          if (Array.isArray(fresh.packingItems)) {
            setPackingItems(fresh.packingItems);
          }
        }
      } catch (e) {
        console.warn('Could not fetch fresh trip:', e);
      } finally {
        setIsLoadingTrip(false);
      }
    }
    loadFreshTrip();
  }, [id]);

  useEffect(() => {
    if (trip?.packingItems && packingItems.length === 0) {
      setPackingItems(trip.packingItems);
    }
    if (trip) {
      setIsLoadingTrip(false);
    }
  }, [trip]);

  const [weatherData, setWeatherData] = useState({});
  const [tripForecastDays, setTripForecastDays] = useState([]);
  const [tripForecastLoading, setTripForecastLoading] = useState(false);
  const [activeWeatherLoc, setActiveWeatherLoc] = useState(null);
  const [isConfirming, setIsConfirming] = useState(false);
  const [completionResult, setCompletionResult] = useState(null);
  const [showGroupModal, setShowGroupModal] = useState(false);
  const [inviteLink, setInviteLink] = useState('');
  const [groupMembers, setGroupMembers] = useState(null);
  const [groupLoading, setGroupLoading] = useState(false);
  const [friendsList, setFriendsList] = useState([]);
  const [loadingFriends, setLoadingFriends] = useState(false);
  const isEditingInfo = false;
  const [editingLocations, setEditingLocations] = useState([]);

  const locations = liveDraft?.items || (Array.isArray(trip?.locations) ? trip.locations : []);
  const isTripOwner = String(trip?.userId || trip?.owner?.id || '') === String(user?.id || '');
  const collaborators = groupMembers?.members || trip?.collaborators || [];
  const currentMember = collaborators.find((member) => String(member.userId || member.user?.id || '') === String(user?.id || ''));
  const canEditTrip = isTripOwner || currentMember?.permission === 'edit';
  const groupOwner = groupMembers?.owner || trip?.owner || {
    id: trip?.userId,
    name: t('Trưởng nhóm', "Group leader"),
    email: ''
  };

  const normalizeMapLoc = (loc) => {
    if (!loc) return null;
    const source = loc.manualLocation || loc.location || loc;
    const rawLat = source.lat ?? source.latitude;
    const rawLng = source.lng ?? source.longitude;
    const lat = rawLat == null ? null : Number(rawLat);
    const lng = rawLng == null ? null : Number(rawLng);
    const hasValidCoords = lat !== null && lng !== null && Number.isFinite(lat) && Number.isFinite(lng);

    return {
      id: String(source.id || loc.locationId || loc.id || ''),
      tripLocId: loc.key || (loc.location ? loc.id : loc.tripLocId),
      name: loc.customName || source.name || t('Địa điểm', "Place"),
      address: source.address || '',
      lat: hasValidCoords ? lat : null,
      lng: hasValidCoords ? lng : null,
      hasRealCoords: hasValidCoords,
      image: source.image || source.imageUrl || DESTINATION_PLACEHOLDER,
      rating: source.rating ?? loc.rating ?? undefined,
      suggestedDuration: source.suggestedDuration || null,
      estimatedCost: Number(source.estimatedCost || 0)
    };
  };

  const parseDayFromNote = (note) => {
    const match = String(note || '').match(/\[DAY:(\d+)\]/i);
    if (!match) return 1;
    const day = Number(match[1]);
    return Number.isFinite(day) && day > 0 ? day : 1;
  };
  const stripDayMarker = (note) => String(note || '').replace(/\[DAY:\d+\]\s*/gi, '').trim();

  // Group locations by day
  const groupedLocationsByDay = completeItineraryDays((() => {
    if (isEditingInfo) {
      return [{ day: 1, items: editingLocations.map(normalizeMapLoc).filter(Boolean).map((loc, idx) => ({ loc, idx, note: '' })) }];
    }

    const tripItems = liveDraft?.items || (Array.isArray(trip?.items) ? trip.items : []);
    if (tripItems.length > 0) {
      const map = new Map();
      tripItems.forEach((item, idx) => {
        if (!item) return;
        const locRaw = item.location || (item.name ? item : {
          id: item.locationId || `item_${idx}`,
          name: item.customName || t(`Điểm dừng ${idx + 1}`, `Stop ${idx + 1}`),
          address: item.address || '',
          lat: null,
          lng: null
        });
        const normalized = normalizeMapLoc({ ...item, location: locRaw });
        if (!normalized) return;
        const day = Number(item.day) || parseDayFromNote(item?.note);
        const cleanNote = stripDayMarker(item?.note);
        if (!map.has(day)) map.set(day, []);
        map.get(day).push({ loc: normalized, idx, note: cleanNote, rawItem: item });
      });
      if (map.size > 0) {
        return [...map.entries()]
          .sort((a, b) => a[0] - b[0])
          .map(([day, items]) => ({ day, items }));
      }
    }

    const safeLocs = locations.map(normalizeMapLoc).filter(Boolean);
    if (safeLocs.length > 0) {
      return [{ day: 1, items: safeLocs.map((loc, idx) => ({ loc, idx, note: '', rawItem: null })) }];
    }

    return [{ day: 1, items: [] }];
  })(), liveDraft?.totalDays || trip?.totalDays || 1);

  const lastLocation = locations[locations.length - 1];
  const displayEndLocation = trip?.endLocation || lastLocation?.name || trip?.destination || t('Chưa có điểm đến', "No destination");
  const safeFormatDate = (value) => {
    if (!value) return '--/--/----';
    const date = new Date(value);
    return Number.isNaN(date.getTime()) ? '--/--/----' : format(date, 'dd/MM/yyyy');
  };

  const getDaysLeft = (dateStr) => {
    try {
      if (!dateStr) return '';
      const diff = differenceInCalendarDays(new Date(dateStr), new Date());
      if (diff > 0) return t(`Còn ${diff} ngày nữa`, `${diff} more days`);
      if (diff === 0) return t('Khởi hành hôm nay!', "Departure is today!");
      return t('Đã qua ngày khởi hành', "Departure date has passed");
    } catch {
      return '';
    }
  };

  const activeMapDay = groupedLocationsByDay.some(group => group.day === mapDay) ? mapDay : 'all';
  const mapDayGroups = activeMapDay === 'all'
    ? groupedLocationsByDay
    : groupedLocationsByDay.filter(group => group.day === activeMapDay);
  const activeDayTab = groupedLocationsByDay.some(group => group.day === selectedDayTab) ? selectedDayTab : 'all';
  const visibleDayGroups = activeDayTab === 'all'
    ? groupedLocationsByDay
    : groupedLocationsByDay.filter(group => group.day === activeDayTab);
  const stopCount = groupedLocationsByDay.reduce((sum, group) => sum + group.items.length, 0);
  const suggestionDay = activeDayTab === 'all' ? groupedLocationsByDay[0]?.day ?? 1 : activeDayTab;
  const placeSuggestions = suggestionResult?.day === suggestionDay ? suggestionResult.places : [];
  const selectDayTab = day => {
    if (day === activeDayTab) return;
    suggestionRequestRef.current += 1;
    setSuggestionResult(null);
    setSuggestionLoading(false);
    setSelectedSuggestion(null);
    setSuggestionFeedback(null);
    setSelectedDayTab(day);
    setMapDay(day);
    setFocusedLocation(null);
    setCollapsedDays(days => days.filter(collapsedDay => collapsedDay !== day));
  };
  const resetPlaceSuggestions = () => {
    suggestionRequestRef.current += 1;
    setSuggestionResult(null);
    setSuggestionFeedback(null);
    setSuggestionLoading(false);
    setSelectedSuggestion(null);
  };
  const requestPlaceSuggestions = async (expandScope = false) => {
    const requestId = ++suggestionRequestRef.current;
    setSuggestionResult(null);
    setSuggestionFeedback(null);
    setSuggestionLoading(true);
    setSelectedSuggestion(null);
    try {
      const currentGroup = groupedLocationsByDay.find(group => group.day === suggestionDay);
      const previousGroup = groupedLocationsByDay.find(group => group.day === Number(suggestionDay) - 1);
      const toItem = entry => ({ id: entry.loc.id, locationId: entry.rawItem?.locationId, latitude: entry.loc.lat, longitude: entry.loc.lng });
      const result = await locationService.getManualPlaceSuggestions({
        query: suggestionQuery,
        dayItems: currentGroup?.items.map(toItem) || [],
        previousDayItems: previousGroup?.items.map(toItem) || [],
        expandScope
      });
      if (requestId === suggestionRequestRef.current) {
        setSuggestionResult({ day: suggestionDay, places: result.suggestions || [] });
        setSuggestionFeedback(result);
      }
    } catch (error) {
      if (requestId === suggestionRequestRef.current) {
        setSuggestionFeedback({ message: error.response?.data?.message || t('Không thể lấy gợi ý địa điểm. Vui lòng thử lại.', "Could not load place suggestions. Try again.") });
      }
    } finally {
      if (requestId === suggestionRequestRef.current) setSuggestionLoading(false);
    }
  };
  const requestImagePlaceSuggestions = async file => {
    if (!file) return;
    if (!/^image\/(png|jpe?g|webp)$/i.test(file.type) || file.size > 5 * 1024 * 1024) {
      setSuggestionFeedback({ message: t('Chọn ảnh PNG/JPEG/WebP không quá 5 MB.', 'Choose a PNG/JPEG/WebP image under 5 MB.') });
      return;
    }
    const requestId = ++suggestionRequestRef.current;
    setSuggestionLoading(true);
    setSuggestionFeedback(null);
    setSuggestionResult(null);
    setSelectedSuggestion(null);
    try {
      const imageDataUrl = await new Promise((resolve, reject) => {
        const reader = new FileReader();
        reader.onload = () => resolve(String(reader.result || ''));
        reader.onerror = () => reject(new Error('Không đọc được ảnh.'));
        reader.readAsDataURL(file);
      });
      const result = await locationService.searchManualPlacesByImage({
        imageDataUrl, query: suggestionQuery, destination: trip?.region || trip?.destination || ''
      });
      if (requestId === suggestionRequestRef.current) {
        setSuggestionResult({ day: suggestionDay, places: result.suggestions || [] });
        setSuggestionFeedback(result);
      }
    } catch (error) {
      if (requestId === suggestionRequestRef.current) {
        setSuggestionFeedback({ message: error.response?.data?.message || error.response?.data?.detail?.message || error.message || t('Chưa thể tìm địa điểm bằng ảnh.', 'Image place search is unavailable.') });
      }
    } finally {
      if (requestId === suggestionRequestRef.current) setSuggestionLoading(false);
    }
  };
  const previewSuggestion = (place, revealMap = false) => {
    const coords = mapCoordinates(place);
    setSelectedSuggestion(place ? { id: String(place.id), point: coords ? { ...place, ...coords } : null } : null);
    if (coords && revealMap && window.matchMedia('(max-width: 760px)').matches) {
      mapRef.current?.scrollIntoView({ block: 'nearest' });
    }
  };
  const editingStop = groupedLocationsByDay.flatMap(group => group.items.map(entry => ({ ...entry, day: group.day }))).find(entry => String(entry.rawItem?.id || entry.rawItem?.key) === editingStopKey);
  const openEditorSection = section => editorRef.current?.openSection(section);
  const addDayStop = (location, day) => {
    const key = editorRef.current?.addStop(location, day);
    if (key) setCollapsedDays(days => days.filter(collapsedDay => collapsedDay !== day));
    return key;
  };
  const addSuggestedStop = place => {
    if (!addDayStop(place, suggestionDay)) return;
    setSelectedSuggestion(current => current?.id === String(place.id) ? null : current);
    setSuggestionResult(current => ({
      day: suggestionDay,
      places: (current?.places || []).filter(item => String(item.id) !== String(place.id))
    }));
  };
  const locateStop = (loc, day) => {
    setSelectedSuggestion(null);
    setMapDay(day);
    setFocusedLocation({ ...loc });
    mapRef.current?.scrollIntoView({ block: 'nearest' });
  };

  useEffect(() => {
    if (trip && locations.length > 0) {
      const first = locations[0];
      fetchWeather(first.id, first.lat, first.lng);
    }
  }, [trip, locations]);

  useEffect(() => {
    let cancelled = false;
    // Trip locations can be stored as itinerary items with coordinates nested
    // under `location`; use the normalized stop list shared with the map UI.
    const point = groupedLocationsByDay.flatMap(day => day.items.map(item => item.loc))
      .find(item => item.lat != null && item.lng != null && Number.isFinite(Number(item.lat)) && Number.isFinite(Number(item.lng)));
    if (!trip || !(liveDraft?.startDate || trip.startDate) || !(liveDraft?.endDate || trip.endDate)) { setTripForecastDays([]); setTripForecastLoading(false); return undefined; }
    const parseLocalDate = value => {
      const raw = String(value || '').slice(0, 10);
      const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(raw);
      return match ? new Date(Number(match[1]), Number(match[2]) - 1, Number(match[3]), 12) : null;
    };
    const start = parseLocalDate(liveDraft?.startDate || trip.startDate);
    const end = parseLocalDate(liveDraft?.endDate || trip.endDate);
    if (!start || !end || end < start) { setTripForecastDays([]); setTripForecastLoading(false); return undefined; }
    const todayParts = Object.fromEntries(new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Ho_Chi_Minh', year: 'numeric', month: '2-digit', day: '2-digit' }).formatToParts(new Date()).map(part => [part.type, part.value]));
    const today = new Date(Number(todayParts.year), Number(todayParts.month) - 1, Number(todayParts.day), 12);
    // Before departure show the whole trip; during the trip show today onward.
    // Once ended, show current weather only. The provider has a short forecast
    // horizon, so unavailable dates are omitted and current conditions remain.
    const from = today < start ? start : today;
    if (today > end) { setTripForecastDays([]); setTripForecastLoading(false); return undefined; }
    const dates = [];
    for (let cursor = new Date(from); cursor <= end && dates.length < 31; cursor.setDate(cursor.getDate() + 1)) {
      dates.push(`${cursor.getFullYear()}-${String(cursor.getMonth() + 1).padStart(2, '0')}-${String(cursor.getDate()).padStart(2, '0')}`);
    }
    const forecastEnd = new Date(today);
    forecastEnd.setDate(forecastEnd.getDate() + 5);
    const forecastEndDate = `${forecastEnd.getFullYear()}-${String(forecastEnd.getMonth() + 1).padStart(2, '0')}-${String(forecastEnd.getDate()).padStart(2, '0')}`;
    setTripForecastDays(dates.map(date => ({ date, forecast: null })));
    setTripForecastLoading(true);
    Promise.all(dates.map(async date => {
      if (!point || date > forecastEndDate) return { date, forecast: null };
      try { return { date, forecast: await WeatherService.getForecast(Number(point.lat), Number(point.lng), date) }; }
      catch { return { date, forecast: null }; }
    })).then(results => { if (!cancelled) setTripForecastDays(results); })
      .finally(() => { if (!cancelled) setTripForecastLoading(false); });
    return () => { cancelled = true; };
  }, [trip?.startDate, trip?.endDate, liveDraft?.startDate, liveDraft?.endDate, locations]);

  useEffect(() => {
    if (trip) {

      setEditingLocations(Array.isArray(trip.locations) ? trip.locations : []);
    }
  }, [trip]);

  const fetchWeather = async (locId, lat, lng) => {
    if (!lat || !lng) return;
    setActiveWeatherLoc(locId);
    if (weatherData[locId]) return;

    try {
      const data = await WeatherService.getWeather(lat, lng);
      setWeatherData(prev => ({
        ...prev,
        [locId]: data
      }));
    } catch (err) {
      console.error("Failed to fetch weather:", err);
    }
  };

  const calculateDistance = (lat1, lon1, lat2, lon2) => {
    const R = 6371; // Earth's radius in km
    const dLat = (lat2 - lat1) * Math.PI / 180;
    const dLon = (lon2 - lon1) * Math.PI / 180;
    const a =
      Math.sin(dLat/2) * Math.sin(dLat/2) +
      Math.cos(lat1 * Math.PI / 180) * Math.cos(lat2 * Math.PI / 180) *
      Math.sin(dLon/2) * Math.sin(dLon/2);
    const c = 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1-a));
    return R * c;
  };

  const handleVerifyLocation = () => {
    setIsConfirming(true);
    setCompletionResult(null);

    if (!lastLocation) {
      setCompletionResult({
        success: false,
        message: t('Chuyến đi không có điểm đến để xác thực.', "This trip has no destination to verify.")
      });
      return;
    }

    getLocation(
      (pos) => {
        const destLat = lastLocation.lat ?? lastLocation.latitude;
        const destLng = lastLocation.lng ?? lastLocation.longitude;
        if (!destLat || !destLng) {
          setCompletionResult({
            success: false,
            message: t('Điểm đến không có tọa độ GPS hợp lệ để xác thực.', "The destination has no valid GPS coordinates.")
          });
          return;
        }

        const dist = calculateDistance(
          pos.latitude,
          pos.longitude,
          destLat,
          destLng
        );

        if (dist <= 1.0) {
          setCompletionResult({
            success: true,
            message: t(`Xác thực thành công! Bạn đang ở rất gần điểm đến (${dist.toFixed(2)} km).`, `Location verified. You’re ${dist.toFixed(2)} km from your destination.`)
          });
        } else {
          setCompletionResult({
            success: false,
            message: t(`Bạn đang ở cách điểm đến khoảng ${dist.toFixed(2)} km. Hãy đến gần hơn (dưới 1 km) để hoàn thành.`, `You’re about ${dist.toFixed(2)} km away. Get within 1 km to complete the trip.`)
          });
        }
      },
      (_err) => {
        setCompletionResult({
          success: false,
          message: t('Không thể lấy vị trí hiện tại. Vui lòng bật định vị GPS trên trình duyệt.', "Could not find your location. Enable location access in your browser.")
        });
      }
    );
  };

  const changeStatus = async status => {
    setStatusSaving(true);
    try {
      const updated = await editorRef.current?.saveStatus(status);
      if (!updated) toast.error(t('Chưa đổi được trạng thái. Hãy kiểm tra thông báo trong phần chỉnh sửa.', "Could not change the status. Check the itinerary editor for details."));
      return updated;
    } catch (error) { toast.error(error.message); return null; }
    finally { setStatusSaving(false); }
  };

  const handleFinishTrip = async () => {
    if (completionResult && completionResult.success) {
      if (!await changeStatus('completed')) return;
      setIsConfirming(false);
      toast.success(t('Bạn đã hoàn thành chuyến đi!', "You completed your trip!"));
    }
  };

  const openGroupModal = async () => {
    setShowGroupModal(true);
    setGroupLoading(true);
    try {
      const data = await sharingService.getTripGroup(trip.id);
      setGroupMembers(data);
    } catch (e) {
      console.error(e);
    } finally {
      setGroupLoading(false);
    }

    if (isTripOwner) {
      setLoadingFriends(true);
      try {
        const friends = await friendService.getFriends();
        setFriendsList(friends);
      } catch (e) {
        console.error(e);
      } finally {
        setLoadingFriends(false);
      }
    }
  };

  const handleCreateInviteLink = async () => {
    try {
      const res = await sharingService.createGroupInvite(trip.id, 'view');
      setInviteLink(res.inviteUrl);
      toast.success(t('Đã tạo link mời vào nhóm!', "Invitation link created."));
    } catch (e) {
      console.error(e);
      toast.error(t('Không thể tạo link mời.', "Could not create an invitation link."));
    }
  };

  const handleInviteFriend = async (friend) => {
    try {
      await sharingService.inviteFriendToGroup(trip.id, friend.id, 'edit');
      toast.success(t(`Đã thêm ${friend.name} vào nhóm!`, `Added ${friend.name} to the group.`));
      const data = await sharingService.getTripGroup(trip.id);
      setGroupMembers(data);
    } catch (e) {
      console.error(e);
      toast.error(t('Thêm bạn bè thất bại.', "Could not add this friend."));
    }
  };

  const handleUpdateMemberPermission = async (targetUserId, permission) => {
    try {
      await sharingService.updateMemberPermission(trip.id, targetUserId, permission);
      setGroupMembers((prev) => {
        if (!prev) return prev;
        return {
          ...prev,
          members: (prev.members || []).map((m) =>
            m.userId === targetUserId ? { ...m, permission } : m
          )
        };
      });
      toast.success(t('Đã cập nhật quyền thành viên.', "Member permissions updated."));
    } catch (_e) {
      toast.error(t('Không thể cập nhật quyền.', "Could not update permissions."));
    }
  };

  const handleRemoveMember = async (targetUserId) => {
    try {
      await sharingService.removeMember(trip.id, targetUserId);
      setGroupMembers((prev) => {
        if (!prev) return prev;
        return {
          ...prev,
          members: (prev.members || []).filter((m) => m.userId !== targetUserId)
        };
      });
      toast.success(t('Đã xóa thành viên khỏi nhóm.', "Member removed from the group."));
    } catch (_e) {
      toast.error(t('Không thể xóa thành viên.', "Could not remove the member."));
    }
  };

  const handleRemoveEditLocation = (locId) => {
    if (!canEditTrip) return;
    setEditingLocations((prev) => prev.filter((p) => String(p.id) !== String(locId)));
  };

  const moveLocation = (fromIndex, toIndex) => {
    if (!canEditTrip) return;
    setEditingLocations((prev) => {
      if (toIndex < 0 || toIndex >= prev.length) return prev;
      const next = [...prev];
      const [moved] = next.splice(fromIndex, 1);
      next.splice(toIndex, 0, moved);
      return next;
    });
  };

  const handleSaveTimeline = async () => {
    if (!canEditTrip) {
      toast.info(t('Bạn chỉ có quyền xem kế hoạch này.', "You have view-only access to this itinerary."));
      return;
    }
    try {
      const existingItems = Array.isArray(trip.items) ? trip.items : [];
      for (const item of existingItems) {
        if (item?.id) {
          await itineraryService.removeItem(trip.id, item.id);
        }
      }

      let order = 0;
      for (const loc of editingLocations) {
        if (!/^\d+$/.test(String(loc.id))) continue;
        order += 1;
        await itineraryService.addItem(trip.id, {
          locationId: loc.id,
          note: t(`Điểm dừng ${order}`, `Stop ${order}`)
        });
      }

      await fetchTrips();
      toast.success(t('Đã cập nhật lịch trình chi tiết.', "Itinerary updated."));
    } catch (error) {
      console.error(error);
      toast.error(t('Không thể lưu lịch trình. Vui lòng thử lại.', "Could not save the itinerary. Try again."));
    }
  };

  if (!trip) {
    if (isLoadingTrip) {
      return (
        <Layout>
          <div style={{ minHeight: '60vh', display: 'flex', flexDirection: 'column', alignItems: 'center', justifyContent: 'center', gap: '0.75rem' }}>
            <Loader2 className="animate-spin" size={36} color="var(--primary)" />
            <span style={{ color: 'var(--text-muted)', fontSize: '0.95rem' }}>{t("Đang nạp chi tiết chuyến đi...", "Loading trip details…")}</span>
          </div>
        </Layout>
      );
    }
    return (
      <Layout>
        <div className="trip-details-not-found">
          <h2>{t("Không tìm thấy chuyến đi", "Trip not found")}</h2>
          <p style={{ color: 'var(--text-muted)', margin: '0.5rem 0 1.25rem' }}>
            {t("Chuyến đi này có thể đã được lưu ở phiên làm việc khác hoặc liên kết không chính xác.", "This trip may be saved in a different session, or the link may be incorrect.")}
          </p>
          <div style={{ display: 'flex', gap: '0.75rem', justifyContent: 'center', flexWrap: 'wrap' }}>
            <Link to="/history" className="btn btn-primary trip-details-not-found-btn">
              {t("Xem lịch sử chuyến đi", "View trip history")}
            </Link>
            <Link to="/" className="btn btn-outline trip-details-not-found-btn">
              {t("Về trang chủ", "Back to home")}
            </Link>
          </div>
        </div>
      </Layout>
    );
  }

  const tripNotes = liveDraft?.description ?? trip.description ?? trip.notes ?? '';
  const tripPreferences = normalizeTripPreferences(trip.preferences);

  return (
    <Layout className="trip-workspace-layout">
      <div className="trip-details-container trip-workspace">
        {/* Header Navigation */}
        <div className="trip-details-header">
          <Link to="/history" className="trip-details-header-link"><ArrowLeft size={14} />{t(" Lịch sử chuyến đi", " Trip history")}</Link>
          <ChevronRight size={14} />
          <span>{t("Chi tiết kế hoạch", "Itinerary details")}</span>
        </div>

        {/* Hero Info - Signature Web Framing */}
        <div className="trip-details-featured-hero">
          <img alt="" onError={handleImageError}
            className="trip-details-hero-bg"
            src={destinationImage(trip.destination, locations[0]?.image)}
          />
          <div className="trip-details-hero-overlay" />
          <div className="trip-details-hero-content">
            <div className="trip-details-hero-top">
              <span className={`badge ${trip.status === 'generated' ? 'badge-forest' : 'badge-completed'}`}>
                {tripStatusLabel(trip.status, language)}
              </span>
              <div className="trip-details-hero-top-right">
                {trip.startDate && !['completed', 'cancelled'].includes(trip.status) && (
                  <span className="trip-details-hero-countdown">
                    <Clock size={13} /> {getDaysLeft(trip.startDate)}
                  </span>
                )}
              </div>
            </div>

            <div className="trip-details-hero-main">
              <h1 className="trip-details-hero-title">{trip.title || trip.name}</h1>
              <p className="trip-details-hero-route">
                <MapPin size={16} />
                <span>{trip.startLocation ? `${trip.startLocation} → ` : ''}{displayEndLocation} · {stopCount}{t(" điểm dừng", " stops")}</span>
              </p>

              <div className="trip-details-hero-meta">
                <div className="trip-details-hero-meta-item">
                  <Calendar size={15} />
                  <span>{safeFormatDate(trip.startDate)} - {safeFormatDate(trip.endDate)}</span>
                </div>
                <div className="trip-details-hero-meta-item">
                  <DollarSign size={15} />
                  <span>{t("Ngân sách: ", "Budget: ")}{Number(trip.budget ?? trip.totalCost ?? 0).toLocaleString()}{t(" VNĐ", " VND")}</span>
                </div>
                <div className="trip-details-hero-meta-item">
                  <Users size={15} />
                  <span>{trip.travelerCount || 1}{t(" người tham gia", " travelers")}</span>
                </div>
                {trip.transportMode && (
                  <div className="trip-details-hero-meta-item">
                    <Car size={15} />
                    <span>{({ flight: t('Máy bay', "Flight"), coach: t('Xe khách', "Coach"), train: t('Tàu hỏa', "Train"), motorbike: t('Xe máy', "Motorbike"), car: t('Ô tô tự lái', "Self-drive"), walk: t('Đi bộ', "Walking") })[trip.transportMode] || trip.transportMode}</span>
                  </div>
                )}
              </div>

              {!canEditTrip && tripPreferences.length > 0 && (
                <div className="trip-details-hero-prefs">
                  {tripPreferences.map(code => (
                    <span key={code} className="trip-details-hero-pref-tag">{tripPreferenceLabel(code, language)}</span>
                  ))}
                </div>
              )}
            </div>

            <details className="trip-workspace-actions"><summary>{t("Quản lý chuyến đi ", "Manage trip ")}<ChevronRight size={14} /></summary><div className="trip-details-hero-actions">
              {isTripOwner && <Link to={`/community?sharePlan=${trip.id}`} className="btn btn-outline trip-details-glass-btn"><MessageCircle size={16} />{t("Chia sẻ kế hoạch lên diễn đàn", "Share itinerary in the forum")}</Link>}
              {canEditTrip && (
                <button
                  type="button"
                  onClick={() => openEditorSection('general')}
                  className="btn btn-outline trip-details-glass-btn"
                >
                  <Edit3 size={16} />{t(" Chỉnh sửa kế hoạch", " Edit itinerary")}
                </button>
              )}
              {canEditTrip && ['draft', 'generated'].includes(trip.status) && (
                <button
                  disabled={statusSaving}
                  onClick={() => changeStatus(trip.status === 'draft' ? 'generated' : 'draft')}
                  className="btn btn-outline trip-details-glass-btn"
                >
                  {statusSaving ? t('Đang lưu…', "Saving…") : trip.status === 'draft' ? t('Sẵn sàng khởi hành', "Mark ready to depart") : t('Chuyển về bản nháp', "Move to drafts")}
                </button>
              )}
              {canEditTrip && ['draft', 'generated'].includes(trip.status) && (
                <button disabled={statusSaving} onClick={handleVerifyLocation} className="btn trip-details-action-finish">
                  <CheckCircle size={16} />{t(" Hoàn thành chuyến đi", " Complete trip")}
                </button>
              )}
              <button onClick={() => canEditTrip ? openEditorSection('members') : openGroupModal()} className="btn btn-outline trip-details-glass-btn">
                <Users size={16} />{t(" Nhóm kế hoạch", " Trip group")}
              </button>
              <button
                onClick={() => {
                  window.dispatchEvent(new CustomEvent('open-trip-chat', {
                    detail: { itineraryId: trip.id, tripName: trip.title || trip.name }
                  }));
                }}
                className="btn btn-primary"
                style={{ gap: 6 }}
              >
                <MessageCircle size={16} />{t(" Nhóm chat", " Group chat")}
              </button>
            </div></details>
          </div>
        </div>

        <div className="trip-details-grid">
          {/* Main Itinerary Column */}
          <div className="trip-details-main-column">
            {/* Timeline Section */}
            <div className="card trip-details-timeline-card-wrapper">
              <div className="trip-details-timeline-header">
                <div>
                  <h2 className="trip-details-timeline-title">
                    <Clock size={20} color="var(--primary)" />{t(" Lịch trình chi tiết", " Detailed itinerary")}
                  </h2>
                  <p className="trip-details-timeline-subtitle">
                    {canEditTrip ? t('Tìm điểm đến cho từng ngày, kéo để sắp xếp thứ tự.', "Find places for each day and drag them to reorder.") : t('Chọn một điểm dừng để xem vị trí trên bản đồ.', "Select a stop to see it on the map.")}
                  </p>
                </div>
                {groupedLocationsByDay.length > 1 && (
                  <div className="trip-details-day-tabs">
                    <button
                      type="button"
                      className={`trip-details-day-tab ${activeDayTab === 'all' ? 'active' : ''}`}
                      aria-pressed={activeDayTab === 'all'}
                      onClick={() => selectDayTab('all')}
                    >
                      {t("Tất cả ngày (", "All days (")}{stopCount})
                    </button>
                    {groupedLocationsByDay.map((dg) => (
                      <button
                        key={dg.day}
                        style={itineraryDayStyle(dg.day)}
                        type="button"
                        className={`trip-details-day-tab ${activeDayTab === dg.day ? 'active' : ''}`}
                        aria-pressed={activeDayTab === dg.day}
                        onClick={() => selectDayTab(dg.day)}
                      >
                        {t("Ngày ", "Day ")}{dg.day} ({dg.items.length})
                      </button>
                    ))}
                  </div>
                )}
              </div>

              <div className="trip-details-timeline">
                {canEditTrip && <div className="trip-day-actions trip-planner-global-actions">
                  <button type="button" className="btn btn-outline" disabled={plannerBusy} aria-busy={plannerBusy} onClick={() => runManualPlannerAction('optimize')}><Route size={16} aria-hidden="true" />{plannerBusy ? t('Đang xử lý…', 'Working…') : t('Tối ưu hóa lịch trình', 'Optimize itinerary')}</button>
                </div>}
                {canEditTrip && (
                  <div className="trip-place-suggestion-box">
                    <div className="trip-place-suggestion-heading"><div><strong>{t("Thêm địa điểm bằng mô tả", "Describe a place to add")}</strong><p>{t("Nhập nhu cầu tự nhiên, ví dụ “quán cà phê yên tĩnh gần biển”.", "Try a description like “a quiet café near the beach.”")}</p></div><span>{t("Ngày ", "Day ")}{suggestionDay}</span></div>
                    <form onSubmit={event => { event.preventDefault(); requestPlaceSuggestions(); }} className="plan-edit-search">
                      <label className="sr-only" htmlFor="trip-place-suggestion-query">{t("Mô tả địa điểm muốn đến", "Describe the place you want to visit")}</label>
                      <input id="trip-place-suggestion-query" value={suggestionQuery} maxLength={200} onChange={event => { resetPlaceSuggestions(); setSuggestionQuery(event.target.value); }} placeholder={t("Mô tả địa điểm muốn đến…", "Describe a place you’d like to visit…")} aria-describedby="trip-place-suggestion-help" />
                      <button type="submit" className="btn btn-outline" disabled={suggestionLoading || !suggestionQuery.trim()}>{suggestionLoading ? <><Loader2 size={16} className="animate-spin" />{t(" Đang tìm", " Searching")}</> : <><Search size={16} />{t(" Tìm gợi ý", " Find suggestions")}</>}</button>
                    </form>
                    <label className="btn btn-outline" htmlFor="trip-place-suggestion-image"><ImagePlus size={16} /> {t('Tìm bằng ảnh', 'Search by image')}</label>
                    <input id="trip-place-suggestion-image" type="file" accept="image/png,image/jpeg,image/webp" onChange={event => {
                      const file = event.target.files?.[0];
                      event.target.value = '';
                      if (file) requestImagePlaceSuggestions(file);
                    }} />
                    <p id="trip-place-suggestion-help" className="trip-place-suggestion-help">{t("Chọn địa điểm để xem trên bản đồ hoặc bấm “Thêm vào kế hoạch” để thêm vào ngày đang chỉnh.", "Select a place to see it on the map, or select “Add to itinerary” for the current day.")}</p>
                    <div aria-live="polite">
                      {suggestionFeedback?.message && <p className="trip-workspace-empty">{suggestionFeedback.message}</p>}
                      {suggestionFeedback?.options?.length > 0 && <ul>{suggestionFeedback.options.map((option, index) => <li key={index}>{option}</li>)}</ul>}
                    </div>
                    {suggestionFeedback?.expansionLabel && <button type="button" className="btn btn-outline" onClick={() => requestPlaceSuggestions(true)}>{suggestionFeedback.expansionLabel}</button>}
                    {placeSuggestions.length > 0 && <div className="trip-suggestion-results">
                      {placeSuggestions.map(place => {
                        const selected = selectedSuggestion?.id === String(place.id);
                        return (
                          <div className={`plan-edit-result${selected ? ' trip-suggestion-selected' : ''}`} key={place.id}>
                            <div>
                              <button ref={selected ? selectedSuggestionButtonRef : null} type="button" className="trip-suggestion-preview" aria-pressed={selected} onClick={() => previewSuggestion(place, true)}>
                                <MapPin size={16} aria-hidden="true" />
                                <span>
                                  <strong>{place.name}</strong>
                                  <small>{[place.address || place.city, Number.isFinite(place.distanceKm) ? `${place.distanceKm.toFixed(1)} km` : null].filter(Boolean).join(' · ')}</small>
                                  <small>{formatSuggestionPrice(place.price)} · {place.rating == null ? t('Điểm đánh giá chưa xác minh', "Rating unavailable") : `${place.rating.toFixed(1)}/5`}</small>
                                  {place.reason && <small>{place.reason}</small>}
                                </span>
                              </button>
                              {selected && !selectedSuggestion.point && <small role="status" className="trip-suggestion-no-position">{t("Địa điểm này chưa có vị trí trên bản đồ", "This place has no map location")}</small>}
                            </div>
                            <button type="button" className="btn btn-primary" onClick={() => addSuggestedStop(place)}><Plus size={14} />{t(" Thêm vào kế hoạch", " Add to itinerary")}</button>
                          </div>
                        );
                      })}
                    </div>}
                  </div>
                )}
                {visibleDayGroups.map((dayGroup) => (
                  <section key={dayGroup.day} className="trip-details-day-group" aria-labelledby={`trip-day-${dayGroup.day}`}>
                    <div className="trip-details-day-heading">
                      <h3 id={`trip-day-${dayGroup.day}`}>{t("Ngày ", "Day ")}{dayGroup.day}</h3>
                      <span className="trip-details-day-meta">
                        {(liveDraft?.startDate || trip.startDate) && `${safeFormatDate(addDays(new Date(liveDraft?.startDate || trip.startDate), dayGroup.day - 1))} – `}
                        {dayGroup.items.length}{t(" điểm dừng", " stops")}
                      </span>
                      <button
                        type="button"
                        className="trip-day-toggle"
                        aria-label={t(`Danh sách điểm dừng ngày ${dayGroup.day}`, `Stops for day ${dayGroup.day}`)}
                        aria-expanded={!collapsedDays.includes(dayGroup.day)}
                        aria-controls={`trip-day-stops-${dayGroup.day}`}
                        onClick={() => setCollapsedDays(days => days.includes(dayGroup.day)
                          ? days.filter(day => day !== dayGroup.day)
                          : [...days, dayGroup.day])}
                      >
                        <ChevronDown size={20} aria-hidden="true" />
                      </button>
                    </div>
                    {canEditTrip && (
                      <div className="trip-day-actions">
                        <button type="button" className="btn btn-outline" disabled={plannerBusy} aria-busy={plannerBusy} onClick={() => runManualPlannerAction('autofill', dayGroup.day)}><Sparkles size={16} aria-hidden="true" />{plannerBusy ? t('Đang xử lý…', 'Working…') : t(' Tự động điền địa điểm', ' Auto-fill places')}</button>
                      </div>
                    )}

                    <Reorder.Group
                      id={`trip-day-stops-${dayGroup.day}`}
                      hidden={collapsedDays.includes(dayGroup.day)}
                      axis="y"
                      values={dayGroup.items.map(entry => entry.rawItem)}
                      onReorder={items => { if (canEditTrip) editorRef.current?.reorderDay(dayGroup.day, items); }}
                      className="trip-details-day-items trip-stop-reorder-list"
                    >
                      {dayGroup.items.length === 0 && <li className="trip-workspace-empty"><p>{t("Ngày này chưa có điểm dừng.", "This day has no stops yet.")}</p></li>}
                      {dayGroup.items.map(({ loc, idx, note, rawItem }, itemIndex) => {
                        const isStopActive = String(activeWeatherLoc) === String(loc.id);
                        const stopImage = destinationImage(loc.name, loc.image);
                        return (
                          <Reorder.Item
                            value={rawItem}
                            dragListener={canEditTrip}
                            key={rawItem?.id || rawItem?.key || `${dayGroup.day}_${loc.tripLocId || loc.id}_${idx}`}
                            className={`trip-details-timeline-item ${isStopActive ? 'active' : ''}`}
                            onClick={() => { setSelectedSuggestion(null); if (loc.hasRealCoords) { setMapDay(dayGroup.day); setFocusedLocation(loc); } fetchWeather(loc.id, loc.lat, loc.lng); }}
                          >
                            <div className="trip-details-timeline-body">
                              {!stopImage.endsWith(DESTINATION_PLACEHOLDER) && (
                                <div key={stopImage} className="trip-details-timeline-thumb-box">
                                  <img
                                    src={stopImage}
                                    alt={loc.name}
                                    className="trip-details-timeline-img"
                                    onError={event => { event.currentTarget.parentElement.hidden = true; }}
                                  />
                                </div>
                              )}

                              <div className="trip-details-timeline-info">
                                <div className="trip-details-timeline-title-row">
                                  <span className="trip-stop-pin" style={{ '--pin-color': itineraryPinColor(dayGroup.day) }}>{itemIndex + 1}</span>
                                  {canEditTrip && rawItem ? <button type="button" className="trip-stop-name" aria-label={t(`Sửa điểm dừng ${rawItem.customName || rawItem.location?.name || ''}`, `Edit stop ${rawItem.customName || rawItem.location?.name || ''}`)} onClick={event => { event.stopPropagation(); setEditingStopKey(String(rawItem.id || rawItem.key)); }}>{rawItem.customName || rawItem.location?.name || t('Nhập điểm đến', "Enter a destination")}</button> : <h4 className="trip-details-timeline-name">{rawItem?.customName || loc.name}</h4>}
                                  {canEditTrip && rawItem && <button type="button" className="trip-stop-delete" aria-label={t(`Xóa điểm dừng ${rawItem.customName || loc.name}`, `Remove stop ${rawItem.customName || loc.name}`)} title={t("Xóa điểm dừng", "Remove stop")} onClick={event => { event.stopPropagation(); editorRef.current?.removeStop(rawItem.id || rawItem.key); }}><Trash2 size={17} /></button>}
                                  <button
                                    type="button"
                                    className={`trip-details-weather-trigger ${isStopActive ? 'active' : ''}`}
                                    onClick={(e) => {
                                      e.stopPropagation();
                                      fetchWeather(loc.id, loc.lat, loc.lng);
                                      weatherRef.current?.scrollIntoView({ block: 'nearest' });
                                    }}
                                    title={t("Xem thời tiết điểm dừng này", "View weather for this stop")}
                                  >
                                    <Thermometer size={13} /> {isStopActive ? t('Đang xem', "Viewing") : t('Thời tiết', "Weather")}
                                  </button>
                                </div>

                                <p className="trip-details-timeline-address">
                                  <MapPin size={13} /> {loc.address || t('Chưa có địa chỉ chi tiết', "No street address available")}
                                </p>
                                {rawItem?.scheduleConflict && <p className="trip-details-schedule-conflict" role="alert">{t("Lịch chưa xếp được: ", "Scheduling issue: ")}{rawItem.scheduleConflict}{t(". Hãy xác nhận giờ hoặc chỉnh sửa điểm dừng trước chuyến đi.", ". Confirm the time or edit this stop before your trip.")}</p>}
                                {loc.hasRealCoords && <button type="button" className="trip-workspace-locate" onClick={event => { event.stopPropagation(); locateStop(loc, dayGroup.day); }}><Navigation size={13} />{t(" Xem trên bản đồ", " View on map")}</button>}

                                {(rawItem?.startTime || rawItem?.endTime || loc.startTime || rawItem?.durationMinutes || rawItem?.travelMinutes || rawItem?.travelMinutesFromPrevious) && (
                                  <div className="trip-details-schedule-chips">
                                    {(rawItem?.startTime || loc.startTime) && (
                                      <span className="chip chip-time">
                                        <Clock size={12} />
                                        {t("Bắt đầu: ", "Start: ")}{rawItem?.startTime ? format(new Date(rawItem.startTime), 'HH:mm') : loc.startTime}
                                      </span>
                                    )}
                                    {rawItem?.endTime && <span className="chip chip-time"><Clock size={12} />{t(" Kết thúc: ", " End: ")}{format(new Date(rawItem.endTime), 'HH:mm')}</span>}
                                    {rawItem?.durationMinutes ? (
                                      <span className="chip chip-duration">
                                        {t("Thời lượng: ", "Duration: ")}{rawItem.durationMinutes}{t(" phút", " min")}
                                      </span>
                                    ) : null}
                                    {rawItem?.travelMinutes ? (
                                      <span className="chip chip-travel">
                                        <Car size={12} />{t(" Di chuyển: ", " Travel: ")}{rawItem.travelMinutes}{t(" phút", " min")}
                                      </span>
                                    ) : null}
                                    {rawItem?.travelMinutesFromPrevious > 0 ? <span className="chip chip-travel"><Car size={12} />{t(" Từ ", " From ")}{Number(rawItem.day) === 1 ? t('điểm khởi hành', "your starting point") : t('nơi lưu trú/điểm trước', "your lodging or previous stop")}: {rawItem.travelMinutesFromPrevious}{t(" phút", " min")}{rawItem.travelIsEstimatedFromPrevious ? t(' (ước tính)', "(estimated)") : ''}</span> : null}
                                  </div>
                                )}

                                {note && (
                                  <div className="trip-details-timeline-note">
                                    <StickyNote size={13} />
                                    <span>{note}</span>
                                  </div>
                                )}

                                <div className="trip-details-timeline-tags">
                                  <span className="trip-details-tag-duration">
                                    <Clock size={11} /> {loc.suggestedDuration || t('Chưa có gợi ý thời lượng', "No suggested duration")}
                                  </span>
                                  <span className="trip-details-tag-cost">
                                    <DollarSign size={11} /> {loc.estimatedCost ? t(`Phí dự kiến: ${Number(loc.estimatedCost).toLocaleString()} VNĐ`, `Estimated cost: ${Number(loc.estimatedCost).toLocaleString()} VND`) : t('Chưa có giá tham khảo', "No estimated price")}
                                  </span>
                                </div>

                                {canEditTrip && rawItem && <button type="button" className="trip-workspace-stop-editor" onClick={event => { event.stopPropagation(); setEditingStopKey(String(rawItem.id || rawItem.key)); }}>{t("Sửa ngày, giờ & ghi chú", "Edit day, time, and notes")}</button>}
                                {isEditingInfo && (
                                  <div className="trip-details-actions" style={{ marginTop: '0.6rem', gap: '0.4rem' }}>
                                    <button className="btn btn-outline" style={{ padding: '0.2rem 0.5rem', fontSize: '0.75rem' }} onClick={(e) => { e.stopPropagation(); moveLocation(idx, idx - 1); }}>{t("Lên", "Move up")}</button>
                                    <button className="btn btn-outline" style={{ padding: '0.2rem 0.5rem', fontSize: '0.75rem' }} onClick={(e) => { e.stopPropagation(); moveLocation(idx, idx + 1); }}>{t("Xuống", "Move down")}</button>
                                    <button className="btn btn-outline" style={{ padding: '0.2rem 0.5rem', fontSize: '0.75rem', color: 'var(--accent-danger)' }} onClick={(e) => { e.stopPropagation(); handleRemoveEditLocation(loc.id); }}>{t("Xóa điểm", "Remove stop")}</button>
                                  </div>
                                )}
                              </div>
                            </div>
                          </Reorder.Item>
                        );
                      })}
                    </Reorder.Group>
                    {canEditTrip && <div className="trip-day-add"><button type="button" className="trip-stop-add" onClick={() => setAddingDay(dayGroup.day)}><Plus size={16} />{t(" Thêm điểm đến", " Add a destination")}</button></div>}
                  </section>
                ))}
              </div>
            </div>

            {/* Interactive Route Map */}
            <section className="card trip-details-map-card" ref={mapRef} aria-labelledby="trip-map-title">
              <div className="trip-details-map-header">
                <h2 className="trip-details-map-title" id="trip-map-title"><MapPin size={18} />{t(" Bản đồ lộ trình", " Route map")}</h2>
                <select aria-label={t("Ngày trên bản đồ", "Day shown on the map")} value={activeMapDay} onChange={event => {
                  setMapDay(event.target.value === 'all' ? 'all' : Number(event.target.value));
                  setFocusedLocation(null);
                }}>
                  <option value="all">{t("Tất cả ngày", "All days")}</option>
                  {groupedLocationsByDay.map(({ day }) => <option key={day} value={day}>{t("Ngày ", "Day ")}{day}</option>)}
                </select>
              </div>
              {isEditingInfo && <div className="trip-details-map-header">
                {isEditingInfo && (
                  <div className="trip-details-map-actions">
                    <button className="btn btn-primary" style={{ padding: '0.35rem 0.75rem', fontSize: '0.825rem' }} onClick={handleSaveTimeline}>{t("Lưu lịch trình", "Save itinerary")}</button>
                    <button className="btn btn-outline" style={{ padding: '0.35rem 0.75rem', fontSize: '0.825rem' }} onClick={() => setEditingLocations(locations.map(normalizeMapLoc))}>{t("Khôi phục", "Restore")}</button>
                  </div>
                )}
              </div>}
              <div className="trip-details-map-view">
                <MapComponent
                  selectedLocations={mapDayGroups.flatMap(group => group.items.map((entry, index) => ({ ...entry.loc, day: group.day, stopNumber: index + 1 })))}
                  startLocation={liveDraft?.startLocation ? { name: liveDraft.startLocation, latitude: liveDraft.startLocationLatitude, longitude: liveDraft.startLocationLongitude } : { name: trip.startLocation, latitude: trip.startLocationLatitude, longitude: trip.startLocationLongitude }}
                  focusedLocation={focusedLocation}
                  searchContext={liveDraft?.destination ?? trip.destination}
                  numberMarkers
                  showRoute={activeMapDay !== 'all'}
                  suggestionLocations={canEditTrip && (activeMapDay === 'all' || activeMapDay === suggestionDay) ? placeSuggestions : []}
                  onLocationAdd={canEditTrip ? location => addDayStop(location, activeMapDay === 'all' ? suggestionDay : activeMapDay) : undefined}
                  suggestionPreview={selectedSuggestion?.point}
                  onSuggestionSelect={previewSuggestion}
                  onSuggestionAdd={canEditTrip ? addSuggestedStop : undefined}
                  onLocationRemove={canEditTrip ? key => editorRef.current?.removeStop(key) : undefined}
                />
              </div>
            </section>
          </div>

          {canEditTrip ? <div className="card trip-details-edit-form-card" id="plan-editor">
            <TripEdit embedded editorRef={editorRef} onDraftChange={setLiveDraft} onSaved={updated => { setDbTrip(updated); setPackingItems(updated.packingItems || []); setGroupMembers(null); }} />
          </div> : <TripBudget plan={trip} memberCount={collaborators.length + 1} onMembersClick={openGroupModal} />}

          {/* Sidebar: Weather & Packing & Notes */}
          <div className="trip-details-sidebar">
            {/* Weather Card */}
            <div className="trip-details-weather-card" ref={weatherRef}>
              <div className="trip-details-weather-header">
                <div className="trip-details-weather-title-box">
                  <Thermometer size={18} className="trip-details-weather-icon" />
                  <h3 className="trip-details-weather-title">{tripForecastDays.length ? t("Thời tiết chuyến đi", "Trip weather") : t("Thời tiết hiện tại", "Current weather")}</h3>
                </div>
                <span className="trip-details-weather-badge">{tripForecastDays.length ? t("Theo ngày", "Daily") : t("Hiện tại", "Current")}</span>
              </div>

              <AnimatePresence mode="wait">
                {activeWeatherLoc && weatherData[activeWeatherLoc] ? (
                  <motion.div
                    key={activeWeatherLoc}
                    initial={{ opacity: 0, y: 10 }}
                    animate={{ opacity: 1, y: 0 }}
                    exit={{ opacity: 0, y: -10 }}
                    className="trip-details-weather-content"
                  >
                    <div className="trip-details-weather-loc-name">
                      <MapPin size={13} />
                      <span>
                        {(() => {
                          const flat = locations.find(l => String(l.id) === String(activeWeatherLoc));
                          return flat?.name || t('Điểm dừng đã chọn', "Selected stop");
                        })()}
                      </span>
                    </div>

                    <div className="trip-details-weather-main">
                      <div className="trip-details-weather-temp">{weatherData[activeWeatherLoc].temp}</div>
                      <div className="trip-details-weather-cond">{weatherData[activeWeatherLoc].condition}</div>
                    </div>

                    <div className="trip-details-weather-grid">
                      <div className="trip-details-weather-stat">
                        <div className="trip-details-weather-label">{t("Lượng mưa", "Rainfall")}</div>
                        <div className="trip-details-weather-val">{weatherData[activeWeatherLoc].rain_mm == null ? '--' : `${weatherData[activeWeatherLoc].rain_mm} mm`}</div>
                      </div>
                      <div className="trip-details-weather-stat">
                        <div className="trip-details-weather-label">{t("Vị trí điểm dừng", "Stop location")}</div>
                        <div className="trip-details-weather-val">
                          {(() => {
                            for (const dg of groupedLocationsByDay) {
                              const found = dg.items.find(({ loc }) => String(loc.id) === String(activeWeatherLoc));
                              if (found) return t(`Ngày ${dg.day} · #${dg.items.indexOf(found) + 1}`, `Day ${dg.day} · #${dg.items.indexOf(found) + 1}`);
                            }
                            const flatIdx = locations.findIndex(l => String(l.id) === String(activeWeatherLoc));
                            return flatIdx >= 0 ? `#${flatIdx + 1}` : '--';
                          })()}
                        </div>
                      </div>
                    </div>
                  </motion.div>
                ) : (
                  <div className="trip-details-weather-loading">
                    {geoLoading ? (
                      <>
                        <Loader2 className="animate-spin" size={24} style={{ margin: '0 auto 0.5rem' }} />
                        <p style={{ margin: 0, fontSize: '0.85rem' }}>{t("Đang nạp dữ liệu thời tiết...", "Loading weather…")}</p>
                      </>
                    ) : (
                      <p style={{ fontSize: '0.85rem', margin: 0 }}>
                        {t("Bấm vào bất kỳ điểm dừng nào trên lịch trình để cập nhật thời tiết.", "Select a stop on the itinerary to see its weather.")}
                      </p>
                    )}
                  </div>
                )}
              </AnimatePresence>
              {tripForecastLoading && <p className="trip-details-weather-loading">{t("Đang tải dự báo cho ngày đi…", "Loading trip forecast…")}</p>}
              {tripForecastDays.length > 0 && <div className="trip-details-weather-forecast-list" aria-label={t("Dự báo thời tiết theo ngày", "Daily weather forecast")}>
                {tripForecastDays.map(({ date, forecast }) => <div className="trip-details-weather-forecast-row" key={date}>
                  <strong>{safeFormatDate(date)}</strong>
                  {forecast ? <><span>{forecast.condition}</span><span>{forecast.temp}</span>{Number(forecast.rain_mm) > 0 && <span>{t("Mưa", "Rain")}: {forecast.rain_mm} mm</span>}</>
                    : <span className="trip-details-weather-no-forecast">{tripForecastLoading ? t("Đang tải…", "Loading…") : t("Chưa có dữ liệu dự báo", "Forecast unavailable")}</span>}
                </div>)}
              </div>}
            </div>

            {/* Packing Checklist Card */}
            <div className="card trip-details-packing-card">
              <div className="trip-details-sidebar-card-header">
                <h3 className="trip-details-sidebar-card-title">
                  <Briefcase size={18} color="var(--primary)" />{t(" Đồ cần mang theo (", " Packing list (")}{packingItems.filter(p => p.isPacked).length}/{packingItems.length})
                </h3>
                <button
                  type="button"
                  onClick={() => setShowPackingPicker(true)}
                  disabled={!canEditTrip}
                  className="btn btn-outline"
                  style={{ padding: '0.25rem 0.55rem', fontSize: '0.8rem', display: 'flex', alignItems: 'center', gap: '0.3rem' }}
                >
                  <Plus size={13} />{t(" Thêm đồ", " Add item")}
                </button>
              </div>

              {packingItems.length > 0 ? (
                <>
                  <div className="trip-details-packing-progress-track">
                    <div
                      className="trip-details-packing-progress-fill"
                      style={{
                        width: `${Math.round((packingItems.filter(p => p.isPacked).length / Math.max(1, packingItems.length)) * 100)}%`
                      }}
                    />
                  </div>

                  <div className="trip-details-packing-items-list">
                    {packingItems.map((item) => (
                      <div
                        key={item.id || item.key}
                        className={`trip-details-packing-item-row ${item.isPacked ? 'packed' : ''}`}
                        onClick={() => { if (canEditTrip) editorRef.current?.togglePacking(item.id || item.key); }}
                      >
                        {item.isPacked ? (
                          <CheckSquare size={16} className="packing-check-icon checked" />
                        ) : (
                          <Square size={16} className="packing-check-icon" />
                        )}
                        <div className="packing-item-text">
                          <span className="packing-item-name">{item.itemName || item.name}</span>
                          {item.notes && <span className="packing-item-note">({item.notes})</span>}
                        </div>
                        <label className="packing-item-qty" onClick={event => event.stopPropagation()}>
                          x{canEditTrip ? <input type="number" min={1} max={10000} aria-label={t(`Số lượng ${item.itemName || item.name}`, `Quantity for ${item.itemName || item.name}`)} value={item.quantity ?? 1} onChange={event => editorRef.current?.setPackingQuantity(item.id || item.key, event.target.value)} /> : (item.quantity || 1)}
                        </label>
                        <button
                          type="button"
                          onClick={(e) => { e.stopPropagation(); if (canEditTrip) editorRef.current?.removePacking(item.id || item.key); }}
                          disabled={!canEditTrip}
                          className="trip-details-packing-delete-btn"
                          title={t("Xóa món đồ này", "Remove this item")}
                        >
                          <Trash2 size={14} />
                        </button>
                      </div>
                    ))}
                  </div>
                </>
              ) : (
                <div className="trip-details-packing-empty">
                  <p>{t("Chưa có danh sách đồ chuẩn bị cho chuyến đi này.", "There’s no packing list for this trip yet.")}</p>
                  <button
                    type="button"
                    onClick={() => setShowPackingPicker(true)}
                    disabled={!canEditTrip}
                    className="btn btn-outline"
                    style={{ fontSize: '0.8rem', padding: '0.35rem 0.75rem', display: 'inline-flex', alignItems: 'center', gap: '0.4rem' }}
                  >
                    <Plus size={13} />{t(" Chọn từ danh mục mẫu", " Choose from templates")}
                  </button>
                </div>
              )}
            </div>

            {/* Notes Card */}
            {tripNotes.trim() && <div className="card trip-details-notes-card">
              <h3 className="trip-details-sidebar-card-title">
                <StickyNote size={18} color="var(--primary)" />{t(" Ghi chú chuyến đi", " Trip notes")}
              </h3>
              <div className="trip-details-notes-box">
                <p className="trip-details-notes-content">
                  {tripNotes}
                </p>
              </div>
            </div>}
          </div>
        </div>

        {showPackingPicker && canEditTrip && <PackingDraftPicker catalog={editorRef.current?.packingCatalog || []} selected={packingItems} onAdd={item => editorRef.current?.addPacking(item)} onRemove={key => editorRef.current?.removePacking(key)} onClose={() => setShowPackingPicker(false)} />}
        {/* Confirmation Modal */}
        <AnimatePresence>
          {isConfirming && (
            <div className="trip-details-modal-overlay">
              <motion.div
                initial={{ opacity: 0, scale: 0.9 }}
                animate={{ opacity: 1, scale: 1 }}
                exit={{ opacity: 0, scale: 0.9 }}
                className="card trip-details-modal-card"
              >
                <div className="trip-details-modal-header">
                  <h2 className="trip-details-modal-title">{t("Hoàn thành chuyến đi", "Complete trip")}</h2>
                  <button onClick={() => setIsConfirming(false)} className="trip-details-modal-close"><X size={24} /></button>
                </div>

                <div className="trip-details-modal-body">
                  <Navigation size={48} color="var(--primary)" className="trip-details-modal-icon" />
                  <p className="trip-details-modal-text">{t("Chúng tôi cần xác nhận vị trí của bạn để đánh dấu chuyến đi là hoàn thành.", "Verify your location to mark this trip complete.")}</p>

                  {geoLoading ? (
                    <div className="trip-details-modal-loading">
                      <Loader2 className="animate-spin" size={20} />
                      <span>{t("Đang xác định vị trí...", "Finding your location…")}</span>
                    </div>
                  ) : completionResult ? (
                    <div className={`trip-details-modal-result ${completionResult.success ? 'trip-details-modal-success' : 'trip-details-modal-error-result'}`}>
                      {completionResult.success ? <CheckCircle size={20} /> : <AlertTriangle size={20} />}
                      {completionResult.message}
                    </div>
                  ) : (
                    <button onClick={handleVerifyLocation} className="btn btn-primary trip-details-modal-full-btn">{t("Xác nhận vị trí hiện tại", "Verify current location")}</button>
                  )}

                  {geoError && (
                      <div className="trip-details-modal-error"><AlertTriangle size={16} /> {geoError}</div>
                  )}
                </div>

                <div className="trip-details-modal-footer">
                  <button onClick={() => setIsConfirming(false)} className="btn btn-outline trip-details-modal-btn">{t("Hủy", "Cancel")}</button>
                  <button
                    onClick={handleFinishTrip}
                    disabled={!completionResult?.success || statusSaving}
                    className="btn btn-primary trip-details-modal-btn trip-details-modal-btn-confirm"
                  >
                    {t("Xác nhận hoàn thành", "Confirm completion")}
                  </button>
                </div>
              </motion.div>
            </div>
          )}
        </AnimatePresence>

        <AnimatePresence>
          {showGroupModal && (
            <div className="trip-details-modal-overlay">
              <motion.div
                initial={{ opacity: 0, scale: 0.9 }}
                animate={{ opacity: 1, scale: 1 }}
                exit={{ opacity: 0, scale: 0.9 }}
                className="card trip-details-modal-card trip-details-group-modal"
              >
                <div className="trip-details-modal-header">
                  <h2 className="trip-details-modal-title">{t("Nhóm kế hoạch", "Trip group")}</h2>
                  <button onClick={() => setShowGroupModal(false)} className="trip-details-modal-close"><X size={24} /></button>
                </div>
                <div className="trip-details-modal-body trip-details-group-body">
                  <div className="trip-details-group-owner">
                    <div className="trip-details-member-avatar">
                      {groupOwner?.avatar ? <img src={groupOwner.avatar} alt={groupOwner.name} /> : <Users size={18} />}
                    </div>
                    <div>
                      <div className="trip-details-member-name">{groupOwner?.name || t('Trưởng nhóm', "Group leader")}</div>
                      <div className="trip-details-member-email">{groupOwner?.email || t('Chủ kế hoạch', "Itinerary owner")}</div>
                    </div>
                    <span className="trip-details-member-role">{t("Trưởng nhóm", "Group leader")}</span>
                  </div>

                  {isTripOwner && (
                    <div className="trip-details-group-invite-link">
                      <button className="btn btn-primary" onClick={handleCreateInviteLink}>
                        <UserPlus size={18} />{t(" Tạo link mời", " Create invitation link")}
                      </button>
                      {inviteLink && (
                        <input
                          className="btn-outline trip-planner-input"
                          value={inviteLink}
                          readOnly
                          onFocus={(e) => e.target.select()}
                        />
                      )}
                    </div>
                  )}

                  <div className="trip-details-group-list">
                    <div className="trip-details-group-list-title">
                      {t("Thành viên (", "Members (")}{collaborators.length})
                    </div>
                    {groupLoading ? (
                      <div className="trip-details-group-empty">
                        <Loader2 className="animate-spin" size={20} />{t(" Đang tải nhóm...", " Loading group…")}
                      </div>
                    ) : collaborators.length === 0 ? (
                      <div className="trip-details-group-empty">{t("Chưa có thành viên nào tham gia kế hoạch này.", "Nobody has joined this trip yet.")}</div>
                    ) : (
                      collaborators.map((member) => (
                        <div className="trip-details-group-member" key={member.userId}>
                          <div className="trip-details-member-avatar">
                            {member.user?.avatar ? <img src={member.user.avatar} alt={member.user.name} /> : <Users size={18} />}
                          </div>
                          <div className="trip-details-member-main">
                            <div className="trip-details-member-name">{member.user?.name || t('Thành viên', "Member")}</div>
                            <div className="trip-details-member-email">{member.user?.email}</div>
                          </div>
                          {isTripOwner ? (
                            <>
                              <select
                                className="btn-outline trip-details-member-permission"
                                value={member.permission || 'view'}
                                onChange={(e) => handleUpdateMemberPermission(member.userId, e.target.value)}
                              >
                                <option value="view">{t("Chỉ xem", "Can view")}</option>
                                <option value="edit">{t("Chỉnh sửa", "Can edit")}</option>
                              </select>
                              <button className="btn btn-outline trip-details-member-remove" onClick={() => handleRemoveMember(member.userId)}>
                                <Trash2 size={16} />
                              </button>
                            </>
                          ) : (
                            <span className="trip-details-member-role">
                              {member.permission === 'edit' ? t('Chỉnh sửa', "Can edit") : t('Chỉ xem', "Can view")}
                            </span>
                          )}
                        </div>
                      ))
                    )}
                  </div>

                  {isTripOwner && (
                    <div className="trip-details-group-list" style={{ marginTop: '1.5rem', borderTop: '1px solid var(--border-color)', paddingTop: '1rem' }}>
                      <div className="trip-details-group-list-title">{t("Mời bạn bè", "Invite friends")}</div>
                      {loadingFriends ? (
                        <div className="trip-details-group-empty"><Loader2 className="animate-spin" size={16} />{t(" Đang tải bạn bè...", " Loading friends…")}</div>
                      ) : friendsList.length === 0 ? (
                        <div className="trip-details-group-empty">{t("Bạn chưa có bạn bè nào.", "You haven’t added any friends yet.")}</div>
                      ) : (
                        friendsList.map(friend => {
                          const isAlreadyMember = collaborators.some(c => String(c.userId) === String(friend.id));
                          return (
                            <div className="trip-details-group-member" key={friend.id}>
                              <div className="trip-details-member-avatar">
                                <img src={friend.avatar || '/avatars/traveler.svg'} alt={friend.name} />
                              </div>
                              <div className="trip-details-member-main">
                                <div className="trip-details-member-name">{friend.name}</div>
                                <div className="trip-details-member-email">{friend.email}</div>
                              </div>
                              {isAlreadyMember ? (
                                <span className="trip-details-member-role">{t("Đã tham gia", "Already joined")}</span>
                              ) : (
                                <button className="btn btn-outline" style={{ padding: '0.25rem 0.5rem', fontSize: '0.8rem' }} onClick={() => handleInviteFriend(friend)}>
                                  <UserPlus size={14} style={{ marginRight: 4 }} />{t(" Thêm", " Add")}
                                </button>
                              )}
                            </div>
                          );
                        })
                      )}
                    </div>
                  )}
                </div>
                <div className="trip-details-modal-footer" style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                  <button
                    onClick={() => {
                      setShowGroupModal(false);
                      window.dispatchEvent(new CustomEvent('open-trip-chat', {
                        detail: { itineraryId: trip.id, tripName: trip.title || trip.name }
                      }));
                    }}
                    className="btn btn-primary"
                    style={{ gap: 6 }}
                  >
                    <MessageCircle size={16} />{t(" Mở nhóm chat", " Open group chat")}
                  </button>
                  <button onClick={() => setShowGroupModal(false)} className="btn btn-outline trip-details-modal-btn">
                    {t("Đóng", "Close")}
                  </button>
                </div>
              </motion.div>
            </div>
          )}
        </AnimatePresence>

        {canEditTrip && addingDay !== null && <PlanDialog title={t(`Thêm điểm đến · Ngày ${addingDay}`, `Add a destination · Day ${addingDay}`)} onClose={() => setAddingDay(null)}><PlaceSearch context={trip.destination} onSelect={location => { addDayStop(location, addingDay); setAddingDay(null); }} /><button type="button" className="btn btn-outline trip-stop-add" onClick={() => { const key = addDayStop(null, addingDay); setAddingDay(null); if (key) setEditingStopKey(key); }}><Plus size={15} />{t(" Nhập điểm đến thủ công", " Enter a destination manually")}</button></PlanDialog>}
        {canEditTrip && editingStop?.rawItem && <PlanDialog title={t("Sửa điểm dừng", "Edit stop")} onClose={() => setEditingStopKey(null)}><label>{t("Tên điểm đến", "Destination name")}<input autoFocus aria-label={t("Tên điểm dừng", "Stop name")} placeholder={t("Nhập điểm đến", "Enter a destination")} maxLength={255} value={editingStop.rawItem.customName || editingStop.rawItem.location?.name || ''} onChange={event => editorRef.current?.updateStop(editingStopKey, { customName: event.target.value })} /></label><TripStopFields item={editingStop.rawItem} startDate={liveDraft?.startDate || trip.startDate} onChange={changes => editorRef.current?.updateStop(editingStopKey, changes)} onRemove={() => { editorRef.current?.removeStop(editingStopKey); setEditingStopKey(null); }} onMove={direction => {
          const items = groupedLocationsByDay.find(group => group.day === editingStop.day).items.map(entry => entry.rawItem);
          const index = items.findIndex(item => String(item.id || item.key) === editingStopKey);
          const target = index + direction;
          if (target < 0 || target >= items.length) return;
          [items[index], items[target]] = [items[target], items[index]];
          editorRef.current?.reorderDay(editingStop.day, items);
        }} /><footer><button type="button" className="btn btn-primary" onClick={() => setEditingStopKey(null)}>Xong</button></footer></PlanDialog>}
      </div>
    </Layout>
  );
};

export default TripDetails;
