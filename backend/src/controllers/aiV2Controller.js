import axios from 'axios';
import { askAssistantV2 } from '../services/aiV2AssistantService.js';
import { adjustPlanForActualTime, generatePlanDraft, optimizePlanDraft, revisePlanDraft, searchManualPlaces, searchManualPlacesByImage, suggestPlanLocations } from '../services/aiV2Service.js';
import { hasPlannerLineage, markPlannerDraft } from '../services/plannerProof.js';

export async function health(_req, res) {
  try { res.json((await axios.get(`${process.env.AI_V2_URL || 'http://127.0.0.1:8002'}/health`, { timeout: 3000 })).data); }
  catch { res.status(503).json({ service: 'plantravel-ai-v2', status: 'unavailable' }); }
}
export async function getPlannerLocations(req, res) { res.json(await suggestPlanLocations(req.body || {})); }
export async function generatePlan(req, res) {
  res.json(markPlannerDraft(await generatePlanDraft(req.body || {}), req.user.id));
}
export async function revisePlan(req, res) {
  const { plan, plannerProof, ...input } = req.body || {};
  const { plannerProof: nestedProof, ...cleanPlan } = plan || {};
  const userId = req.user.id;
  const result = await revisePlanDraft({ ...input, plan: cleanPlan, userId });
  const revised = hasPlannerLineage(plannerProof || nestedProof, userId, cleanPlan);
  res.json(revised ? { ...result, newPlan: markPlannerDraft(result.newPlan, userId, true) } : result);
}
export async function optimizePlan(req, res) {
  res.json(await optimizePlanDraft(req.body || {}));
}
export async function adjustPlanTime(req, res) {
  res.json(await adjustPlanForActualTime(req.body || {}));
}
export async function searchPlaces(req, res) { res.json(await searchManualPlaces(req.body || {})); }
export async function searchPlacesByImage(req, res) { res.json(await searchManualPlacesByImage(req.body || {})); }
const assistantRequestCache = new Map();
export async function askAssistant(req, res) {
  const requestId = typeof req.body?.requestId === 'string' ? req.body.requestId.trim().slice(0, 120) : '';
  const key = requestId ? `${req.user?.id ? `user:${req.user.id}` : `ip:${req.ip}`}:${requestId}` : '';
  const now = Date.now();
  for (const [cacheKey, entry] of assistantRequestCache) if (entry.expiresAt <= now) assistantRequestCache.delete(cacheKey);
  if (key && assistantRequestCache.has(key)) {
    const cached = assistantRequestCache.get(key);
    return res.json(cached.value || await cached.promise);
  }
  const promise = askAssistantV2(req, req.body?.question, req.body?.context);
  if (key) assistantRequestCache.set(key, { promise, expiresAt: now + 5 * 60 * 1000 });
  try {
    const result = await promise;
    if (key) assistantRequestCache.set(key, { value: result, expiresAt: Date.now() + 5 * 60 * 1000 });
    res.json(result);
  } catch (error) {
    if (key) assistantRequestCache.delete(key);
    throw error;
  }
}
