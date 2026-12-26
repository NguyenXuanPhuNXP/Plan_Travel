import { generateAutoPlan, getSuggestions, recalculateGeneratedPlan, getManualRankedLocations, manualAutofillExcludeKeys, isManualLocationAlreadyPlanned, scheduleManualDraft, selectManualAutofillCandidates } from "../services/aiSuggestionService.js";
import { parseAiPlannerInput } from '../services/aiPlannerInput.js';
import prisma from '../config/db.js';
import { createRevisionDraft } from '../services/planRevisionService.js';
import { searchManualPlaces } from '../services/manualPlaceSearchService.js';
import { isAccommodationItem, isMainMealItem } from '../services/aiPlannerEngine.js';

export async function getDestinationSuggestions(req, res) {
    const { region, days, budget, preferences } = parseAiPlannerInput(req.body);

    if (!region) {
        throw { status: 400, message: "Vui lòng nhập địa điểm." };
    }

    const suggestions = await getSuggestions({
        region,
        days: days || null,
        budget,
        preferences: preferences || []
    });

    res.json({
        region,
        total: suggestions.length,
        suggestions
    });
}

export async function createAutoPlan(req, res) {
    const input = parseAiPlannerInput(req.body);
    const { region, days, budget, preferences, selectedLocationIds, focusLocationId } = input;

    if (!region) {
        throw { status: 400, message: "Vui lòng nhập địa điểm." };
    }

    const plan = await generateAutoPlan({
        ...input,
        region,
        days: days || 3,
        budget,
        preferences: preferences || [],
        selectedLocationIds: selectedLocationIds || [],
        focusLocationId: focusLocationId || null
    });

    res.json(plan);
}

export async function reviseAutoPlan(req, res) {
    const body = req.body || {};
    const plan = body.plan;
    if (!plan || !Array.isArray(plan.days) || plan.days.length < 1 || plan.days.length > 30 || plan.days.some(day => !Array.isArray(day.items) || day.items.length > 100)) {
        throw { status: 400, message: 'Lịch trình cần điều chỉnh không hợp lệ.' };
    }
    const input = parseAiPlannerInput({ ...body, region: 'revision', days: plan.days.length });
    const dayNumber = Number(body.dayNumber);
    if (!Number.isInteger(dayNumber) || dayNumber < 1 || dayNumber > plan.days.length) throw { status: 400, message: 'Ngày cần điều chỉnh không hợp lệ.' };
    const revised = await recalculateGeneratedPlan({
        plan,
        action: body.action,
        dayNumber,
        locationId: body.locationId,
        locationName: body.locationName,
        ...input,
        budget: input.budget
    });
    res.json(revised);
}

export async function getManualPlaceSuggestions(req, res) {
    const body = req.body || {};
    const query = typeof body.query === 'string' ? body.query.trim() : '';
    if (!query || query.length > 200) throw { status: 400, message: 'Mô tả phải có từ 1 đến 200 ký tự.' };
    res.json(await searchManualPlaces({
        query,
        dayItems: Array.isArray(body.dayItems) ? body.dayItems : [],
        previousDayItems: Array.isArray(body.previousDayItems) ? body.previousDayItems : [],
        expandScope: body.expandScope === true
    }));
}

export async function autoFillManualDay(req, res) {
    const body = await validateManualPlanBody(req.body, req.user.id);
    const dayNumber = Number(body.dayNumber);
    const day = body.plan.days.find(item => Number(item.dayNumber) === dayNumber);
    if (!Number.isInteger(dayNumber) || !day) throw { status: 400, message: `Ngày ${body.dayNumber ?? 'không xác định'} không nằm trong ${body.plan.days.length} ngày của lịch trình.` };
    const existingActivities = day.items.filter(item => !isAccommodationItem(item));
    const remaining = Math.max(0, Math.min(8, body.maxStopsPerDay) - existingActivities.length);
    if (!remaining) return res.json({ plan: body.plan, added: 0, reason: 'Ngày đã đạt giới hạn điểm dừng.' });
    // Rank first; then filter every activity already used anywhere in the trip.
    // A hotel/overnight stay is not an activity and does not consume a place.
    const ranked = await getManualRankedLocations({ region: body.region, days: body.plan.days.length, budget: body.budget, preferences: body.preferences, excludeKeys: manualAutofillExcludeKeys(body.plan), limit: 100, anchor: manualDayAnchor(body.plan, dayNumber) });
    // Recheck against the full cross-day itinerary after ranking. The ranker
    // may return aliases with changed IDs or provider-normalized addresses.
    const uniqueRanked = [];
    const evolvingPlan = { ...body.plan, days: body.plan.days.map(item => ({ ...item, items: [...item.items] })) };
    for (const location of ranked.locations) {
        if (isManualLocationAlreadyPlanned(location, evolvingPlan)) continue;
        uniqueRanked.push(location);
        // Filter aliases returned in the same rank response as well as places
        // that were already present when the request started.
        evolvingPlan.days[0].items.push({ locationId: location.id, locationName: location.name, location });
    }
    const includeLateNightMeal = body.preferences.some(value => /khuya|late.?night|midnight|nightlife|về đêm/i.test(value));
    const requestedMealCount = includeLateNightMeal ? 4 : 3;
    const existingMealSlots = getManualMealSlots(existingActivities, includeLateNightMeal);
    const requiredMealSlots = ['breakfast', 'lunch', 'dinner', ...(includeLateNightMeal ? ['late-night'] : [])];
    const mealsStillNeeded = requiredMealSlots.filter(slot => !existingMealSlots.has(slot)).length;
    const chosen = selectManualAutofillCandidates(uniqueRanked, remaining, { includeLateNightMeal, requiredMealCount: mealsStillNeeded });
    const next = { ...body.plan, days: body.plan.days.map(item => Number(item.dayNumber) === dayNumber ? { ...item, items: [...item.items, ...chosen.map(location => ({
        locationId: String(location.id), locationName: location.name, location,
        durationMinutes: null, startTime: null, endTime: null, note: '',
        aiReason: location.aiReason || null
    }))] } : item) };
    const scheduled = await scheduleManualDraft({ plan: next, dayNumber, preferences: body.preferences });
    const resultDay = scheduled.days.find(item => Number(item.dayNumber) === dayNumber);
    const scheduledIds = new Set(resultDay.items.map(item => String(item.locationId ?? item.location?.id ?? '')));
    const retainedItems = chosen.map(location => ({
        locationId: String(location.id), locationName: location.name, location,
        durationMinutes: null, startTime: null, endTime: null, note: '',
        aiReason: location.aiReason || null,
        ...(!scheduledIds.has(String(location.id)) ? { scheduleConflict: 'Chưa thể xếp vào lịch tự động; địa điểm được giữ lại để bạn sắp xếp thủ công.' } : {})
    }));
    const existingIds = new Set(day.items.map(item => String(item.locationId ?? item.location?.id ?? '')));
    const retainedResultDay = {
        ...resultDay,
        items: [
            ...resultDay.items,
            ...retainedItems.filter(item => !scheduledIds.has(String(item.locationId)) && !existingIds.has(String(item.locationId)))
        ]
    };
    const omitted = Math.max(0, remaining - chosen.length);
    const scheduledMealSlots = getManualMealSlots(retainedResultDay.items, includeLateNightMeal);
    const scheduledMealCount = requiredMealSlots.filter(slot => scheduledMealSlots.has(slot)).length;
    const missingMealCount = Math.max(0, requestedMealCount - scheduledMealCount);
    const scheduleReason = omitted ? 'Không còn đủ địa điểm mới phù hợp trong dữ liệu hiện có.' : retainedResultDay.items.some(item => item.scheduleConflict) ? 'Một số điểm mới chưa xếp được giờ do dữ liệu vị trí, giờ mở cửa hoặc khoảng di chuyển; các điểm vẫn được giữ lại.' : null;
    const missingMeals = requiredMealSlots.filter(slot => !scheduledMealSlots.has(slot)).map(slot => ({ breakfast: 'sáng', lunch: 'trưa', dinner: 'tối', 'late-night': 'khuya' })[slot]);
    const mealReason = missingMealCount ? `Ngày này mới xếp được ${scheduledMealCount}/${requestedMealCount} bữa món chính; còn thiếu bữa ${missingMeals.join(', ')}. Dữ liệu quán, giờ mở cửa hoặc thời gian di chuyển chưa đủ để xếp các bữa này.` : null;
    const reason = [ranked.rankingFallback ? 'Model xếp hạng local chưa sẵn sàng; đang dùng xếp hạng quy tắc dựa trên dữ liệu địa điểm hiện có.' : null, mealReason, scheduleReason].filter(Boolean).join(' ') || null;
    res.json({ plan: { ...next, days: next.days.map(item => Number(item.dayNumber) === dayNumber ? retainedResultDay : item) }, added: retainedResultDay.items.filter(item => !existingIds.has(String(item.locationId ?? item.location?.id ?? ''))).length, omitted, requestedMealCount, scheduledMealCount, missingMealCount, rankingFallback: ranked.rankingFallback, reason });
}

export function getManualMealSlots(items = [], includeLateNightMeal = false) {
    return new Set(items
        .filter(item => isMainMealItem(item, item.location || item))
        .map(item => mealWindowSlot(item.startTime, includeLateNightMeal))
        .filter(Boolean));
}

function mealWindowSlot(value, includeLateNightMeal) {
    const clock = String(value || '').slice(-5);
    if (!/^([01]\d|2[0-3]):[0-5]\d$/.test(clock)) return null;
    const [hour, minute] = clock.split(':').map(Number);
    const time = hour * 60 + minute;
    if (time >= 7 * 60 && time <= 9 * 60 + 30) return 'breakfast';
    if (time >= 11 * 60 && time <= 14 * 60) return 'lunch';
    if (time >= 17 * 60 && time <= 20 * 60 + 30) return 'dinner';
    if (includeLateNightMeal && time >= 21 * 60 + 30 && time <= 22 * 60 + 30) return 'late-night';
    return null;
}

function manualDayAnchor(plan, dayNumber) {
    if (dayNumber === 1) return plan.startLocationPoint || firstManualPlanPoint(plan);
    const previousItems = plan.days.find(day => Number(day.dayNumber) === dayNumber - 1)?.items || [];
    const overnight = [...previousItems].reverse().find(isAccommodationItem);
    const previous = overnight || [...previousItems].reverse().find(item => item.location || item.latitude != null || item.longitude != null);
    const location = previous?.location || previous;
    const latitude = location?.latitude ?? location?.lat;
    const longitude = location?.longitude ?? location?.lng;
    if (latitude != null && longitude != null) return { name: location.name || previous?.locationName || '', latitude: Number(latitude), longitude: Number(longitude) };
    return plan.startLocationPoint || firstManualPlanPoint(plan);
}

function firstManualPlanPoint(plan) {
    for (const day of plan.days || []) for (const item of day.items || []) {
        const location = item.location || item;
        const latitude = location.latitude ?? location.lat;
        const longitude = location.longitude ?? location.lng;
        if (latitude != null && longitude != null && Number.isFinite(Number(latitude)) && Number.isFinite(Number(longitude))) {
            return { name: location.name || item.locationName || '', latitude: Number(latitude), longitude: Number(longitude) };
        }
    }
    return null;
}

export async function optimizeManualPlan(req, res) {
    const body = await validateManualPlanBody(req.body, req.user.id);
    const optimized = await scheduleManualDraft({ plan: body.plan, optimize: true, preferences: body.preferences });
    res.json({ plan: optimized, changed: optimized.days.some((day, index) => JSON.stringify(day.items.map(item => [item.locationId, item.startTime, item.endTime])) !== JSON.stringify(body.plan.days[index].items.map(item => [item.locationId, item.startTime, item.endTime]))) });
}

async function validateManualPlanBody(body = {}, userId) {
    const plan = body.plan;
    if (!plan || !Array.isArray(plan.days) || plan.days.length < 1 || plan.days.length > 30 || plan.days.some((day, index) => !Array.isArray(day.items) || day.items.length > 100 || Number(day.dayNumber) !== index + 1 || day.items.some(item => !validManualItem(item)))) throw { status: 400, message: 'Lịch trình thủ công không hợp lệ.' };
    if (plan.days.reduce((sum, day) => sum + day.items.length, 0) > 300) throw { status: 400, message: 'Lịch trình vượt quá 300 điểm dừng.' };
    const region = String(plan.destination || body.region || '').trim();
    if (!region || region.length > 200) throw { status: 400, message: 'Điểm đến cần từ 1 đến 200 ký tự.' };
    const preferences = body.preferences ?? [];
    if (!Array.isArray(preferences) || preferences.length > 30 || preferences.some(value => typeof value !== 'string' || value.length > 100)) throw { status: 400, message: 'Sở thích không hợp lệ.' };
    const maxStopsPerDay = Number(body.maxStopsPerDay ?? plan.maxStopsPerDay ?? 8);
    if (!Number.isInteger(maxStopsPerDay) || maxStopsPerDay < 1 || maxStopsPerDay > 20) throw { status: 400, message: 'Giới hạn điểm dừng không hợp lệ.' };
    if (plan.budget != null && (!Number.isFinite(Number(plan.budget)) || Number(plan.budget) < 0 || Number(plan.budget) > 999999999999)) throw { status: 400, message: 'Ngân sách không hợp lệ.' };
    if (plan.departureTime != null && !/^([01]\d|2[0-3]):[0-5]\d$/.test(String(plan.departureTime))) throw { status: 400, message: 'Giờ khởi hành không hợp lệ.' };
    if (!/^\d+$/.test(String(body.itineraryId || ''))) throw { status: 400, message: 'Thiếu mã kế hoạch.' };
    if (!body.expectedUpdatedAt || !Number.isFinite(Date.parse(body.expectedUpdatedAt))) throw { status: 400, message: 'Thiếu phiên bản kế hoạch để kiểm tra thay đổi.' };
    const itinerary = await prisma.itineraries.findUnique({ where: { id: BigInt(body.itineraryId) }, include: { collaborators: true } });
    if (!itinerary) throw { status: 404, message: 'Không tìm thấy kế hoạch.' };
    if (itinerary.user_id !== BigInt(userId) && !itinerary.collaborators.some(member => member.user_id === BigInt(userId) && member.permission === 'edit')) throw { status: 403, message: 'Bạn không có quyền chỉnh sửa kế hoạch này.' };
    if (new Date(body.expectedUpdatedAt).getTime() !== itinerary.updated_at.getTime()) throw { status: 409, message: 'Kế hoạch đã thay đổi. Hãy tải lại trước khi tiếp tục.' };
    return { plan, region, preferences, maxStopsPerDay, budget: plan.budget ?? null, dayNumber: body.dayNumber };
}

function validManualItem(item) {
    if (!item || typeof item !== 'object' || Array.isArray(item)) return false;
    if (item.locationId != null && String(item.locationId).length > 100) return false;
    for (const key of ['locationName', 'customName', 'note']) if (item[key] != null && (typeof item[key] !== 'string' || item[key].length > 500)) return false;
    for (const key of ['startTime', 'endTime']) if (item[key] != null && item[key] !== '' && !/^([01]\d|2[0-3]):[0-5]\d$/.test(String(item[key]))) return false;
    const location = item.location;
    const isOvernightStay = isAccommodationItem(item);
    const maxDuration = isOvernightStay ? 30 * 24 * 60 : 1440;
    if (item.durationMinutes != null && (!Number.isFinite(Number(item.durationMinutes)) || Number(item.durationMinutes) < 0 || Number(item.durationMinutes) > maxDuration)) return false;
    if (location != null) {
        if (typeof location !== 'object' || Array.isArray(location)) return false;
        const latitude = location.latitude ?? location.lat;
        const longitude = location.longitude ?? location.lng;
        if (latitude != null && (!Number.isFinite(Number(latitude)) || Number(latitude) < -90 || Number(latitude) > 90)) return false;
        if (longitude != null && (!Number.isFinite(Number(longitude)) || Number(longitude) < -180 || Number(longitude) > 180)) return false;
    }
    return true;
}

export async function reviseTrip(req, res) {
    res.json(await createRevisionDraft({ body: req.body, userId: req.user.id }));
}
