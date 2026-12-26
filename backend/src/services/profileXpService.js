const vietnamDate = new Intl.DateTimeFormat('sv-SE', { timeZone: 'Asia/Ho_Chi_Minh' });

export const xpRules = {
    manual_plan: { xp: 15, daily: 2 },
    ai_plan: { xp: 15, daily: 2 },
    post: { xp: 20, daily: 2 },
    comment: { xp: 3, daily: 5 },
    post_like: { xp: 2, daily: 10 },
    comment_like: { xp: 1, daily: 10 },
    trip_start: { xp: 10 },
    trip_day: { xp: 15 },
    trip_finish: { xp: 50 },
    favorite: { xp: 2, daily: 5 },
    location_review: { xp: 15, daily: 3 },
    business_review: { xp: 15, daily: 3 },
    visit: { xp: 10 },
};

export const rankLevels = [
    { id: 'bronze', minXp: 0 },
    { id: 'silver', minXp: 300 },
    { id: 'gold', minXp: 1000 },
    { id: 'diamond', minXp: 2500 },
];

export function rankForXp(totalXp) {
    return rankLevels.findLast(level => level.minXp <= totalXp).id;
}

export async function getActivityXp(db, userId) {
    const { _sum } = await db.user_xp_events.aggregate({ where: { user_id: userId }, _sum: { xp: true } });
    return _sum.xp ?? 0;
}

// Call within the activity's transaction so the event and its credit commit together.
export async function awardActivityXp(tx, userId, activity, key, now = new Date()) {
    const { xp, daily } = xpRules[activity];
    const event = { user_id: BigInt(userId), activity, event_key: String(key) };
    const { count } = await tx.user_xp_events.createMany({
        data: [{ ...event, xp: daily ? 0 : xp }], skipDuplicates: true,
    });
    if (!count || !daily) return;

    const activityDay = vietnamDate.format(now);
    await tx.$executeRaw`
        INSERT INTO user_xp_daily (user_id, activity, activity_day)
        VALUES (${event.user_id}, ${activity}, ${activityDay})
        ON DUPLICATE KEY UPDATE used = used
    `;
    const claimed = await tx.$executeRaw`
        UPDATE user_xp_daily SET used = used + 1
        WHERE user_id = ${event.user_id} AND activity = ${activity}
          AND activity_day = ${activityDay} AND used < ${daily}
    `;
    if (claimed) await tx.user_xp_events.update({
        where: { user_id_activity_event_key: event }, data: { xp },
    });
}

export function awardPlanXp(tx, plan, stops) {
    const activity = { manual: 'manual_plan', ai: 'ai_plan', ai_revised: 'ai_plan' }[plan.planning_source];
    if (activity && plan.status !== 'cancelled' && plan.name?.trim() &&
        stops.some(stop => stop.location_id || stop.business_id || stop.custom_name?.trim())) {
        return awardActivityXp(tx, plan.user_id, activity, plan.id);
    }
}
