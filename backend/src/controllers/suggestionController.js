import { generateAutoPlan, getSuggestions, recalculateGeneratedPlan } from "../services/aiSuggestionService.js";
import { parseAiPlannerInput } from '../services/aiPlannerInput.js';
import { createRevisionDraft } from '../services/planRevisionService.js';
import { rankPlaceCandidates } from '../services/placeSuggestionService.js';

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

function distanceKm(a, b) {
    if (!a || !b) return Number.POSITIVE_INFINITY;
    const lat1 = Number(a.latitude ?? a.lat), lon1 = Number(a.longitude ?? a.lng);
    const lat2 = Number(b.latitude ?? b.lat), lon2 = Number(b.longitude ?? b.lng);
    if (![lat1, lon1, lat2, lon2].every(Number.isFinite)) return Number.POSITIVE_INFINITY;
    const rad = Math.PI / 180;
    const x = (lon2 - lon1) * rad * Math.cos((lat1 + lat2) * rad / 2);
    const y = (lat2 - lat1) * rad;
    return Math.sqrt(x * x + y * y) * 6371;
}

export async function getManualPlaceSuggestions(req, res) {
    const body = req.body || {};
    const query = String(body.query || '').trim();
    if (query.length > 200) throw { status: 400, message: 'Yêu cầu gợi ý quá dài.' };
    const dayItems = Array.isArray(body.dayItems) ? body.dayItems : [];
    const previousDayItems = Array.isArray(body.previousDayItems) ? body.previousDayItems : [];
    const pickPoint = items => [...items].reverse().find(item => Number.isFinite(Number(item?.latitude ?? item?.location?.latitude)) && Number.isFinite(Number(item?.longitude ?? item?.location?.longitude)));
    const suppliedAnchor = pickPoint([body.anchor].filter(Boolean));
    const anchor = pickPoint(dayItems) || pickPoint(previousDayItems) || suppliedAnchor || null;
    const region = String(body.destination || '').trim();
    const pattern = `%${region || ''}%`;
    const rows = await import('../config/db.js').then(({ default: prisma }) => prisma.$queryRaw`
        SELECT l.id, l.name, l.address, l.region, l.city, l.province, l.category, l.subcategory, l.latitude, l.longitude, l.rating, l.tags, l.image_url, l.suggested_duration, COALESCE(lr.rank_position, 999999) AS rank_position
        FROM locations l LEFT JOIN location_ranks lr ON lr.location_id = l.id
        WHERE (l.country = 'Vietnam' OR l.country IS NULL)
          AND (${region} = '' OR l.region LIKE ${pattern} OR l.city LIKE ${pattern} OR l.province LIKE ${pattern})
        ORDER BY l.updated_at DESC, l.id DESC LIMIT 300
    `);
    const existingIds = new Set(dayItems.map(item => String(item?.locationId || item?.id || item?.location?.id)).filter(Boolean));
    const mapped = rows
        .map(row => ({
            id: row.id?.toString(), name: row.name, address: row.address, region: row.region, city: row.city, province: row.province,
            category: row.category, subcategory: row.subcategory, latitude: Number(row.latitude), longitude: Number(row.longitude),
            rating: row.rating == null ? null : Number(row.rating), tags: row.tags || [], imageUrl: row.image_url, suggestedDuration: row.suggested_duration, rank: Number(row.rank_position) < 999999 ? Number(row.rank_position) : null,
            distanceKm: distanceKm(anchor, row)
        }))
        .filter(item => !existingIds.has(item.id));
    // Relevance is evaluated before distance/rank/rating. Missing rank/rating remain valid candidates.
    const suggestions = rankPlaceCandidates(mapped, query)
        .slice(0, 20);
    res.json({ anchor: anchor ? { latitude: Number(anchor.latitude ?? anchor.lat), longitude: Number(anchor.longitude ?? anchor.lng) } : null, suggestions });
}

export async function reviseTrip(req, res) {
    res.json(await createRevisionDraft({ body: req.body, userId: req.user.id }));
}
