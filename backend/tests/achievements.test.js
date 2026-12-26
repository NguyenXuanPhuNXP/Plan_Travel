import test from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import prisma from '../src/config/db.js';
import { createAchievementService, evaluateAchievementProgress } from '../src/services/achievementService.js';
import { hasPlannerLineage, markPlannerDraft, readPlannerProof } from '../src/services/plannerProof.js';
import { awardActivityXp, getActivityXp, rankForXp } from '../src/services/profileXpService.js';

const empty = { plans: [], saves: [], executions: [], visits: [], posts: [], topics: [], commentLikes: [] };
const list = (size, build) => Array.from({ length: size }, (_, index) => build(index + 1));
const place = (id, category = 'nature', country_code = 'VN') => ({ id: BigInt(id), category, country_code });
const stop = location => ({ location_id: location.id, locations: location });

test('rank thresholds include the first and last XP of each rank', () => {
    assert.deepEqual([0, 299, 300, 999, 1000, 2499, 2500, 5000].map(rankForXp),
        ['bronze', 'bronze', 'silver', 'silver', 'gold', 'gold', 'diamond', 'diamond']);
});

test('MySQL XP caps concurrent events and resets at midnight in Vietnam', async () => {
    const user = await prisma.users.create({ data: { email: `xp-${randomUUID()}@example.test`, full_name: 'XP fixture' } });
    try {
        const award = (activity, key, timestamp) => prisma.$transaction(tx =>
            awardActivityXp(tx, user.id, activity, key, new Date(timestamp)));
        const before = '2026-12-24T16:59:59Z';
        const after = '2026-12-24T17:00:00Z';
        await Promise.all(['1', '2', '3', '4', '1'].map(key => award('manual_plan', key, before)));
        assert.equal(await getActivityXp(prisma, user.id), 30);
        await award('manual_plan', '1', after);
        await award('manual_plan', '5', after);
        await award('ai_plan', '1', before);
        await Promise.all([award('visit', 'place:1', before), award('visit', 'place:1', after)]);
        assert.equal(await getActivityXp(prisma, user.id), 70);
    } finally {
        await prisma.users.delete({ where: { id: user.id } });
    }
});

test('all 20 achievements derive progress from distinct, qualifying records', () => {
    const stops = [
        ...list(3, id => stop(place(id, 'heritage.historic'))),
        ...list(3, id => stop(place(id + 3, 'beach'))),
        ...list(4, id => stop(place(id + 6, id === 1 ? 'natural.peak' : 'nature', 'TH'))),
    ];
    const plans = list(10, id => ({
        id: BigInt(id), name: `Trip ${id}`, status: 'completed',
        planning_source: id === 1 ? 'ai_revised' : 'manual', total_days: id === 1 ? 3 : 1,
        itinerary_items: id === 1 ? stops : stops.slice(0, 3),
    }));
    const progress = evaluateAchievementProgress({
        plans,
        saves: list(15, id => ({ id, province: `Tỉnh ${id % 5}` })),
        executions: [{ status: 'finished', itinerary_id: 1n, stops: [{ location: stops[0].locations }] }],
        visits: stops,
        posts: list(4, id => ({ kind: 'trip', itinerary_id: BigInt(Math.min(id, 3)), _count: { likes: id === 1 ? 25 : 0 } })),
        topics: list(5, id => ({ post_id: id })),
        commentLikes: list(10, id => ({ user_id: id })),
    });
    assert.deepEqual(progress, {
        'first-plan': 10, 'manual-plan': 3, 'ai-plan': 1, 'three-day-plan': 3, 'ten-plans': 10,
        'first-save': 15, 'place-collection': 15, 'five-provinces': 5, heritage: 3, coast: 3,
        'first-trip': 10, 'ten-visits': 10, summit: 1, 'two-countries': 2, 'ten-trips': 10,
        'first-post': 4, 'five-topics': 5, 'trip-journal': 3, 'comment-likes': 10, 'post-likes': 25,
    });
});

test('repeat saves by province, copied plans, drafts and distinct community posts do not inflate qualifying counts', () => {
    const destination = { ...place(1, 'historic'), country: 'Việt Nam' };
    const progress = evaluateAchievementProgress({
        ...empty,
        plans: [
            { id: 1n, name: 'Copy', planning_source: 'community', status: 'draft', total_days: 3,
                itinerary_items: [stop(destination), stop(destination), stop(destination)] },
            { id: 2n, name: 'Empty', planning_source: 'manual', status: 'completed', itinerary_items: [] },
            { id: 3n, name: 'Draft', planning_source: 'manual', status: 'draft', total_days: 4,
                itinerary_items: [stop(destination), stop(destination), stop(destination)] },
        ],
        saves: [{ province: 'Tỉnh An Giang' }, { province: 'An Giang' }, { city: 'An Giang' }],
        visits: [stop(destination), stop(destination), stop({ ...place(2, 'nature', null), country: 'Vietnam' })],
        posts: [
            { kind: 'trip', itinerary_id: 1n, _count: { likes: 14 } },
            { kind: 'status', itinerary_id: 2n, _count: { likes: 11 } },
        ],
    });
    assert.equal(progress['manual-plan'], 1);
    assert.equal(progress['three-day-plan'], 0);
    assert.equal(progress['first-trip'], 0);
    assert.equal(progress['five-provinces'], 1);
    assert.equal(progress.heritage, 1);
    assert.equal(progress['ten-visits'], 2);
    assert.equal(progress['two-countries'], 1);
    assert.equal(progress['trip-journal'], 1);
    assert.equal(progress['post-likes'], 14);
});

test('concurrent profile sync persists XP once and later syncs preserve unlocked achievements', async () => {
    const awards = new Map();
    let posts = [{ kind: 'status', itinerary_id: null, _count: { likes: 0 } }];
    const emptyRows = { findMany: async () => [] };
    const sync = createAchievementService({
        user_achievements: {
            findMany: async () => [...awards.values()],
            createMany: async ({ data, skipDuplicates }) => {
                assert.equal(skipDuplicates, true);
                for (const row of data) {
                    const key = `${row.user_id}:${row.code}`;
                    if (!awards.has(key)) awards.set(key, { ...row, unlocked_at: new Date() });
                }
            },
        },
        itineraries: emptyRows, trip_executions: emptyRows, visit_history: emptyRows,
        user_xp_events: { aggregate: async () => ({ _sum: { xp: 295 } }) },
        trip_posts: { findMany: async () => posts },
        trip_post_comments: { groupBy: async () => [] }, trip_comment_likes: { groupBy: async () => [] },
        $queryRaw: async () => [],
    });
    const results = await Promise.all([sync('8'), sync('8')]);
    assert.deepEqual(results.map(result => [result.totalXp, result.rank]), [[315, 'silver'], [315, 'silver']]);
    assert.equal(awards.size, 1);
    posts = [];
    const later = await sync('8');
    assert.equal(later.totalXp, 315);
    assert.equal(later.achievementXp, 20);
    assert(later.badges.find(badge => badge.code === 'first-post').unlockedAt);
    assert.equal(later.badges.find(badge => badge.code === 'first-plan').unlockedAt, null);
});

test('only a verified AI draft from the same account and stop sequence can carry revision credit', t => {
    const previousSecret = process.env.JWT_SECRET;
    process.env.JWT_SECRET ||= 'local-achievement-test-fixture';
    t.after(() => {
        if (previousSecret === undefined) delete process.env.JWT_SECRET;
        else process.env.JWT_SECRET = previousSecret;
    });
    const draft = { generationMethod: 'local-model-v2', days: [{ dayNumber: 1, items: [{ locationId: '9' }] }] };
    const generated = markPlannerDraft(draft, '4');
    const revised = markPlannerDraft(draft, '4', true);
    assert(hasPlannerLineage(generated.plannerProof, '4', draft));
    assert.deepEqual(readPlannerProof(generated.plannerProof, '4', [{ day: 1, locationId: '9' }]), { revised: false });
    assert.deepEqual(readPlannerProof(revised.plannerProof, '4', [{ day: 1, locationId: '9' }]), { revised: true });
    assert.equal(readPlannerProof(revised.plannerProof, '5', [{ day: 1, locationId: '9' }]), null);
    assert.equal(readPlannerProof(revised.plannerProof, '4', [{ day: 1, locationId: '8' }]), null);
    assert.equal(markPlannerDraft({ ...draft, generationMethod: 'rule-based' }, '4').plannerProof, undefined);
});
