import axios from 'axios';
import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import prisma from '../config/db.js';
import { aiV2Internals } from './aiV2Service.js';

const AI_V2_URL = process.env.AI_V2_URL || 'http://127.0.0.1:8002';
const publicCountryFilter = { OR: [{ country: 'Vietnam' }, { country: null }] };
const norm = aiV2Internals.norm;
// NQ 1685/NQ-UBTVQH15 (2025), items 102–105, maps old Vũng Tàu wards into
// today's Vũng Tàu, Tam Thắng, Rạch Dừa and Phước Thắng wards.
const OLD_VUNG_TAU_LOCALITIES = new Set([
  ...Array.from({ length: 12 }, (_, index) => `phuong ${index + 1}`).filter(value => value !== 'phuong 6'),
  'phuong thang nhat', 'phuong thang nhi', 'phuong thang tam', 'phuong nguyen an ninh', 'nguyen an ninh',
  'phuong rach dua', 'rach dua', 'xa long son', 'long son',
  'phuong vung tau', 'phuong tam thang', 'phuong phuoc thang', 'phuoc thang',
]);
const SYSTEM_HELP_PATH = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../../docs/assistant/system-help.md');

async function systemHelpEvidence(purpose) {
  try {
    const markdown = await fs.readFile(SYSTEM_HELP_PATH, 'utf8');
    const sections = [...markdown.matchAll(/^## (.+)\r?\n/gm)].map((match, index, all) => [match[0], match[1],
      markdown.slice(match.index + match[0].length, all[index + 1]?.index ?? markdown.length).trim()]);
    const titles = { introduction: 'Giới thiệu', create_ai_plan: 'Tạo lịch trình bằng AI', revise_plan: 'Lập lại kế hoạch',
      manual_plan: 'Tạo lịch thủ công', verified_data: 'Tìm địa điểm và hỏi trợ lý', account_privacy: 'Dữ liệu tài khoản' };
    const section = sections.find(([, title]) => title.trim() === titles[purpose]);
    return [{ stableId: 'plantravel:system-help', source: 'Hướng dẫn PlanTravel',
      content: section ? `## ${section[1].trim()}\n${section[2]}` : markdown }];
  }
  catch { return [{ stableId: 'plantravel:system-help', source: 'Hướng dẫn PlanTravel', message: 'Tệp hướng dẫn hệ thống chưa được cài đặt.' }]; }
}

async function accountEvidence(userId) {
  if (!userId) return null;
  const id = BigInt(userId);
  const [trips, visits, posts] = await Promise.all([
    prisma.itineraries.findMany({ where: { OR: [{ user_id: id }, { visibility: { in: ['public', 'public_edit'] } }, { profile_visibility: 'public' }] },
      select: { id: true, user_id: true, name: true, destination: true, trip_date: true, total_days: true, status: true, visibility: true,
        itinerary_items: { select: { custom_name: true, locations: { select: { name: true } } }, orderBy: { id: 'asc' } } }, orderBy: { updated_at: 'desc' }, take: 30 }),
    prisma.visit_history.findMany({ where: { user_id: id }, select: { id: true, check_in_time: true, locations: { select: { name: true, city: true, province: true } } }, orderBy: { check_in_time: 'desc' }, take: 100 }),
    prisma.trip_posts.findMany({ where: { user_id: id }, select: { id: true, title: true, destination: true, traveled_on: true, content: true }, orderBy: { created_at: 'desc' }, take: 30 })
  ]);
  return [{ stableId: `account:${String(id)}`, source: 'Dữ liệu PlanTravel của tài khoản hiện tại',
    trips: trips.map(row => ({ id: String(row.id), name: row.name, destination: row.destination, date: row.trip_date, days: row.total_days, status: row.status,
      places: row.itinerary_items.map(item => item.locations?.name || item.custom_name).filter(Boolean) })),
    visited: visits.map(row => ({ id: String(row.id), date: row.check_in_time, location: row.locations?.name || null, city: row.locations?.city || row.locations?.province || null })),
    posts: posts.map(row => ({ id: String(row.id), title: row.title, destination: row.destination, date: row.traveled_on, content: row.content?.slice(0, 500) })) }];
}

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
  const select = {
    id: true, external_id: true, name: true, address: true, region: true, city: true, province: true, district: true,
    category: true, subcategory: true, description: true, estimated_cost: true, suggested_duration: true,
    latitude: true, longitude: true, image_url: true, rating: true, tags: true, raw_json: true
  };
  // Prefer exact city records before the broader address/region search. Some
  // imported records carry a current metro city but a historical province in
  // `region`; mixing both tiers before `take` can hide the actual city results.
  const cityRows = place ? await prisma.locations.findMany({
    where: { AND: [publicCountryFilter, { city: { contains: place } }] },
    select, orderBy: [{ updated_at: 'desc' }, { id: 'desc' }], take: 100
  }) : [];
  const isVungTauCity = /vung\s*tau/.test(norm(place)) && !/ba\s*ria/.test(norm(place));
  const legacyVungTauRows = isVungTauCity ? await prisma.locations.findMany({
    where: { AND: [publicCountryFilter, { region: { contains: 'Vung Tau' } },
      { OR: [...OLD_VUNG_TAU_LOCALITIES].map(value => ({ district: { equals: value } })) }] },
    select, orderBy: [{ updated_at: 'desc' }, { id: 'desc' }], take: 100
  }) : [];
  const fallbackRows = !cityRows.length && !legacyVungTauRows.length ? await prisma.locations.findMany({
    where: { AND: [publicCountryFilter, ...where] }, select,
    orderBy: [{ updated_at: 'desc' }, { id: 'desc' }], take: place ? 100 : 500
  }) : [];
  const rows = [...new Map([...cityRows, ...legacyVungTauRows, ...fallbackRows].map(row => [String(row.id), row])).values()];
  const ids = rows.map(row => row.id);
  const reviewGroups = ids.length ? await prisma.reviews.groupBy({ by: ['location_id'], where: { location_id: { in: ids }, is_hidden: false }, _avg: { rating: true }, _count: { _all: true } }) : [];
  const reviewsById = new Map(reviewGroups.map(item => [String(item.location_id), item]));
  return rows.map(row => {
    const raw = row.raw_json && typeof row.raw_json === 'object' ? row.raw_json : {};
    const review = reviewsById.get(String(row.id));
    return { id: String(row.id), stableId: String(row.external_id || `db_${row.id}`), name: row.name,
      address: row.address, region: row.region, city: row.city, province: row.province, district: row.district, category: row.category,
      autoPlanEligible: raw.classificationReview?.autoPlanEligible !== false,
      subcategory: row.subcategory, description: row.description, tags: Array.isArray(row.tags) ? row.tags : [],
      estimatedCost: Number(row.estimated_cost) > 0 ? Number(row.estimated_cost) : null,
      suggestedDuration: row.suggested_duration, latitude: row.latitude == null ? null : Number(row.latitude),
      longitude: row.longitude == null ? null : Number(row.longitude), imageUrl: row.image_url || null,
      rating: review?._avg.rating == null ? (row.rating == null ? null : Number(row.rating)) : Number(review._avg.rating),
      reviewCount: Number(review?._count?._all || 0), openingHours: raw?.properties?.opening_hours || raw?.opening_hours || null,
      bestSeason: raw?.adminDisplay?.bestSeason || null };
  });
}

function matchesRequestedPlace(row, place) {
  const requested = norm(place);
  if (!requested) return true;
  const city = norm(row.city);
  if (city) {
    if (city === requested || city.includes(requested)) return true;
    const region = norm(row.region || row.province);
    if (region === requested) return true;
    const isVungTauCity = /vung\s*tau/.test(requested) && !/ba\s*ria/.test(requested);
    if (isVungTauCity && /ba\s*ria.*vung\s*tau/.test(region)) {
      return OLD_VUNG_TAU_LOCALITIES.has(norm(row.district));
    }
    return false;
  }
  const isVungTauCity = /vung\s*tau/.test(requested) && !/ba\s*ria/.test(requested);
  if (isVungTauCity && /ba\s*ria.*vung\s*tau/.test(norm(row.region || row.province))) {
    return OLD_VUNG_TAU_LOCALITIES.has(norm(row.district));
  }
  const geographicFields = [row.region, row.city, row.province, row.district]
    .map(norm).filter(Boolean);
  if (geographicFields.length) {
    return geographicFields.some(area => area === requested || area.includes(requested));
  }
  // Use an address only when the structured geographic fields are absent.
  const address = norm(row.address);
  return address ? address.includes(requested) : true;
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
  if (intent === 'weather' && (!place || !date)) return { answer: triage.placeMismatch
    ? 'Mình chưa khớp được địa điểm trong câu hỏi nên chưa tra cứu để tránh trả nhầm thành phố. Bạn xác nhận lại tỉnh/thành giúp mình nhé.'
    : (!place ? 'Bạn muốn xem thời tiết ở đâu?' : 'Bạn muốn xem thời tiết vào ngày nào?'),
    outOfScope: false, needsClarification: true, sources: [], context: { ...context, place, date } };
  if (intent === 'plan' && !place) return { answer: 'Bạn muốn đi đâu và trong bao nhiêu ngày?', outOfScope: false, needsClarification: true, sources: [], context };
  if (intent === 'place' && !place && !triage.query) return { answer: triage.placeMismatch
    ? 'Mình chưa khớp được địa điểm bạn vừa nêu nên chưa tra cứu để tránh gợi ý sai khu vực. Bạn xác nhận lại tỉnh/thành giúp mình nhé.'
    : 'Bạn muốn tìm địa điểm ở tỉnh hoặc thành phố nào?',
    outOfScope: false, needsClarification: true, sources: [], context: { ...context, place: null, date } };

  let evidence = [];
    if (intent === 'system_help') evidence = await systemHelpEvidence(triage.purpose);
  else if (intent === 'account') {
    evidence = await accountEvidence(req.user?.id);
    if (!evidence) return { answer: 'Đăng nhập để tôi xem chuyến đi và những nơi bạn đã ghé trong tài khoản của mình.', outOfScope: false, needsClarification: true, sources: [], context };
  }
  if (intent === 'weather') {
    const rows = await placesFor(place);
    const ranked = await rankQuery(place, rows, 1);
    const forecast = await fetchWeather(place, date, ranked[0]);
    evidence = forecast.error
      ? [{ stableId: `weather-unavailable:${norm(place)}:${date}`, source: 'OpenWeatherMap', verified: false, message: forecast.error }]
      : [{ stableId: forecast.stableId, source: forecast.source, verified: true, observedAt: forecast.observedAt, place: forecast.place, date: forecast.date, summary: forecast.summary }];
  } else if (intent === 'place' || intent === 'plan') {
    const rows = await placesFor(place || '');
    const questionNorm = norm(clean);
    let venues = rows.filter(row => matchesRequestedPlace(row, place))
      .filter(row => aiV2Internals.isAccessibleCandidate(row) && norm(row.name) !== norm(place))
      .filter(row => !triage.indoorPreferred || /museum|gallery|aquarium|library|shopping_mall|cafe|coffee/.test(norm([row.category,row.subcategory].join(' '))));
    const minRating = questionNorm.match(/(?:tren|hon|tu)\s*(\d(?:[.,]\d)?)\s*sao/)?.[1];
    if (minRating) venues = venues.filter(row => row.rating != null && row.rating > Number(minRating.replace(',', '.')));
    if (venues.length) evidence = await rankQuery([triage.query, place, clean].filter(Boolean).join('; '), venues, 8);
  }
  const result = await callLocal('/assistant/respond', { question: clean, context: { ...context, place, date, intent,
    purpose: intent === 'system_help' ? (triage.purpose || null) : null, missing,
    indoorPreferred: triage.indoorPreferred === true }, evidence }, 30000);
  const sources = (result.sources || []).map(source => ({ ...source, name: evidence.find(item => item.stableId === source.stableId)?.name || evidence.find(item => item.stableId === source.stableId)?.source || source.stableId }));
  return { ...result, outOfScope: false, context: { ...context, place, date }, sources,
    places: evidence.filter(item => item.id).map(item => ({ id: item.id, name: item.name, address: item.address, imageUrl: item.imageUrl, matchScore: item.score, reason: item.reason })) };
}

export const aiV2AssistantInternals = { safeContext, fetchWeather, norm, matchesRequestedPlace, placesFor };
