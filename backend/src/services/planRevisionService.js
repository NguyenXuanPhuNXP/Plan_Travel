import prisma from '../config/db.js';
import { schedulePlan } from './aiPlannerEngine.js';

const normalize = value => String(value || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().trim();
const categoryWords = {
    museum: ['bảo tàng', 'museum'],
    beach: ['bãi biển', 'biển', 'beach'],
    restaurant: ['nhà hàng', 'ăn uống', 'restaurant', 'cafe', 'quán'],
    nature: ['thiên nhiên', 'nature', 'công viên', 'park'],
    accommodation: ['khách sạn', 'lưu trú', 'hotel', 'resort', 'homestay']
};

export const visitKey = (item, dayNumber) => {
    const locationId = item?.locationId || item?.location?.id;
    if (locationId != null && /^\d+$/.test(String(locationId))) return `location:${String(locationId)}`;
    return `custom:${normalize(item?.customName || item?.locationName || item?.location?.name)}:${Number(dayNumber) || 1}`;
};

function itemLocation(item) {
    return item?.location || (item?.locationName ? { id: item.locationId, name: item.locationName, category: item.category } : item);
}
function locationCategory(location) { return normalize(location?.category || location?.subcategory); }
function itemName(item) { return item?.locationName || item?.location?.name || item?.customName || ''; }
function parseInstructions(description, items) {
    const text = normalize(description);
    const explicitRemove = new Set();
    for (const item of items) {
        const name = normalize(itemName(item));
        if (name && new RegExp(`(?:bo|loai|khong).*${name.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}|${name.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}.*(?:bo|loai)`).test(text)) explicitRemove.add(visitKey(item, item.dayNumber));
    }
    const blockedGroups = Object.entries(categoryWords).filter(([, words]) => words.some(word => text.includes(normalize(word))) && /(?:khong|bo|loai|tranh)/.test(text)).map(([group]) => group);
    const requestedDate = description?.match(/\b(20\d{2}-\d{2}-\d{2})\b/)?.[1] || null;
    return { explicitRemove, blockedGroups, requestedDate };
}

function validateRequestedDate(value) {
    if (!value) return null;
    const date = new Date(`${value}T00:00:00`);
    if (!Number.isFinite(date.getTime()) || date.toISOString().slice(0, 10) !== value) {
        throw { status: 400, code: 'INVALID_REVISION_DATE', message: 'Ngày mới trong mô tả không hợp lệ.' };
    }
    return value;
}
function groupMatches(location, group) {
    const haystack = normalize(`${location?.category || ''} ${location?.subcategory || ''} ${(Array.isArray(location?.tags) ? location.tags.join(' ') : location?.tags || '')}`);
    return (categoryWords[group] || []).some(word => haystack.includes(normalize(word)));
}
function serializeLocation(row) {
    return { id: row.id?.toString(), name: row.name, address: row.address, category: row.category, subcategory: row.subcategory, tags: row.tags || [], latitude: Number(row.latitude), longitude: Number(row.longitude), rating: row.rating == null ? null : Number(row.rating), estimatedCost: row.estimated_cost == null ? null : Number(row.estimated_cost), suggestedDuration: row.suggested_duration, imageUrl: row.image_url };
}
function scoreCandidate(location, preferredCategories, description) {
    const text = normalize(description);
    const category = locationCategory(location);
    const tagText = normalize(Array.isArray(location.tags) ? location.tags.join(' ') : location.tags);
    let score = Number(location.rating || 0);
    for (const preferred of preferredCategories) if (category.includes(preferred) || tagText.includes(preferred)) score += 4;
    if (text && `${normalize(location.name)} ${category} ${tagText}`.includes(text)) score += 2;
    return score;
}

export async function createRevisionDraft({ body, userId }) {
    const plan = body?.plan;
    if (!plan || !Array.isArray(plan.days) || plan.days.length < 1 || plan.days.length > 30) throw { status: 400, code: 'INVALID_REVISION_PLAN', message: 'Lịch trình cần lập lại không hợp lệ.' };
    const description = typeof body.description === 'string' ? body.description.trim().slice(0, 2000) : '';
    const states = body.states && typeof body.states === 'object' && !Array.isArray(body.states) ? body.states : {};
    const currentItems = plan.days.flatMap(day => (day.items || []).map(item => ({ ...item, dayNumber: Number(day.dayNumber) || 1 })));
    const instructions = parseInstructions(description, currentItems);
    const requestedDate = validateRequestedDate(instructions.requestedDate);
    const kept = [];
    const preferredCategories = [];
    for (const item of currentItems) {
        const key = visitKey(item, item.dayNumber);
        const state = states[key] || 'normal';
        const location = itemLocation(item);
        const explicitlyRemoved = instructions.explicitRemove.has(key);
        const blocked = instructions.blockedGroups.some(group => groupMatches(location, group));
        if (explicitlyRemoved || (state === 'drop') || (blocked && !['keep', 'similar'].includes(state))) continue;
        if (state === 'similar') preferredCategories.push(locationCategory(location));
        kept.push({ ...item, _state: state, _key: key });
    }
    const region = String(body.region || '').trim();
    // A destination change is a new planning context: retaining stops from the
    // previous destination would produce a misleading hybrid itinerary.
    const destinationChanged = Boolean(normalize(plan.region) && normalize(region) && normalize(plan.region) !== normalize(region));
    const effectiveKept = destinationChanged ? [] : kept;
    const addedLocationIds = [...new Set((Array.isArray(body.addedLocationIds) ? body.addedLocationIds : [])
        .map(value => String(value).trim()).filter(value => /^\d+$/.test(value)))];
    const addedRows = addedLocationIds.length ? await prisma.locations.findMany({
        where: { id: { in: addedLocationIds.map(value => BigInt(value)) }, OR: [{ country: 'Vietnam' }, { country: null }] },
        select: { id: true, name: true, address: true, category: true, subcategory: true, tags: true, latitude: true, longitude: true, rating: true, estimated_cost: true, suggested_duration: true, image_url: true }
    }) : [];
    const pattern = `%${region}%`;
    const candidates = region ? await prisma.$queryRaw`
        SELECT id, name, address, category, subcategory, tags, latitude, longitude, rating, estimated_cost, suggested_duration, image_url
        FROM locations WHERE (country = 'Vietnam' OR country IS NULL)
        AND (region LIKE ${pattern} OR city LIKE ${pattern} OR province LIKE ${pattern})
        ORDER BY updated_at DESC, id DESC LIMIT 300
    ` : [];
    const previousPlanIds = currentItems.map(item => String(item.locationId || item.location?.id || '')).filter(Boolean);
    const existingIds = new Set((destinationChanged ? previousPlanIds : effectiveKept.map(item => String(item.locationId || item.location?.id || ''))).filter(Boolean));
    const blockedGroups = new Set(instructions.blockedGroups);
    const requestedAdditions = addedRows.map(serializeLocation);
    const additions = [...requestedAdditions, ...candidates.map(serializeLocation)]
        .filter((location, index, list) => list.findIndex(candidate => String(candidate.id) === String(location.id)) === index)
        .filter(location => !existingIds.has(String(location.id)) && ![...blockedGroups].some(group => groupMatches(location, group)))
        .sort((a, b) => scoreCandidate(b, preferredCategories, description) - scoreCandidate(a, preferredCategories, description) || String(a.id).localeCompare(String(b.id)))
        .slice(0, Math.max(0, Math.min(6, Number(plan.days.length) * 2 - effectiveKept.length)));
    const nextItems = [...effectiveKept.filter(item => !item._state || item._state !== 'drop').map(item => { const { _state, _key, ...clean } = item; return clean; }), ...additions.map((location, index) => ({ locationId: location.id, location, locationName: location.name, startTime: null, endTime: null, durationMinutes: null, travelMinutesToNext: null, note: '', dayNumber: (index % plan.days.length) + 1 }))];
    if (!nextItems.length) throw { status: 422, code: 'REVISION_UNSCHEDULABLE', message: 'Không còn điểm dừng phù hợp với các ràng buộc. Hãy giữ hoặc đổi lựa chọn.' };
    const revisedDates = requestedDate ? (() => {
        const start = new Date(`${requestedDate}T00:00:00`);
        const end = new Date(start);
        end.setDate(end.getDate() + plan.days.length - 1);
        return { startDate: requestedDate, endDate: end.toISOString().slice(0, 10) };
    })() : {};
    const newPlan = schedulePlan({ ...plan, ...revisedDates, days: plan.days.map(day => ({ ...day, items: nextItems.filter(item => Number(item.dayNumber || 1) === Number(day.dayNumber)) })) }, { days: plan.days.length, travelerCount: body.travelerCount || 1, departureTime: body.departureTime || '08:00', startLocation: body.startLocation || null, maxStopsPerDay: body.maxStopsPerDay || 8, transportMode: body.transportMode || 'auto', budget: body.budget ?? null });
    const oldKeys = new Set(currentItems.map(item => visitKey(item, item.dayNumber)));
    const newKeys = new Set(newPlan.days.flatMap(day => (day.items || []).map(item => visitKey(item, day.dayNumber))));
    const diff = { kept: [...newKeys].filter(key => oldKeys.has(key)), added: [...newKeys].filter(key => !oldKeys.has(key)), removed: [...oldKeys].filter(key => !newKeys.has(key)), requestedDate };
    const nextRegion = region || plan.region || null;
    const nextPlan = {
        ...newPlan,
        region: nextRegion,
        planName: nextRegion ? `Kế hoạch ${nextRegion} ${plan.days.length} ngày` : newPlan.planName,
        description: description || newPlan.description || plan.description || '',
        generationMethod: 'rule-based',
        revision: { description, diff, expectedUpdatedAt: body.expectedUpdatedAt || null, generatedFor: String(userId), destinationChanged }
    };
    return { oldPlan: plan, newPlan: nextPlan, diff, expectedUpdatedAt: body.expectedUpdatedAt || null };
}
