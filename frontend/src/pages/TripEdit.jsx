import { usePreferences } from '../context/PreferencesContext';
import { useCallback, useEffect, useEffectEvent, useState, useRef, useImperativeHandle, useMemo } from 'react';
import { useClearDraft, useDraft } from '../hooks/useDraft';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { ArrowLeft, ArrowDown, ArrowUp, Check, Loader2, Plus, Save, Search, Trash2, X, Sparkles } from 'lucide-react';
import Layout from '../Components/Layout/Layout';
import TripBudget from '../Components/Layout/TripBudget';
import { expenseTotals } from '../utils/tripExpenses';
import { useAuth } from '../context/AuthContext';
import DestinationInput from '../Components/Map/DestinationInput';
import { useTrips } from '../context/TripContext';
import { itineraryService } from '../services/itineraryService';
import { friendService } from '../services/friendService';
import apiClient from '../services/apiClient';
import { createPlanDraft, planPayload } from '../utils/planDraft';
import { TRIP_PREFERENCES, tripPreferenceLabel } from '../utils/tripPreferences';
import './TripEdit.css';

const TABS = [['general', 'Thông tin', 'Trip details'], ['schedule', 'Lịch trình', 'Itinerary'], ['costs', 'Ngân sách', 'Budget'], ['packing', 'Đồ mang theo', 'Packing list']];
const newKey = () => crypto.randomUUID();
function Field({ label, children }) { return <label className="plan-edit-field"><span>{label}</span>{children}</label>; }

function EditorFrame({ embedded, children }) { return embedded ? <>{children}</> : <Layout>{children}</Layout>; }
function EditorSection({ embedded, section, visible, children }) {
  const { t } = usePreferences();
  if (section === 'general') return embedded || visible ? <section id="plan-editor-general" data-editor-section="general"><h2>{t("Thông tin chuyến đi", "Trip details")}</h2>{children}</section> : null;
  if (section === 'members') return <section data-editor-section="members">{children}</section>;
  if (embedded) return <section id={`plan-editor-${section}`} data-editor-section={section}>{children}</section>;
  return visible ? <>{children}</> : null;
}

export default function TripEdit({ embedded = false, onSaved, onCancel, onDraftChange, editorRef }) {
  const { t, language } = usePreferences();
  const rootRef = useRef(null);
  const preferenceTagsRef = useRef(null);
  const bindPreferenceTags = useCallback(tags => {
    preferenceTagsRef.current = tags;
    if (!tags) return;

    const scrollTags = event => {
      if (event.ctrlKey || event.shiftKey || Math.abs(event.deltaX) >= Math.abs(event.deltaY)) return;
      const limit = tags.scrollWidth - tags.clientWidth;
      if (limit <= 0 || (event.deltaY < 0 ? tags.scrollLeft <= 0 : tags.scrollLeft >= limit - 1)) return;

      const step = event.deltaMode === 1 ? 16 : event.deltaMode === 2 ? tags.clientWidth : 1;
      event.preventDefault();
      tags.scrollLeft += event.deltaY * step;
    };

    tags.addEventListener('wheel', scrollTags, { passive: false });
    return () => {
      tags.removeEventListener('wheel', scrollTags);
      preferenceTagsRef.current = null;
    };
  }, []);
  const budgetRef = useRef(null);
  const { id } = useParams();
  const { user } = useAuth();
  const { addTrip } = useTrips();
  const navigate = useNavigate();
  const scope = `trip:edit:${id}`;
  const clearDraft = useClearDraft(scope);
  const [trip, setTrip] = useState(null);
  const [pending, setPending] = useDraft(scope, 'pending', null);
  const savedDraft = useMemo(() => trip && createPlanDraft(trip), [trip]);
  const draft = pending?.data ?? savedDraft;
  const latestDraftRef = useRef(null);
  const plannerActionLock = useRef(false);
  latestDraftRef.current = draft;
  const dirty = Boolean(pending);
  const [tab, setTab] = useDraft(scope, 'tab', 'general');
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useDraft(scope, 'saving', false);
  const [error, setError] = useState('');
  const [query, setQuery] = useDraft(scope, 'query', '');
  const [results, setResults] = useState([]);
  const [searching, setSearching] = useState(false);
  const [plannerAction, setPlannerAction] = useState('');
  const [plannerMessage, setPlannerMessage] = useState('');
  const [plannerPreview, setPlannerPreview] = useState(null);
  const [catalog, setCatalog] = useState([]);
  const [friends, setFriends] = useState([]);
  const [memberEmail, setMemberEmail] = useDraft(scope, 'memberEmail', '');
  const [friendId, setFriendId] = useDraft(scope, 'friendId', '');
  const isOwner = String(trip?.userId) === String(user?.id);
  const canEdit = isOwner || trip?.collaborators?.some(member => String(member.userId) === String(user?.id) && member.permission === 'edit');
  const reportLoadError = useEffectEvent(err => setError(err.response?.data?.message || t('Không thể tải kế hoạch.', 'Could not load the itinerary.')));

  useEffect(() => {
    let active = true;
    itineraryService.getById(id).then(data => {
      if (active) setTrip(data);
    }).catch(err => { if (active) reportLoadError(err); })
      .finally(() => { if (active) setLoading(false); });
    itineraryService.getPackingCatalog().then(data => { if (active) setCatalog(data); }).catch(() => { });
    friendService.getFriends().then(data => { if (active) setFriends(data); }).catch(() => { });
    return () => { active = false; };
  }, [id]);
  useEffect(() => {
    if (!dirty) return;
    const warn = event => { event.preventDefault(); event.returnValue = ''; };
    window.addEventListener('beforeunload', warn);
    return () => window.removeEventListener('beforeunload', warn);
  }, [dirty]);
  const change = (key, value) => setPending(previous => ({
    updatedAt: previous ? previous.updatedAt : trip.updatedAt,
    data: { ...(previous?.data ?? savedDraft), [key]: value, ...(key === 'expenses' ? { ...expenseTotals(value), costScope: 'GROUP' } : {}) }
  }));
  useEffect(() => { if (canEdit && draft) onDraftChange?.(draft); }, [canEdit, draft, onDraftChange]);
  useImperativeHandle(editorRef, () => ({
    autoFillDay: dayNumber => runPlannerAction('autofill', dayNumber),
    optimizeItinerary: () => runPlannerAction('optimize'),
    saveStatus: async status => {
      if (saving) return null;
      if (dirty) throw new Error(t('Hãy lưu hoặc bỏ các thay đổi đang chỉnh sửa trước khi đổi trạng thái.', "Save or discard your edits before changing the status."));
      return save({ ...draft, status });
    },
    openSection: section => {
      if (section === 'members') { budgetRef.current?.openMembers(); return; }
      const target = rootRef.current?.querySelector(`[data-editor-section="${section}"]`);
      target?.scrollIntoView({ block: 'start' });
    },
    togglePacking: key => {
      if (draft) change('packingItems', draft.packingItems.map(item => String(item.id || item.key) === String(key) ? { ...item, isPacked: !item.isPacked } : item));
    },
    removePacking: key => {
      if (draft) change('packingItems', draft.packingItems.filter(item => String(item.id || item.key) !== String(key)));
    },
    setPackingQuantity: (key, quantity) => {
      if (draft) change('packingItems', draft.packingItems.map(item => String(item.id || item.key) === String(key) ? { ...item, quantity } : item));
    },
    packingCatalog: catalog,
    addPacking: item => {
      if (draft) change('packingItems', [...draft.packingItems, { key: newKey(), itemName: item.itemName || item.name, category: item.category || 'other', quantity: item.quantity || item.defaultQuantity || 1, notes: item.notes || '', isPacked: false }]);
    },
    addStop: (location, day = 1) => {
      if (!draft) return;
      const numericId = /^\d+$/.test(String(location?.id || ''));
      const point = location ? { ...location, latitude: location.latitude ?? location.lat, longitude: location.longitude ?? location.lng, imageUrl: location.imageUrl || location.image } : null;
      const selectedDate = draft.startDate ? new Date(draft.startDate) : null;
      if (selectedDate) selectedDate.setDate(selectedDate.getDate() + Number(day) - 1);
      const dateString = selectedDate ? `${selectedDate.getFullYear()}-${String(selectedDate.getMonth() + 1).padStart(2, '0')}-${String(selectedDate.getDate()).padStart(2, '0')}` : '';
      const count = draft.items.filter(item => Number(item.day) === Number(day)).length;
      const key = newKey();
      change('items', [...draft.items, {
        key, locationId: numericId ? String(location.id) : null,
        location: point, manualLocation: point && !numericId ? point : undefined,
        customName: location?.name || '', displayName: location?.name || '',
        day: Number(day), startTime: dateString ? `${dateString}T${String(Math.min(22, 8 + count * 2)).padStart(2, '0')}:00` : '',
        endTime: '', durationMinutes: location ? 90 : 60, travelMinutes: location ? 20 : 15, travelDistanceKm: '', note: ''
      }]);
      return key;
    },
    updateStop: (key, changes) => {
      if (draft) change('items', draft.items.map(item => String(item.id || item.key) === String(key) ? { ...item, ...changes } : item));
    },
    removeStop: key => {
      if (draft) change('items', draft.items.filter(item => String(item.id || item.key) !== String(key)));
    },
    reorderDay: (day, items) => {
      if (!draft) return;
      let index = 0;
      change('items', draft.items.map(item => Number(item.day) === Number(day) ? items[index++] : item));
    }
  }));
  const updateRow = (list, index, key, value) => change(list, draft[list].map((row, rowIndex) => rowIndex === index ? { ...row, [key]: value, ...(list === 'items' && ['startTime', 'endTime'].includes(key) ? { scheduleConflict: null } : {}) } : row));
  const removeRow = (list, index) => change(list, draft[list].filter((_, rowIndex) => rowIndex !== index));
  const moveStop = (index, direction) => {
    const next = [...draft.items];
    const destination = index + direction;
    if (destination < 0 || destination >= next.length) return;
    [next[index], next[destination]] = [next[destination], next[index]];
    change('items', next);
  };
  const addStop = location => change('items', [...draft.items, {
    key: newKey(), locationId: location?.id || null, customName: '',
    displayName: location?.name || '', day: 1, startTime: '', endTime: '', durationMinutes: '', travelMinutes: '', travelDistanceKm: '', note: ''
  }]);
  const addPacking = item => change('packingItems', [...draft.packingItems, {
    key: newKey(), itemName: item?.name || '', category: item?.category || 'other', quantity: item?.defaultQuantity || 1, notes: '', isPacked: false
  }]);
  const searchPlaces = async event => {
    event.preventDefault(); setSearching(true); setError('');
    try { const { data } = await apiClient.get('/locations', { params: { region: query, limit: 30 } }); setResults(Array.isArray(data) ? data : []); }
    catch { setError(t('Không thể tìm địa điểm. Vui lòng thử lại.', "Could not search for places. Try again.")); }
    finally { setSearching(false); }
  };
  const getPlannerDayCount = current => {
    const start = current.startDate?.slice(0, 10).split('-').map(Number);
    const end = current.endDate?.slice(0, 10).split('-').map(Number);
    const startDay = start ? Date.UTC(start[0], start[1] - 1, start[2]) : NaN;
    const endDay = end ? Date.UTC(end[0], end[1] - 1, end[2]) : NaN;
    const calendarDays = Number.isFinite(startDay) && Number.isFinite(endDay) && endDay >= startDay
      ? Math.floor((endDay - startDay) / 86400000) + 1
      : 1;
    return Math.min(30, Math.max(1, Number(current.totalDays) || 1, calendarDays, ...current.items.map(item => Number(item.day) || 1)));
  };
  const buildPlannerPayload = current => ({
    itineraryId: id,
    expectedUpdatedAt: pending?.updatedAt || trip?.updatedAt,
    preferences: current.preferences || [],
    maxStopsPerDay: current.maxStopsPerDay || 8,
    plan: {
      destination: current.destination, budget: current.budget, travelerCount: current.travelerCount,
      transportMode: current.transportMode || 'other', departureTime: current.departureTime || '08:00',
      maxStopsPerDay: current.maxStopsPerDay || 8,
      startLocationPoint: current.startLocationLatitude !== '' && current.startLocationLongitude !== '' ? { name: current.startLocation, latitude: Number(current.startLocationLatitude), longitude: Number(current.startLocationLongitude) } : null,
      days: Array.from({ length: getPlannerDayCount(current) }, (_, index) => ({
        dayNumber: index + 1,
        items: current.items.filter(item => Number(item.day) === index + 1).map(item => ({
          ...item, locationId: item.locationId || item.location?.id || null,
          locationName: item.displayName || item.customName,
          location: item.location || (item.startLocationLatitude ? { latitude: item.startLocationLatitude, longitude: item.startLocationLongitude } : null),
          startTime: item.startTime ? item.startTime.slice(11, 16) : null,
          endTime: item.endTime ? item.endTime.slice(11, 16) : null,
          durationMinutes: Number(item.durationMinutes) || null
        }))
      }))
    }
  });
  const runPlannerAction = async (action, dayNumber = null, confirmed = false) => {
    if (plannerActionLock.current || !draft) return false;
    plannerActionLock.current = true;
    const snapshot = draft;
    const snapshotKey = JSON.stringify(snapshot.items.map(item => [item.id || item.key, item.day, item.startTime, item.endTime]));
    let keepPreview = false;
    setPlannerAction(action);
    setPlannerMessage('');
    try {
      const response = await apiClient.post(`/suggestions/${action === 'autofill' ? 'manual-autofill' : 'manual-optimize'}`, { ...buildPlannerPayload(snapshot), dayNumber });
      if (latestDraftRef.current !== snapshot || JSON.stringify(latestDraftRef.current.items.map(item => [item.id || item.key, item.day, item.startTime, item.endTime])) !== snapshotKey) {
        setPlannerMessage(t('Lịch đã được bạn sửa trong lúc xử lý. Kết quả cũ không được áp dụng; hãy thử lại.', 'The itinerary changed while this was processing. The stale result was discarded; try again.'));
        return false;
      }
      const result = response.data;
      if (action === 'optimize' && snapshot.items.length === 0 && result.plan.days.every(day => day.items.length === 0)) {
        setPlannerMessage(t('Chưa có điểm dừng để tối ưu. Hãy thêm địa điểm trước.', 'There are no stops to optimize yet. Add a place first.'));
        return true;
      }
      if (action === 'optimize' && !confirmed && hasPinnedTimes) {
        const originalOrder = snapshot.items.map(item => `${item.day}:${item.locationId || item.location?.id || item.displayName || item.customName}`);
        const nextOrder = result.plan.days.flatMap(day => day.items.map(item => `${day.dayNumber}:${item.locationId || item.location?.id || item.locationName || item.location?.name}`));
        const lockedOrderChanged = snapshot.items.some(item => item.startTime && originalOrder.indexOf(`${item.day}:${item.locationId || item.location?.id || item.displayName || item.customName}`) !== nextOrder.indexOf(`${item.day}:${item.locationId || item.location?.id || item.displayName || item.customName}`));
        if (lockedOrderChanged) {
          setPlannerPreview({ summary: t('Tối ưu sẽ đổi thứ tự một hoặc nhiều điểm có giờ đã nhập. Giờ khóa được giữ nguyên; hãy xem lại trước khi áp dụng.', 'Optimization will reorder one or more stops with entered times. Locked times stay unchanged; review before applying.'), result });
          keepPreview = true;
          return false;
        }
      }
      if (action === 'autofill') {
        const target = result.plan.days.find(day => Number(day.dayNumber) === Number(dayNumber));
        const targetItems = target?.items || [];
        const priorDayItems = snapshot.items.filter(item => Number(item.day) === Number(dayNumber));
        const usedOriginals = new Set();
        const mapped = targetItems.map(item => {
          const original = priorDayItems.find(row => !usedOriginals.has(row) && (
            (item.locationId && String(row.locationId || row.location?.id || '') === String(item.locationId)) ||
            ((row.displayName || row.customName) && (row.displayName || row.customName) === (item.locationName || item.location?.name))
          ));
          if (original) {
            usedOriginals.add(original);
            const visitDate = snapshot.startDate ? new Date(snapshot.startDate) : null;
            if (visitDate) visitDate.setDate(visitDate.getDate() + Number(dayNumber) - 1);
            const date = visitDate ? `${visitDate.getFullYear()}-${String(visitDate.getMonth() + 1).padStart(2, '0')}-${String(visitDate.getDate()).padStart(2, '0')}` : '';
            return { ...original,
              startTime: original.startTime || (date && item.startTime ? `${date}T${item.startTime}` : ''),
              endTime: original.endTime || (date && item.endTime ? `${date}T${item.endTime}` : ''),
              durationMinutes: original.durationMinutes || item.durationMinutes || '',
              travelMinutesFromPrevious: item.travelMinutesFromPrevious ?? original.travelMinutesFromPrevious ?? '',
              travelDistanceFromPreviousKm: item.travelDistanceFromPreviousKm ?? original.travelDistanceFromPreviousKm ?? '',
              travelIsEstimatedFromPrevious: item.travelIsEstimatedFromPrevious ?? original.travelIsEstimatedFromPrevious ?? false,
              scheduleConflict: item.scheduleConflict || (!date && item.startTime ? t('Chưa có ngày chuyến đi để lưu giờ ước tính.', 'Add trip dates to save this estimated time.') : null)
            };
          }
          const visitDate = snapshot.startDate ? new Date(snapshot.startDate) : null;
          if (visitDate) visitDate.setDate(visitDate.getDate() + Number(dayNumber) - 1);
          const date = visitDate ? `${visitDate.getFullYear()}-${String(visitDate.getMonth() + 1).padStart(2, '0')}-${String(visitDate.getDate()).padStart(2, '0')}` : '';
          return {
          key: newKey(), locationId: item.locationId || item.location?.id || null, location: item.location || null,
          customName: '', displayName: item.locationName || item.location?.name || '', day: Number(dayNumber),
          startTime: date && item.startTime ? `${date}T${item.startTime}` : '',
          endTime: date && item.endTime ? `${date}T${item.endTime}` : '',
          durationMinutes: item.durationMinutes || '', travelMinutes: item.travelMinutesFromPrevious || '',
          travelDistanceKm: item.travelDistanceFromPreviousKm || '', travelIsEstimated: Boolean(item.travelIsEstimatedFromPrevious),
          note: item.note || '', scheduleConflict: item.scheduleConflict || (!date && item.startTime ? t('Chưa có ngày chuyến đi để lưu giờ ước tính.', 'Add trip dates to save this estimated time.') : null)
          };
        });
        change('items', snapshot.items.filter(item => Number(item.day) !== Number(dayNumber)).concat(mapped).sort((left, right) => {
          if (Number(left.day) !== Number(right.day)) return Number(left.day) - Number(right.day);
          return mapped.indexOf(left) - mapped.indexOf(right);
        }));
        const mealSummary = Number.isFinite(Number(result.scheduledMealCount))
          ? Number(result.missingMealCount) > 0
            ? t(` Đã xếp ${result.scheduledMealCount}/${result.requestedMealCount || 3} khung bữa chính.`, ` Scheduled ${result.scheduledMealCount}/${result.requestedMealCount || 3} main-meal windows.`)
            : t(' Đã xếp đủ bữa sáng, trưa và tối.', ' Breakfast, lunch, and dinner are scheduled.')
          : '';
        setPlannerMessage(result.added ? t(`Đã thêm ${result.added} địa điểm vào Ngày ${dayNumber}.${mealSummary}${result.reason ? ` ${result.reason}` : ''}`, `Added ${result.added} places to Day ${dayNumber}.${mealSummary}${result.reason ? ` ${result.reason}` : ''}`) : t(result.reason || 'Không có địa điểm mới phù hợp để thêm.', result.reason || 'No new matching places to add.'));
      } else {
        const lockedChanged = snapshot.items.some(item => item.startTime && result.plan.days.find(day => day.dayNumber === Number(item.day))?.items.find(next => String(next.locationId || next.location?.id || '') === String(item.locationId || item.location?.id || ''))?.startTime !== item.startTime.slice(11, 16));
        change('items', result.plan.days.flatMap(day => day.items.map(item => {
          const original = snapshot.items.find(row => Number(row.day) === Number(day.dayNumber) && (String(row.locationId || row.location?.id || '') === String(item.locationId || item.location?.id || '') || (row.displayName || row.customName) === (item.locationName || item.location?.name)));
          const date = snapshot.startDate?.slice(0, 10) || '';
          return { ...(original || {}), key: original?.key || newKey(), locationId: item.locationId || item.location?.id || original?.locationId || null, location: item.location || original?.location || null, customName: original?.customName || '', displayName: item.locationName || item.location?.name || original?.displayName || '', day: Number(day.dayNumber), startTime: original?.startTime || (date && item.startTime ? `${date}T${item.startTime}` : ''), endTime: original?.endTime || (date && item.endTime ? `${date}T${item.endTime}` : ''), durationMinutes: item.durationMinutes || original?.durationMinutes || '', travelMinutesFromPrevious: item.travelMinutesFromPrevious ?? original?.travelMinutesFromPrevious ?? '', travelDistanceFromPreviousKm: item.travelDistanceFromPreviousKm ?? original?.travelDistanceFromPreviousKm ?? '', travelIsEstimatedFromPrevious: item.travelIsEstimatedFromPrevious ?? original?.travelIsEstimatedFromPrevious ?? false, scheduleConflict: item.scheduleConflict || (!date && item.startTime ? t('Chưa có ngày chuyến đi để lưu giờ ước tính.', 'Add trip dates to save this estimated time.') : null), note: original?.note || item.note || '' };
        })));
        setPlannerMessage(lockedChanged ? t('Đã tối ưu các điểm chưa khóa; giờ đã nhập được giữ nguyên.', 'Optimized the itinerary while preserving entered times.') : t('Đã tối ưu lịch trình. Các giờ đã nhập và mọi địa điểm được giữ lại.', 'Itinerary optimized. Existing times and every stop were preserved.'));
      }
      return true;
    } catch (err) {
      setPlannerMessage(err.response?.data?.message || t('Không thể xử lý lịch trình lúc này. Lịch hiện tại được giữ nguyên.', 'Could not process the itinerary. Your current draft was kept.'));
      return false;
    } finally { plannerActionLock.current = false; setPlannerAction(''); if (!keepPreview) setPlannerPreview(null); }
  };
  const hasPinnedTimes = Boolean(draft?.items?.some(item => item.startTime));
  const addMember = () => {
    const friend = friends.find(item => String(item.id) === friendId);
    if (!friend && !memberEmail.trim()) return;
    const email = (friend?.email || memberEmail).trim().toLowerCase();
    if (draft.collaborators.some(member => member.email?.toLowerCase() === email) || email === user.email?.toLowerCase()) { setError(t('Thành viên này đã có trong kế hoạch.', "This person is already on the trip.")); return; }
    change('collaborators', [...draft.collaborators, { userId: friend?.id, name: friend?.fullName || friend?.name, email, permission: 'view' }]);
    change('travelerCount', Math.max(Number(draft.travelerCount) || 1, draft.collaborators.length + 2));
    setMemberEmail(''); setFriendId('');
  };
  const cancel = () => {
    if (saving || (dirty && !window.confirm(t('Bỏ các thay đổi chưa lưu?', "Discard unsaved changes?")))) return;
    clearDraft();
    if (embedded) { setError(''); onCancel?.(); }
    else navigate(`/trip/${id}`);
  };
  const save = async (nextDraft = draft) => {
    setError('');
    if (!draft.name.trim()) { setError(t('Hãy đặt tên cho kế hoạch.', "Enter a name for the itinerary.")); setTab('general'); return; }
    if (draft.startDate && draft.endDate && new Date(draft.endDate) < new Date(draft.startDate)) { setError(t('Ngày kết thúc phải sau ngày bắt đầu.', "The end date must be after the start date.")); setTab('general'); return; }
    setSaving(true);
    try {
      const baseTrip = pending ? { ...trip, updatedAt: pending.updatedAt } : trip;
      const updated = await itineraryService.savePlan(id, planPayload(nextDraft, baseTrip, isOwner));
      addTrip(updated); setTrip(updated); setPending(null); if (embedded) onSaved?.(updated); else navigate(`/trip/${id}`, { replace: true });
      return updated;
    } catch (err) {
      if (err.response?.status === 409) {
        try {
          const latest = await itineraryService.getById(id);
          setTrip(latest);
          setError(t('Kế hoạch đã được cập nhật ở phiên khác. Bản bạn đang chọn vẫn được giữ; hãy đối chiếu với phiên bản mới trước khi xác nhận lại.', "The itinerary changed in another session. Review the newer version before confirming. Your draft is still here."));
        } catch {
          setError(t('Kế hoạch đã được cập nhật ở phiên khác. Hãy tải lại để đối chiếu trước khi lưu.', "The itinerary changed in another session. Reload to review it before saving."));
        }
      } else setError(err.response?.data?.message || t('Chưa lưu được thay đổi. Dữ liệu bạn đang nhập vẫn được giữ.', "Could not save your changes. Your draft is still here."));
    }
    finally { setSaving(false); }
  };
  if (loading) return <EditorFrame embedded={embedded}><div className={embedded ? "plan-editor plan-editor-embedded" : "plan-editor"}><Loader2 className="animate-spin" />{t(" Đang tải kế hoạch…", " Loading itinerary…")}</div></EditorFrame>;
  if (!draft || !canEdit) return <EditorFrame embedded={embedded}><div className={embedded ? "plan-editor plan-editor-embedded" : "plan-editor"}><p role="alert">{error || t('Bạn chỉ có quyền xem kế hoạch này.', "You can only view this itinerary.")}</p><Link to={`/trip/${id}`}>{t("Quay lại kế hoạch", "Back to itinerary")}</Link></div></EditorFrame>;
  const input = (key, type = 'text', props = {}) => <input type={type} value={draft[key] ?? ''} onChange={event => change(key, event.target.value)} {...props} />;
  const availablePreferences = TRIP_PREFERENCES.filter(([code]) => !draft.preferences.includes(code));
  const preferenceLimitReached = draft.preferences.length >= 30;

  return <EditorFrame embedded={embedded}><div ref={rootRef} data-dirty={dirty} className={embedded ? "plan-editor plan-editor-embedded" : "plan-editor"}>
    {!embedded && <><header className="plan-edit-heading"><button className="btn btn-outline" type="button" onClick={cancel}><ArrowLeft size={16} />{t(" Quay lại", " Back")}</button><div><h1>{t("Chỉnh sửa kế hoạch", "Edit itinerary")}</h1><p>{draft.name} · {dirty ? t('Có thay đổi chưa lưu', "Unsaved changes") : t('Mọi thay đổi được lưu cùng lúc', "All changes are saved together")}</p></div></header>
      <nav className="plan-edit-tabs" aria-label={t("Các phần chỉnh sửa", "Edit sections")}>{TABS.map(([key, vi, en]) => <button type="button" key={key} aria-current={tab === key ? 'page' : undefined} onClick={() => setTab(key)}>{t(vi, en)}{key === 'schedule' ? ` (${draft.items.length})` : key === 'packing' ? ` (${draft.packingItems.length})` : ''}</button>)}</nav>
    </>}
    {error && (!embedded || !dirty) && <p className="plan-edit-error" role="alert">{error}</p>}
    {embedded && <div className="plan-edit-planner-feedback" aria-live="polite">
      {plannerAction && <p role="status">{plannerAction === 'autofill' ? t('Đang tự động điền địa điểm…', 'Finding places…') : t('Đang tối ưu lịch trình…', 'Optimizing itinerary…')}</p>}
      {plannerMessage && <p role="status">{plannerMessage}</p>}
      {plannerPreview && <div className="plan-edit-preview" role="dialog" aria-modal="true" aria-labelledby="plan-optimize-confirm-title"><h3 id="plan-optimize-confirm-title">{t('Xem trước tối ưu lịch trình', 'Review itinerary optimization')}</h3><p>{plannerPreview.summary}</p><ul>{plannerPreview.result?.plan.days.flatMap(day => day.items.map((item, index) => <li key={`${day.dayNumber}-${item.locationId || item.location?.id || index}`}>{t('Ngày ', 'Day ')}{day.dayNumber}: {index + 1}. {item.locationName || item.location?.name || t('Địa điểm', 'Place')}{item.startTime ? ` · ${item.startTime}` : ''}</li>))}</ul><button type="button" className="btn btn-outline" onClick={() => setPlannerPreview(null)}>{t('Hủy', 'Cancel')}</button><button type="button" className="btn btn-primary" disabled={Boolean(plannerAction)} onClick={() => runPlannerAction('optimize', null, true)}>{t('Áp dụng tối ưu', 'Apply optimization')}</button></div>}
    </div>}
    <fieldset className="plan-edit-panel" disabled={saving}>
      <EditorSection embedded={embedded} section="general" visible={tab === 'general'}><div className="plan-edit-grid">
        <Field label={t("Tên kế hoạch", "Itinerary name")}>{input('name', 'text', { maxLength: 200 })}</Field>
        <Field label={t("Điểm đến", "Destination")}><DestinationInput maxLength={200} value={draft.destination} onChange={event => change('destination', event.target.value)} /></Field>
        <Field label={t("Ngày, giờ bắt đầu", "Start date and time")}>{input('startDate', 'datetime-local')}</Field><Field label={t("Ngày, giờ kết thúc", "End date and time")}>{input('endDate', 'datetime-local')}</Field>
      </div><details className="trip-info-more"><summary>{t("Thông tin khác", "More details")}</summary><div className="plan-edit-grid">
        <Field label={t("Điểm khởi hành", "Starting point")}>{input('startLocation')}</Field><Field label={t("Điểm kết thúc", "End point")}>{input('endLocation')}</Field>
        <Field label={t("Số ngày (khi chưa đặt ngày đi/về)", "Number of days (if dates are undecided)")}>{input('totalDays', 'number', { min: 1, max: 365 })}</Field>
        <Field label={t("Giờ khởi hành", "Departure time")}>{input('departureTime', 'time')}</Field>
        <Field label={t("Số địa điểm tối đa/ngày", "Maximum stops per day")}>{input('maxStopsPerDay', 'number', { min: 1, max: 20 })}</Field>
        <Field label={t("Phương tiện (có thể tự nhập)", "Transport (you can enter your own)")}>{input('transportMode', 'text', { list: 'plan-transport' })}<datalist id="plan-transport"><option value="flight">{t("Máy bay", "Plane")}</option><option value="train">{t("Tàu hỏa", "Train")}</option><option value="car">{t("Ô tô", "Car")}</option><option value="motorbike">{t("Xe máy", "Motorbike")}</option><option value="coach">{t("Xe khách", "Coach")}</option><option value="walk">{t("Đi bộ", "Walking")}</option></datalist></Field>
        <Field label={t("Trạng thái", "Status")}><select value={draft.status} onChange={event => change('status', event.target.value)}><option value="draft">{t("Đang lên kế hoạch", "Planning")}</option><option value="generated">{t("Sẵn sàng khởi hành", "Ready to depart")}</option><option value="completed">{t("Đã hoàn thành", "Completed")}</option><option value="cancelled">{t("Đã hủy", "Canceled")}</option></select></Field>
        <fieldset className="plan-preference-picker">
          <legend>{t("Sở thích", "Interests")}</legend>
          <div className="plan-preference-field">
            {draft.preferences.length > 0 && (
              <ul className="plan-preference-tags" ref={bindPreferenceTags}>
                {draft.preferences.map(code => (
                  <li key={code}>
                    <button type="button" aria-label={t(`Xóa sở thích ${tripPreferenceLabel(code, language)}`, `Remove interest ${tripPreferenceLabel(code, language)}`)} onClick={() => change('preferences', draft.preferences.filter(value => value !== code))}>
                      {tripPreferenceLabel(code, language)} <X size={13} aria-hidden="true" />
                    </button>
                  </li>
                ))}
              </ul>
            )}
            <select value="" aria-label={t("Thêm sở thích", "Add interest")} disabled={preferenceLimitReached || availablePreferences.length === 0} onChange={event => {
              change('preferences', [...draft.preferences, event.target.value]);
              requestAnimationFrame(() => {
                const tags = preferenceTagsRef.current;
                if (tags) tags.scrollLeft = tags.scrollWidth;
              });
            }}>
              <option value="" disabled>{preferenceLimitReached ? t('Đã đủ 30 tag', "Maximum 30 interests") : availablePreferences.length ? t('Chọn sở thích', "Choose interests") : t('Đã chọn hết', "All selected")}</option>
              {availablePreferences.map(([code, vi, en]) => <option value={code} key={code}>{t(vi, en)}</option>)}
            </select>
          </div>
        </fieldset>
      </div></details>
        <Field label={t("Ghi chú riêng cho chuyến đi", "Private trip notes")}><textarea rows={3} value={draft.description} onChange={event => change('description', event.target.value)} /></Field>
      </EditorSection>
      {!embedded && <EditorSection section="schedule" visible={tab === 'schedule'}><h2>{t("Tự sắp xếp từng điểm dừng", "Arrange your stops")}</h2><p className="plan-edit-help">{t("Thêm địa điểm có sẵn hoặc hoạt động riêng, sửa ngày giờ và đổi thứ tự. Điểm mới chưa có giờ sẽ để trống.", "Add a place or custom activity, adjust day and time, and reorder stops. Times are optional for new stops.")}</p>
        <div className="plan-edit-planner-actions"><button type="button" className="btn btn-outline" disabled={Boolean(plannerAction)} onClick={() => runPlannerAction('optimize')}><Sparkles size={16} />{plannerAction === 'optimize' ? t('Đang tối ưu…', 'Optimizing…') : t('Tối ưu hóa lịch trình', 'Optimize itinerary')}</button></div>
        {plannerPreview && <div className="plan-edit-preview" role="dialog" aria-modal="true" aria-labelledby="plan-optimize-confirm-title"><h3 id="plan-optimize-confirm-title">{t('Xem trước tối ưu lịch trình', 'Review itinerary optimization')}</h3><p>{plannerPreview.summary}</p><ul>{plannerPreview.result?.plan.days.flatMap(day => day.items.map((item, index) => <li key={`${day.dayNumber}-${item.locationId || item.location?.id || index}`}>{t('Ngày ', 'Day ')}{day.dayNumber}: {index + 1}. {item.locationName || item.location?.name || t('Địa điểm', 'Place')}{item.startTime ? ` · ${item.startTime}` : ''}{item.scheduleConflict ? <span className="plan-edit-preview-conflict"> · {item.scheduleConflict}</span> : null}</li>))}</ul><button type="button" className="btn btn-outline" onClick={() => setPlannerPreview(null)}>{t('Hủy', 'Cancel')}</button><button type="button" className="btn btn-primary" onClick={() => runPlannerAction('optimize', null, true)}>{t('Áp dụng tối ưu', 'Apply optimization')}</button></div>}
        {plannerMessage && <p className="plan-edit-planner-message" role="status" aria-live="polite">{plannerMessage}</p>}
        <form className="plan-edit-search" onSubmit={searchPlaces}><input aria-label={t("Tìm địa điểm", "Find places")} placeholder={t("Tìm tên địa điểm hoặc thành phố", "Search by city or place name")} value={query} onChange={event => setQuery(event.target.value)} /><button className="btn btn-outline" disabled={searching || !query.trim()}>{searching ? <Loader2 size={16} className="animate-spin" /> : <Search size={16} />}{t(" Tìm địa điểm", " Find places")}</button></form>
        {results.length > 0 && <div className="plan-edit-results">{results.map(place => <button type="button" key={place.id} onClick={() => addStop(place)}><Plus size={14} /> {place.name}</button>)}</div>}
        {Array.from({ length: Math.min(30, Number(draft.totalDays) || 1) }, (_, dayIndex) => <div className="plan-edit-day-actions" key={`day-actions-${dayIndex + 1}`}><h3>{t('Ngày ', 'Day ')}{dayIndex + 1}</h3><button type="button" className="btn btn-outline" disabled={Boolean(plannerAction)} onClick={() => runPlannerAction('autofill', dayIndex + 1)}><Sparkles size={15} />{plannerAction ? t('Đang xử lý…', 'Working…') : t('Tự động điền địa điểm', 'Auto-fill places')}</button></div>)}
        <button type="button" className="btn btn-outline" onClick={() => addStop(null)}><Plus size={16} />{t(" Thêm hoạt động riêng", " Add custom activity")}</button>
        {!draft.items.length && <p>{t("Chưa có điểm dừng. Thêm địa điểm hoặc hoạt động đầu tiên.", "No stops yet. Add your first place or activity.")}</p>}
        {draft.items.map((item, index) => <section key={item.key} className="plan-edit-row"><div className="plan-edit-row-heading"><h3>{index + 1}. {item.customName || item.displayName}</h3><div><button type="button" aria-label={t("Đưa điểm dừng lên", "Move stop up")} disabled={index === 0} onClick={() => moveStop(index, -1)}><ArrowUp size={16} /></button><button type="button" aria-label={t("Đưa điểm dừng xuống", "Move stop down")} disabled={index === draft.items.length - 1} onClick={() => moveStop(index, 1)}><ArrowDown size={16} /></button><button type="button" aria-label={t("Xóa điểm dừng", "Remove stop")} onClick={() => removeRow('items', index)}><Trash2 size={16} /></button></div></div>
          {item.scheduleConflict && <p role="alert" className="plan-edit-warning">{t("Lịch chưa xếp được: ", "Scheduling issue: ")}{item.scheduleConflict}{t(". Sửa giờ bắt đầu/kết thúc để xác nhận bạn đã xử lý cảnh báo.", ". Edit the start or end time to resolve this warning.")}</p>}
          <div className="plan-edit-grid"><Field label={t("Tên riêng cho điểm dừng", "Custom stop name")}><input value={item.customName} placeholder={item.displayName} maxLength={255} onChange={event => updateRow('items', index, 'customName', event.target.value)} /></Field><Field label={t("Ngày thứ", "Day")}><input type="number" min={1} max={365} value={item.day} onChange={event => updateRow('items', index, 'day', event.target.value)} /></Field>
            <Field label={t("Bắt đầu", "Start")}><input type="datetime-local" value={item.startTime} onChange={event => updateRow('items', index, 'startTime', event.target.value)} /></Field><Field label={t("Kết thúc", "End")}><input type="datetime-local" value={item.endTime} onChange={event => updateRow('items', index, 'endTime', event.target.value)} /></Field>
            <Field label={t("Thời lượng (phút)", "Duration (min)")}><input type="number" min={0} value={item.durationMinutes} onChange={event => updateRow('items', index, 'durationMinutes', event.target.value)} /></Field><Field label={t("Di chuyển tới điểm tiếp theo (phút)", "Time to next stop (min)")}><input type="number" min={0} value={item.travelMinutes} onChange={event => updateRow('items', index, 'travelMinutes', event.target.value)} /></Field>
            <Field label={t("Di chuyển từ điểm trước (phút)", "Time from previous stop (min)")}><input type="number" min={0} value={item.travelMinutesFromPrevious ?? ''} onChange={event => change('items', draft.items.map((row, rowIndex) => rowIndex === index ? { ...row, travelMinutesFromPrevious: event.target.value, travelIsEstimatedFromPrevious: false } : row))} /></Field>
            <Field label={t("Khoảng cách tới điểm tiếp theo (km)", "Distance to next stop (km)")}><input type="number" min={0} step="0.01" value={item.travelDistanceKm} onChange={event => updateRow('items', index, 'travelDistanceKm', event.target.value)} /></Field><Field label={t("Khoảng cách từ điểm trước (km)", "Distance from previous stop (km)")}><input type="number" min={0} step="0.01" value={item.travelDistanceFromPreviousKm ?? ''} onChange={event => change('items', draft.items.map((row, rowIndex) => rowIndex === index ? { ...row, travelDistanceFromPreviousKm: event.target.value, travelIsEstimatedFromPrevious: false } : row))} /></Field></div>
          <Field label={t("Ghi chú hoạt động", "Activity notes")}><textarea maxLength={470} rows={2} value={item.note} onChange={event => updateRow('items', index, 'note', event.target.value)} /></Field>
        </section>)}
      </EditorSection>}
      <EditorSection embedded={embedded} section="costs" visible={tab === 'costs'}><TripBudget plan={draft} onChange={change} dialogRef={budgetRef} currentUserId={String(user.id)} owner={trip.owner || { id: trip.userId, name: isOwner ? user.fullName || user.name : t('Chủ kế hoạch', "Itinerary owner") }}>
        <EditorSection embedded={embedded} section="members" visible={tab === 'costs'}><h3>{t("Bạn cùng lập kế hoạch & chia ngân sách", "Plan together and split expenses")}</h3><p className="plan-edit-help">{isOwner ? t('Bạn là chủ kế hoạch. Thêm, gỡ thành viên và chọn quyền cho từng người.', "As the itinerary owner, you can manage members and their permissions.") : t('Chỉ chủ kế hoạch được quản lý thành viên và chế độ chia sẻ.', "Only the itinerary owner can manage members and sharing.")}</p><p>{trip.owner?.name || (isOwner ? user.fullName : t('Chủ kế hoạch', "Itinerary owner"))}{t(" — Chủ kế hoạch", " — Itinerary owner")}</p>
          {isOwner && <><div className="plan-edit-grid"><Field label={t("Thêm từ bạn bè", "Add a friend")}><select value={friendId} onChange={event => setFriendId(event.target.value)}><option value="">{t("Chọn bạn bè…", "Choose a friend…")}</option>{friends.filter(friend => !draft.collaborators.some(member => String(member.userId) === String(friend.id))).map(friend => <option key={friend.id} value={friend.id}>{friend.fullName || friend.name}</option>)}</select></Field><Field label={t("Hoặc email tài khoản", "Or enter their account email")}><input type="email" value={memberEmail} onChange={event => setMemberEmail(event.target.value)} disabled={!!friendId} /></Field></div><button type="button" className="btn btn-outline" disabled={!friendId && !memberEmail.trim()} onClick={addMember}><Plus size={16} />{t(" Thêm vào danh sách", " Add to list")}</button></>}
          {draft.collaborators.map((member, index) => <div className="plan-edit-member" key={member.userId || member.email}><span>{member.name || member.email}<small>{member.email}</small></span><select aria-label={t(`Quyền của ${member.name || member.email}`, `Permissions for ${member.name || member.email}`)} disabled={!isOwner} value={member.permission} onChange={event => updateRow('collaborators', index, 'permission', event.target.value)}><option value="view">{t("Chỉ xem", "Can view")}</option><option value="edit">{t("Chỉnh sửa kế hoạch", "Can edit")}</option></select>{isOwner && <button type="button" aria-label={t("Gỡ thành viên", "Remove member")} onClick={() => removeRow('collaborators', index)}><Trash2 size={16} /></button>}</div>)}
          {isOwner && <Field label={t("Chia sẻ kế hoạch", "Share itinerary")}><select value={draft.visibility} onChange={event => change('visibility', event.target.value)}><option value="private">{t("Riêng tư / thành viên đã mời", "Private / invited members")}</option><option value="shared">{t("Chia sẻ với nhóm", "Share with the group")}</option><option value="public_view">{t("Ai có liên kết đều được xem", "Anyone with the link can view")}</option><option value="public_edit">{t("Ai có liên kết và đăng nhập được sửa", "Signed-in users with the link can edit")}</option></select></Field>}
        </EditorSection>
      </TripBudget></EditorSection>
      {!embedded && <EditorSection section="packing" visible={tab === 'packing'}><h2>{t("Mang những gì bạn cần", "Pack what you need")}</h2><div className="plan-edit-search"><select aria-label={t("Thêm vật dụng từ danh mục", "Add from packing templates")} defaultValue="" onChange={event => { const item = catalog.find(value => String(value.id) === event.target.value); if (item) addPacking(item); event.target.value = ''; }}><option value="">{t("Chọn từ danh mục vật dụng…", "Pick from packing templates…")}</option>{catalog.map(item => <option value={item.id} key={item.id}>{item.name}</option>)}</select><button type="button" className="btn btn-outline" onClick={() => addPacking(null)}><Plus size={16} />{t(" Thêm đồ riêng", " Add custom item")}</button></div>
        {!draft.packingItems.length && <p>{t("Danh sách đang trống. Thêm đồ riêng hoặc chọn từ danh mục.", "Your list is empty. Add an item or use a template.")}</p>}
        {draft.packingItems.map((item, index) => <section key={item.key} className="plan-edit-row"><div className="plan-edit-row-heading"><label className="plan-edit-check"><input type="checkbox" checked={item.isPacked} onChange={event => updateRow('packingItems', index, 'isPacked', event.target.checked)} />{t(" Đã chuẩn bị", " Packed")}</label><button type="button" aria-label={t("Xóa vật dụng", "Remove item")} onClick={() => removeRow('packingItems', index)}><Trash2 size={16} /></button></div><div className="plan-edit-grid"><Field label={t("Tên vật dụng", "Item name")}><input maxLength={200} value={item.itemName} onChange={event => updateRow('packingItems', index, 'itemName', event.target.value)} /></Field><Field label={t("Số lượng", "Quantity")}><input type="number" min={1} max={10000} value={item.quantity} onChange={event => updateRow('packingItems', index, 'quantity', event.target.value)} /></Field><Field label={t("Nhóm (có thể tự nhập)", "Category (you can enter your own)")}><input maxLength={100} value={item.category} onChange={event => updateRow('packingItems', index, 'category', event.target.value)} /></Field><Field label={t("Ghi chú", "Notes")}><input maxLength={500} value={item.notes} onChange={event => updateRow('packingItems', index, 'notes', event.target.value)} /></Field></div></section>)}
      </EditorSection>}

    </fieldset>
    {(!embedded || dirty) && <footer className="plan-edit-savebar">{embedded && error && <p className="plan-edit-error" role="alert">{error}</p>}<span>{dirty ? t('Thay đổi chưa được lưu', "Unsaved changes") : <><Check size={16} />{t(" Chưa có thay đổi", " No changes yet")}</>}</span><div><button type="button" className="btn btn-outline" onClick={cancel} disabled={saving}>{embedded ? t('Bỏ thay đổi', "Discard changes") : t('Hủy chỉnh sửa', "Cancel editing")}</button><button type="button" className="btn btn-primary" onClick={() => save()} disabled={saving || !dirty}>{saving ? <Loader2 size={16} className="animate-spin" /> : <Save size={16} />}{t(" Lưu toàn bộ thay đổi", " Save all changes")}</button></div></footer>}
  </div></EditorFrame>;
}
