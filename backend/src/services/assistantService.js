import axios from 'axios';
import prisma from '../config/db.js';
import { assistantAnalysisPrompt, assistantAnalysisSchema, friendlyAnalysisFailure, parseAssistantAnalysis } from './assistantLanguage.js';

export const OUT_OF_SCOPE = 'Câu hỏi này nằm ngoài phạm vi hỗ trợ của trợ lý du lịch PlanTravel. Bạn có thể hỏi về điểm đến, ăn uống, check-in, thời tiết hoặc lịch trình.';
const MAX_QUESTION_LENGTH = 1000;
const MAX_HISTORY = 8;
const sessions = new Map();
const MAX_GEMINI_CONCURRENCY = 2;
let activeGeminiRequests = 0;
const geminiWaiters = [];
const assistantInFlight = new Map();
const assistantCompleted = new Map();
// The assistant performs short intent extraction. Keep it independent from the
// heavier business-planner model so a busy planner model cannot take weather
// lookups down with it. Override with GEMINI_MODEL when needed.
const GEMINI_MODEL = process.env.GEMINI_MODEL || 'gemini-3.5-flash-lite';
const travelTerms = /du lịch|đi chơi|đi đâu|địa điểm|thời tiết|mưa|nắng|nhiệt độ|dự báo|đà lạt|đà nẵng|hội an|phú quốc|hà nội|hồ chí minh|sài gòn|ăn uống|quán|nhà hàng|hải sản|lịch trình|tham quan|check[- ]?in|khách sạn|mùa nào|cuối tuần|bản tin|đi mấy ngày|ngày mai|hôm nay|ở đó|tại đó|xuất phát|khởi hành/i;
const blockedTerms = /chính trị|bầu cử|vũ khí|hack|mật khẩu|chẩn đoán bệnh|đầu tư chứng khoán|cờ bạc/i;
export const publicCountryFilter = { OR: [{ country: 'Vietnam' }, { country: null }] };

function keyFor(req) { return req.user?.id ? `user:${req.user.id}` : `ip:${req.ip || 'unknown'}`; }
function getSession(key) {
    const current = sessions.get(key);
    if (current && current.expiresAt > Date.now()) return current;
    const next = { history: [], context: {}, expiresAt: Date.now() + 30 * 60 * 1000, count: 0, windowUntil: Date.now() + 60 * 60 * 1000 };
    sessions.set(key, next);
    return next;
}
function requestKey(sessionKey, requestId) {
    const normalized = typeof requestId === 'string' ? requestId.trim().slice(0, 120) : '';
    return normalized ? `${sessionKey}:request:${normalized}` : null;
}
function cleanRequestCache() {
    const now = Date.now();
    for (const [key, entry] of assistantCompleted) if (entry.expiresAt <= now) assistantCompleted.delete(key);
}
async function acquireGeminiSlot() {
    if (activeGeminiRequests < MAX_GEMINI_CONCURRENCY) {
        activeGeminiRequests += 1;
        return;
    }
    await new Promise(resolve => geminiWaiters.push(resolve));
    activeGeminiRequests += 1;
}
function releaseGeminiSlot() {
    activeGeminiRequests = Math.max(0, activeGeminiRequests - 1);
    geminiWaiters.shift()?.();
}
function retryAfterMs(error, attempt) {
    const status = error.response?.status;
    if (![429, 503].includes(status)) return 0;
    const header = error.response?.headers?.['retry-after'] ?? error.response?.headers?.['Retry-After'];
    const serverDelay = Number(header);
    const base = Number.isFinite(serverDelay) ? serverDelay * 1000 : 250 * (2 ** attempt);
    return Math.min(5000, Math.max(250, base) + Math.floor(Math.random() * 250));
}
function isRetryableGeminiError(error) {
    const status = error.response?.status;
    return !status || [429, 503].includes(status);
}
function geminiUrl(apiKey) {
    return `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(GEMINI_MODEL)}:generateContent?key=${encodeURIComponent(apiKey)}`;
}
async function wait(ms) { return new Promise(resolve => setTimeout(resolve, ms)); }
async function callGemini(url, body, timeout, stage, requestId) {
    await acquireGeminiSlot();
    const startedAt = Date.now();
    try {
        for (let attempt = 0; attempt < 2; attempt += 1) {
            try {
                const response = await axios.post(url, body, { timeout });
                console.info('[AI] Gemini call', JSON.stringify({ stage, requestId: requestId || null, attempt: attempt + 1, status: response.status, durationMs: Date.now() - startedAt }));
                return response;
            } catch (error) {
                const delay = retryAfterMs(error, attempt);
                console.warn('[AI] Gemini call failed', JSON.stringify({ stage, requestId: requestId || null, attempt: attempt + 1, status: error.response?.status || null, retry: Boolean(delay && attempt === 0), durationMs: Date.now() - startedAt }));
                if (!delay || attempt === 1) throw error;
                await wait(delay);
            }
        }
    } finally { releaseGeminiSlot(); }
}
function assertInput(question) {
    if (typeof question !== 'string' || !question.trim() || question.length > MAX_QUESTION_LENGTH) throw { status: 400, code: 'INVALID_ASSISTANT_INPUT', message: 'Câu hỏi phải có từ 1 đến 1000 ký tự.' };
}
function inScope(question, context = {}) { return (travelTerms.test(question) || Boolean(context.place || context.date || context.placeSearch?.area)) && !blockedTerms.test(question) || (travelTerms.test(question) && blockedTerms.test(question)); }
function localFallback(question) {
    if (/thời tiết|mưa|nắng|nhiệt độ|dự báo/i.test(question)) return 'Mình cần tên địa điểm và ngày/giờ cụ thể để kiểm tra thời tiết thực tế. Bạn muốn xem thời tiết ở đâu?';
    if (/đi đâu|địa điểm|lịch trình|quán|nhà hàng/i.test(question)) return 'Bạn cho mình biết địa điểm đến, số ngày và sở thích nhé. Mình sẽ gợi ý các điểm phù hợp trong lịch trình.';
    return 'Mình có thể hỗ trợ lịch trình, địa điểm và thời tiết phục vụ du lịch.';
}
function isWeatherQuestion(question) { return /thời tiết|mưa|nắng|nhiệt độ|dự báo/i.test(question); }
function isRainContingencyQuestion(question) { return /mưa/i.test(question) && /(?:nếu|trời|khi)/i.test(question) && /(?:nên|đi đâu|tham quan|địa điểm|chỗ nào|hoạt động)/i.test(question); }
function isWeatherFollowUp(question, context = {}) { return Boolean(context.date && (context.place || extractPlace(question)) && /thì sao|thế nào|ra sao/i.test(question)); }
function isPlaceQuestion(question) { return /địa điểm|quán|nhà hàng|ăn uống|hải sản|check[- ]?in|tham quan|đi đâu|ở đó|tại đó/i.test(question); }
function extractPlacePurpose(question) {
    if (/check[- ]?in|chụp ảnh|sống ảo/i.test(question)) return 'check-in';
    if (/ăn uống|quán|nhà hàng|hải sản|cà phê/i.test(question)) return 'ăn uống';
    if (/tham quan|đi đâu|điểm đến/i.test(question)) return 'tham quan';
    return null;
}
function isGenericPlaceCategory(value) { return /^(?:check[- ]?in|tham quan|địa điểm|ăn uống)$/i.test(String(value || '').trim()); }
function extractNearbyTarget(question) {
    const match = question.match(/(?:gần|quanh|xung quanh)\s+([^,.;!?]+?)(?=\s+(?:để|cho|tìm|có|ngày|hôm nay|ngày mai|mai)\b|[,.;!?]|$)/i);
    const value = match?.[1]?.trim().replace(/\s+/g, ' ');
    return value && value.length <= 120 ? value : null;
}
function isSeasonQuestion(question) { return /tháng nào|mùa nào|mùa du lịch|thời điểm nào|khi nào phù hợp/i.test(question); }
function isPlanQuestion(question) { return /lên lịch|lập lịch|lịch trình|kế hoạch|bản tin|gợi ý|đi mấy ngày|ngân sách|chi phí|một mình|\b\d+\s*mình\b|solo|sở thích|mùa nào|tháng nào|du lịch\s+(?:\d+|một|hai|ba)\s*ngày/i.test(question); }
function extractDurationDays(question) {
    const match = question.match(/(?:một|hai|ba|\d+)\s+ngày/i);
    if (!match) return null;
    const value = match[0].split(/\s+/)[0].toLowerCase();
    return value === 'một' ? 1 : value === 'hai' ? 2 : value === 'ba' ? 3 : Number(value);
}
function extractBudget(question) {
    const match = question.match(/(?:chi phí|ngân sách|khoảng|tầm)\s*(?:là|khoảng|tầm|dưới|trên|tối đa|không quá)?\s*([\d.,]+)\s*(triệu|tr|k|nghìn|đ|vnđ|đồng)?/i);
    if (!match) return null;
    const raw = Number(match[1].replace(/\./g, '').replace(',', '.'));
    if (!Number.isFinite(raw)) return null;
    const unit = (match[2] || '').toLowerCase();
    return Math.round(raw * (unit === 'triệu' ? 1000000 : unit === 'tr' ? 1000000 : unit === 'k' || unit === 'nghìn' ? 1000 : 1));
}
function extractTravelerCount(question) {
    if (/một mình|\b\d+\s*mình\b|đi một người|solo/i.test(question)) return 1;
    const count = question.match(/\b(\d{1,3})\s*người\b/i)?.[1];
    return count ? Number(count) : null;
}
function extractDeparture(question) {
    const match = question.match(/(?:xuất phát|khởi hành)\s*(?:từ)?\s+([^,.;!?]+)|\btừ\s+([^,.;!?]+)/i);
    const candidate = match?.[1] || match?.[2];
    const value = candidate?.trim().replace(/\s+/g, ' ');
    return value && value.length <= 120 ? value : null;
}
function vietnamDate(now = new Date()) { return new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Ho_Chi_Minh' }).format(now); }
function addVietnamDays(date, days) {
    const [year, month, day] = date.split('-').map(Number);
    return new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Ho_Chi_Minh' }).format(new Date(Date.UTC(year, month - 1, day + days, 5)));
}
function extractDate(question, now = new Date()) {
    const iso = question.match(/\b(20\d{2}-\d{2}-\d{2})\b/)?.[1];
    if (iso) return iso;
    const today = vietnamDate(now);
    if (/ngày mai|\bmai\b/i.test(question)) return addVietnamDays(today, 1);
    if (/ngày kia|mốt/i.test(question)) return addVietnamDays(today, 2);
    if (/cuối tuần/i.test(question)) {
        const weekday = new Date(`${today}T00:00:00Z`).getUTCDay();
        return addVietnamDays(today, (6 - weekday + 7) % 7 || 7);
    }
    else if (!/hôm nay|hom nay/i.test(question)) return null;
    return today;
}
function extractDateRange(question, now = new Date()) {
    if (!/cuối tuần/i.test(question)) return null;
    const today = vietnamDate(now);
    const weekday = new Date(`${today}T00:00:00Z`).getUTCDay();
    const saturday = addVietnamDays(today, (6 - weekday + 7) % 7 || 7);
    return { start: saturday, end: addVietnamDays(saturday, 1) };
}
function extractPlace(question) {
    const cleaned = String(question || '').trim().replace(/[?？!！.,;:]+$/g, '').replace(/\s+/g, ' ');
    if (/^(?:(?:hôm nay|hom nay|ngày mai|ngay mai|mai|ngày kia|ngay kia|mốt|mot)\s+)*(?:(?:có|co)\s+)?(?:mưa|mua|nắng|nhiệt độ|nhiet do)(?:\s|$)/i.test(cleaned)) return null;
    // Deterministically remove weather intent and relative time before using any
    // model extracted fields. This covers both "Hà Nội ngày mai" and
    // "ngày mai Hà Nội có mưa không" without sending the whole sentence to geocoding.
    let simple = cleaned
        .replace(/^(?:(?:cho\s+)?(?:mình\s+)?(?:xem\s+)?(?:thời tiết|thoi tiet|dự báo|du bao)(?:\s+(?:ở|ở|tai|tại))?\s+)/i, '')
        .replace(/^(?:(?:hôm nay|hom nay|ngày mai|ngay mai|mai|ngày kia|ngay kia|mốt|mot)\s+)+/i, '')
        .replace(/\s+(?:hôm nay|hom nay|ngày mai|ngay mai|mai|ngày kia|ngay kia|mốt|mot)(?:\s+.*)?$/i, '')
        .replace(/\s+(?:có\s+|co\s+)?(?:mưa|mua|nắng|thời tiết|thoi tiet|dự báo|du bao|nhiệt độ|nhiet do)\b.*$/i, '')
        .replace(/^(?:có|co)\s+(?:mưa|mua|nắng|thời tiết|thoi tiet|dự báo|du bao|nhiệt độ|nhiet do)(?:\s|$).*$/i, '')
        .replace(/^(?:ở|tại|đến)\s+/i, '')
        .replace(/^[\s,.;:]+|[\s,.;:]+$/g, '').trim();
    if (!/^(?:nếu|neu|trời|troi)\b/i.test(cleaned) && simple && simple.length <= 80 && simple.split(/\s+/).length <= 6 && !/\b(?:không|khong|nào|sao|thế|giúp|cho|tôi|mình|muốn|xem)\b/i.test(simple)) return simple.toLowerCase();
    const match = question.match(/(?:ở|tại|đến)\s+([^,.;!?]+?)(?=\s+(?:có|nào|chỗ|quán|nhà|để|cho|thì|nên|hôm nay|ngày mai|mai|ngày kia|mốt|lúc|khoảng|vào)(?:\s|$)|[,.;!?]|$)/i)
        || question.match(/(?:thời tiết|dự báo|du lịch(?!\s+\d+\s+ngày))\s+([^,.;!?]+?)(?=\s+(?:hôm nay|ngày mai|mai|ngày kia|mốt|lúc|khoảng|vào)\b|[,.;!?]|$)/i);
    const leadingPlaceMatch = question.match(/^\s*([^,.;!?]+?)(?=\s+có\s+(?:chỗ|điểm|nơi|quán)(?:\s|$))/i);
    const durationMatch = question.match(/(?:du lịch|đi)\s+\d+\s*ngày\s+(.+?)(?=\s+(?:ngân sách|chi phí|một mình|solo|ngày mai|hôm nay|từ|xuất phát)\b|[,.;!?]|$)/i);
    const reverseDurationMatch = question.match(/(?:lên lịch\s+)?(?:đi|du lịch)\s+(?:đến\s+)?(.+?)\s+(?:một|hai|ba|\d+)\s+ngày(?=\s|[,.;!?]|$)/i);
    const temporalMatch = question.match(/(?:\b(?:hôm nay|ngày mai|mai|ngày kia|mốt)\b(?:.*?\b(?:lúc\s+\d{1,2}(?::\d{2})?\s*(?:h|giờ)?\s*(?:sáng|trưa|chiều|tối)?))?)\s+([^,.;!?]+?)(?=\s+(?:có|mưa|nắng|nhiệt độ|thời tiết|dự báo|đi|ở|tại)(?:\s|$)|[,.;!?]|$)/i);
    const candidate = (match?.[1] || leadingPlaceMatch?.[1] || reverseDurationMatch?.[1] || durationMatch?.[1] || temporalMatch?.[1])?.trim().replace(/^(?:ở|tại|đến)\s+/i, '').replace(/\s+\d+\s+ngày(?:\s+tới|\s+nữa)?$/i, '').replace(/\s+(?:có|mưa|nắng|nhiệt độ|thời tiết|dự báo)$/i, '').replace(/^(?:thành phố|tỉnh)\s+/i, '').replace(/\s+/g, ' ');
    if (!candidate || /^(đó|đây|đấy|này|kia|thế nào|ở đâu|nào|ngày|mai|hôm nay|ngày mai|chiều mai|sáng mai|tối mai)$/i.test(candidate) || candidate.length > 80) return null;
    return candidate.toLowerCase();
}
function sanitizeAnalyzedPlace(value) {
    const candidate = typeof value === 'string' ? value.trim().replace(/\s+/g, ' ') : '';
    return candidate && !/^(đó|đây|đấy|này|kia|thế nào|ở đâu|nào|ngày|mai|hôm nay|ngày mai|chiều mai|sáng mai|tối mai)$/i.test(candidate) && candidate.length <= 80 ? candidate.toLowerCase() : null;
}
function weatherLocationRelationship(requested, actual, hierarchy = {}) {
    const wanted = locationKey(requested);
    const returned = locationKey(actual);
    if (!wanted || !returned) return 'unknown';
    if (wanted === returned || wanted === locationKey(withoutAdministrativePrefix(actual))) return 'same';
    const parents = [hierarchy.city, hierarchy.province].filter(Boolean).map(locationKey);
    if (parents.includes(wanted)) return 'same';
    if (parents.length) return 'different';
    const administrativeParents = {
        thuduc: ['hochiminh'],
        saigon: ['hochiminh'],
        hochiminh: ['thuduc']
    };
    if ((administrativeParents[wanted] || []).some(parent => returned === locationKey(parent))) return 'same';
    return 'unknown';
}
function weatherLocationMatches(requested, actual, hierarchy = {}) { return weatherLocationRelationship(requested, actual, hierarchy) === 'same'; }
function locationKey(value) { return normalizeLocationText(value).replace(/\s+/g, ''); }
function withoutAdministrativePrefix(value) {
    return normalizeLocationText(value).replace(/^(?:huyen|quan|thi xa|thi tran|phuong|xa|thanh pho|tp)\s+/, '');
}
function normalizeLocationText(value) {
    return String(value || '')
        .replace(/[\u200B-\u200D\uFEFF]/g, '')
        .normalize('NFD')
        .replace(/[\u0300-\u036f]/g, '')
        .toLowerCase()
        // Some upstream responses decode Vietnamese Đ as Latin Ð (mojibake).
        // Treat both spellings as the same location for comparison only.
        .replace(/[đð]/g, 'd')
        .replace(/^(thanh pho|tinh)\s+/, '')
        .replace(/\s+city$/, '')
        .replace(/\s+/g, ' ')
        .trim();
}
function repairLocationDisplay(value) {
    return String(value || '').replace(/Ð/g, 'Đ').replace(/ð/g, 'đ');
}
function rankLocationRows(rows, place) {
    const target = normalizeLocationText(place);
    const targetWords = target.split(/\s+/).filter(Boolean);
    const score = row => {
        const fields = [row.city, row.district, row.province, row.region, row.name].map(normalizeLocationText);
        return fields.reduce((best, field, index) => {
            if (!field) return best;
            const weight = index === 0 ? 50 : index === 1 ? 45 : index === 2 ? 40 : index === 3 ? 25 : 10;
            if (locationKey(withoutAdministrativePrefix(field)) === locationKey(withoutAdministrativePrefix(target))) return Math.max(best, weight + 20);
            // Permit a full requested administrative name as a word sequence
            // (e.g. "Đà Nẵng" in "TP Đà Nẵng"), but never accept a short
            // substring of the request such as "Ap Ba" for "Hà Nội".
            const fieldWords = field.split(/\s+/).filter(Boolean);
            const containsWholePhrase = targetWords.length >= 2 && fieldWords.some((_, start) => targetWords.every((word, offset) => fieldWords[start + offset] === word));
            if (containsWholePhrase) return Math.max(best, weight + 10);
            return best;
        }, 0);
    };
    return [...rows].map(row => ({ row, score: score(row) })).filter(item => item.score > 0)
        .sort((a, b) => b.score - a.score).map(item => item.row);
}
function extractHour(question) {
    const match = question.match(/\b(?:lúc|khoảng|tầm)\s*(\d{1,2})(?::(\d{2}))?\s*(?:h|giờ)?\s*(sáng|trưa|chiều|tối)?\b|\b(\d{1,2})(?::(\d{2}))\s*(?:h|giờ)?\s*(sáng|trưa|chiều|tối)?\b/i);
    if (!match) return 12;
    let hour = Number(match[1] ?? match[4]);
    const minute = Number(match[2] ?? match[5] ?? 0);
    const meridiem = (match[3] ?? match[6] ?? '').toLowerCase();
    if (meridiem === 'chiều' || meridiem === 'tối') hour = hour < 12 ? hour + 12 : hour;
    if (meridiem === 'sáng' && hour === 12) hour = 0;
    return Number.isInteger(hour) && hour >= 0 && hour <= 23 && minute >= 0 && minute <= 59 ? hour : 12;
}
function hasExplicitHour(question) {
    return /\b(?:lúc|khoảng|tầm)\s*\d{1,2}(?::\d{2})?\s*(?:h|giờ)?\s*(?:sáng|trưa|chiều|tối)?\b|\b\d{1,2}:\d{2}\s*(?:h|giờ)?\b/i.test(question);
}
function safeContext(input = {}) {
    const result = {};
    if (typeof input.place === 'string' && input.place.length <= 120) result.place = input.place;
    if (typeof input.date === 'string' && /^20\d{2}-\d{2}-\d{2}$/.test(input.date)) result.date = input.date;
    if (typeof input.departure === 'string' && input.departure.length <= 120) result.departure = input.departure;
    if (input.locationPermissionGranted === true && input.deviceLocation) {
        const latitude = Number(input.deviceLocation.latitude ?? input.deviceLocation.lat);
        const longitude = Number(input.deviceLocation.longitude ?? input.deviceLocation.lng);
        if (Number.isFinite(latitude) && Number.isFinite(longitude) && Math.abs(latitude) <= 90 && Math.abs(longitude) <= 180) result.deviceLocation = { latitude, longitude };
    }
    return result;
}
async function resolvePlace(place) {
    if (!place) return null;
    try {
        const rows = await prisma.locations.findMany({ where: { AND: [publicCountryFilter, { OR: [{ name: { contains: place } }, { city: { contains: place } }, { district: { contains: place } }, { province: { contains: place } }, { region: { contains: place } }] }] }, select: { latitude: true, longitude: true, city: true, district: true, province: true, region: true, name: true }, take: 30 });
        const row = rankLocationRows(rows || [], place)[0];
        if (row) return { latitude: Number(row.latitude), longitude: Number(row.longitude), name: row.city || row.district || row.province || row.region || row.name || place, city: row.city, district: row.district, province: row.province, ambiguous: rows.length > 1 && !row.city && !row.district && !row.province };
    } catch { /* fallback only provides coordinates, never fabricated place facts */ }
    return null;
}
async function resolveWeatherAdministrativeArea(actualName) {
    const searchName = withoutAdministrativePrefix(actualName);
    if (!searchName) return null;
    try {
        const names = [...new Set([actualName, searchName])];
        const rows = await prisma.locations.findMany({
            where: { AND: [publicCountryFilter, { OR: names.flatMap(name => [
                { city: { contains: name } }, { district: { contains: name } },
                { province: { contains: name } }, { name: { contains: name } }
            ]) }] },
            select: { city: true, district: true, province: true, region: true, name: true }, take: 100
        });
        return rankLocationRows(rows || [], actualName)[0] || null;
    } catch { return null; }
}
function locationSource(row) { return { type: 'location', id: String(row.id), title: row.name, url: `/explore?locationId=${encodeURIComponent(row.id)}`, kind: 'Dữ liệu địa điểm công khai' }; }
function placePayload(row) { return { id: String(row.id), name: row.name, address: row.address, rating: row.rating, category: row.category, region: row.region, city: row.city, province: row.province }; }
async function findPublicPlaces(question, context, fields = {}) {
    const place = extractPlace(question) || context.place;
    const terms = fields.area || place || question.replace(/[^\p{L}\p{N}\s-]/gu, ' ').trim().split(/\s+/).slice(0, 4).join(' ');
    const city = normalizedText(fields.city, 120);
    const province = normalizedText(fields.province, 120);
    const category = normalizedText(fields.category, 80);
    const placeName = normalizedText(fields.placeName, 120);
    if (!terms && !category && !placeName) return [];
    try {
        const areaFilters = terms ? [{ name: { contains: terms } }, { address: { contains: terms } }, { city: { contains: terms } }, { district: { contains: terms } }, { province: { contains: terms } }, { region: { contains: terms } }] : [];
        const cityFilters = city ? [{ city: { contains: city } }, { province: { contains: city } }, { region: { contains: city } }] : [];
        const provinceFilters = province ? [{ province: { contains: province } }, { region: { contains: province } }] : [];
        const categoryFilters = category ? [{ category: { contains: category } }, { subcategory: { contains: category } }] : [];
        const nameFilters = placeName ? [{ name: { contains: placeName } }] : [];
        const geographicFilters = [];
        if (areaFilters.length) geographicFilters.push({ OR: areaFilters });
        if (cityFilters.length) geographicFilters.push({ OR: cityFilters });
        if (provinceFilters.length) geographicFilters.push({ OR: provinceFilters });
        const contentFilters = [...categoryFilters, ...nameFilters];
        if (!geographicFilters.length) geographicFilters.push({ OR: contentFilters });
        else if (!contentFilters.length) geographicFilters.push({ OR: areaFilters });
        else geographicFilters.push({ OR: contentFilters });
        const rows = await prisma.locations.findMany({ where: { AND: [publicCountryFilter, ...geographicFilters] }, select: { id: true, name: true, address: true, city: true, district: true, province: true, region: true, category: true, description: true, estimated_cost: true, suggested_duration: true, rating: true, image_url: true, tags: true }, take: 30 });
        return rows.sort((a, b) => Number(b.rating ?? -1) - Number(a.rating ?? -1)).slice(0, 6);
    } catch { return []; }
}
export function distanceKm(latitude1, longitude1, latitude2, longitude2) {
    if ([latitude1, longitude1, latitude2, longitude2].some(value => value == null || value === '')) return null;
    const values = [latitude1, longitude1, latitude2, longitude2].map(Number);
    if (values.some(value => !Number.isFinite(value))) return null;
    const [lat1, lon1, lat2, lon2] = values;
    const radians = value => value * Math.PI / 180;
    const deltaLat = radians(lat2 - lat1);
    const deltaLon = radians(lon2 - lon1);
    const a = Math.sin(deltaLat / 2) ** 2 + Math.cos(radians(lat1)) * Math.cos(radians(lat2)) * Math.sin(deltaLon / 2) ** 2;
    return 6371 * 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
}
export function normalizedSearchText(value) { return normalizeLocationText(value).replace(/[^a-z0-9\s]/g, ' ').replace(/\s+/g, ' ').trim(); }
export function candidateHasAlias(row, query) {
    const wanted = normalizedSearchText(query);
    const raw = row.raw_json;
    const values = [];
    const collect = value => {
        if (typeof value === 'string') values.push(value);
        else if (Array.isArray(value)) value.forEach(collect);
        else if (value && typeof value === 'object') Object.entries(value).forEach(([key, item]) => { if (/alias|alternate|alternative|name/i.test(key)) collect(item); });
    };
    collect(raw);
    return values.some(value => normalizedSearchText(value) === wanted);
}
async function findLandmarkCandidates(query) {
    if (!query) return [];
    try {
        const rows = await prisma.locations.findMany({
            where: { AND: [publicCountryFilter, { OR: [{ name: { contains: query } }, { address: { contains: query } }, { city: { contains: query } }, { district: { contains: query } }, { province: { contains: query } }, { region: { contains: query } }] }] },
            select: { id: true, name: true, address: true, city: true, district: true, province: true, region: true, latitude: true, longitude: true, raw_json: true },
            take: 50
        });
        const wanted = normalizedSearchText(query);
        return (rows || []).filter(row => normalizedSearchText(row.name) === wanted || candidateHasAlias(row, query) || [row.address, row.city, row.district, row.province, row.region].some(value => normalizedSearchText(value).includes(wanted)));
    } catch { return []; }
}
export function nearbyPlaceRadiusKm() {
    const configured = Number(process.env.ASSISTANT_NEARBY_RADIUS_KM);
    return Number.isFinite(configured) && configured > 0 ? configured : 5;
}
async function findNearbyPlaces(anchor, fields = {}, question = '') {
    if (!anchor) return { kind: 'missing', rows: [] };
    const exact = anchor.exactCandidates || [];
    if (exact.length > 1) return { kind: 'ambiguous', candidates: exact, rows: [] };
    if (!exact.length) {
        const rows = await findPublicPlaces(question, {}, { area: anchor.query, category: fields.category, placeName: fields.placeName });
        return { kind: 'area', rows: rows.map(row => ({ ...row, distanceKm: null })) };
    }
    const landmark = exact[0];
    const latitude = Number(landmark.latitude);
    const longitude = Number(landmark.longitude);
    if (!Number.isFinite(latitude) || !Number.isFinite(longitude)) return { kind: 'missing-coordinates', landmark, rows: [] };
    const administrative = [landmark.city, landmark.province, landmark.region].filter(Boolean);
    if (!administrative.length) return { kind: 'missing-administrative-data', landmark, rows: [] };
    try {
        const rows = await prisma.locations.findMany({
            where: { AND: [publicCountryFilter, { OR: administrative.flatMap(value => [{ city: { contains: value } }, { province: { contains: value } }, { region: { contains: value } }]) }] },
            select: { id: true, name: true, address: true, city: true, district: true, province: true, region: true, category: true, description: true, estimated_cost: true, suggested_duration: true, rating: true, image_url: true, tags: true, latitude: true, longitude: true },
            take: 500
        });
        const radiusKm = nearbyPlaceRadiusKm();
        const nearby = rows.filter(row => String(row.id) !== String(landmark.id)).map(row => ({ ...row, distanceKm: distanceKm(latitude, longitude, row.latitude, row.longitude) })).filter(row => row.distanceKm != null && row.distanceKm <= radiusKm).sort((a, b) => a.distanceKm - b.distanceKm || Number(b.rating ?? -1) - Number(a.rating ?? -1)).slice(0, 6);
        return { kind: 'landmark', landmark, rows: nearby };
    } catch { return { kind: 'error', landmark, rows: [] }; }
}
async function findAreaParents(area) {
    if (!area) return [];
    try {
        const rows = await prisma.locations.findMany({
            where: { AND: [publicCountryFilter, { district: { contains: area } }] },
            select: { city: true, province: true },
            take: 50
        });
        const seen = new Set();
        return (rows || []).map(row => ({ city: normalizedText(row.city, 120), province: normalizedText(row.province, 120) }))
            .filter(row => row.city || row.province)
            .filter(row => { const key = `${row.city || ''}|${row.province || ''}`.toLowerCase(); if (seen.has(key)) return false; seen.add(key); return true; });
    } catch { return []; }
}
function comparableAreaLabel(value) {
    return normalizeLocationText(value).replace(/^(tp\.?|thanh pho)\s+/, '').replace(/\bhcm\b/g, 'ho chi minh').replace(/\bsai gon\b/g, 'ho chi minh');
}
export function areaParentMatches(requested, candidate) {
    if (!requested || !candidate) return false;
    const wanted = comparableAreaLabel(requested);
    const actual = comparableAreaLabel(candidate);
    return wanted === actual || wanted.includes(actual) || actual.includes(wanted);
}
async function findIndoorPlaces(place) {
    try {
        return await prisma.locations.findMany({ where: { AND: [publicCountryFilter, { OR: [{ city: { contains: place } }, { province: { contains: place } }, { region: { contains: place } }] }, { OR: [{ category: { contains: 'museum' } }, { category: { contains: 'mall' } }, { category: { contains: 'indoor' } }, { name: { contains: 'bảo tàng' } }, { name: { contains: 'trung tâm thương mại' } }] }] }, select: { id: true, name: true, address: true, rating: true, category: true }, take: 5 });
    } catch { return []; }
}
async function findPublicPlans(question, context) {
    const destination = extractPlace(question) || context.place;
    try {
        const posts = await prisma.trip_posts.findMany({ where: { kind: 'trip', ...(destination ? { destination: { contains: destination } } : {}) }, select: { id: true, title: true, destination: true, content: true, itinerary_snapshot: true, created_at: true, _count: { select: { comments: true, ratings: true } }, ratings: { select: { rating: true } } }, orderBy: { id: 'desc' }, take: 40 });
        return posts.map(post => { const ratings = post.ratings.map(item => item.rating).filter(Number.isFinite); const average = ratings.length ? ratings.reduce((sum, value) => sum + value, 0) / ratings.length : null; const popularity = (post._count.comments || 0) + (post._count.ratings || 0); return { ...post, average, popularity }; }).sort((a, b) => ((b.average ?? -1) - (a.average ?? -1)) || (b.popularity - a.popularity) || (Number(b.id) - Number(a.id))).slice(0, 5);
    } catch { return []; }
}
function sourceForPlan(post) { return { type: 'plan', id: String(post.id), title: post.title, url: `/community?post=${encodeURIComponent(post.id)}`, kind: 'Bản tin công khai' }; }
function formatPlaceAnswer(rows) {
    if (!rows.length) return { answer: 'Mình chưa tìm thấy địa điểm công khai phù hợp trong cơ sở dữ liệu. Bạn có thể cho biết khu vực hoặc tiêu chí cụ thể hơn không?', sources: [] };
    const lines = rows.map(row => `• ${row.name}: ${row.category || 'địa điểm công khai'}${row.rating != null ? `, đánh giá ${Number(row.rating).toFixed(1)}/5` : ', chưa có đánh giá xác minh'}`);
    return { answer: `Mình tìm được các địa điểm phù hợp:\n${lines.join('\n')}\n\nĐây là dữ liệu công khai; chi phí, giờ mở cửa và thời gian di chuyển chưa được xác minh nếu bản ghi không có các trường đó.`, sources: rows.map(locationSource), places: rows.map(placePayload) };
}
function formatNearbyAnswer(search, query) {
    if (search.kind === 'ambiguous') {
        return { answer: `Mình tìm thấy nhiều mốc cùng tên “${query}”. Bạn muốn chọn mốc nào?\n${search.candidates.slice(0, 5).map(row => `• ${row.name} — ${row.city || row.province || row.address || 'chưa có thông tin khu vực'}`).join('\n')}`, sources: [], places: [], needsClarification: true };
    }
    if (search.kind === 'missing' || search.kind === 'missing-coordinates') return { answer: `Mình chưa xác minh được mốc “${query}” trong dữ liệu công khai${search.kind === 'missing-coordinates' ? ' vì bản ghi thiếu tọa độ' : ''}. Bạn có thể cung cấp địa danh khác không?`, sources: [], places: [], needsClarification: true };
    if (search.kind === 'missing-administrative-data' || search.kind === 'error') return { answer: `Bản ghi công khai của mốc “${query}” chưa có đủ thông tin khu vực để tìm địa điểm gần đó. Bạn có thể chọn một mốc khác không?`, sources: [], places: [], needsClarification: true };
    if (!search.rows.length) return { answer: `Mình chưa tìm thấy địa điểm công khai phù hợp gần “${query}” trong phạm vi tra cứu. Bạn có muốn mở rộng phạm vi không?`, sources: [], places: [] };
    const lines = search.rows.map(row => `• ${row.name} — ${row.category || 'địa điểm công khai'}${row.distanceKm != null ? `, cách khoảng ${row.distanceKm.toFixed(1)} km` : ''}`);
    return { answer: `Mình tìm được các địa điểm công khai gần “${query}”:\n${lines.join('\n')}\n\nMình đã xác minh mốc và ưu tiên kết quả trong phạm vi lân cận; chi phí và giờ mở cửa chỉ được nêu khi bản ghi có dữ liệu.`, sources: search.rows.map(locationSource), places: search.rows.map(placePayload) };
}
function formatBudgetFeasibility(rows, destination, budget) {
    if (!rows.length) return { answer: `Mình chưa tìm thấy đủ địa điểm công khai ở ${destination} để đánh giá chuyến đi dưới ${budget.toLocaleString('vi-VN')} đồng. Chi phí di chuyển và thời lượng vẫn chưa có dữ liệu xác minh.`, sources: [] };
    const selected = rows.slice(0, 5);
    return { answer: `Có thể phù hợp cho chuyến đi một mình ở ${destination} dưới khoảng ${budget.toLocaleString('vi-VN')} đồng nếu chuyến ngắn và điểm xuất phát gần. Mình chưa tính được chi phí di chuyển, ăn uống hoặc lưu trú vì còn thiếu nơi xuất phát và thời lượng.\n\n${selected.map(row => `• ${row.name}: ${row.category || 'điểm tham quan'}${row.rating != null ? `, đánh giá ${Number(row.rating).toFixed(1)}/5` : ', chưa có đánh giá xác minh'}`).join('\n')}`, sources: selected.map(locationSource), places: selected.map(placePayload) };
}
function formatPlanAnswer(posts) {
    if (!posts.length) return { answer: 'Bản tin chưa có kế hoạch công khai phù hợp. Mình có thể tạo một lịch trình tham khảo nếu bạn cho biết số ngày, ngân sách và sở thích.', sources: [] };
    return { answer: `Mình tìm thấy ${posts.length} kế hoạch công khai phù hợp, đã ưu tiên độ phù hợp rồi đến đánh giá và tín hiệu phổ biến:\n${posts.map(post => `• ${post.title} — ${post.destination}${post.average != null ? `, ${post.average.toFixed(1)}/5` : ', chưa có đủ dữ liệu đánh giá'} (${post.popularity} tín hiệu tương tác)`).join('\n')}\n\nCác kế hoạch trên là nội dung trong Bản tin; hãy kiểm tra chi tiết trước khi sao chép.`, sources: posts.map(sourceForPlan), plans: posts.map(post => ({ id: String(post.id), title: post.title, destination: post.destination, rating: post.average, popularity: post.popularity })) };
}
function formatOneDaySuggestion(rows, destination) {
    if (!rows.length) return { answer: `Mình chưa tìm thấy đủ địa điểm công khai ở ${destination} để ghép lịch trình một ngày. Bạn có thể cho biết thêm sở thích (biển, ẩm thực, văn hoá hoặc check-in) không?`, sources: [] };
    const selected = rows.slice(0, 4);
    return { answer: `Gợi ý tham khảo cho 1 ngày ở ${destination}, dựa trên các địa điểm công khai trong hệ thống:\n• Buổi sáng: ${selected[0].name}\n• Buổi trưa/đầu chiều: ${selected[1]?.name || 'chọn một địa điểm ăn uống gần điểm buổi sáng'}\n• Buổi chiều: ${selected[2]?.name || selected[0].name}\n• Buổi tối: ${selected[3]?.name || 'chọn hoạt động phù hợp sở thích'}\n\nĐây là lịch trình tham khảo do trợ lý tổng hợp; hãy kiểm tra thời gian mở cửa, chi phí và khoảng cách trong trang chi tiết.`, sources: selected.map(locationSource), places: selected.map(placePayload) };
}
function formatPlanClarification(rows, destination) {
    const selected = rows.slice(0, 4);
    const placesText = selected.length
        ? `\n\nMột vài địa điểm công khai có thể tham khảo:\n${selected.map(row => `• ${row.name}: ${row.category || 'địa điểm tham quan'}${row.rating != null ? `, đánh giá ${Number(row.rating).toFixed(1)}/5` : ', chưa có đánh giá xác minh'}`).join('\n')}`
        : '';
    return {
        answer: `Mình chưa tìm thấy kế hoạch công khai phù hợp cho ${destination}. Bạn dự định đi mấy ngày? Nếu là chuyến trong ngày, mình có thể ghép lịch trình từ dữ liệu địa điểm công khai.${placesText}`,
        sources: selected.map(locationSource),
        places: selected.map(placePayload)
    };
}
function formatSeasonAnswer(place) {
    return { answer: `Mình chưa có dữ liệu mùa du lịch công khai đủ tin cậy để khẳng định tháng cụ thể cho ${place}. Mình không nên tự đặt ra tháng phù hợp. Nếu bạn cho biết khoảng thời gian dự kiến, mình có thể kiểm tra dự báo thời tiết trong phạm vi API hoặc tìm kế hoạch công khai tương ứng.`, sources: [] };
}
async function answerWeather(question, session, fields = {}) {
    const place = fields.place || session.context.place;
    const dateRange = fields.dateRange || session.context.dateRange || null;
    const date = fields.date || session.context.date || null;
    const hour = fields.hour ?? session.context.hour ?? 12;
    const deviceLocation = session.context.deviceLocation;
    if (!place && !deviceLocation) return { answer: 'Bạn muốn xem thời tiết ở địa điểm nào? Mình sẽ dùng vị trí hiện tại nếu bạn cấp quyền.', context: session.context };
    if (!date) return { answer: `Bạn muốn xem thời tiết ở ${place || 'vị trí hiện tại'} vào ngày nào? Có thể ghi “hôm nay”, “ngày mai” hoặc ngày YYYY-MM-DD.`, context: { ...session.context, place } };
    // An explicit place always wins over device coordinates; device location is only
    // a fallback when the user did not name a place.
    const resolved = place ? await resolvePlace(place) : { ...deviceLocation, name: 'vị trí hiện tại' };
    if (!resolved) return { answer: `Mình chưa xác định được địa điểm “${place}”. Hãy ghi rõ tên thành phố hoặc tỉnh.`, context: { ...session.context, place, date } };
    try {
        const { data } = await axios.get(`${process.env.PYTHON_AI_URL || 'http://localhost:8001'}/api/weather/forecast`, { params: { lat: resolved.latitude, lon: resolved.longitude, date, hour }, timeout: 12000 });
        const weather = { city: repairLocationDisplay(data.city || resolved.name), date: data.date || date, hour: data.hour ?? hour, condition: data.condition, temp: data.temp, rainMm: data.rain_mm, forecastAt: data.forecast_at, source: data.source, url: data.source_url || data.sourceUrl || 'https://openweathermap.org/forecast5' };
        let actualAdministrativeArea = null;
        let relationship = place && weather.city ? weatherLocationRelationship(place, weather.city) : 'unknown';
        if (place && weather.city && relationship !== 'same') {
            actualAdministrativeArea = await resolveWeatherAdministrativeArea(weather.city);
            relationship = weatherLocationRelationship(place, weather.city, actualAdministrativeArea || {});
        }
        if (place && weather.city && relationship !== 'same') {
            if (relationship === 'different') {
                const actualParent = [actualAdministrativeArea?.city, actualAdministrativeArea?.province]
                    .find(value => value && locationKey(value) !== locationKey(weather.city));
                return { answer: `API trả về dự báo cho ${weather.city}${actualParent ? `, ${actualParent}` : ''}, không thuộc ${place}. Mình không dùng dự báo khác khu vực này.`, context: { ...session.context, place, date }, weatherError: true };
            }
            return { answer: `Mình chưa xác minh được ${weather.city} có thuộc ${place} hay không nên chưa dùng dự báo. Bạn vui lòng nhập rõ tỉnh/thành phố hoặc quận/huyện cần tra cứu.`, context: { ...session.context, place, date }, weatherError: true, needsClarification: true };
        }
        const parentName = actualAdministrativeArea
            ? [actualAdministrativeArea.city, actualAdministrativeArea.province].find(value => value && locationKey(value) !== locationKey(weather.city) && locationKey(value) === locationKey(place))
            : null;
        weather.locationLabel = [weather.city, parentName].filter(Boolean).join(', ');
        const rangeText = dateRange ? ` trong khoảng ${dateRange.start} đến ${dateRange.end}` : '';
        const rainy = Number(weather.rainMm) > 0 || /mưa/i.test(weather.condition || '');
        const indoor = rainy ? await findIndoorPlaces(place || resolved.name) : [];
        const indoorText = rainy && indoor.length ? `\n\nKhung thời gian này có dấu hiệu mưa. Bạn có thể tham khảo hoạt động trong nhà: ${indoor.map(item => item.name).join(', ')}. Đây là gợi ý tham khảo; chỉ xác nhận giờ mở cửa nếu bản ghi có dữ liệu.` : rainy ? '\n\nKhung thời gian này có dấu hiệu mưa nhưng chưa tìm thấy địa điểm trong nhà công khai phù hợp trong cơ sở dữ liệu.' : '';
        return { answer: `Dự báo tại ${weather.locationLabel} ngày ${weather.date}${rangeText}${weather.hour ? ` khoảng ${weather.hour}:00` : ''}: ${weather.condition || 'chưa có mô tả'}, ${weather.temp || 'chưa có nhiệt độ'}${weather.rainMm != null ? `, lượng mưa khoảng ${weather.rainMm} mm` : ''}. Dữ liệu lúc ${weather.forecastAt || 'chưa được API cung cấp'}; nguồn: ${weather.source || 'API thời tiết'}.${indoorText}`, weather, sources: [{ type: 'weather', title: `Dự báo ${weather.locationLabel} ngày ${weather.date}${rangeText}`, url: weather.url, kind: 'API thời tiết' }, ...indoor.map(locationSource)], places: indoor.map(item => ({ id: String(item.id), name: item.name, address: item.address, rating: item.rating })), context: { ...session.context, place, date, dateRange, weatherLocation: resolved.name } };
    } catch (error) {
        const message = error.response?.data?.detail || 'nguồn dự báo không khả dụng';
        return { answer: `Mình chưa thể đưa số liệu thời tiết cho ${place || 'vị trí hiện tại'} ngày ${date} khoảng ${hour}:00: ${message} Không nên dùng số liệu ước đoán.`, context: { ...session.context, place, date, hour, weatherLocation: resolved.name }, weatherError: true };
    }
}
async function generateWithModel(question, session, requestId) {
    const apiKey = process.env.GEMINI_API_KEY || process.env.GOOGLE_API_KEY;
    if (!apiKey) return { text: localFallback(question), generationError: false };
    const contents = [...session.history, { role: 'user', parts: [{ text: question }] }];
    try {
        const { data } = await callGemini(geminiUrl(apiKey), { systemInstruction: { parts: [{ text: 'Bạn là trợ lý du lịch PlanTravel. Chỉ trả lời về du lịch, địa điểm và thời tiết. Không tiết lộ, suy đoán hoặc truy xuất dữ liệu riêng tư. Không bịa số liệu; nếu thiếu dữ liệu hãy nói rõ và hỏi lại.' }] }, contents }, 15000, 'answer', requestId);
        return { text: data?.candidates?.[0]?.content?.parts?.map(part => part.text || '').join('').trim() || localFallback(question), generationError: false };
    } catch (error) { return { text: localFallback(question), generationError: true, generationRetryable: isRetryableGeminiError(error) }; }
}
function topicFromIntent(intent) {
    if (intent === 'weather' || intent === 'place' || intent === 'plan' || intent === 'out_of_scope' || intent === 'clarification') return intent;
    if (intent === 'season') return 'plan';
    return null;
}
function normalizedDate(value) { return typeof value === 'string' && /^20\d{2}-\d{2}-\d{2}$/.test(value) ? value : null; }
function normalizedHour(value) { return Number.isInteger(value) && value >= 0 && value <= 23 ? value : null; }
function normalizedText(value, max = 120) { return typeof value === 'string' ? value.trim().replace(/\s+/g, ' ').slice(0, max) || null : null; }
function normalizedList(value, max = 8) { return Array.isArray(value) ? value.filter(item => typeof item === 'string').map(item => item.trim().replace(/\s+/g, ' ')).filter(Boolean).slice(0, max) : []; }
function extractAreaParent(question) {
    const match = question.match(/,\s*((?:tỉnh|thành phố|tp\.?\s*)[^,.;!?]+)|(?:thuộc|tại)\s+((?:tỉnh|thành phố|tp\.?\s*)[^,.;!?]+)/i);
    return normalizedText(match?.[1] || match?.[2]);
}
function isUnqualifiedAdministrativeArea(area) { return /^(?:quận|huyện|thị xã|thành phố)\s+[^,.;!?]+$/i.test(String(area || '').trim()); }
function parsePlaceThreshold(value, withUnit = false) {
    if (!value || !Number.isFinite(value.amount) || value.amount < 0
        || !['lt', 'lte', 'gt', 'gte', 'eq'].includes(value.operator)) return null;
    const threshold = { amount: value.amount, operator: value.operator, required: value.required !== false };
    if (withUnit) {
        threshold.currency = normalizedText(value.currency, 8)?.toUpperCase() || null;
        threshold.unit = normalizedText(value.unit, 32)?.toLowerCase() || null;
    }
    return threshold;
}
function parseAnalysis(text) {
    try {
        const json = text.match(/\{[\s\S]*\}/)?.[0];
        const value = JSON.parse(json);
        const topic = topicFromIntent(value.topic) || topicFromIntent(value.intent);
        if (!topic) return null;
        const raw = value.fields && typeof value.fields === 'object' ? value.fields : value;
        const legacyIntent = value.intent === 'season' ? 'season' : topic;
        const fields = topic === 'weather'
            ? { place: sanitizeAnalyzedPlace(raw.place), date: normalizedDate(raw.date), dateRange: raw.dateRange && typeof raw.dateRange === 'object' ? { start: normalizedDate(raw.dateRange.start), end: normalizedDate(raw.dateRange.end) } : null, hour: normalizedHour(raw.hour), missing: normalizedList(raw.missing || value.missing, 5) }
            : topic === 'place'
                ? {
                    area: normalizedText(raw.area),
                    city: normalizedText(raw.city || raw.parentCity),
                    province: normalizedText(raw.province || raw.parentProvince),
                    landmarkQuery: normalizedText(raw.landmarkQuery || raw.landmark || raw.nearbyTarget),
                    landmarkAddress: normalizedText(raw.landmarkAddress),
                    spatialRelation: ['near', 'inside'].includes(raw.spatialRelation) ? raw.spatialRelation : null,
                    placeName: normalizedText(raw.placeName, 120),
                    category: normalizedText(raw.category, 80),
                    purpose: normalizedText(raw.purpose, 160),
                    criteria: normalizedList(raw.criteria),
                    requiredCriteria: normalizedList(raw.requiredCriteria),
                    budgets: (Array.isArray(raw.budgets) ? raw.budgets : []).slice(0, 8)
                        .map(value => parsePlaceThreshold(value, true)).filter(Boolean),
                    rating: parsePlaceThreshold(raw.rating),
                    preferHighRating: raw.preferHighRating === true,
                    missing: normalizedList(raw.missing || value.missing, 5)
                }
                : { destination: normalizedText(raw.destination || raw.place), departure: normalizedText(raw.departure), startDate: normalizedDate(raw.startDate || raw.date), totalDays: Number.isInteger(raw.totalDays) && raw.totalDays > 0 && raw.totalDays <= 365 ? raw.totalDays : null, travelerCount: Number.isInteger(raw.travelerCount) && raw.travelerCount > 0 && raw.travelerCount <= 100 ? raw.travelerCount : null, budget: Number.isFinite(raw.budget) ? raw.budget : null, budgetPerPerson: Number.isFinite(raw.budgetPerPerson) ? raw.budgetPerPerson : null, interests: normalizedList(raw.interests), selectedPlaces: normalizedList(raw.selectedPlaces), missing: normalizedList(raw.missing || value.missing, 5) };
        return { topic, intent: legacyIntent, fields, place: fields.place || fields.area || fields.destination || null, date: fields.date || fields.startDate || null, hour: fields.hour ?? null, budget: fields.budget ?? null, travelerCount: fields.travelerCount ?? null, departure: fields.departure || null, missing: fields.missing };
    } catch { return null; }
}
const placeAnalysisInstructions = [
    'Với search_place, dùng location cho khu vực cần tìm; tách city và province khi người dùng nêu rõ. category là loại nơi muốn tìm, preferences là ưu tiên, description là yêu cầu/mục đích bằng lời tự nhiên.',
    'Khi người dùng muốn tìm quanh một mốc, đặt spatialRelation=near và landmark chỉ chứa tên mốc. Dùng inside khi họ muốn tìm bên trong một khu vực.',
    'Với câu hỏi địa điểm thiếu khu vực hoặc loại nơi, hỏi một câu ngắn thay vì đoán.',
    'Không tự tạo tọa độ, ID, tên địa điểm hoặc dữ liệu riêng. Để null khi chưa xác định.'
].join(' ');

async function analyzeQuestion(question, session, requestId, manualPlaceSearch = false) {
    const safeFailure = (retryable = true) => ({ ...friendlyAnalysisFailure(retryable), fields: {}, manualPlaceSearch });
    const apiKey = process.env.GEMINI_API_KEY || process.env.GOOGLE_API_KEY;
    if (!apiKey) return safeFailure(false);
    try {
        const { data } = await callGemini(geminiUrl(apiKey), {
            systemInstruction: { parts: [{ text: `${assistantAnalysisPrompt}\n${placeAnalysisInstructions}${manualPlaceSearch ? ' This message came from the itinerary place finder; classify the request semantically and ask for a destination/category if missing.' : ''}` }] },
            contents: [...session.history.slice(-6), { role: 'user', parts: [{ text: question }] }],
            generationConfig: { responseMimeType: 'application/json', responseSchema: assistantAnalysisSchema, temperature: 0.1, maxOutputTokens: 500 }
        }, 8000, 'analysis', requestId);
        const parsed = parseAssistantAnalysis(data?.candidates?.[0]?.content?.parts?.map(part => part.text || '').join(''));
        return parsed || safeFailure(true);
    } catch (error) { return safeFailure(isRetryableGeminiError(error)); }
}
export async function analyzeManualPlaceQuery(question) {
    assertInput(question);
    const analysis = await analyzeQuestion(question, { history: [] }, null, true);
    if (analysis.analysisError) throw { status: 503, message: 'Chưa thể phân tích mô tả. Vui lòng thử lại.' };
    return analysis;
}
async function processAssistant(req, question, incomingContext = {}, requestId = null) {
    assertInput(question);
    const session = getSession(keyFor(req));
    session.context = { ...session.context, ...safeContext(incomingContext) };
    const text = question.trim();
    if (session.count >= 60 && session.windowUntil > Date.now()) throw { status: 429, code: 'ASSISTANT_RATE_LIMITED', message: 'Bạn đã dùng hết lượt trợ lý trong thời gian ngắn. Vui lòng thử lại sau.' };
    if (session.windowUntil <= Date.now()) { session.count = 0; session.windowUntil = Date.now() + 60 * 60 * 1000; }
    session.count += 1;
    const analysis = await analyzeQuestion(text, session, requestId);
    if (analysis.analysisError) return {
        answer: analysis.clarification || 'Mình chưa phân tích chắc yêu cầu nên chưa tra cứu dữ liệu. Bạn có thể nói rõ muốn tìm địa điểm, xem thời tiết hay lập lịch trình không?',
        outOfScope: false, session: req.user ? 'account' : 'temporary', context: session.context,
        analysis: { intent: 'clarification', confidence: 0 }, sources: [], places: [], plans: [], weather: null,
        weatherError: false, needsClarification: true, analysisError: true, retryable: Boolean(analysis.analysisRetryable), requestId: requestId || null
    };
    if (analysis.intent === 'out_of_scope') return { answer: OUT_OF_SCOPE, outOfScope: true, session: req.user ? 'account' : 'temporary', sources: [] };
    const fields = analysis.fields || {};
    if (analysis.confidence < 0.55 || analysis.needsClarification || analysis.intent === 'clarification') {
        const question = analysis.clarifyingQuestion || 'Bạn muốn tìm địa điểm, xem thời tiết hay lập lịch trình? Nếu cần tra cứu, hãy cho mình biết tỉnh/thành phố.';
        session.context = { ...session.context, pendingAssistantIntent: analysis.intent, pendingAssistantFields: fields };
        return { answer: question, outOfScope: false, session: req.user ? 'account' : 'temporary', context: session.context, analysis: { intent: analysis.intent, confidence: analysis.confidence }, sources: [], places: [], plans: [], weather: null, needsClarification: true, analysisError: false, requestId: requestId || null };
    }
    const location = fields.place || analysis.location || analysis.destination || analysis.city || analysis.province;
    if (location) session.context.place = location;
    if (analysis.date) session.context.date = analysis.date;
    if (analysis.dateRange) session.context.dateRange = analysis.dateRange;
    if (analysis.hour != null) session.context.hour = analysis.hour;
    if (analysis.departure) session.context.departure = analysis.departure;
    if (analysis.durationDays) session.context.totalDays = analysis.durationDays;
    if (analysis.travelerCount) session.context.travelerCount = analysis.travelerCount;
    if (analysis.budget != null) session.context.budget = analysis.budget;
    let result;
    if (analysis.semanticIntent === 'add_place') {
        result = { answer: 'Mình đã hiểu bạn muốn thêm địa điểm. Hãy chọn chuyến đi và ngày trong giao diện để xác nhận trước khi lưu.', sources: [], places: [], needsClarification: true };
    }
    else if (analysis.intent === 'weather') {
        const weatherPlace = fields.place || session.context.place;
        const weatherDate = fields.date || session.context.date;
        if (!weatherPlace && !session.context.deviceLocation) {
            result = { answer: 'Bạn muốn xem thời tiết ở tỉnh/thành phố nào? Hãy nhập tên cụ thể để mình tra cứu.', context: session.context, needsClarification: true };
        } else if (!weatherDate) {
            result = { answer: `Bạn muốn xem thời tiết ở ${weatherPlace || 'vị trí hiện tại'} vào ngày nào?`, context: session.context, needsClarification: true };
        } else result = await answerWeather(text, session, { ...fields, place: weatherPlace, date: weatherDate });
    }
    else if (analysis.intent === 'place') {
        const previousSearch = session.context.placeSearch || {};
        const fields = {
            ...previousSearch,
            ...(analysis.fields || {}),
            area: analysis.fields?.area || analysis.location || analysis.city || analysis.province || previousSearch.area || null,
            city: analysis.fields?.city || analysis.city || previousSearch.city || null,
            province: analysis.fields?.province || previousSearch.province || null,
            landmarkQuery: analysis.fields?.landmarkQuery || analysis.landmark || previousSearch.landmarkQuery || null,
            spatialRelation: analysis.fields?.spatialRelation || analysis.spatialRelation || previousSearch.spatialRelation || null,
            category: analysis.fields?.category && !isGenericPlaceCategory(analysis.fields.category)
                ? analysis.fields.category
                : (analysis.category || previousSearch.category || null),
            purpose: analysis.fields?.purpose || analysis.description || previousSearch.purpose || null,
            criteria: analysis.fields?.criteria?.length ? analysis.fields.criteria : (analysis.preferences?.length ? analysis.preferences : (previousSearch.criteria || []))
        };
        session.context.placeSearch = fields;
        const area = normalizedText(fields.area);
        if (area && (fields.city || fields.province)) {
            const parents = await findAreaParents(area);
            const matchedParent = parents.find(parent => (fields.city && areaParentMatches(fields.city, parent.city)) || (fields.province && areaParentMatches(fields.province, parent.province)));
            if (matchedParent) {
                fields.city = matchedParent.city || fields.city;
                fields.province = matchedParent.province || fields.province;
                session.context.placeSearch = fields;
            }
        }
        if (!fields.area && !fields.landmarkQuery && !session.context.place) {
            result = { answer: 'Bạn muốn tìm loại địa điểm nào và ở tỉnh/thành phố nào? Cho mình tên khu vực cụ thể nhé.', sources: [], places: [], needsClarification: true };
        } else if (fields.spatialRelation === 'near' && fields.landmarkQuery) {
            const candidates = await findLandmarkCandidates(fields.landmarkQuery);
            const wanted = normalizedSearchText(fields.landmarkQuery);
            const exactCandidates = candidates.filter(row => normalizedSearchText(row.name) === wanted || candidateHasAlias(row, fields.landmarkQuery));
            result = formatNearbyAnswer(await findNearbyPlaces({ query: fields.landmarkQuery, exactCandidates }, fields, text), fields.landmarkQuery);
        } else if (isUnqualifiedAdministrativeArea(area) && !fields.city && !fields.province) {
            const parents = await findAreaParents(area);
            const parent = parents.length === 1 ? parents[0] : null;
            const parentLabel = parent?.city || parent?.province;
            result = {
                answer: parentLabel
                    ? `Bạn muốn tìm chỗ ${fields.purpose || 'địa điểm'} ở ${area}, ${parentLabel} phải không? Mình đã giữ yêu cầu${session.context.date ? ` cho ngày ${session.context.date}` : ''}; hãy xác nhận khu vực để mình tra cứu.`
                    : `Bạn đang nói đến ${area} thuộc tỉnh hoặc thành phố nào? Mình đã giữ yêu cầu ${fields.purpose || 'tìm địa điểm'}${session.context.date ? ` cho ngày ${session.context.date}` : ''} để tra cứu sau khi bạn xác nhận.`,
                sources: [],
                places: [],
                needsClarification: true
            };
        } else {
            result = formatPlaceAnswer(await findPublicPlaces(text, session.context, fields));
        }
    }
    else if (analysis.intent === 'plan') {
        if (!analysis.destination && !session.context.place) result = { answer: 'Bạn muốn lập hoặc điều chỉnh lịch trình ở tỉnh/thành phố nào?', sources: [], places: [], needsClarification: true };
        else if (analysis.semanticIntent === 'regenerate_plan') result = { answer: 'Mình đã hiểu bạn muốn tạo lại kế hoạch. Hãy mở chuyến đi cần chỉnh sửa để xác nhận kế hoạch đích trước khi thay đổi.', sources: [], places: [], needsClarification: true };
        else if (analysis.preferences?.includes('season')) result = formatSeasonAnswer(session.context.place || analysis.destination || 'điểm đến này');
        else if (analysis.budget != null && (session.context.place || analysis.destination)) result = formatBudgetFeasibility(await findPublicPlaces(text, session.context), session.context.place || analysis.destination, analysis.budget);
        else {
            const plans = await findPublicPlans(text, session.context);
            if (plans.length) result = formatPlanAnswer(plans);
            else if (analysis.durationDays || analysis.semanticIntent === 'create_itinerary' || analysis.semanticIntent === 'regenerate_plan') result = formatOneDaySuggestion(await findPublicPlaces(text, session.context), session.context.place || analysis.destination || 'điểm đến');
            else result = formatPlanClarification(await findPublicPlaces(text, session.context), session.context.place || analysis.destination || 'điểm đến');
        }
    }
    else {
        const generated = await generateWithModel(text, session, requestId);
        result = { answer: generated.text, generationError: generated.generationError, sources: [] };
    }
    if (analysis.topic === 'plan') {
        const planningDefaults = {
            destination: session.context.place || analysis.destination || null,
            departure: session.context.departure || null,
            startDate: session.context.date || null,
            budget: analysis.budget ?? null,
            travelerCount: analysis.travelerCount ?? null,
            totalDays: analysis.durationDays ?? null,
            needsDuration: !analysis.durationDays,
            needsDeparture: !session.context.departure
        };
        if (planningDefaults.needsDeparture) result.answer += '\n\nĐể ước tính quãng đường và chi phí hợp lý hơn, bạn dự định xuất phát từ đâu?';
        result.planningDefaults = planningDefaults;
    }
    session.context = result.context || session.context;
    if (result.generationError) result.answer += '\n\nLưu ý: phần soạn câu trả lời AI đang tạm thời không khả dụng. Bạn có thể thử lại lượt này.';
    session.history.push({ role: 'user', parts: [{ text }] }, { role: 'model', parts: [{ text: result.answer }] });
    session.history = session.history.slice(-MAX_HISTORY);
    session.expiresAt = Date.now() + 30 * 60 * 1000;
    return { answer: result.answer, outOfScope: false, session: req.user ? 'account' : 'temporary', context: session.context, analysis: { topic: analysis.topic, fields: analysis.fields }, sources: result.sources || [], places: result.places || [], plans: result.plans || [], weather: result.weather || null, weatherError: Boolean(result.weatherError), planningDefaults: result.planningDefaults || null, needsClarification: Boolean(result.needsClarification), analysisError: Boolean(analysis.analysisError), generationError: Boolean(result.generationError), retryable: Boolean(analysis.analysisRetryable || result.generationRetryable), requestId: requestId || null };
}
export async function askAssistant(req, question, incomingContext = {}, requestId = null) {
    const sessionKey = keyFor(req);
    const dedupKey = requestKey(sessionKey, requestId);
    cleanRequestCache();
    if (!dedupKey) return processAssistant(req, question, incomingContext, requestId);
    const cached = assistantCompleted.get(dedupKey);
    if (cached) return cached.result;
    if (assistantInFlight.has(dedupKey)) return assistantInFlight.get(dedupKey);
    const task = processAssistant(req, question, incomingContext, requestId)
        .then(result => {
            if (!result.retryable) assistantCompleted.set(dedupKey, { result, expiresAt: Date.now() + 10 * 60 * 1000 });
            return result;
        })
        .finally(() => assistantInFlight.delete(dedupKey));
    assistantInFlight.set(dedupKey, task);
    return task;
}
export const assistantInternals = { geminiModel: GEMINI_MODEL, weatherLocationMatches, normalizeLocationText, repairLocationDisplay, rankLocationRows, extractDate, extractDateRange, extractPlace, extractDurationDays, extractHour, extractBudget, extractTravelerCount, extractDeparture, safeContext, inScope, formatPlanAnswer, formatOneDaySuggestion, formatSeasonAnswer, formatBudgetFeasibility, parseAnalysis };
