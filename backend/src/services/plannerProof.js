import { hashToken, signPlannerProof, verifyPlannerProof } from './jwtService.js';

function fingerprint(items) {
    const stops = items.map(item => [Number(item.day), String(item.locationId ?? item.location?.id ?? '')]);
    return hashToken(JSON.stringify(stops));
}

function plannerItems(plan) {
    return (plan?.days || []).flatMap((day, index) =>
        (day.items || []).map(item => ({ ...item, day: day.dayNumber || index + 1 }))
    );
}

export function readPlannerProof(token, userId, items) {
    if (typeof token !== 'string' || !items.length) return null;
    try {
        const { fingerprint: signed, revised } = verifyPlannerProof(token, userId);
        return signed === fingerprint(items) ? { revised } : null;
    } catch {
        return null;
    }
}

export function markPlannerDraft(plan, userId, revised = false) {
    if (!['local-model-v2', 'ai'].includes(plan.generationMethod)) return plan;
    return { ...plan, plannerProof: signPlannerProof(userId, fingerprint(plannerItems(plan)), revised) };
}

export function hasPlannerLineage(token, userId, plan) {
    if (!Array.isArray(plan?.days) || !plan.days.every(day => Array.isArray(day?.items))) return false;
    return Boolean(readPlannerProof(token, userId, plannerItems(plan)));
}
