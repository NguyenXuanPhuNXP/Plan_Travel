import axios from 'axios';
import prisma from '../config/db.js';

const OUT_OF_SCOPE = 'Câu hỏi này nằm ngoài phạm vi hỗ trợ của trợ lý du lịch PlanTravel.';
const MAX_QUESTION_LENGTH = 1000;
const MAX_HISTORY = 8;
const sessions = new Map();
const knownPlaces = {
    'đà lạt': { latitude: 11.9404, longitude: 108.4583 }, 'da lat': { latitude: 11.9404, longitude: 108.4583 },
    'đà nẵng': { latitude: 16.0544, longitude: 108.2022 }, 'da nang': { latitude: 16.0544, longitude: 108.2022 },
    'hội an': { latitude: 15.8801, longitude: 108.338 }, 'hoi an': { latitude: 15.8801, longitude: 108.338 },
    'phú quốc': { latitude: 10.2899, longitude: 103.984 }, 'phu quoc': { latitude: 10.2899, longitude: 103.984 },
    'hà nội': { latitude: 21.0278, longitude: 105.8342 }, 'ha noi': { latitude: 21.0278, longitude: 105.8342 },
    'hồ chí minh': { latitude: 10.8231, longitude: 106.6297 }, 'sài gòn': { latitude: 10.8231, longitude: 106.6297 }, 'ho chi minh': { latitude: 10.8231, longitude: 106.6297 }
};

const travelTerms = /du lịch|đi chơi|đi đâu|địa điểm|thời tiết|mưa|nắng|nhiệt độ|đà lạt|đà nẵng|hội an|phú quốc|hà nội|hồ chí minh|sài gòn|ăn uống|lịch trình|tham quan|khách sạn|mùa nào|cuối tuần/i;
const blockedTerms = /chính trị|bầu cử|vũ khí|hack|mật khẩu|chẩn đoán bệnh|đầu tư chứng khoán|cờ bạc/i;

function keyFor(req) { return req.user?.id ? `user:${req.user.id}` : `ip:${req.ip || 'unknown'}`; }
function getSession(key) {
    const current = sessions.get(key);
    if (current && current.expiresAt > Date.now()) return current;
    const next = { history: [], context: {}, expiresAt: Date.now() + 30 * 60 * 1000, count: 0, windowUntil: Date.now() + 60 * 60 * 1000 };
    sessions.set(key, next);
    return next;
}
function assertInput(question) {
    if (typeof question !== 'string' || !question.trim() || question.length > MAX_QUESTION_LENGTH) {
        throw { status: 400, code: 'INVALID_ASSISTANT_INPUT', message: 'Câu hỏi phải có từ 1 đến 1000 ký tự.' };
    }
}
function inScope(question) { return travelTerms.test(question) && !blockedTerms.test(question); }
function localFallback(question) {
    if (/thời tiết|mưa|nắng|nhiệt độ/i.test(question)) return 'Mình cần tên địa điểm và ngày/giờ cụ thể để kiểm tra thời tiết thực tế. Bạn muốn xem thời tiết ở đâu?';
    if (/đi đâu|địa điểm|lịch trình/i.test(question)) return 'Bạn cho mình biết địa điểm đến, số ngày và sở thích nhé. Mình sẽ gợi ý các điểm phù hợp trong lịch trình.';
    return 'Mình có thể hỗ trợ lịch trình, địa điểm và thời tiết phục vụ du lịch tại Việt Nam.';
}
function isWeatherQuestion(question) { return /thời tiết|mưa|nắng|nhiệt độ|dự báo/i.test(question); }
function extractDate(question) {
    const iso = question.match(/\b(20\d{2}-\d{2}-\d{2})\b/)?.[1];
    if (iso) return iso;
    const now = new Date();
    if (/ngày mai|mai/i.test(question)) now.setDate(now.getDate() + 1);
    else if (/cuối tuần/i.test(question)) { const daysUntilSaturday = (6 - now.getDay() + 7) % 7 || 7; now.setDate(now.getDate() + daysUntilSaturday); }
    else if (!/hôm nay|hom nay/i.test(question)) return null;
    return `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(now.getDate()).padStart(2, '0')}`;
}
function extractPlace(question) {
    const lower = question.toLowerCase();
    return Object.keys(knownPlaces).sort((a, b) => b.length - a.length).find(place => lower.includes(place)) || null;
}
async function resolvePlace(place) {
    if (!place) return null;
    const fallback = knownPlaces[place];
    try {
        const pattern = `%${place}%`;
        const rows = await prisma.$queryRaw`SELECT latitude, longitude, city, province, region, name FROM locations WHERE name LIKE ${pattern} OR city LIKE ${pattern} OR province LIKE ${pattern} OR region LIKE ${pattern} LIMIT 1`;
        const row = rows?.[0];
        if (row) return { latitude: Number(row.latitude), longitude: Number(row.longitude), name: row.city || row.province || row.region || row.name || place };
    } catch { /* known place fallback remains useful when the catalog is unavailable */ }
    return fallback ? { ...fallback, name: place } : null;
}
async function answerWeather(question, session) {
    const place = extractPlace(question) || session.context.place;
    const date = extractDate(question) || session.context.date;
    const hasCoordinates = Number.isFinite(Number(session.context.latitude)) && Number.isFinite(Number(session.context.longitude));
    if (!place && !hasCoordinates) return { answer: 'Bạn muốn xem thời tiết ở địa điểm nào? Mình sẽ dùng vị trí hiện tại nếu bạn cấp quyền.', context: session.context };
    if (!date) return { answer: `Bạn muốn xem thời tiết ở ${place} vào ngày nào? Có thể ghi “hôm nay”, “ngày mai” hoặc ngày YYYY-MM-DD.`, context: { ...session.context, place } };
    const resolved = hasCoordinates
        ? { latitude: Number(session.context.latitude), longitude: Number(session.context.longitude), name: place || 'vị trí hiện tại' }
        : await resolvePlace(place);
    if (!resolved) return { answer: `Mình chưa xác định được địa điểm “${place}”. Hãy ghi rõ tên thành phố hoặc tỉnh.`, context: { ...session.context, place, date } };
    try {
        const { data } = await axios.get(`${process.env.PYTHON_AI_URL || 'http://localhost:8001'}/api/weather/forecast`, { params: { lat: resolved.latitude, lon: resolved.longitude, date }, timeout: 12000 });
        return { answer: `Dự báo tại ${data.city || resolved.name} ngày ${date}: ${data.condition}, ${data.temp}, lượng mưa khoảng ${data.rain_mm} mm. Dữ liệu lúc ${data.forecast_at}; nguồn: ${data.source}.`, context: { place, date, latitude: resolved.latitude, longitude: resolved.longitude } };
    } catch (error) {
        const message = error.response?.data?.detail || 'nguồn dự báo không khả dụng';
        return { answer: `Mình chưa thể đưa số liệu thời tiết cho ${place} ngày ${date}: ${message} Không nên dùng số liệu ước đoán.`, context: { place, date, latitude: resolved.latitude, longitude: resolved.longitude } };
    }
}
async function generateWithModel(question, session) {
    const apiKey = process.env.GEMINI_API_KEY || process.env.GOOGLE_API_KEY;
    if (!apiKey) return localFallback(question);
    const contents = [...session.history, { role: 'user', parts: [{ text: question }] }];
    try {
        const { data } = await axios.post(`https://generativelanguage.googleapis.com/v1beta/models/gemini-2.0-flash:generateContent?key=${encodeURIComponent(apiKey)}`, {
            systemInstruction: { parts: [{ text: 'Bạn là trợ lý du lịch PlanTravel. Chỉ trả lời về du lịch, địa điểm và thời tiết phục vụ du lịch. Không bịa số liệu thời tiết; nếu thiếu dữ liệu hãy hỏi lại.' }] },
            contents
        }, { timeout: 15000 });
        return data?.candidates?.[0]?.content?.parts?.map(part => part.text || '').join('').trim() || localFallback(question);
    } catch {
        return localFallback(question);
    }
}

export async function askAssistant(req, question, incomingContext = {}) {
    assertInput(question);
    if (!inScope(question)) return { answer: OUT_OF_SCOPE, outOfScope: true, session: req.user ? 'account' : 'temporary' };
    const session = getSession(keyFor(req));
    session.context = { ...session.context, ...(incomingContext && typeof incomingContext === 'object' ? incomingContext : {}) };
    if (session.count >= 60 && session.windowUntil > Date.now()) throw { status: 429, code: 'ASSISTANT_RATE_LIMITED', message: 'Bạn đã dùng hết lượt trợ lý trong thời gian ngắn. Vui lòng thử lại sau.' };
    if (session.windowUntil <= Date.now()) { session.count = 0; session.windowUntil = Date.now() + 60 * 60 * 1000; }
    session.count += 1;
    if (isWeatherQuestion(question)) {
        const result = await answerWeather(question.trim(), session);
        session.context = result.context || session.context;
        session.history.push({ role: 'user', parts: [{ text: question.trim() }] }, { role: 'model', parts: [{ text: result.answer }] });
        session.history = session.history.slice(-MAX_HISTORY);
        session.expiresAt = Date.now() + 30 * 60 * 1000;
        return { answer: result.answer, outOfScope: false, session: req.user ? 'account' : 'temporary', context: session.context };
    }
    const answer = await generateWithModel(question.trim(), session);
    session.history.push({ role: 'user', parts: [{ text: question.trim() }] }, { role: 'model', parts: [{ text: answer }] });
    session.history = session.history.slice(-MAX_HISTORY);
    session.expiresAt = Date.now() + 30 * 60 * 1000;
    return { answer, outOfScope: false, session: req.user ? 'account' : 'temporary', context: session.context };
}

export { OUT_OF_SCOPE };
