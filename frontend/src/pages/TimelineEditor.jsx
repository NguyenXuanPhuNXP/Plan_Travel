import { usePreferences } from '../context/PreferencesContext';
import React, { useMemo, useRef, useState, useEffect, useEffectEvent } from 'react';
import { motion, Reorder } from 'framer-motion';
import {
  Clock, MapPin, GripVertical, Edit3, Check, X,
  ChevronDown, ChevronUp, Sparkles, StickyNote,
  Navigation, Sun, Sunset, Moon, Plus, Search, Car, DollarSign
} from 'lucide-react';
import { locationService } from '../services/locationService';
import './TimelineEditor.css';
import { itineraryDayStyle } from '../utils/itineraryDayColors';
import { getPlanDayWarnings } from '../utils/aiPlanDetails';

const isAccommodationStop = item => /khách sạn|khach san|hotel|hostel|resort|homestay|guest.?house|accommodation|nhà nghỉ|nha nghi|lưu trú|luu tru/i.test(`${item?.locationName || ''} ${item?.location?.name || ''} ${item?.location?.category || ''} ${item?.category || ''}`);
const locationIdentityKeys = entry => {
  const location = entry?.location || entry || {};
  const id = entry?.locationId ?? location.id ?? entry?.id;
  const externalId = location.externalId ?? location.external_id ?? entry?.externalId ?? entry?.external_id;
  return [id == null ? null : `id:${String(id)}`, externalId == null || externalId === '' ? null : `external:${String(externalId)}`].filter(Boolean);
};
const warningKey = warning => `${warning.day || 'all'}-${warning.locationId || warning.location || warning.reason}`;
const dayDeparture = (plan, dayIdx) => {
  if (dayIdx === 0) return plan?.startLocation || null;
  const previousItems = plan?.days?.[dayIdx - 1]?.items || [];
  const stay = previousItems.slice().reverse().find(isAccommodationStop);
  return stay?.location || stay || previousItems.slice().reverse().find(item => item.location)?.location || null;
};

const scheduleSlotLabel = (slot, t) => ({ lunch: t('Ăn trưa', 'Lunch'), dinner: t('Ăn tối', 'Dinner'), rest: t('Nghỉ ngơi', 'Rest') }[slot] || null);

const TimelineEditor = ({ plan, selectedLocations = [], suggestionLocations = [], totalDays = 3, destination, onPlanChange, onAddCustomLocation, maxStopsPerDay = 8, acknowledgedLongTravel = new Set(), onLongTravelAction }) => {
  const { t } = usePreferences();
  const [editingPlan, setEditingPlan] = useState(null);
  const [collapsedDays, setCollapsedDays] = useState(new Set());
  const [pickerDay, setPickerDay] = useState(0);
  const [editingItem, _setEditingItem] = useState(null);
  const [isEditingInfo, setIsEditingInfo] = useState(false);
  const [isPickerOpen, setIsPickerOpen] = useState(false);
  const [pickerQuery, setPickerQuery] = useState('');
  const [pickerLoading, setPickerLoading] = useState(false);
  const [pickerError, setPickerError] = useState('');
  const [pickerResults, setPickerResults] = useState([]);
  const [addItemNotice, setAddItemNotice] = useState('');
  const pendingSuggestionKeys = useRef(new Set());
  const defaultPlanName = useEffectEvent(() => t(`Kế hoạch ${destination}`, `Itinerary for ${destination}`));
  const defaultDayTitle = useEffectEvent(day => t(`Ngày ${day}`, `Day ${day}`));

  useEffect(() => {
    if (plan?.days) setEditingPlan(plan);
  }, [plan]);

  useEffect(() => {
    if (!plan?.days && !editingPlan) {
      // Generate basic plan from selected locations
      const itemsPerDay = Math.max(1, Math.ceil(selectedLocations.length / totalDays));
      const days = [];

      for (let d = 0; d < totalDays; d++) {
        const dayLocs = selectedLocations.slice(d * itemsPerDay, (d + 1) * itemsPerDay);
        days.push({
          dayNumber: d + 1,
          title: defaultDayTitle(d + 1),
          items: dayLocs.map((loc, idx) => ({
            locationName: loc.name,
            locationId: loc.id,
            location: loc,
            startTime: `${String(8 + idx * 3).padStart(2, '0')}:00`,
            endTime: `${String(10 + idx * 3).padStart(2, '0')}:00`,
            note: '',
            travelMinutesToNext: 15
          }))
        });
      }

      setEditingPlan({
        planName: plan?.planName || defaultPlanName(),
        description: plan?.description || '',
        days
      });
    }
  }, [plan, editingPlan, selectedLocations, totalDays]);

  const assignedLocationIds = useMemo(() => {
    if (!editingPlan?.days) return new Set();
    return new Set(editingPlan.days.flatMap((d) => [...(d.items || []), ...(d.unassignedItems || [])]
      .flatMap(locationIdentityKeys)));
  }, [editingPlan]);

  useEffect(() => {
    for (const key of pendingSuggestionKeys.current) {
      if (assignedLocationIds.has(key)) pendingSuggestionKeys.current.delete(key);
    }
  }, [assignedLocationIds]);

  const getTimeIcon = (time) => {
    if (!time) return <Clock size={14} />;
    const hour = parseInt(time.split(':')[0]);
    if (hour < 12) return <Sun size={14} className="time-icon-morning" />;
    if (hour < 17) return <Sunset size={14} className="time-icon-afternoon" />;
    return <Moon size={14} className="time-icon-evening" />;
  };

  const handleEditNote = (dayIdx, itemIdx, note) => {
    setEditingPlan(prev => {
      const newDays = [...prev.days];
      newDays[dayIdx].items[itemIdx].note = note;
      return { ...prev, days: newDays };
    });
  };

  const handleEditTime = (dayIdx, itemIdx, field, value) => {
    setEditingPlan(prev => {
      const newDays = [...prev.days];
      newDays[dayIdx].items[itemIdx] = {
        ...newDays[dayIdx].items[itemIdx],
        [field]: value,
        userTimeLocked: true,
        scheduleConflict: null
      };
      return { ...prev, days: newDays };
    });
  };

  const handleRemoveItem = (dayIdx, itemIdx) => {
    setEditingPlan(prev => {
      const newDays = [...prev.days];
      newDays[dayIdx].items.splice(itemIdx, 1);
      return { ...prev, days: newDays };
    });
  };

  const handleReorderDay = (dayIdx, newItems) => {
    setEditingPlan(prev => {
      const newDays = [...prev.days];
      newDays[dayIdx].items = newItems;
      return { ...prev, days: newDays };
    });
  };

  const handleAddItem = (dayIdx) => {
    const candidate = suggestionLocations.find(entry => {
      const keys = locationIdentityKeys(entry);
      return keys.length > 0 && !keys.some(key => assignedLocationIds.has(key) || pendingSuggestionKeys.current.has(key));
    });
    if (!candidate) {
      setAddItemNotice(t('Không còn địa điểm gợi ý mới để thêm. Hãy tìm thêm địa điểm hoặc chọn “Chọn điểm đến”.', 'There are no new suggested places to add. Search for more places or use “Choose a place”.'));
      return;
    }
    const location = candidate.location || candidate;
    const locationId = candidate.locationId ?? location.id ?? candidate.id;
    const day = editingPlan.days[dayIdx];
    const activityCount = day.items.filter(item => !isAccommodationStop(item)).length;
    if (!isAccommodationStop(location) && activityCount >= maxStopsPerDay) {
      setAddItemNotice(t(`Ngày ${day.dayNumber} đã đạt giới hạn ${maxStopsPerDay} điểm hoạt động. Chọn ngày khác hoặc bỏ/chuyển một điểm trước.`, `Day ${day.dayNumber} already has the maximum of ${maxStopsPerDay} activities. Choose a different day or move or remove a stop.`));
      return;
    }
    const candidateKeys = locationIdentityKeys(candidate);
    candidateKeys.forEach(key => pendingSuggestionKeys.current.add(key));
    setAddItemNotice('');
    setEditingPlan(prev => {
      const item = {
        locationName: candidate.locationName || location.name || candidate.name,
        locationId,
        location,
        startTime: '',
        endTime: '',
        note: '',
        travelMinutesToNext: null
      };
      const newDays = prev.days.map((currentDay, index) => index === dayIdx
        ? { ...currentDay, items: [...(currentDay.items || []), item] }
        : currentDay);
      return { ...prev, days: newDays };
    });
    setAddItemNotice(t(`Đã thêm “${candidate.locationName || location.name || candidate.name}”. Chạy “Tối ưu lịch trình” để xếp giờ và tuyến.`, `Added “${candidate.locationName || location.name || candidate.name}”. Run “Optimize itinerary” to schedule its time and route.`));
    onAddCustomLocation?.({
      ...location,
      id: String(locationId),
      name: candidate.locationName || location.name || candidate.name,
      latitude: location.latitude ?? location.lat,
      longitude: location.longitude ?? location.lng
    });
  };

  const openPickerForDay = (dayIdx) => {
    setPickerDay(dayIdx);
    setPickerError('');
    setPickerResults([]);
    setPickerQuery('');
    setIsPickerOpen(true);
  };

  const runPickerSearch = async () => {
    setPickerLoading(true);
    setPickerError('');
    try {
      const query = (pickerQuery || destination || '').trim();
      const data = await locationService.searchLocations(query);
      const results = (data?.locations || data || [])
        .map((loc) => ({
          ...loc,
          id: String(loc.id),
          latitude: Number(loc.latitude),
          longitude: Number(loc.longitude)
        }))
        .filter((loc) => loc?.id && Number.isFinite(loc.latitude) && Number.isFinite(loc.longitude));
      setPickerResults(results);
      if (results.length === 0) setPickerError(t('Không tìm thấy địa điểm phù hợp.', "No matching places."));
    } catch (_e) {
      setPickerError(t('Không thể tìm kiếm địa điểm lúc này.', "Could not search for places right now."));
    } finally {
      setPickerLoading(false);
    }
  };

  const addPickedLocationToDay = (dayIdx, loc) => {
    const locId = String(loc.id);
    const targetDay = editingPlan?.days?.[dayIdx];
    if (targetDay && !isAccommodationStop(loc) && targetDay.items.filter(item => !isAccommodationStop(item)).length >= maxStopsPerDay) {
      setAddItemNotice(t(`Ngày ${targetDay.dayNumber} đã đạt giới hạn ${maxStopsPerDay} điểm hoạt động. Chọn ngày khác hoặc bỏ/chuyển một điểm trước.`, `Day ${targetDay.dayNumber} already has the maximum of ${maxStopsPerDay} activities. Choose a different day or move or remove a stop.`));
      return;
    }
    setAddItemNotice('');
    setEditingPlan((prev) => {
      const next = { ...prev };
      const newDays = [...next.days];
      const day = { ...newDays[dayIdx] };
      const items = [...day.items];
      const slot = items.length;
      items.push({
        locationName: loc.name,
        locationId: locId,
        location: {
          id: locId,
          name: loc.name,
          address: loc.address || '',
          latitude: Number(loc.latitude),
          longitude: Number(loc.longitude),
          category: loc.category || null,
          imageUrl: loc.imageUrl || loc.image_url || null,
          estimatedCost: loc.estimatedCost || loc.estimated_cost || 0,
          suggestedDuration: loc.suggestedDuration || loc.suggested_duration || null
        },
        startTime: `${String(8 + slot * 2).padStart(2, '0')}:00`,
        endTime: `${String(9 + slot * 2).padStart(2, '0')}:00`,
        note: '',
        travelMinutesToNext: 20
      });
      day.items = items;
      newDays[dayIdx] = day;
      next.days = newDays;
      return next;
    });

    // Keep parent selectedLocations in sync (so subsequent auto-add works).
    onAddCustomLocation?.({
      id: locId,
      name: loc.name,
      address: loc.address || '',
      latitude: Number(loc.latitude),
      longitude: Number(loc.longitude),
      imageUrl: loc.imageUrl || loc.image_url || null,
      estimatedCost: loc.estimatedCost || loc.estimated_cost || 0,
      suggestedDuration: loc.suggestedDuration || loc.suggested_duration || null,
      category: loc.category || null
    });
  };

  useEffect(() => {
    if (editingPlan && onPlanChange) {
      onPlanChange(editingPlan);
    }
  }, [editingPlan, onPlanChange]);

  if (!editingPlan) return null;

  return (
    <div className="timeline-container">
      {/* Plan Header */}
      <div className="card timeline-header-card">
        <div className="timeline-header-content">
          <div className="timeline-header-icon">
            <Sparkles size={24} />
          </div>
          <div>
            <div className="timeline-plan-title-row">
              {isEditingInfo ? (
                <input
                  className="timeline-plan-name-input"
                  value={editingPlan.planName || ''}
                  onChange={(e) => setEditingPlan((p) => ({ ...p, planName: e.target.value }))}
                  placeholder={t("Tên kế hoạch", "Itinerary name")}
                />
              ) : (
                <h2 className="timeline-plan-name">{editingPlan.planName}</h2>
              )}
              <button
                type="button"
                className="timeline-edit-btn"
                onClick={() => setIsEditingInfo((v) => !v)}
                title={t("Chỉnh thông tin kế hoạch", "Edit trip information")}
              >
                {isEditingInfo ? <Check size={16} /> : <Edit3 size={16} />}
              </button>
            </div>
            {isEditingInfo ? (
              <textarea
                className="timeline-plan-desc-input"
                value={editingPlan.description || ''}
                onChange={(e) => setEditingPlan((p) => ({ ...p, description: e.target.value }))}
                placeholder={t("Mô tả kế hoạch...", "Itinerary description…")}
                rows={2}
              />
            ) : (
              editingPlan.description && (
                <p className="timeline-plan-desc">{editingPlan.description}</p>
              )
            )}
            <div className="timeline-plan-stats">
              <span><MapPin size={14} /> {destination}</span>
              <span><Clock size={14} /> {totalDays}{t(" ngày", " days")}</span>
              <span><Navigation size={14} /> {editingPlan.days?.reduce((acc, d) => acc + d.items.length, 0)}{t(" điểm dừng", " stops")}</span>
            </div>
          </div>
        </div>
      </div>

      {/* Day Timeline */}
      <h2>{t("Lịch trình chi tiết từng ngày", "Daily itinerary")}</h2>
      <div className="timeline-days">
        {editingPlan.days?.map((day, dayIdx) => (
          <motion.div
            key={dayIdx}
            initial={{ opacity: 0, y: 20 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ delay: dayIdx * 0.1 }}
            className="timeline-day"
            style={itineraryDayStyle(day.dayNumber)}
          >
            {/* Day Header */}
            <button
              className="timeline-day-header"
              aria-expanded={!collapsedDays.has(dayIdx)}
              onClick={() => setCollapsedDays(previous => {
                const next = new Set(previous);
                if (next.has(dayIdx)) next.delete(dayIdx); else next.add(dayIdx);
                return next;
              })}
            >
              <div className="timeline-day-badge">
                <span className="timeline-day-number">{t("Ngày ", "Day ")}{day.dayNumber}</span>
                <span className="timeline-day-title">{day.title}</span>
                <span className="timeline-day-count">{day.items.length}{t(" hoạt động", " activities")}</span>
              </div>
              {!collapsedDays.has(dayIdx) ? <ChevronUp size={20} /> : <ChevronDown size={20} />}
            </button>

            {/* Day Items */}
            {!collapsedDays.has(dayIdx) && (
              <motion.div
                initial={{ height: 0, opacity: 0 }}
                animate={{ height: 'auto', opacity: 1 }}
                className="timeline-day-items"
              >
                <div className="timeline-line" />
                {day.summary && <p className="timeline-plan-desc">{day.summary}</p>}
                {[...getPlanDayWarnings(day, { maxStopsPerDay }), ...(day.rhythmWarnings || [])].length > 0 && <ul role="alert" className="timeline-schedule-conflict">{[...getPlanDayWarnings(day, { maxStopsPerDay }), ...(day.rhythmWarnings || [])].map((message, index) => <li key={`${day.dayNumber}-${index}`}>{message}</li>)}</ul>}
                {day.items.some(item => item.estimatedCost != null) && <p>{t("Ăn uống và hoạt động cả nhóm: ", "Food and activities for the group: ")}<strong>{day.items.reduce((sum, item) => sum + Number(item.estimatedCost || 0), 0).toLocaleString('vi-VN')}{t(" VNĐ", " VND")}</strong>{t(" · Di chuyển, lưu trú và dự phòng tính riêng ở phần tổng chi phí.", " · Transport, lodging, and contingency are included separately in the total.")}</p>}
                {(() => {
                  const departure = dayDeparture(editingPlan, dayIdx); const firstItem = day.items.find(item => item.startTime || item.travelMinutesFromPrevious != null); const travelMinutes = firstItem?.travelMinutesFromPrevious ?? firstItem?.travelMinutesFromStart; return <div className="timeline-departure-card">
                    <div className="timeline-departure-icon"><Navigation size={16} /></div>
                    <div className="timeline-departure-content"><strong>{dayIdx === 0 ? t('Khởi hành', "Departure") : (editingPlan.days[dayIdx - 1]?.items?.some(isAccommodationStop) ? t('Bắt đầu từ nơi lưu trú', 'Start from lodging') : t('Tạm xuất phát từ điểm cuối ngày trước', 'Estimated departure from previous day’s last stop'))}</strong><span>{departure?.address || departure?.name || (dayIdx === 0 ? t('Chưa xác định vị trí khởi hành', "Starting point undecided") : t('Chưa xác định nơi lưu trú ngày trước', "Previous night’s lodging undecided"))}</span><small>{dayIdx === 0 ? t(`Giờ khởi hành ${editingPlan.departureTime || '08:00'}`, `Departure at ${editingPlan.departureTime || '08:00'}`) : (editingPlan.days[dayIdx - 1]?.items?.some(isAccommodationStop) ? t('Bắt đầu lúc 08:00 sau thời gian nghỉ qua đêm', "Starts at 08:00 after an overnight break") : t('Tạm tính từ 08:00; cần chọn nơi lưu trú để xác định tuyến chính xác', "Estimated from 08:00; choose lodging to confirm the route"))}</small>{travelMinutes > 0 && <small><Car size={13} />{t(" Di chuyển đến điểm đầu: ", " Travel to the first stop: ")}{travelMinutes}{t(" phút", " min")}{firstItem?.travelIsEstimatedFromPrevious ?? firstItem?.travelIsEstimated ? t(' (ước tính)', "(estimated)") : t(' (theo tuyến)', "(route)")}</small>}</div>
                  </div>;
                })()}
                <div className="timeline-day-actions">
                  <button
                    type="button"
                    className="btn btn-outline"
                    onClick={() => handleAddItem(dayIdx)}
                  >
                    <Plus size={14} />{t(" Thêm từ danh sách gợi ý", " Add from suggestions")}
                  </button>
                  <button
                    type="button"
                    className="btn btn-outline"
                    onClick={() => openPickerForDay(dayIdx)}
                  >
                    <Search size={14} />{t(" Chọn điểm đến...", " Choose a place…")}
                  </button>
                </div>
                {addItemNotice && <p role="status" className="timeline-schedule-conflict">{addItemNotice}</p>}

                <Reorder.Group
                  axis="y"
                  values={day.items}
                  onReorder={(newItems) => handleReorderDay(dayIdx, newItems)}
                  className="timeline-items-list"
                >
                  {day.items.map((item, itemIdx) => (
                    <Reorder.Item
                      key={item.locationId || item.locationName || itemIdx}
                      value={item}
                    >
                      <div className={`timeline-item ${editingItem === `${dayIdx}-${itemIdx}` ? 'editing' : ''} ${item.scheduleConflict ? 'timeline-item-conflict' : ''}`}>
                        {/* Drag handle */}
                        <div className="timeline-item-drag">
                          <GripVertical size={16} />
                        </div>

                        {/* Timeline dot */}
                        <div className="timeline-item-dot">
                          <div className="timeline-dot-inner">{itemIdx + 1}</div>
                        </div>

                        {/* Item content */}
                        <div className="timeline-item-content">
                          <div className="timeline-item-header">
                            <h4 className="timeline-item-name">
                              <MapPin size={14} />
                              {item.locationName || item.location?.name || t('Địa điểm', "Place")}
                            </h4>
                            <button
                              className="timeline-item-remove"
                              onClick={() => handleRemoveItem(dayIdx, itemIdx)}
                              title={t("Xóa", "Remove")}
                            >
                              <X size={14} />
                            </button>
                          </div>

                          {/* Time editing */}
                          <div className="timeline-item-time">
                            {getTimeIcon(item.startTime)}
                            <input
                              type="time"
                              className="timeline-time-input"
                              value={item.startTime || ''}
                              onChange={(e) => handleEditTime(dayIdx, itemIdx, 'startTime', e.target.value)}
                            />
                            <span className="timeline-time-sep">→</span>
                            {isAccommodationStop(item) && item.overnightRestContinuesNextDay
                              ? <span className="timeline-overnight-end">{t('08:00 ngày hôm sau', '08:00 the next day')}</span>
                              : <input
                                  type="time"
                                  className="timeline-time-input"
                                  value={item.endTime || ''}
                                  onChange={(e) => handleEditTime(dayIdx, itemIdx, 'endTime', e.target.value)}
                                />}

                            {item.travelMinutesToNext > 0 && (
                              <span className="timeline-travel-badge">
                                <Car size={13} aria-hidden="true" />{t(" Đến điểm tiếp theo: ", " To the next stop: ")}{item.travelMinutesToNext}{t(" phút", " min")}{item.travelIsEstimatedToNext ? t(' (ước tính)', "(estimated)") : t(' (theo tuyến)', "(route)")}
                              </span>
                            )}
                          </div>
                          {item.scheduleConflict && <p className="timeline-schedule-conflict" role="alert"><strong>{t("Chưa xếp được thời gian:", "Scheduling issue:")}</strong> {item.scheduleConflict}{t(". Chọn cảnh báo phía trên để xem trước phương án, hoặc chỉnh lịch thủ công.", ". Preview an adjustment from the warning above or edit the itinerary.")}</p>}
                          {item.movedFromDay && <p className="timeline-overnight-note"><Navigation size={14} />{t(" Đã chuyển từ Ngày ", " Moved from day ")}{item.movedFromDay}{t(" sang Ngày ", " to day ")}{item.movedToDay}{t(" để không vượt quá 23:59.", " to finish by 23:59.")}</p>}
                          {isAccommodationStop(item) && item.overnightRestMinutes >= 8 * 60 && <p className="timeline-overnight-note"><Moon size={14} />{t(" Nghỉ qua đêm từ ", " Overnight rest from ")}{item.startTime || t('giờ đến nơi', "arrival")}{t(" đến ", " until ")}{item.overnightRestContinuesNextDay ? t('ngày hôm sau', "the next day") : item.endTime || t('sáng hôm sau', "the next morning")}{t(" (dự kiến ít nhất 8 giờ).", " (at least 8 hours planned).")}</p>}
                          {plan?.warnings?.filter(warning => !warning.longTravel && (warning.locationId != null ? String(warning.locationId) === String(item.locationId || item.location?.id) : warning.location && warning.location === (item.locationName || item.location?.name))).map((warning, warningIndex) => {
                            const key = warningKey(warning);
                            if (warning.longTravel && acknowledgedLongTravel.has(key)) return null;
                            return <div className="timeline-inline-warning" key={`${key}-${warningIndex}`} role="alert"><strong>{t("Cảnh báo cho điểm này:", "Stop warning:")}</strong> {warning.reason}{warning.suggestedTransport && <span>{t(" Gợi ý: ", " Tip: ")}{warning.suggestedTransport === 'flight' ? t('cân nhắc máy bay', "consider flying") : warning.suggestedTransport === 'train' ? t('cân nhắc tàu hỏa', "consider taking the train") : t(`xem xét ${warning.suggestedTransport}`, `consider ${warning.suggestedTransport}`)}.</span>}{warning.longTravel && onLongTravelAction && <div className="timeline-warning-actions"><button type="button" className="btn btn-outline" onClick={() => onLongTravelAction(warning, 'change_dates')}>{t("Đổi ngày", "Change dates")}</button><button type="button" className="btn btn-outline" onClick={() => onLongTravelAction(warning, 'change_locations')}>{t("Đổi địa điểm", "Change destination")}</button><button type="button" className="btn btn-outline" onClick={() => onLongTravelAction(warning, 'continue')}>{t("Tiếp tục", "Continue")}</button><button type="button" className="btn btn-outline" onClick={() => onLongTravelAction(warning, 'cancel')}>{t("Hủy tạo lịch", "Cancel planning")}</button></div>}</div>;
                          })}

                          {/* Location details */}
                          {item.activityDescription && <p>{item.activityDescription}</p>}
                          {item.transport && <p><strong>{t("Di chuyển:", "Travel:")}</strong> {item.transport}</p>}
                          {item.estimatedCost != null && <p><strong>{t("Chi phí mẫu cả nhóm:", "Sample cost for the group:")}</strong> {Number(item.estimatedCost).toLocaleString('vi-VN')}{t(" VNĐ", " VND")}</p>}
                          {item.location && (
                            <div className="timeline-item-details">
                              {item.location.estimatedCost > 0 && (
                                <span className="timeline-detail-tag">
                                  <DollarSign size={13} aria-hidden="true" /> {Number(item.location.estimatedCost).toLocaleString()}{t("đ", "VND")}
                                </span>
                              )}
                              {item.location.suggestedDuration && (
                                <span className="timeline-detail-tag">
                                  <Clock size={13} aria-hidden="true" /> {item.location.suggestedDuration}
                                </span>
                              )}
                              {item.location.category && (
                                <span className="timeline-detail-tag">
                                  <MapPin size={13} aria-hidden="true" /> {scheduleSlotLabel(item.scheduleSlot, t) || item.location.category}
                                </span>
                              )}
                            </div>
                          )}

                          {/* Inline note editing */}
                          <div className={`timeline-item-note ${item.note ? 'has-content' : ''}`}>
                            <div className="timeline-note-header">
                              <StickyNote size={12} />
                              <span>{t("Ghi chú ", "Notes ")}{item.note && <Sparkles size={10} className="ai-note-sparkle" title={t("AI đã gợi ý ghi chú này", "AI suggested this note")} />}</span>
                            </div>
                            <textarea
                              className="timeline-note-textarea"
                              placeholder={t("Thêm ghi chú hoặc AI gợi ý...", "Add a note…")}
                              value={item.note || ''}
                              onChange={(e) => handleEditNote(dayIdx, itemIdx, e.target.value)}
                              rows={1}
                              onInput={(e) => {
                                e.target.style.height = 'auto';
                                e.target.style.height = e.target.scrollHeight + 'px';
                              }}
                            />
                          </div>
                        </div>
                      </div>
                    </Reorder.Item>
                  ))}
                </Reorder.Group>
              </motion.div>
            )}
          </motion.div>
        ))}
      </div>

      {isPickerOpen && (
        <div className="timeline-modal-overlay" onClick={() => setIsPickerOpen(false)}>
          <div className="card timeline-modal" onClick={(e) => e.stopPropagation()}>
            <div className="timeline-modal-header">
              <div>
                <div className="timeline-modal-title">{t("Chọn điểm đến để thêm", "Choose a place to add")}</div>
                <div className="timeline-modal-subtitle">{t("Tìm theo tên hoặc khu vực (ví dụ: “chợ”, “cafe”, “bãi biển”)", "Search by name or area (e.g. market, café, beach)")}</div>
              </div>
              <button className="timeline-modal-close" onClick={() => setIsPickerOpen(false)}>
                <X size={18} />
              </button>
            </div>

            <div className="timeline-modal-search">
              <input
                value={pickerQuery}
                onChange={(e) => setPickerQuery(e.target.value)}
                className="timeline-modal-input"
                placeholder={`Tìm trong ${destination || t('khu vực', "this area")}`}
              />
              <button className="btn btn-primary" onClick={runPickerSearch} disabled={pickerLoading}>
                {pickerLoading ? t('Đang tìm...', "Searching…") : t('Tìm kiếm', "Search")}
              </button>
            </div>

            {pickerError && <div className="timeline-modal-error">{pickerError}</div>}

            <div className="timeline-modal-results">
              {pickerResults.map((loc) => {
                const locId = String(loc.id);
                const alreadyUsed = assignedLocationIds.has(locId);
                return (
                  <button
                    key={locId}
                    className={`timeline-result ${alreadyUsed ? 'disabled' : ''}`}
                    disabled={alreadyUsed}
                    onClick={() => {
                      addPickedLocationToDay(pickerDay, loc);
                      setIsPickerOpen(false);
                    }}
                  >
                    <div className="timeline-result-main">
                      <div className="timeline-result-name">{loc.name}</div>
                      <div className="timeline-result-meta">{loc.address || loc.category || ''}</div>
                    </div>
                    <div className="timeline-result-action">{alreadyUsed ? t('Đã có', "Already added") : t('Thêm', "Add")}</div>
                  </button>
                );
              })}
            </div>
          </div>
        </div>
      )}
    </div>
  );
};

export default TimelineEditor;
