import axios from 'axios';
import prisma from '../config/db.js';
import { aiV2Internals } from './aiV2Service.js';

const AI_V2_URL = process.env.AI_V2_URL || 'http://127.0.0.1:8002';
const publicCountryFilter = { OR: [{ country: 'Vietnam' }, { country: null }] };
const norm = aiV2Internals.norm;

function safeContext(value = {}) {
  const source = value && typeof value === 'object' && !Array.isArray(value) ? value : {};
  const history = Array.isArray(source.history) ? source.history.slice(-8).map(item => ({ role: item?.role === 'model' ? 'assistant' : 'user', text: String(item?.text || item?.parts?.[0]?.text || '').slice(0, 1200) })) : [];
  return { place: String(source.place || '').slice(0, 200) || null, date: String(source.date || '').slice(0, 20) || null,
    hour: Number.isInteger(Number(source.hour)) ? Number(source.hour) : null, history };
}

async function callLocal(route, body, timeout = 20000) {
  try { return (await axios.post(`${AI_V2_URL}${route}`, body, { timeout })).data; }
  catch (error) {
    const detail = error?.response?.data?.detail;
    throw { status: error?.response?.status || 503, code: detail?.code || 'AI_V2_ASSISTANT_UNAVAILABLE', message: detail?.message || 'Model trợ lý local chưa sẵn sàng.' };
  }
}

async function placesFor(place) {
  const where = place ? [{ OR: [{ name: { contains: place } }, { city: { contains: place } }, { district: { contains: place } }, { province: { contains: place } }, { region: { contains: place } }, { address: { contains: place } }] }] : [];
  const rows = await prisma.locations.findMany({ where: { AND: [publicCountryFilter, ...where] }, select: {
    id: true, external_id: true, name: true, address: true, region: true, city: true, province: true, district: true,
    category: true, subcategory: true, description: true, estimated_cost: true, suggested_duration: true,
    latitude: true, longitude: true, image_url: true, rating: true, tags: true, raw_json: true
  }, orderBy: [{ updated_at: 'desc' }, { id: 'desc' }], take: place ? 100 : 500 });
  return rows.map(row => {
    const raw = row.raw_json && typeof row.raw_json === 'object' ? row.raw_json : {};
    return { id: String(row.id), stableId: String(row.external_id || `db_${row.id}`), name: row.name,
      address: row.address, region: row.region, city: row.city, province: row.province, category: row.category,
      autoPlanEligible: raw.classificationReview?.autoPlanEligible !== false,
      subcategory: row.subcategory, description: row.description, tags: Array.isArray(row.tags) ? row.tags : [],
      estimatedCost: Number(row.estimated_cost) > 0 ? Number(row.estimated_cost) : null,
      suggestedDuration: row.suggested_duration, latitude: row.latitude == null ? null : Number(row.latitude),
      longitude: row.longitude == null ? null : Number(row.longitude), imageUrl: row.image_url || null,
      rating: row.rating == null ? null : Number(row.rating), openingHours: raw?.properties?.opening_hours || raw?.opening_hours || null,
      bestSeason: raw?.adminDisplay?.bestSeason || null };
  });
}

async function rankQuery(query, candidates, limit = 8) {
  if (!candidates.length) return [];
  const data = await callLocal('/places/rank', { query, candidates: candidates.map(row => ({ ...row, id: row.stableId })), limit }, 25000);
  const byId = new Map(candidates.map(row => [row.stableId, row]));
  return (data.results || []).map(item => ({ ...byId.get(String(item.id)), score: item.score, reason: item.reason })).filter(item => item.id);
}

async function fetchWeather(place, date, candidate) {
  const key = process.env.OPEN_WEATHER_KEY || process.env.OPENWEATHER_API_KEY || '';
  if (!key || !candidate || candidate.latitude == null || candidate.longitude == null) return { error: 'Chưa có nguồn thời tiết hoặc tọa độ địa điểm được cấu hình để xác minh.' };
  const targetDate = String(date || '').slice(0, 10);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(targetDate)) return { error: 'Cần ngày cụ thể để tra cứu dự báo.' };
  try {
    const { data } = await axios.get('https://api.openweathermap.org/data/2.5/forecast', { params: { lat: candidate.latitude, lon: candidate.longitude, appid: key, units: 'metric', lang: 'vi' }, timeout: 8000 });
    const offsetSeconds = Number(data.city?.timezone || 0);
    const items = (data.list || []).filter(item => new Date((Number(item.dt) + offsetSeconds) * 1000).toISOString().slice(0, 10) === targetDate);
    if (!items.length) return { error: 'Ngày được hỏi nằm ngoài phạm vi dự báo của nguồn hiện có.' };
    const temperatures = items.map(item => Number(item.main?.temp)).filter(Number.isFinite);
    const rain = items.map(item => Number(item.rain?.['3h'] || 0)).filter(Number.isFinite);
    const conditions = [...new Set(items.map(item => item.weather?.[0]?.description).filter(Boolean))];
    return { source: 'OpenWeatherMap 5-day/3-hour forecast', observedAt: new Date().toISOString(), place, date: targetDate,
      summary: { from: new Date((Number(items[0].dt) + offsetSeconds) * 1000).toISOString(), to: new Date((Number(items.at(-1).dt) + offsetSeconds) * 1000).toISOString(),
        minTemperatureC: temperatures.length ? Math.min(...temperatures) : null, maxTemperatureC: temperatures.length ? Math.max(...temperatures) : null,
        conditions, maxRainMm3h: rain.length ? Math.max(...rain) : 0, anyRain: rain.some(value => value > 0) },
      stableId: `weather:${candidate.stableId}:${targetDate}` };
  } catch { return { error: 'Nguồn dự báo thời tiết không phản hồi; chưa thể xác minh điều kiện.' }; }
}

export async function askAssistantV2(req, question, incomingContext = {}) {
  const clean = String(question || '').trim();
  if (!clean || clean.length > 2000) throw { status: 400, code: 'INVALID_ASSISTANT_QUESTION', message: 'Câu hỏi cần từ 1 đến 2.000 ký tự.' };
  const context = safeContext(incomingContext);
  // Triage runs locally before any DB or weather request.
  const triage = await callLocal('/assistant/triage', { question: clean, context, evidence: [] }, 15000);
  if (!triage.inScope || triage.intent === 'out_of_scope') return { answer: 'Mình chỉ hỗ trợ các chủ đề du lịch và cách sử dụng PlanTravel.', outOfScope: true, sources: [], context };
  const intent = String(triage.intent || 'clarification');
  const place = String(triage.place || '').trim() || null;
  const date = String(triage.date || '').trim() || null;
  const missing = Array.isArray(triage.missing) ? triage.missing : [];
  if (intent === 'weather' && (!place || !date)) return { answer: !place ? 'Bạn muốn xem thời tiết ở đâu?' : 'Bạn muốn xem thời tiết vào ngày nào?', outOfScope: false, needsClarification: true, sources: [], context: { ...context, place, date } };
  if (intent === 'plan' && !place) return { answer: 'Bạn muốn đi đâu và trong bao nhiêu ngày?', outOfScope: false, needsClarification: true, sources: [], context };
  if (intent === 'place' && !place && !triage.query) return { answer: 'Bạn muốn tìm địa điểm ở tỉnh hoặc thành phố nào?', outOfScope: false, needsClarification: true, sources: [], context: { ...context, place: null, date } };

  let evidence = [];
  if (intent === 'weather') {
    const rows = await placesFor(place);
    const ranked = await rankQuery(place, rows, 1);
    const forecast = await fetchWeather(place, date, ranked[0]);
    evidence = forecast.error
      ? [{ stableId: `weather-unavailable:${norm(place)}:${date}`, source: 'OpenWeatherMap', verified: false, message: forecast.error }]
      : [{ stableId: forecast.stableId, source: forecast.source, verified: true, observedAt: forecast.observedAt, place: forecast.place, date: forecast.date, summary: forecast.summary }];
  } else if (intent === 'place' || intent === 'plan') {
    const rows = await placesFor(place || '');
    const venues = rows.filter(row => aiV2Internals.isAccessibleCandidate(row) && norm(row.name) !== norm(place))
      .filter(row => !triage.indoorPreferred || /museum|gallery|aquarium|library|shopping_mall|cafe|coffee/.test(norm([row.category,row.subcategory].join(' '))));
    if (venues.length) evidence = await rankQuery([place, clean].filter(Boolean).join('; '), venues, 5);
  }
  const result = await callLocal('/assistant/respond', { question: clean, context: { ...context, place, date, intent, missing, indoorPreferred: triage.indoorPreferred === true }, evidence }, 30000);
  const sources = (result.sources || []).map(source => ({ ...source, name: evidence.find(item => item.stableId === source.stableId)?.name || evidence.find(item => item.stableId === source.stableId)?.source || source.stableId }));
  return { ...result, outOfScope: false, context: { ...context, place, date }, sources,
    places: evidence.filter(item => item.id).map(item => ({ id: item.id, name: item.name, address: item.address, imageUrl: item.imageUrl, matchScore: item.score, reason: item.reason })) };
}

export const aiV2AssistantInternals = { safeContext, fetchWeather, norm };
