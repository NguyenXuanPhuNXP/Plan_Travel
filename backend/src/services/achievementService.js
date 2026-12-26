import prisma from '../config/db.js';
import { getActivityXp, rankForXp, rankLevels, xpRules } from './profileXpService.js';

const catalog = [
    ['first-plan', 1, 20], ['manual-plan', 3, 30], ['ai-plan', 1, 30],
    ['three-day-plan', 3, 50], ['ten-plans', 10, 150],
    ['first-save', 1, 10], ['place-collection', 15, 30], ['five-provinces', 5, 50],
    ['heritage', 3, 50], ['coast', 3, 50],
    ['first-trip', 1, 50], ['ten-visits', 10, 100], ['summit', 1, 100],
    ['two-countries', 2, 200], ['ten-trips', 10, 300],
    ['first-post', 1, 20], ['five-topics', 5, 30], ['trip-journal', 3, 100],
    ['comment-likes', 10, 100], ['post-likes', 25, 150],
];

const placeFields = { id: true, name: true, country: true, country_code: true, category: true, subcategory: true, tags: true };
const stopFields = {
    location_id: true, business_id: true, custom_name: true,
    locations: { select: placeFields },
    businesses: { select: { name: true, location: { select: placeFields } } },
};
const normalize = value => String(value ?? '').normalize('NFD').replace(/\p{M}/gu, '')
    .toLowerCase().replace(/đ/g, 'd').replace(/[^a-z0-9]+/g, ' ').trim();
const unique = values => new Set(values.filter(Boolean)).size;
const largest = values => values.reduce((max, value) => Math.max(max, value), 0);
const provinceKey = province => normalize(province).replace(/^(tinh|thanh pho|tp|province|city of) /, '');
const countryName = name => normalize(name).replace(/^viet nam$/, 'vietnam');
const placeOf = stop => stop.locations || stop.businesses?.location;
const stopKey = stop => {
    const place = placeOf(stop);
    if (place) return `place:${place.id}`;
    if (stop.business_id) return `business:${stop.business_id}`;
    const name = normalize(stop.custom_name);
    return name ? `custom:${name}` : null;
};

const categoryText = place => normalize([place.category, place.subcategory, place.tags].flat().join(' '));
const heritage = place => /\b(heritage|historic|historical|history|culture|cultural|museum|di tich|lich su|van hoa|bao tang)\b/.test(categoryText(place));
const coast = place => /\b(beach|island|bai bien|dao|bien)\b/.test(categoryText(place)) ||
    /^(bai bien|dao|hon dao)\b/.test(normalize(place.name));
const summit = place => /\b(peak|summit|hiking|trekking|leo nui|dinh nui)\b/.test(categoryText(place)) ||
    (/\b(mountain|nui)\b/.test(categoryText(place)) && /^(nui|dinh)\b/.test(normalize(place.name)));

function countryCount(places) {
    const aliases = new Map([['vietnam', 'vn']]);
    for (const place of places) {
        if (place.country_code && place.country) aliases.set(countryName(place.country), normalize(place.country_code));
    }
    return unique(places.map(place => normalize(place.country_code) ||
        aliases.get(countryName(place.country)) || countryName(place.country)));
}

export function evaluateAchievementProgress({ plans, saves, executions, visits, posts, topics, commentLikes }) {
    const validPlans = plans.filter(plan => plan.name?.trim() && plan.itinerary_items.some(stopKey));
    const currentPlans = validPlans.filter(plan => plan.status !== 'cancelled');
    const finalized = currentPlans.filter(plan => ['generated', 'completed'].includes(plan.status));
    const manual = currentPlans.filter(plan => plan.planning_source === 'manual' ||
        (plan.planning_source == null && plan.profile_visibility != null));
    const plannedPlaces = currentPlans.flatMap(plan => plan.itinerary_items.map(placeOf)).filter(Boolean);
    const finishedTrips = unique([
        ...finalized.filter(plan => plan.status === 'completed').map(plan => String(plan.id)),
        ...executions.filter(execution => execution.status === 'finished' && execution.stops.length).map(execution => String(execution.itinerary_id)),
    ]);
    const visitedPlaces = visits.map(placeOf).filter(Boolean);
    const visitedKeys = visits.map(stopKey);
    for (const execution of executions) {
        for (const { snapshot, previousItem, location } of execution.stops) {
            const place = location || placeOf(previousItem || {});
            if (place) visitedPlaces.push(place);
            const placeId = place?.id ?? snapshot?.locationId;
            const businessId = snapshot?.businessId ?? previousItem?.business_id;
            const name = normalize(snapshot?.name);
            const coords = snapshot?.latitude != null && snapshot?.longitude != null
                ? `:${Number(snapshot.latitude).toFixed(4)},${Number(snapshot.longitude).toFixed(4)}` : '';
            visitedKeys.push(placeId ? `place:${placeId}` : businessId ? `business:${businessId}` : name ? `custom:${name}${coords}` : null);
        }
    }

    return {
        'first-plan': validPlans.length,
        'manual-plan': largest(manual.map(plan => unique(plan.itinerary_items.map(stopKey)))),
        'ai-plan': validPlans.filter(plan => plan.planning_source === 'ai_revised').length,
        'three-day-plan': largest(finalized.map(plan => plan.total_days || 0)),
        'ten-plans': finalized.length,
        'first-save': saves.length,
        'place-collection': saves.length,
        'five-provinces': unique(saves.map(place => provinceKey(place.province || place.city))),
        heritage: unique(plannedPlaces.filter(heritage).map(place => place.id)),
        coast: unique(plannedPlaces.filter(coast).map(place => place.id)),
        'first-trip': finishedTrips,
        'ten-visits': unique(visitedKeys),
        summit: visitedPlaces.some(summit) ? 1 : 0,
        'two-countries': countryCount(visitedPlaces),
        'ten-trips': finishedTrips,
        'first-post': posts.length,
        'five-topics': topics.length,
        'trip-journal': unique(posts.filter(post => post.kind === 'trip').map(post => post.itinerary_id)),
        'comment-likes': commentLikes.length,
        'post-likes': largest(posts.map(post => post._count.likes)),
    };
}

function achievementsView(earned, activityXp, progress = {}) {
    const byCode = new Map(earned.map(award => [award.code, award]));
    const achievementXp = earned.reduce((total, award) => total + award.xp, 0);
    const totalXp = achievementXp + activityXp;
    return {
        totalXp, achievementXp, activityXp,
        rank: rankForXp(totalXp),
        rankLevels, xpRules,
        badges: catalog.map(([code, target, xp]) => ({
            code, target, xp: byCode.get(code)?.xp ?? xp,
            progress: byCode.has(code) ? target : Math.min(target, progress[code] ?? 0),
            unlockedAt: byCode.get(code)?.unlocked_at ?? null,
        })),
    };
}

export function createAchievementService(db = prisma) {
    return async function syncAchievements(userId) {
        const id = BigInt(userId);
        const awardQuery = { where: { user_id: id }, select: { code: true, xp: true, unlocked_at: true } };
        const [earned, activityXp] = await Promise.all([
            db.user_achievements.findMany(awardQuery),
            getActivityXp(db, id),
        ]);
        if (catalog.every(([code]) => earned.some(award => award.code === code))) return achievementsView(earned, activityXp);

        const [plans, saves, executions, visits, posts, topics, commentLikes] = await Promise.all([
            db.itineraries.findMany({
                where: { user_id: id },
                select: { id: true, name: true, status: true, total_days: true, planning_source: true,
                    profile_visibility: true, itinerary_items: { select: stopFields } },
            }),
            db.$queryRaw`
                SELECT DISTINCT l.id, l.province, l.city FROM locations l
                JOIN location_rank_signals s ON s.location_id = l.id
                WHERE s.signal_type = 'saves' AND s.subject_key = ${String(id)}
            `,
            db.trip_executions.findMany({
                where: { user_id: id, status: { in: ['active', 'finished'] }, stops: { some: { status: 'completed' } } },
                select: { status: true, itinerary_id: true,
                    stops: { where: { status: 'completed' }, select: { snapshot: true } } },
            }),
            db.visit_history.findMany({
                where: { user_id: id },
                select: { location_id: true, business_id: true,
                    locations: { select: placeFields }, businesses: { select: { location: { select: placeFields } } } },
            }),
            db.trip_posts.findMany({
                where: { user_id: id },
                select: { kind: true, itinerary_id: true, _count: { select: { likes: { where: { user_id: { not: id } } } } } },
            }),
            db.trip_post_comments.groupBy({
                by: ['post_id'], where: { user_id: id, deleted_at: null, post: { user_id: { not: id } } },
            }),
            db.trip_comment_likes.groupBy({
                by: ['user_id'], where: { user_id: { not: id }, comment: { user_id: id, deleted_at: null } },
            }),
        ]);

        const stops = executions.flatMap(execution => execution.stops);
        const recordedLocationIds = [...new Set(stops.map(stop => stop.snapshot?.locationId).filter(value => /^\d{1,20}$/.test(value ?? '')))].map(BigInt);
        // Older execution snapshots only recorded the source stop ID.
        const legacyItemIds = [...new Set(stops.filter(stop => !Object.hasOwn(stop.snapshot || {}, 'locationId'))
            .map(stop => stop.snapshot?.sourceItemId).filter(value => /^\d{1,20}$/.test(value ?? '')))].map(BigInt);
        const [locations, legacyItems] = await Promise.all([
            recordedLocationIds.length ? db.locations.findMany({ where: { id: { in: recordedLocationIds } }, select: placeFields }) : [],
            legacyItemIds.length ? db.itinerary_items.findMany({ where: { id: { in: legacyItemIds } }, select: { id: true, ...stopFields } }) : [],
        ]);
        const locationsById = new Map(locations.map(place => [String(place.id), place]));
        const itemsById = new Map(legacyItems.map(item => [String(item.id), item]));
        for (const stop of stops) {
            stop.location = locationsById.get(stop.snapshot?.locationId);
            stop.previousItem = itemsById.get(stop.snapshot?.sourceItemId);
        }

        const progress = evaluateAchievementProgress({ plans, saves, executions, visits, posts, topics, commentLikes });
        const awards = catalog.filter(([code, target]) => progress[code] >= target && !earned.some(award => award.code === code))
            .map(([code, , xp]) => ({ user_id: id, code, xp }));
        if (awards.length) await db.user_achievements.createMany({ data: awards, skipDuplicates: true });
        // The composite key prevents duplicate credit when two sessions sync together.
        return achievementsView(awards.length ? await db.user_achievements.findMany(awardQuery) : earned, activityXp, progress);
    };
}

export const syncAchievements = createAchievementService();
