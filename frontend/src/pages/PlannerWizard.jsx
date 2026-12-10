import React, { useEffect, useMemo, useState } from 'react';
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

const PlannerWizard = () => {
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
  const [toast, setToast] = useState('');

  // Step 1: Trip info - pre-fill destination from URL if available
  const initialLocationId = new URLSearchParams(source).get('locationId') || '';
  const initialInfo = useMemo(() => {
    const params = new URLSearchParams(source);
    const destination = params.get('region') || params.get('destination') || '';
    const totalDays = Number(params.get('totalDays') || 3);
    return {
      destination,
      name: destination ? `Du lịch ${destination}` : '',
      startDate: '',
      endDate: '',
      totalDays: Number.isFinite(totalDays) && totalDays > 0 ? totalDays : 3,
      budget: params.get('budget') || '',
      preferences: (params.get('preferences') || '').split(',').map(value => value.trim()).filter(Boolean),
      travelerCount: 1,
      departureTime: '08:00',
      maxStopsPerDay: 'auto',
      startLocation: null,
      transportMode: 'auto'
    };
  }, [source]);
  const [tripInfo, setTripInfo] = useDraft(scope, 'tripInfo', initialInfo);

  const [friendsList, setFriendsList] = useState([]);
  const [selectedFriendIds, setSelectedFriendIds] = useDraft(scope, 'friendIds', emptyList);

  useEffect(() => {
    friendService.getFriends().then(f => setFriendsList(f || [])).catch(() => { });
  }, []);

  // Step 2: Suggestions + selection
  const [suggestions, setSuggestions] = useDraft(scope, 'suggestions', emptyList);
  const [selectedLocations, setSelectedLocations] = useDraft(scope, 'selectedLocations', emptyList);

  // Step 3: Timeline plan
  const [_autoPlan, setAutoPlan] = useState(null);
  const [currentPlan, setCurrentPlan] = useDraft(scope, 'plan', null);
  const [planNotice, setPlanNotice] = useDraft(scope, 'planNotice', '');
  const [showEditTripInfo, setShowEditTripInfo] = useState(false);
  const [pendingAdjustment, setPendingAdjustment] = useDraft(scope, 'pendingAdjustment', null);
  const [adjustmentLoading, setAdjustmentLoading] = useDraft(scope, 'adjustmentLoading', false);
  const [acknowledgedLongTravel, setAcknowledgedLongTravel] = useDraft(scope, 'acknowledgedLongTravel', emptyAcknowledgements);

  // Computed days from dates
  const { startDate, endDate } = tripInfo;
  const computeDays = () => daysBetween(startDate, endDate) || tripInfo.totalDays;

  useEffect(() => {
    const nextDays = daysBetween(startDate, endDate);
    if (nextDays) setTripInfo(prev => nextDays === prev.totalDays ? prev : { ...prev, totalDays: nextDays });
  }, [startDate, endDate, setTripInfo]);

  // Handle pre-selected location from Explore page
  useEffect(() => {
    const fetchPreselectedLocation = async () => {
      if (initialLocationId) {
        try {
          const loc = await locationService.getLocationById(initialLocationId);
          if (loc) {
            setSelectedLocations(previous => previous.length ? previous : [loc]);
            setTripInfo(previous => previous.destination ? previous : {
              ...previous,
              destination: loc.region || loc.city || loc.name,
              name: previous.name || `Chuyến đi ${loc.name}`
            });
          }
        } catch (err) {
          console.error("Failed to fetch preselected location:", err);
        }
      }
    };
    fetchPreselectedLocation();
  }, [initialLocationId, setSelectedLocations, setTripInfo]);

  // Step 1: AI generates an initial editable plan
  const handleNextToStep2 = async () => {
    if (loading) return;
    if (!tripInfo.startDate || !tripInfo.endDate) { setToast('Hãy chọn ngày xuất phát và ngày kết thúc.'); return; }
    if (tripInfo.startDate < localTodayIso()) { setToast('Ngày xuất phát không thể trước ngày hiện tại.'); return; }
    try { aiTripDates(tripInfo.startDate, tripInfo.endDate, computeDays()); }
    catch (error) { setToast(error.message); return; }
    if (!Number.isFinite(Number(tripInfo.budget || 0)) || Number(tripInfo.budget || 0) < 0) { setToast('Ngân sách phải là số không âm.'); return; }
    if (!tripInfo.destination.trim()) {
      setToast('Vui lòng nhập địa điểm bạn muốn đi!');
      setTimeout(() => setToast(''), 2500);
      return;
    }

    await generatePlan();
  };

  const generatePlan = async (locations = []) => {
    if (loading) return;
    setLoading(true); setToast('');
    try {
      const travelerCount = Number(tripInfo.travelerCount);
      if (!Number.isInteger(travelerCount) || travelerCount < 1 || travelerCount > 100) throw new Error('Số người tham gia phải từ 1 đến 100.');
      if (!/^([01]\d|2[0-3]):[0-5]\d$/.test(String(tripInfo.departureTime || ''))) throw new Error('Giờ khởi hành phải theo định dạng HH:mm.');
      if (tripInfo.maxStopsPerDay !== 'auto' && (!Number.isInteger(Number(tripInfo.maxStopsPerDay)) || Number(tripInfo.maxStopsPerDay) < 1 || Number(tripInfo.maxStopsPerDay) > 20)) throw new Error('Số điểm hoạt động mỗi ngày phải từ 1 đến 20.');
      const start = tripInfo.startLocation;
      const hasValidStart = start && start.latitude != null && start.latitude !== '' && start.longitude != null && start.longitude !== ''
        && Number.isFinite(Number(start.latitude)) && Number(start.latitude) >= -90 && Number(start.latitude) <= 90
        && Number.isFinite(Number(start.longitude)) && Number(start.longitude) >= -180 && Number(start.longitude) <= 180;
      if (!hasValidStart) throw new Error('Hãy xác định vị trí khởi hành bằng GPS hoặc chọn thủ công trên bản đồ trước khi tạo lịch.');
      const selectedLocationIds = [];
      for (const location of locations) {
        const saved = /^\d+$/.test(String(location.id)) ? location : await locationService.createManual({
          name: location.name, address: location.address, region: tripInfo.destination,
          latitude: location.latitude ?? location.lat, longitude: location.longitude ?? location.lng,
          category: location.category, country: 'Vietnam'
        });
        if (!/^\d+$/.test(String(saved.id))) throw new Error(`Chưa lưu được địa điểm “${location.name}”. Hãy thử lại.`);
        selectedLocationIds.push(String(saved.id));
      }
      const plan = await locationService.getAutoPlan({
        region: tripInfo.destination.trim(), days: computeDays(), budget: getEffectiveBudget(),
        preferences: tripInfo.preferences, travelerCount,
        transportMode: tripInfo.transportMode, startDate: tripInfo.startDate, endDate: tripInfo.endDate,
        selectedLocationIds, departureTime: tripInfo.departureTime, maxStopsPerDay: tripInfo.maxStopsPerDay,
        startLocation: tripInfo.startLocation
      });
      if (!plan.days?.some(day => day.items?.length)) throw new Error('Chưa có dữ liệu địa điểm cho điểm đến này. Hãy thử lại sau.');
      const stops = plan.days.flatMap(day => [...day.items, ...(day.unassignedItems || [])].map(item => item.location || item).filter(stop => stop && (stop.id || stop.name)));
      const uniqueStops = [...new Map(stops.map(stop => [String(stop.id || stop.name), stop])).values()];
      setSuggestions(uniqueStops);
      setSelectedLocations(uniqueStops);
      setAutoPlan(plan);
      setCurrentPlan(plan);
      setAcknowledgedLongTravel(new Set());
      const recommendation = plan.recommendedStopsPerDay ? `AI gợi ý khoảng ${plan.recommendedStopsPerDay} điểm hoạt động mỗi ngày dựa trên thời lượng và thời gian di chuyển.` : '';
      setPlanNotice([plan.generationMethod === 'rule-based' ? 'Lịch trình được sắp xếp từ các địa điểm thực có sẵn; dịch vụ AI hiện chưa phản hồi.' : plan.description, recommendation].filter(Boolean).join(' '));
      setStep(3);
    } catch (error) { setToast(error.response?.data?.message || error.message || 'Chưa lấy được dữ liệu địa điểm. Hãy thử lại.'); }
    finally { setLoading(false); }
  };

  const handleNextToStep3 = () => generatePlan(selectedLocations);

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
    setToast('');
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
      setToast(error.response?.data?.message || error.message || 'Không thể tính trước phương án điều chỉnh.');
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

  const saveManualPlan = async () => {

    const itinerary = await itineraryService.create({
      name: tripInfo.name || `Du lịch ${tripInfo.destination}`,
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
      name: tripInfo.name || finalPlan?.planName || `Du lịch ${tripInfo.destination}`,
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
      description: aiPlanDescription({ ...finalPlan, costAllocation: null }) + (finalPlan?.warnings?.length ? `\n\nCảnh báo cần xác nhận:\n${finalPlan.warnings.map(item => `Ngày ${item.day}: ${item.reason}`).join('\n')}` : ''),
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
      setToast(detail ? `Không thể lưu kế hoạch: ${detail}` : 'Có lỗi khi lưu. Vui lòng thử lại.');
      setTimeout(() => setToast(''), 2500);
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

  return (
    <Layout>
      <div className="wizard-container">
        {step > 1 && <header className="wizard-result-heading"><h1>{step === 2 ? 'Chọn những điểm muốn ghé.' : 'Hành trình của bạn.'}</h1><p>{tripInfo.destination} · Mỗi điểm dừng đều có thể điều chỉnh.</p></header>}
        {toast && (
          <div className="card" style={{ position: 'fixed', right: 20, top: 90, zIndex: 3000, padding: '0.75rem 1rem' }}>
            {toast}
          </div>
        )}
        {/* Progress Steps */}
        <div className="wizard-progress">
          {[
            { num: 1, label: 'Thông tin', icon: MapPin },
            { num: 2, label: 'Chọn địa điểm', icon: Sparkles },
            { num: 3, label: 'Lịch trình', icon: Calendar }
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
                <header className="wizard-setup-heading"><h2>Bắt đầu hành trình</h2><p>Chọn điểm đến, ngày đi và bạn cùng lập kế hoạch.</p></header>
                <TripSetupForm info={tripInfo} onChange={setTripInfo} friends={friendsList} selectedFriendIds={selectedFriendIds} onFriendsChange={setSelectedFriendIds} />
                <footer className="wizard-setup-footer"><button type="button" className="btn btn-outline" onClick={() => navigate(`/planner/map?destination=${encodeURIComponent(tripInfo.destination)}`)}><MapPin size={16} /> Tự lập lịch trình</button><button className="btn btn-primary" disabled={loading}>{loading ? <Loader2 size={16} className="animate-spin" /> : <Wand2 size={16} />} {loading ? 'Đang lấy địa điểm và lập lịch…' : 'Tạo lịch trình'} <ChevronRight size={16} /></button></footer>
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
                  <ChevronLeft size={18} /> Quay lại
                </button>
                <button
                  onClick={handleNextToStep3}
                  disabled={loading || selectedLocations.length === 0}
                  className="btn btn-primary wizard-next-btn"
                >
                  {loading ? (
                    <><Loader2 className="animate-spin" size={18} /> AI đang tạo lịch trình...</>
                  ) : (
                    <>Tạo lại lịch trình <ChevronRight size={18} /></>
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
              {planNotice && <p role="status" className="card" style={{ padding: '1rem', marginBottom: '1rem' }}>{planNotice}</p>}
              {currentPlan?.warnings?.some(warning => !warning.location || warning.longTravel) && <section className="card" style={{ padding: '1rem', marginBottom: '1rem' }} role="alert"><strong>Lịch trình cần bạn xác nhận</strong>{currentPlan.warnings.filter(warning => !warning.location || warning.longTravel).map((warning, index) => {
                if (warning.longTravel && acknowledgedLongTravel.has(warningKey(warning))) return null;
                const dayItems = currentPlan.days?.find(day => Number(day.dayNumber) === Number(warning.day))?.items || [];
                const affectedItem = dayItems.find(item => {
                  const itemId = item.locationId || item.location?.id;
                  const itemName = item.locationName || item.location?.name || item.customName;
                  return warning.locationId != null ? String(itemId) === String(warning.locationId) : itemName === warning.location;
                });
                return <div key={`${warning.day}-${index}`} style={{ marginTop: '.65rem' }}>
                  <p style={{ margin: 0 }}><strong>{warning.longTravel ? 'Cảnh báo thời gian di chuyển quá dài:' : `Ngày ${warning.day || 'toàn chuyến'}${warning.location ? ` · ${warning.location}` : ''}:`}</strong> {warning.reason}. {warning.longTravel && warning.suggestedTransport ? `Gợi ý: cân nhắc ${warning.suggestedTransport === 'flight' ? 'máy bay' : warning.suggestedTransport === 'train' ? 'tàu hỏa' : warning.suggestedTransport}.` : `Gợi ý: ${warning.suggestions?.join(' · ') || ''}`}</p>
                  {warning.longTravel && <div className="wizard-nav-buttons" style={{ justifyContent: 'flex-start', marginTop: '.5rem' }}>
                    <button type="button" className="btn btn-outline" onClick={() => handleLongTravelAction(warning, 'change_dates')}>Đổi ngày</button>
                    <button type="button" className="btn btn-outline" onClick={() => handleLongTravelAction(warning, 'change_locations')}>Đổi địa điểm</button>
                    <button type="button" className="btn btn-outline" onClick={() => handleLongTravelAction(warning, 'continue')}>Tiếp tục</button>
                    <button type="button" className="btn btn-outline" onClick={() => handleLongTravelAction(warning, 'cancel')}>Hủy tạo lịch</button>
                  </div>}
                  {affectedItem && <div className="wizard-nav-buttons" style={{ justifyContent: 'flex-start', marginTop: '.5rem' }}>
                    <button type="button" className="btn btn-outline" disabled={adjustmentLoading} onClick={() => previewWarningAdjustment(warning, 'remove_item')}>{adjustmentLoading ? 'Đang tính…' : 'Xem trước bỏ điểm này'}</button>
                    {Number(warning.day) < currentPlan.days.length && <button type="button" className="btn btn-outline" disabled={adjustmentLoading} onClick={() => previewWarningAdjustment(warning, 'move_item_next_day')}>Xem trước chuyển sang ngày sau</button>}
                  </div>}
                  {!affectedItem && !warning.day && warning.reason.toLowerCase().includes('vượt ngân sách') && <ul aria-label="Chọn điểm để xem trước điều chỉnh chi phí">{currentPlan.days.flatMap(day => day.items.filter(item => !isAccommodationStop(item)).map(item => ({ day, item }))).map(({ day, item }, itemIndex) => <li key={`${day.dayNumber}-${itemIndex}`}>Ngày {day.dayNumber} · {stopName(item)} <button type="button" className="btn btn-outline" disabled={adjustmentLoading} onClick={() => previewWarningAdjustment({ ...warning, day: day.dayNumber, locationId: item.locationId || item.location?.id || null, location: stopName(item) }, 'remove_item')}>Xem trước bỏ điểm này</button></li>)}</ul>}
                </div>;
              })}</section>}
              {pendingAdjustment && <section className="card" style={{ padding: '1rem', marginBottom: '1rem', border: '1px solid #d7a66b' }} aria-label="Xem trước phương án điều chỉnh">
                <strong>Xem trước phương án</strong>
                <p>{pendingAdjustment.action === 'remove_item' ? `Bỏ “${pendingAdjustment.itemName}” khỏi lịch trình.` : `Chuyển “${pendingAdjustment.itemName}” sang ngày ${Number(pendingAdjustment.warning.day) + 1}.`} Lịch trình, thời gian di chuyển, chi phí và cảnh báo đã được tính lại.</p>
                <p>{pendingAdjustment.plan.days.map(day => `Ngày ${day.dayNumber}: ${day.items.filter(item => !isAccommodationStop(item)).length} điểm hoạt động`).join(' · ')} · {pendingAdjustment.plan.warnings.length} cảnh báo · {pendingAdjustment.plan.costSummary?.total == null ? 'Tổng chi phí chưa xác định đủ' : `Tổng dự kiến ${Number(pendingAdjustment.plan.costSummary.total).toLocaleString('vi-VN')} VNĐ`}</p>
                <div className="wizard-nav-buttons" style={{ justifyContent: 'flex-start' }}><button type="button" className="btn btn-primary" onClick={applyWarningAdjustment}>Áp dụng phương án</button><button type="button" className="btn btn-outline" onClick={() => setPendingAdjustment(null)}>Giữ lịch hiện tại</button></div>
              </section>}
              <details className="wizard-trip-advice"><summary>Gợi ý di chuyển, lưu trú & chuẩn bị</summary><AiPlanOverview plan={currentPlan} budget={getEffectiveBudget()} showCosts={false} /></details>
              <TimelineEditor
                key={scope}
                plan={currentPlan}
                selectedLocations={selectedLocations}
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
              <div className="wizard-nav-buttons">
                <button onClick={() => setStep(2)} className="btn btn-outline wizard-back-btn">
                  <ChevronLeft size={18} /> Chỉnh danh sách địa điểm
                </button>
                <button onClick={() => setShowEditTripInfo(true)} className="btn btn-outline">
                  Sửa thông tin
                </button>
                <button
                  onClick={() => handleSave(currentPlan)}
                  disabled={saving}
                  className="btn btn-primary wizard-save-btn"
                >
                  {saving ? (
                    <><Loader2 className="animate-spin" size={18} /> Đang lưu...</>
                  ) : (
                    <><Save size={18} /> Lưu kế hoạch</>
                  )}
                </button>
              </div>

              <AnimatePresence>
                {showEditTripInfo && (
                  <div className="trip-details-modal-overlay">
                    <motion.div
                      initial={{ opacity: 0, scale: 0.95 }}
                      animate={{ opacity: 1, scale: 1 }}
                      exit={{ opacity: 0, scale: 0.95 }}
                      className="card trip-details-modal-card"
                    >
                      <div className="trip-details-modal-header">
                        <h2 className="trip-details-modal-title">Sửa thông tin kế hoạch</h2>
                        <button onClick={() => setShowEditTripInfo(false)} className="trip-details-modal-close">×</button>
                      </div>
                      <div className="trip-details-modal-body">
                        <label className="wizard-label"><Tag size={16} /> Tên chuyến đi</label>
                        <input className="wizard-input" value={tripInfo.name} onChange={(e) => setTripInfo((p) => ({ ...p, name: e.target.value }))} />
                        <label className="wizard-label" style={{ marginTop: '0.75rem' }}><MapPin size={16} /> Địa điểm</label>
                        <input className="wizard-input" value={tripInfo.destination} onChange={(e) => setTripInfo((p) => ({ ...p, destination: e.target.value }))} />
                        <div className="wizard-field-row" style={{ marginTop: '0.75rem' }}>
                          <div className="wizard-field">
                            <label className="wizard-label"><Calendar size={16} /> Ngày đi</label>
                            <input type="date" className="wizard-input" min={localTodayIso()} value={tripInfo.startDate} onChange={(e) => { const startDate = e.target.value < localTodayIso() ? localTodayIso() : e.target.value; setTripInfo((p) => ({ ...p, startDate, endDate: p.endDate && p.endDate < startDate ? startDate : p.endDate })); }} />
                          </div>
                          <div className="wizard-field">
                            <label className="wizard-label"><Calendar size={16} /> Ngày về</label>
                            <input type="date" className="wizard-input" min={tripInfo.startDate || localTodayIso()} value={tripInfo.endDate} onChange={(e) => setTripInfo((p) => ({ ...p, endDate: e.target.value }))} />
                          </div>
                          <div className="wizard-field wizard-field-small">
                            <label className="wizard-label">Số ngày</label>
                            <input type="number" min="1" max="30" className="wizard-input" value={tripInfo.totalDays} onChange={(e) => setTripInfo((p) => ({ ...p, totalDays: Number(e.target.value) }))} />
                          </div>
                        </div>
                        <label className="wizard-label" style={{ marginTop: '0.75rem' }}><DollarSign size={16} /> Tổng ngân sách cả chuyến đi (VNĐ)</label>
                        <input type="number" min="0" max="999999999999" className="wizard-input" value={tripInfo.budget} onChange={(e) => setTripInfo((p) => ({ ...p, budget: e.target.value }))} />
                      </div>
                      <div className="trip-details-modal-footer">
                        <button onClick={() => setShowEditTripInfo(false)} className="btn btn-outline trip-details-modal-btn">Đóng</button>
                        <button onClick={() => setShowEditTripInfo(false)} className="btn btn-primary trip-details-modal-btn trip-details-modal-btn-confirm">Lưu</button>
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
