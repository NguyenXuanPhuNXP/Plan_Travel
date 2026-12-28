import axios from 'axios';
import prisma from "../config/db.js";
import { geocodeRegionInVietnam, fetchPlacesByBbox } from "./geoapify.js";
import { mapGeoapifyFeatureToLocation, isVietnamLocation } from "./locationMapper.js";
import { isAccommodationItem, isMainMealItem } from './aiPlannerEngine.js';

const PYTHON_AI_URL = process.env.PYTHON_AI_URL || 'http://localhost:8001';
const AI_V2_URL = process.env.AI_V2_URL || 'http://127.0.0.1:8002';

/**
 * AI tự động tạo lịch trình chi tiết bằng Python Service (từ nhánh Xphu cũ)
 */
export async function generatePlanWithPythonAI({ region, days, budget, preferences }) {
    try {
        const response = await axios.post(`${PYTHON_AI_URL}/ai/generate-plan`, {
            destinationType: preferences?.includes("biển") ? "biển" : "văn hóa",
            placeTypes: preferences || ["cafe", "quán ăn"],
            region: region,
            weather: "nắng nhẹ",
            budget: budget ?? 5000000
        }, { timeout: 60000 });
        return response.data;
    } catch (error) {
        console.error("Lỗi khi gọi Python AI Service:", error.message);
        throw error;
    }
}

const SUGGESTION_CATEGORIES = [
    "tourism",
    "tourism.attraction",
    "tourism.sights",
    "entertainment",
    "entertainment.museum",
    "catering.cafe",
    "catering.restaurant",
    "accommodation.hotel",
    "beach",
    "natural",
    "leisure.park"
];

/**
 * Gợi ý địa điểm dựa trên vùng + sở thích
 * Kết hợp: DB cache + Geoapify API + Gemini AI ranking
 */
export async function ensureDestinationLocations(region) {
    // 1. Tìm trong DB trước (đã cache)
    let locations = await getLocationsFromDB(region);
    console.log(`[AI] Found ${locations.length} locations in DB`);

    // 2. Nếu DB ít data → fetch từ Geoapify và cache
    if (locations.length < 10) {
        try {
            const fetched = await fetchAndCacheFromGeoapify(region);
            locations = [...locations, ...fetched];
            console.log(`[AI] Fetched ${fetched.length} additional from Geoapify`);
        } catch (err) {
            console.error("[AI] Geoapify fetch error:", err.message);
        }
    }

    // 3. Remove duplicates by external_id
    const uniqueMap = new Map();
    for (const loc of locations) {
        const key = loc.external_id || loc.id?.toString();
        if (!uniqueMap.has(key)) {
            uniqueMap.set(key, loc);
        }
    }
    return Array.from(uniqueMap.values());
}

export async function getSuggestions({ region, days, budget, preferences }) {
    const locations = await ensureDestinationLocations(region);
    if (!locations.length) throw { status: 503, message: `Chưa lấy được địa điểm thực tại ${region}. Vui lòng thử lại sau.` };

    // 4. Rank through Python service. Python handles Gemini or rule-based fallback.
    let aiSuggestions = null;
    try {
        aiSuggestions = await getGeminiSuggestions(region, days, budget, preferences, locations);
        console.log(`[AI] Python rank-locations returned ${aiSuggestions?.length || 0} scored suggestions`);
    } catch (err) {
        console.error("[AI] Python rank-locations error:", err.message);
    }

    // 5. Merge AI suggestions với location data
    const result = mergeAISuggestions(locations, aiSuggestions, preferences);
    console.log(`[AI] Returning ${Math.min(result.length, 30)} suggestions`);

    return result.slice(0, 30); // Max 30 suggestions
}

// Candidate ranking for the manual editor. The ranker only receives region,
// preference and place summary fields; scheduling and routing stay in the
// existing planner engine below.
export async function getManualRankedLocations({ region, days, budget, preferences, excludeKeys = [], limit = 30, anchor = null }) {
    const generalLocations = await ensureDestinationLocations(region);
    const mealLocations = await getMealLocationsFromDB(region);
    const locations = mergeManualRankingPool(generalLocations, mealLocations);
    if (!locations.length) throw { status: 503, message: `Chưa tìm được địa điểm thực tại ${region}. Vui lòng thử lại sau.` };
    let rankings = null;
    try {
        const candidates = locations.slice(0, 200).map(location => ({
            id: String(location.id), name: location.name, region: location.region, city: location.city,
            district: location.district, address: location.address, province: location.province,
            category: location.category, subcategory: location.subcategory, description: location.description,
            tags: Array.isArray(location.tags) ? location.tags.slice(0, 30) : [],
            estimatedCost: location.estimatedCost == null ? null : Number(location.estimatedCost),
            latitude: location.latitude == null ? null : Number(location.latitude),
            longitude: location.longitude == null ? null : Number(location.longitude),
            openingHours: location.openingHours || null,
            rating: location.rating == null ? null : Number(location.rating)
        }));
        const query = [region, ...(preferences || []), 'địa điểm phù hợp nhu cầu người dùng trong lịch trình trong ngày', 'nhà hàng quán món chính ăn sáng ăn trưa ăn tối'].filter(Boolean).join(', ').slice(0, 500);
        const response = await axios.post(`${AI_V2_URL}/places/rank`, {
            query, region, candidates, limit: candidates.length,
            needs: (preferences || []).slice(0, 30), maxBudget: budget == null ? null : Number(budget),
            anchor: anchor?.latitude != null && anchor?.longitude != null
                ? { latitude: Number(anchor.latitude), longitude: Number(anchor.longitude) }
                : null
        }, { timeout: 25000 });
        if (Array.isArray(response.data?.results)) {
            rankings = response.data.results.map(item => ({ id: String(item.id), score: Number(item.score) || 0, reason: item.reason || '' }));
        }
    } catch (error) {
        console.warn('[AI] Local manual place ranker unavailable; using existing rule-based ranking:', error?.response?.status || error?.code || error?.message || 'unknown error');
    }
    return rankAndFilterManualCandidates({ locations, rankings, preferences, excludeKeys, limit });
}

export function mergeManualRankingPool(generalLocations = [], mealLocations = []) {
    const merged = new Map();
    // Put meal venues into the model input first so a bounded pool still has
    // enough candidates for breakfast, lunch and dinner even when DB's top
    // rating results are dominated by attractions.
    for (const location of [...mealLocations, ...generalLocations]) {
        if (isAccommodationItem(location)) continue;
        const key = location?.id != null ? `id:${location.id}` : locationDuplicateKeys(location)[0];
        if (!key || merged.has(key)) continue;
        merged.set(key, location);
        if (merged.size >= 200) break;
    }
    return [...merged.values()];
}

export function rankAndFilterManualCandidates({ locations = [], rankings, preferences = [], excludeKeys = [], limit = 30 }) {
    const rankingFallback = !Array.isArray(rankings);
    const merged = mergeAISuggestions(locations, rankingFallback ? null : rankings, preferences);
    const excluded = new Set(excludeKeys);
    const eligible = merged.filter(location => !locationDuplicateKeys(location).some(key => excluded.has(key))).slice(0, Math.min(100, limit));
    return {
        // Preserve rank order as explicit relevance metadata for the manual scheduler.
        locations: eligible.map((location, manualPreferenceRank) => ({ ...location, manualPreferenceRank })),
        rankingFallback
    };
}

export function selectManualAutofillCandidates(locations = [], remaining = 0, { includeLateNightMeal = false, requiredMealCount = null } = {}) {
    const limit = Math.max(0, Math.min(8, Number(remaining) || 0));
    const activities = locations.filter(location => !isAccommodationItem(location) && !isMultiDayPlace(location));
    if (!limit) return [];
    // Reserve ranked main-meal choices for breakfast, lunch and dinner.
    // A fourth is reserved only when the user's nightlife preference requests
    // a late meal window.
    const requestedMeals = Number.isInteger(requiredMealCount) && requiredMealCount >= 0
        ? requiredMealCount : includeLateNightMeal ? 4 : 3;
    const mealLimit = Math.min(requestedMeals, limit);
    const mealCandidates = activities.filter(location => isMainMealItem(location, location)).slice(0, mealLimit);
    const selected = new Map(mealCandidates.map(location => [String(location.id), location]));
    let mealCount = mealCandidates.length;
    for (const location of activities) {
        if (selected.size >= limit) break;
        if (selected.has(String(location.id))) continue;
        // Do not fill every remaining slot with more restaurants than the
        // scheduler has meal windows for. Extra venues become misleading
        // unscheduled stops, especially when the day starts after breakfast.
        if (isMainMealItem(location, location)) {
            if (mealCount >= mealLimit) continue;
            mealCount += 1;
        }
        selected.set(String(location.id), location);
    }
    return [...selected.values()].sort((a, b) => locations.indexOf(a) - locations.indexOf(b));
}

function isMultiDayPlace(location = {}) {
    const duration = Number(location.durationMinutes);
    const suggested = String(location.suggestedDuration || location.suggested_duration || '').toLowerCase();
    return (Number.isFinite(duration) && duration > 8 * 60) || /\b(?:day|days|ngày)\b/.test(suggested);
}

export function locationDuplicateKeys(location = {}) {
    const keys = [];
    if (location.id != null) keys.push(`id:${location.id}`);
    if (location.externalId) keys.push(`external:${String(location.externalId).trim().toLowerCase()}`);
    const name = normalizePlaceText(location.name);
    const address = normalizePlaceText(location.address);
    if (name && address) keys.push(`place-address:${name}:${address}`);
    if (name) {
        for (const locality of [location.city, location.district, location.province, location.region]) {
            const normalizedLocality = normalizePlaceText(locality);
            if (normalizedLocality) keys.push(`place-locality:${name}:${normalizedLocality}`);
        }
    }
    const lat = Number(location.latitude ?? location.lat), lng = Number(location.longitude ?? location.lng);
    if (name && Number.isFinite(lat) && Number.isFinite(lng)) keys.push(`place:${name}:${lat.toFixed(4)}:${lng.toFixed(4)}`);
    return keys;
}

export function isManualLocationAlreadyPlanned(candidate, plan = {}) {
    const candidateKeys = new Set(locationDuplicateKeys(candidate));
    const candidateName = normalizePlaceText(candidate?.name || candidate?.locationName);
    const candidatePoint = getManualPoint(candidate);
    return (plan.days || []).some(day => (day.items || []).some(item => {
        if (isAccommodationItem(item)) return false;
        const existing = {
            ...(item.location || item.manualLocation || {}),
            id: item.locationId ?? item.location?.id,
            externalId: item.externalId ?? item.location?.externalId ?? item.location?.external_id,
            name: item.locationName || item.displayName || item.customName || item.location?.name,
            address: item.address || item.location?.address,
            city: item.city || item.location?.city,
            district: item.district || item.location?.district,
            province: item.province || item.location?.province,
            region: item.region || item.location?.region,
            latitude: item.latitude ?? item.location?.latitude ?? item.location?.lat,
            longitude: item.longitude ?? item.location?.longitude ?? item.location?.lng
        };
        if (locationDuplicateKeys(existing).some(key => candidateKeys.has(key))) return true;
        // Providers sometimes assign a new local ID or slightly different
        // address text to the same POI. Require a matching normalized name
        // plus near-identical coordinates before treating it as the same place.
        const existingPoint = getManualPoint(existing);
        if (!candidateName || candidateName !== normalizePlaceText(existing.name)) return false;
        const candidateAddress = normalizePlaceText(candidate.address);
        const existingAddress = normalizePlaceText(existing.address);
        if (candidateAddress && candidateAddress === existingAddress) return true;
        return candidatePoint && existingPoint && haversineDistanceMeters(candidatePoint, existingPoint) <= 150;
    }));
}

function normalizePlaceText(value) {
    return String(value || '').trim().toLocaleLowerCase().replace(/đ/g, 'd').normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/[^\p{L}\p{N}]+/gu, ' ').trim();
}

function getManualPoint(location = {}) {
    if (!location || typeof location !== 'object') return null;
    if (location.latitude == null && location.lat == null || location.longitude == null && location.lng == null) return null;
    const latitude = Number(location.latitude ?? location.lat);
    const longitude = Number(location.longitude ?? location.lng);
    return Number.isFinite(latitude) && latitude >= -90 && latitude <= 90 && Number.isFinite(longitude) && longitude >= -180 && longitude <= 180
        && !(latitude === 0 && longitude === 0)
        ? { latitude, longitude } : null;
}

function haversineDistanceMeters(from, to) {
    const radians = value => value * Math.PI / 180;
    const dLat = radians(to.latitude - from.latitude), dLng = radians(to.longitude - from.longitude);
    const a = Math.sin(dLat / 2) ** 2 + Math.cos(radians(from.latitude)) * Math.cos(radians(to.latitude)) * Math.sin(dLng / 2) ** 2;
    return 6371000 * 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
}

// Overnight lodging is not a visited stop, so it must not consume its place
// from the ranked pool. Activities elsewhere in the itinerary do consume it.
export function manualAutofillExcludeKeys(plan = {}) {
    return (plan.days || []).flatMap(day => day.items || [])
        .filter(item => !isAccommodationItem(item))
        .flatMap(item => {
            const location = item.location || item.manualLocation || {};
            return locationDuplicateKeys({
                ...location,
                id: item.locationId ?? location.id,
                externalId: item.externalId ?? location.externalId ?? location.external_id,
                name: item.locationName || item.displayName || item.customName || location.name,
                address: location.address ?? item.address,
                city: location.city ?? item.city,
                district: location.district ?? item.district,
                province: location.province ?? item.province,
                region: location.region ?? item.region,
                latitude: location.latitude ?? location.lat ?? item.latitude,
                longitude: location.longitude ?? location.lng ?? item.longitude
            });
        });
}

export async function scheduleManualDraft({ plan, dayNumber = null, optimize = false, preferences = [] }) {
    const { schedulePlan } = await import('./aiPlannerEngine.js');
    const planDays = plan.days;
    const firstItineraryPoint = planDays.flatMap(day => day.items || [])
        .map(item => item.location || item)
        .find(location => getManualPoint(location));
    const scheduleInput = {
        ...plan,
        days: planDays.map(day => ({ ...day, items: day.items.map(item => ({
            ...item,
            // Existing times represent user decisions. Scheduler windows pin them.
            ...(item.startTime ? { notBeforeTime: item.startTime.slice(11, 16) || item.startTime.slice(0, 5), latestStartTime: item.startTime.slice(11, 16) || item.startTime.slice(0, 5) } : {}),
            ...(item.endTime && item.startTime ? { durationMinutes: Math.max(15, (Date.parse(`2000-01-01T${item.endTime.slice(11, 16) || item.endTime.slice(0, 5)}:00Z`) - Date.parse(`2000-01-01T${item.startTime.slice(11, 16) || item.startTime.slice(0, 5)}:00Z`)) / 60000) } : {})
        })) }))
    };
    const options = {
        days: planDays.length,
        departureTime: plan.departureTime || '08:00',
        // When the user has not set a departure point, use the first saved
        // itinerary location as the route origin instead of leaving every leg unknown.
        startLocation: getManualPoint(plan.startLocationPoint) ? plan.startLocationPoint : firstItineraryPoint || null,
        maxStopsPerDay: Math.min(20, Number(plan.maxStopsPerDay) || 8),
        transportMode: plan.transportMode || 'other',
        budget: plan.budget ?? null,
        travelerCount: plan.travelerCount || 1,
        prioritizeRelevance: true,
        includeLateNightMeal: preferences.some(value => /khuya|late.?night|midnight|nightlife|về đêm/i.test(String(value))),
        selectedLocationOrder: optimize ? [] : undefined
    };
    // Optimize only requested day for autofill; retain all pre-existing items.
    const routeDraft = schedulePlan(scheduleInput, options);
    const routeEstimates = await buildRouteEstimates(routeDraft, { startLocation: options.startLocation, transportMode: options.transportMode });
    const scheduled = schedulePlan(scheduleInput, { ...options, routeEstimates });
    // Locked user times remain exact; expose any resulting overlap/closing issue.
    for (const day of scheduled.days) {
        const locked = (planDays.find(source => Number(source.dayNumber) === Number(day.dayNumber))?.items || []).filter(item => item.startTime);
        for (const item of day.items) {
            const original = locked.find(value => String(value.locationId || value.location?.id || '') === String(item.locationId || item.location?.id || ''));
            if (original) {
                item.startTime = original.startTime.slice(11, 16) || original.startTime.slice(0, 5);
                if (original.endTime) item.endTime = original.endTime.slice(11, 16) || original.endTime.slice(0, 5);
            }
        }
        for (let index = 1; index < day.items.length; index += 1) {
            const previous = day.items[index - 1], current = day.items[index];
            if (previous.endTime && current.startTime && previous.endTime > current.startTime) current.scheduleConflict = [current.scheduleConflict, 'Giờ người dùng đã khóa bị chồng lấn; hãy điều chỉnh thủ công.'].filter(Boolean).join(' · ');
        }
        day.items.sort((left, right) => {
            const startMinute = item => {
                const raw = String(item?.startTime || '');
                const clock = raw.length > 5 ? raw.slice(11, 16) : raw.slice(0, 5);
                return /^([01]\d|2[0-3]):[0-5]\d$/.test(clock)
                    ? Number(clock.slice(0, 2)) * 60 + Number(clock.slice(3, 5))
                    : Number.POSITIVE_INFINITY;
            };
            return startMinute(left) - startMinute(right);
        });
    }
    if (dayNumber) {
        const target = scheduled.days.find(day => Number(day.dayNumber) === Number(dayNumber));
        if (!target) throw { status: 400, message: 'Ngày cần xếp lịch không hợp lệ.' };
        return { ...scheduled, days: planDays.map(day => Number(day.dayNumber) === Number(dayNumber) ? target : day) };
    }
    return scheduled;
}

/**
 * AI tự động tạo lịch trình chi tiết theo ngày
 */
export async function generateAutoPlan({ region, days, budget, preferences, selectedLocationIds, focusLocationId, travelerCount = 1, startDate = null, endDate = null, transportMode = 'other', departureTime = '08:00', startLocation = null, maxStopsPerDay = 8 }) {
    console.log(`[AI] generateAutoPlan for region="${region}", days=${days}, selectedIds=${selectedLocationIds?.length || 0}, focusId=${focusLocationId}`);

    // 1. Lấy thông tin các địa điểm đã chọn
    const { schedulePlan } = await import('./aiPlannerEngine.js');
    let selectedLocations = [];
    const selectedLocationOrder = (Array.isArray(selectedLocationIds) ? selectedLocationIds : []).map(String);
    if (selectedLocationIds && selectedLocationIds.length > 0) {
        const rows = await prisma.locations.findMany({
            where: {
                id: { in: selectedLocationIds.map(id => BigInt(id)) }
            }
        });
        const orderIndex = new Map(selectedLocationOrder.map((id, index) => [id, index]));
        selectedLocations = rows.map(serializeLocation).sort((a, b) => {
            return (orderIndex.get(String(a.id)) ?? Number.MAX_SAFE_INTEGER)
                - (orderIndex.get(String(b.id)) ?? Number.MAX_SAFE_INTEGER);
        });
    }

    // 2. Nếu có địa điểm chính (focus), nhưng ít địa điểm khác -> Tự động tìm thêm địa điểm lân cận
    if (focusLocationId && selectedLocations.length < 10) {
        const focusLoc = selectedLocations.find(l => String(l.id) === String(focusLocationId));
        if (focusLoc) {
            console.log(`[AI] Focus location found: ${focusLoc.name}. Fetching nearby...`);
            // Tìm các địa điểm cùng Thành phố hoặc Tỉnh
            const searchArea = focusLoc.city || focusLoc.province || focusLoc.region || region;
            const nearby = await getLocationsFromDB(searchArea);
            
            // Hợp nhất và loại bỏ trùng
            const existingIds = new Set(selectedLocations.map(l => String(l.id)));
            for (const loc of nearby) {
                if (!existingIds.has(String(loc.id))) {
                    selectedLocations.push(loc);
                    existingIds.add(String(loc.id));
                }
            }
        }
    }

    // 3. Nếu vẫn chưa có đủ địa điểm hoặc trường hợp tạo mới hoàn toàn
    if (selectedLocations.length < 15) {
        const suggestions = await getSuggestions({ region, days, budget, preferences });
        // Hợp nhất
        const existingIds = new Set(selectedLocations.map(l => String(l.id)));
        for (const loc of suggestions) {
            if (!existingIds.has(String(loc.id))) {
                selectedLocations.push(loc);
                existingIds.add(String(loc.id));
            }
        }
    }

    // 4. Dùng Python AI để tổ chức lịch trình chi tiết (Gửi tối đa 30 địa điểm để AI có đủ lựa chọn ăn/ngủ/chơi)
    try {
        const payload = {
            travelerCount, startDate, endDate, transportMode, departureTime, startLocation, maxStopsPerDay,
            region,
            days: Number(days) || 3,
            budget: budget ?? null,
            preferences: Array.isArray(preferences) ? preferences : [],
            focusLocationId: focusLocationId ? String(focusLocationId) : null,
            locations: selectedLocations.slice(0, 30).map((l) => ({
                id: l?.id != null ? String(l.id) : null,
                name: l?.name || "Địa điểm chưa đặt tên",
                category: l?.category || "general",
                estimatedCost: l?.estimatedCost != null ? Number(l.estimatedCost) : null,
                latitude: l?.latitude != null ? Number(l.latitude) : null,
                longitude: l?.longitude != null ? Number(l.longitude) : null,
                suggestedDuration: l?.suggestedDuration || "1-2h",
                openingHours: l?.openingHours || null
            }))
        };

        const response = await axios.post(`${PYTHON_AI_URL}/ai/organize-plan`, payload, { timeout: 60000 });

        if (response.data) {
            const mapped = mapPlanToLocations(response.data, selectedLocations);
            mapped.focusLocationId = focusLocationId || null;
            const effectiveTransportMode = resolveTransportMode(transportMode, response.data.transport);
            const options = { days, travelerCount, departureTime, startLocation, maxStopsPerDay, transportMode: effectiveTransportMode, budget, focusLocationId, selectedLocationOrder };
            const routeDraft = schedulePlan(mapped, options);
            const routeEstimates = await buildRouteEstimates(routeDraft, { startLocation, transportMode: effectiveTransportMode });
            return { ...schedulePlan(mapped, { ...options, routeEstimates }), region, generationMethod: response.data.generationMethod || 'ai' };
        }
    } catch (err) {
        const status = err?.response?.status;
        const detail = err?.response?.data?.detail || err?.response?.data?.message || err?.response?.data;
        console.error("[AI] Python organize-plan error:", {
            url: `${PYTHON_AI_URL}/ai/organize-plan`,
            code: err?.code,
            message: err?.message || err?.cause?.message || 'Unknown request error',
            status,
            detail: detail || err?.cause?.code || null
        });
    }

    // Fallback
    console.log("[AI] Using rule-based plan as fallback");
    const fallbackPlan = generateRuleBasedPlan(selectedLocations, days || 3);
    fallbackPlan.transport = transportMode && transportMode !== 'auto'
        ? `Phương tiện theo lựa chọn của bạn: ${transportMode}. Thời gian chặng được ước tính từ vị trí địa lý; hãy xác nhận tuyến thực tế.`
        : 'Phương tiện đề xuất: taxi hoặc xe máy cho chặng nội thành; hãy xác nhận phương tiện phù hợp với từng chặng.';
    fallbackPlan.focusLocationId = focusLocationId || null;
    const effectiveTransportMode = resolveTransportMode(transportMode, fallbackPlan.transport);
    const options = { days, travelerCount, departureTime, startLocation, maxStopsPerDay, transportMode: effectiveTransportMode, budget, focusLocationId, selectedLocationOrder };
    const routeDraft = schedulePlan(fallbackPlan, options);
    const routeEstimates = await buildRouteEstimates(routeDraft, { startLocation, transportMode: effectiveTransportMode });
    return { ...schedulePlan(fallbackPlan, { ...options, routeEstimates }), region, generationMethod: 'rule-based' };
}

export async function recalculateGeneratedPlan({ plan, action, dayNumber, locationId, locationName, travelerCount = 1, departureTime = '08:00', startLocation = null, maxStopsPerDay = 8, transportMode = 'other', budget = null }) {
    if (!Array.isArray(plan?.days) || plan.days.length < 1 || plan.days.length > 30) {
        throw { status: 400, message: 'Lịch trình cần điều chỉnh không hợp lệ.' };
    }
    const { applyPlanAdjustment, schedulePlan } = await import('./aiPlannerEngine.js');
    let adjusted;
    try {
        adjusted = applyPlanAdjustment(plan, { action, dayNumber, locationId, locationName, maxStopsPerDay });
    } catch (error) {
        throw { status: 400, message: error.message };
    }
    const options = {
        days: adjusted.days.length,
        travelerCount,
        departureTime,
        startLocation,
        maxStopsPerDay,
        transportMode,
        budget,
        focusLocationId: plan.focusLocationId || null
    };
    const routeDraft = schedulePlan(adjusted, options);
    const routeEstimates = await buildRouteEstimates(routeDraft, { startLocation, transportMode });
    return {
        ...schedulePlan(adjusted, {
            ...options,
            routeEstimates
        }),
        generationMethod: plan.generationMethod || 'ai',
        adjustmentApplied: action
    };
}


// ===== INTERNAL HELPERS =====

async function getLocationsFromDB(region) {
    const searchPattern = `%${region || ''}%`;
    const rows = await prisma.$queryRawUnsafe(
        `SELECT * FROM locations 
         WHERE (country = 'Vietnam' OR country IS NULL) 
         AND (region LIKE ? OR city LIKE ? OR province LIKE ? OR name LIKE ? OR address LIKE ?)
         ORDER BY rating DESC, updated_at DESC 
         LIMIT 100`,
        searchPattern, searchPattern, searchPattern, searchPattern, searchPattern
    );

    return (rows || []).map(serializeLocation);
}

async function getMealLocationsFromDB(region) {
    const searchPattern = `%${region || ''}%`;
    const rows = await prisma.$queryRawUnsafe(
        `SELECT * FROM locations
         WHERE (country = 'Vietnam' OR country IS NULL)
         AND (region LIKE ? OR city LIKE ? OR province LIKE ? OR name LIKE ? OR address LIKE ?)
         AND (
           LOWER(COALESCE(category, '')) LIKE '%catering%'
           OR LOWER(COALESCE(category, '')) LIKE '%restaurant%'
           OR LOWER(COALESCE(subcategory, '')) LIKE '%restaurant%'
           OR LOWER(COALESCE(CAST(tags AS CHAR), '')) LIKE '%restaurant%'
           OR LOWER(COALESCE(CAST(tags AS CHAR), '')) LIKE '%quan-an%'
           OR LOWER(COALESCE(name, '')) REGEXP 'com|pho|bun|mien|hu tieu|banh canh|lau|hai san|restaurant|nha hang|quan an'
         )
         ORDER BY rating DESC, updated_at DESC
         LIMIT 100`,
        searchPattern, searchPattern, searchPattern, searchPattern, searchPattern
    );
    return (rows || []).map(serializeLocation).filter(location => isMainMealItem(location, location));
}

function resolveTransportMode(requestedMode, suggestion = '') {
    if (requestedMode && requestedMode !== 'auto') return requestedMode;
    const recommendation = String(suggestion || '').toLowerCase();
    if (/đi bộ|walking|walk/.test(recommendation)) return 'other';
    if (/xe máy|motorbike|scooter/.test(recommendation)) return 'motorbike';
    if (/xe khách|coach|bus/.test(recommendation)) return 'coach';
    if (/tàu hỏa|tàu hoả|đường sắt|train/.test(recommendation)) return 'train';
    if (/máy bay|flight|hàng không/.test(recommendation)) return 'flight';
    if (/taxi|ô tô|ô-tô|xe hơi|car/.test(recommendation)) return 'car';
    return 'auto';
}

export async function buildRouteEstimates(plan, { startLocation = null, transportMode = 'auto' } = {}) {
    if (!process.env.GEOAPIFY_API_KEY) return {};
    const pairs = [];
    const { isAccommodationItem } = await import('./aiPlannerEngine.js');
    for (const [dayIndex, day] of (plan?.days || []).entries()) {
        const previousDay = dayIndex > 0 ? plan.days[dayIndex - 1] : null;
        const previousStay = previousDay?.items?.slice().reverse().find(isAccommodationItem);
        const previousLocation = previousStay ? (previousStay.location || previousStay) : previousDay?.items?.at(-1)?.location || null;
        let previous = dayIndex === 0 ? startLocation : previousLocation;
        for (const item of day.items || []) {
            if (item.scheduleConflict) continue;
            const location = item.location || item;
            if (previous && location) pairs.push([previous, location]);
            previous = location;
        }
    }
    const uniquePairs = [...new Map(pairs
        .filter(([from, to]) => routeEstimateKey(from, to))
        .map(([from, to]) => [routeEstimateKey(from, to), [from, to]])).values()].slice(0, 80);
    const resolved = await Promise.all(uniquePairs.map(async ([from, to]) => {
        try {
            const { fetchRouteEstimate } = await import('./geoapify.js');
            const estimate = await fetchRouteEstimate(from, to, transportMode);
            return estimate ? [routeEstimateKey(from, to), estimate] : null;
        } catch (error) {
            console.warn('[AI] Routing API unavailable; using Haversine fallback:', error?.message || error);
            return null;
        }
    }));
    return Object.fromEntries(resolved.filter(Boolean));
}

function routeEstimateKey(from, to) {
    const point = (value) => {
        const rawLatitude = value?.latitude ?? value?.lat;
        const rawLongitude = value?.longitude ?? value?.lng;
        if (rawLatitude == null || rawLatitude === '' || rawLongitude == null || rawLongitude === '') return null;
        const latitude = Number(rawLatitude);
        const longitude = Number(rawLongitude);
        return Number.isFinite(latitude) && latitude >= -90 && latitude <= 90
            && Number.isFinite(longitude) && longitude >= -180 && longitude <= 180
            ? `${latitude.toFixed(6)},${longitude.toFixed(6)}`
            : null;
    };
    const fromKey = point(from);
    const toKey = point(to);
    return fromKey && toKey ? `${fromKey}>${toKey}` : null;
}

async function fetchAndCacheFromGeoapify(region) {
    const geocoded = await geocodeRegionInVietnam(region);

    const features = await fetchPlacesByBbox({
        bbox: geocoded.bbox,
        center: geocoded.center,
        categories: SUGGESTION_CATEGORIES,
        limit: 40,
        offset: 0
    });

    for (const feature of features) {
        const mapped = mapGeoapifyFeatureToLocation(feature, region);
        if (!isVietnamLocation(mapped)) continue;
        if (!mapped.external_id || !mapped.latitude || !mapped.longitude) continue;

        // Upsert into DB
        try {
            await prisma.$executeRaw`
                INSERT INTO locations (
                    external_id, source, name, address, country, province, city, district, region,
                    category, subcategory, description, latitude, longitude, geo_point,
                    estimated_cost, suggested_duration, image_url, rating, tags, raw_json
                )
                VALUES (
                    ${mapped.external_id}, ${mapped.source}, ${mapped.name}, ${mapped.address},
                    ${mapped.country}, ${mapped.province}, ${mapped.city}, ${mapped.district}, ${mapped.region},
                    ${mapped.category}, ${mapped.subcategory}, ${mapped.description},
                    ${mapped.latitude}, ${mapped.longitude}, ST_SRID(POINT(${mapped.longitude}, ${mapped.latitude}), 4326),
                    ${mapped.estimated_cost}, ${mapped.suggested_duration}, ${mapped.image_url}, ${mapped.rating},
                    CAST(${JSON.stringify(mapped.tags || [])} AS JSON),
                    CAST(${JSON.stringify(mapped.raw_json || {})} AS JSON)
                )
                ON DUPLICATE KEY UPDATE
                    name = VALUES(name),
                    updated_at = CURRENT_TIMESTAMP
            `;
        } catch (e) {
            // Skip duplicates
        }

    }

    return getLocationsFromDB(region);
}

async function getGeminiSuggestions(region, days, budget, preferences, locations) {
    try {
        const response = await axios.post(`${PYTHON_AI_URL}/ai/rank-locations`, {
            region,
            days: days || 3,
            budget: budget ?? 5000000,
            preferences: preferences || [],
            locations: locations.slice(0, 30).map(l => ({
                id: l.id != null ? String(l.id) : null,
                name: l.name,
                category: l.category,
                estimatedCost: l.estimatedCost ?? null
            }))
        }, { timeout: 15000 });
        
        return response.data.rankings;
    } catch (error) {
        console.error("[AI] Error calling Python rank-locations:", {
            url: `${PYTHON_AI_URL}/ai/rank-locations`,
            code: error?.code,
            message: error?.message || error?.cause?.message || 'Unknown request error',
            status: error?.response?.status,
            detail: error?.response?.data?.detail || error?.response?.data || error?.cause?.code || null
        });
        return null;
    }
}


function mergeAISuggestions(locations, aiSuggestions, preferences) {
    if (!aiSuggestions) {
        // Fallback: score by category match
        return locations.map(loc => ({
            ...loc,
            aiScore: calculateBasicScore(loc, preferences),
            aiReason: null
        })).sort((a, b) => b.aiScore - a.aiScore);
    }

    // Map AI scores to locations
    return locations.map(loc => {
        const aiMatch = aiSuggestions.find(ai => 
            (ai.id && String(ai.id) === String(loc.id)) || 
            (ai.name && loc.name && (
                loc.name.toLowerCase().includes(ai.name.toLowerCase()) ||
                ai.name.toLowerCase().includes(loc.name.toLowerCase())
            ))
        );
        return {
            ...loc,
            aiScore: aiMatch?.score || calculateBasicScore(loc, preferences),
            aiReason: aiMatch?.reason || null
        };
    }).sort((a, b) => b.aiScore - a.aiScore);
}

function calculateBasicScore(location, preferences) {
    let score = 5; // Base

    if (location.rating) score += Number(location.rating) * 1.5;

    if (preferences?.length && location.tags) {
        const tags = Array.isArray(location.tags) ? location.tags : [];
        const category = location.category || "";
        const matchCount = preferences.filter(p =>
            tags.some(t => t.includes(p) || p.includes(t)) ||
            category.includes(p)
        ).length;
        score += matchCount * 2;
    }

    return Math.min(score, 10);
}

function generateRuleBasedPlan(locations, totalDays) {
    const itemsPerDay = Math.max(1, Math.ceil(locations.length / (totalDays || 1)));
    const days = [];

    for (let d = 0; d < totalDays; d++) {
        const dayLocations = locations.slice(d * itemsPerDay, (d + 1) * itemsPerDay);
        const items = dayLocations.map((loc, idx) => {
            const slotMinutes = Math.min(150, Math.floor(14 * 60 / Math.max(1, dayLocations.length)));
            const startMinutes = 8 * 60 + idx * slotMinutes;
            const durationMinutes = Math.max(1, slotMinutes - 15);
            const endMinutes = startMinutes + durationMinutes;
            const clock = minutes => `${String(Math.floor(minutes / 60)).padStart(2, '0')}:${String(minutes % 60).padStart(2, '0')}`;
            return {
                locationName: loc.name,
                locationId: loc.id,
                location: loc,
                startTime: clock(startMinutes),
                endTime: clock(endMinutes),
                durationMinutes,
                note: loc.description || "",
                travelMinutesToNext: 15
            };
        });

        days.push({
            dayNumber: d + 1,
            title: `Ngày ${d + 1}`,
            items
        });
    }

    return {
        planName: `Kế hoạch ${totalDays} ngày`,
        description: "Lịch trình được tạo tự động",
        days
    };
}

function mapPlanToLocations(plan, locations) {
    plan.days = plan.days.map(day => ({
        ...day,
        items: day.items.map(item => {
            const matched = locations.find(l =>
                (item.locationId && String(l.id) === String(item.locationId)) ||
                (l.name && item.locationName && (
                    l.name.toLowerCase().includes(item.locationName.toLowerCase()) ||
                    item.locationName.toLowerCase().includes(l.name.toLowerCase())
                ))
            );
            return {
                ...item,
                locationId: matched?.id || null,
                location: matched || null
            };
        })
    }));
    return plan;
}

function serializeLocation(row) {
    return {
        id: row.id?.toString(),
        externalId: row.external_id,
        name: row.name,
        address: row.address,
        country: row.country,
        province: row.province,
        city: row.city,
        district: row.district,
        region: row.region,
        category: row.category,
        subcategory: row.subcategory,
        description: row.description,
        latitude: row.latitude == null || row.latitude === '' ? null : Number(row.latitude),
        longitude: row.longitude == null || row.longitude === '' ? null : Number(row.longitude),
        estimatedCost: row.estimated_cost != null && Number(row.estimated_cost) > 0 ? Number(row.estimated_cost) : null,
        suggestedDuration: row.suggested_duration,
        imageUrl: row.image_url,
        rating: row.rating ? Number(row.rating) : null,
        tags: row.tags || [],
        openingHours: serializeOpeningHours(row.raw_json)
    };
}

function serializeOpeningHours(rawJson) {
    const value = rawJson?.properties?.opening_hours || rawJson?.properties?.openingHours || rawJson?.opening_hours || rawJson?.openingHours;
    if (!value) return null;
    if (typeof value === 'string') return value;
    try { return JSON.stringify(value); } catch { return null; }
}
