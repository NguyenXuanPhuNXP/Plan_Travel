import test from 'node:test';
import assert from 'node:assert/strict';
import axios from 'axios';
import prisma from '../src/config/db.js';
import { askAssistant, analyzeManualPlaceQuery } from '../src/services/assistantService.js';
import { assistantInternals, OUT_OF_SCOPE } from '../src/services/assistantService.js';
import { assistantAnalysisSchema, parseAssistantAnalysis } from '../src/services/assistantLanguage.js';

function semanticOutput(intent, values = {}) {
  return JSON.stringify({ intent, destination: null, location: null, city: null, province: null, date: null, dateRange: null, time: null, durationDays: null, travelerCount: null, budget: null, preferences: [], description: null, departure: null, category: null, landmark: null, spatialRelation: null, confidence: 0.95, needsClarification: false, clarifyingQuestion: null, ...values });
}

test('assistant context accepts device coordinates only with explicit permission', () => {
  assert.deepEqual(assistantInternals.safeContext({ deviceLocation: { latitude: 16, longitude: 108 } }), {});
  assert.deepEqual(assistantInternals.safeContext({ locationPermissionGranted: true, deviceLocation: { lat: 16, lng: 108 }, place: 'Đà Nẵng' }), {
    place: 'Đà Nẵng', deviceLocation: { latitude: 16, longitude: 108 }
  });
});

test('assistant treats follow-up travel questions as in scope when context is known', () => {
  assert.equal(assistantInternals.inScope('Ở đó có quán hải sản nào?', { place: 'đà nẵng' }), true);
  assert.equal(assistantInternals.inScope('Giúp tôi bẻ mật khẩu email', {}), false);
  assert.match(OUT_OF_SCOPE, /du lịch/i);
});

test('public plan ranking keeps missing ratings after rated plans', () => {
  const result = assistantInternals.formatPlanAnswer([
    { id: 1n, title: 'Kế hoạch B', destination: 'Đà Nẵng', average: 4.5, popularity: 1 },
    { id: 2n, title: 'Kế hoạch A', destination: 'Đà Nẵng', average: null, popularity: 20 }
  ]);
  assert.match(result.answer, /Kế hoạch B/);
  assert.equal(result.sources[0].url, '/community?post=1');
  assert.match(result.answer, /chưa có đủ dữ liệu đánh giá/);
});

test('explicit Tây Ninh wins over stale conversation context and weather request keeps the date/hour', async () => {
  const originalFindMany = prisma.locations.findMany;
  const originalGet = axios.get;
  let request;
  prisma.locations.findMany = async ({ where }) => {
    if (where?.AND?.length === 3) return [];
    return [{ latitude: 11.31, longitude: 106.1, city: 'Tây Ninh', province: 'Tây Ninh', region: 'Đông Nam Bộ', name: 'Tây Ninh' }];
  };
  axios.get = async (_url, config) => {
    request = config;
    return { data: { city: 'Tây Ninh', date: config.params.date, hour: config.params.hour, condition: 'trời quang', temp: '29°C', rain_mm: 0, forecast_at: '2026-12-11T12:00:00+07:00', source: 'mock-weather' } };
  };
  try {
    const result = await askAssistant({ ip: 'assistant-tay-ninh-regression' }, 'Thời tiết Tây Ninh, ngày mai', { place: 'Đà Nẵng', locationPermissionGranted: true, deviceLocation: { latitude: 10.95, longitude: 106.82 } });
    assert.equal(request.params.lat, 11.31);
    assert.equal(request.params.lon, 106.1);
    assert.equal(request.params.hour, 12);
    assert.equal(result.weather.city, 'Tây Ninh');
    assert.equal(result.context.place, 'tây ninh');
    assert.match(result.answer, /Tây Ninh/i);
  } finally {
    prisma.locations.findMany = originalFindMany;
    axios.get = originalGet;
  }
});

test('date and hour extraction are deterministic for relative weather queries', () => {
  const fixedNow = new Date('2026-12-10T16:30:00+07:00');
  assert.equal(assistantInternals.extractDate('ngày mai', fixedNow), '2026-12-11');
  assert.equal(assistantInternals.extractDate('hôm nay', fixedNow), '2026-12-10');
  assert.equal(assistantInternals.extractHour('ngày mai lúc 18 giờ'), 18);
  assert.equal(assistantInternals.extractPlace('Thời tiết Tây Ninh, ngày mai'), 'tây ninh');
  assert.equal(assistantInternals.extractHour('mai lúc 3 giờ chiều Tây Ninh'), 15);
  assert.deepEqual(assistantInternals.extractDateRange('cuối tuần này', fixedNow), { start: '2026-12-12', end: '2026-12-13' });
  assert.equal(assistantInternals.extractBudget('chi phí khoảng 1 triệu'), 1000000);
  assert.equal(assistantInternals.extractTravelerCount('đi một mình'), 1);
  assert.equal(assistantInternals.extractDeparture('xuất phát từ Thành phố Hồ Chí Minh'), 'Thành phố Hồ Chí Minh');
});

test('location normalization ignores case, accents and repeated whitespace', () => {
  assert.equal(assistantInternals.normalizeLocationText('  ĐÀ   LẠT  '), 'da lat');
  assert.equal(assistantInternals.repairLocationDisplay('Ðà Lạt'), 'Đà Lạt');
  assert.equal(assistantInternals.weatherLocationMatches('đà lạt', 'Đà Lạt'), true);
  assert.equal(assistantInternals.weatherLocationMatches('đà lạt', 'Ðà Lạt'), true);
  assert.equal(assistantInternals.weatherLocationMatches('  Đà   Lạt  ', 'ĐÀ LẠT'), true);
  assert.equal(assistantInternals.weatherLocationMatches('Đà Lạt', 'Hội An'), false);
});

test('fallback place extraction keeps the location separate from place-question wording', () => {
  assert.equal(assistantInternals.extractPlace('Ngày mai Đà Lạt có mưa không?'), 'đà lạt');
  assert.equal(assistantInternals.extractPlace('Ở Đà Lạt có chỗ nào đẹp để check-in?'), 'đà lạt');
  assert.equal(assistantInternals.extractPlace('Đà Lạt có chỗ nào chụp ảnh đẹp?'), 'đà lạt');
  assert.equal(assistantInternals.extractPlace('Nếu trời mưa ở Đà Lạt thì nên đi đâu?'), 'đà lạt');
  assert.equal(assistantInternals.extractDurationDays('Lên lịch đi Vũng Tàu một ngày cho một người.'), 1);
  assert.equal(assistantInternals.extractPlace('Gợi ý vài quán ăn ở Đà Lạt.'), 'đà lạt');
});

test('weather parsing strips relative time and weather wording before location lookup', () => {
  assert.equal(assistantInternals.extractPlace('Đà Nẵng'), 'đà nẵng');
  assert.equal(assistantInternals.extractPlace('Đà Nẵng ngày mai'), 'đà nẵng');
  assert.equal(assistantInternals.extractPlace('Đà Nẵng ngày mai có mưa không'), 'đà nẵng');
  assert.equal(assistantInternals.extractPlace('Hà Nội'), 'hà nội');
  assert.equal(assistantInternals.extractPlace('Hà Nội ngày mai có mưa không'), 'hà nội');
  assert.equal(assistantInternals.extractPlace('Da Nang ngay mai co mua khong'), 'da nang');
  assert.equal(assistantInternals.extractPlace('Atlantis ngày mai có mưa không'), 'atlantis');
  assert.equal(assistantInternals.extractPlace('ngày mai có mưa không'), null);
});

test('weather flow resolves only the extracted city and rejects an unrelated upstream city', async () => {
  const originalPost = axios.post;
  const originalFindMany = prisma.locations.findMany;
  const originalGet = axios.get;
  const requests = [];
  axios.post = async () => ({ status: 200, data: { candidates: [{ content: { parts: [{ text: semanticOutput('weather', { location: 'Đà Nẵng', date: '2026-12-19' }) }] } }] } });
  prisma.locations.findMany = async ({ where }) => {
    if (where?.AND?.length === 2) return [{ latitude: 16.0544, longitude: 108.2022, city: 'Đà Nẵng', province: 'Đà Nẵng', region: 'Miền Trung', name: 'Đà Nẵng' }];
    return [];
  };
  axios.get = async (_url, config) => {
    requests.push(config);
    return { data: { city: 'Ap Ba', date: config.params.date, hour: 12, condition: 'mưa', temp: '25°C', rain_mm: 1, forecast_at: '2026-12-18T12:00:00+07:00', source: 'mock-weather' } };
  };
  try {
    const result = await askAssistant({ ip: 'assistant-weather-city-extraction' }, 'Đà Nẵng ngày mai có mưa không');
    assert.equal(requests.length, 1);
    assert.equal(requests[0].params.lat, 16.0544);
    assert.equal(requests[0].params.lon, 108.2022);
    assert.equal(result.weather, null);
    assert.match(result.answer, /chưa khớp|chưa tìm|tỉnh\/thành phố/i);
  } finally {
    axios.post = originalPost;
    prisma.locations.findMany = originalFindMany;
    axios.get = originalGet;
  }
});

test('Gemini receives the semantic JSON schema and returns natural-language intents and fields', async () => {
  const originalPost = axios.post;
  const answers = [
    ['Mai ở Hà Nội mưa không nhỉ?', semanticOutput('weather', { location: 'Hà Nội', date: '2026-12-19', time: '15:00' })],
    ['kiếm mấy quán ăn ngon quanh Dinh Độc Lập coi', semanticOutput('search_place', { location: 'TP.HCM', city: 'TP.HCM', landmark: 'Dinh Độc Lập', spatialRelation: 'near', category: 'quán ăn', preferences: ['ngon'] })],
    ['lên lịch chill hai ngày cho nhóm ba đứa ở Đà Lạt, tầm bốn triệu', semanticOutput('create_itinerary', { destination: 'Đà Lạt', durationDays: 2, travelerCount: 3, budget: 4000000, preferences: ['nghỉ dưỡng'] })]
  ];
  const requests = [];
  axios.post = async (_url, body) => {
    requests.push(body);
    return { status: 200, data: { candidates: [{ content: { parts: [{ text: answers[requests.length - 1][1] }] } }] } };
  };
  try {
    const weather = await analyzeManualPlaceQuery(answers[0][0]);
    const nearby = await analyzeManualPlaceQuery(answers[1][0]);
    const plan = await analyzeManualPlaceQuery(answers[2][0]);
    assert.equal(requests.length, 3);
    assert.equal(requests[0].generationConfig.responseMimeType, 'application/json');
    assert.deepEqual(requests[0].generationConfig.responseSchema.required, assistantAnalysisSchema.required);
    assert.equal(weather.semanticIntent, 'weather');
    assert.equal(weather.location, 'Hà Nội');
    assert.equal(weather.date, '2026-12-19');
    assert.equal(nearby.semanticIntent, 'search_place');
    assert.equal(nearby.landmark, 'Dinh Độc Lập');
    assert.equal(nearby.spatialRelation, 'near');
    assert.equal(plan.semanticIntent, 'create_itinerary');
    assert.equal(plan.destination, 'Đà Lạt');
    assert.equal(plan.durationDays, 2);
    assert.equal(plan.travelerCount, 3);
    assert.equal(plan.budget, 4000000);
  } finally { axios.post = originalPost; }
});

test('missing or failed semantic analysis never calls weather or location services', async () => {
  const originalKey = process.env.GEMINI_API_KEY;
  const originalGoogleKey = process.env.GOOGLE_API_KEY;
  const originalPost = axios.post;
  const originalGet = axios.get;
  const originalFindMany = prisma.locations.findMany;
  let businessCalls = 0;
  delete process.env.GEMINI_API_KEY;
  delete process.env.GOOGLE_API_KEY;
  axios.get = async () => { businessCalls += 1; throw new Error('weather must not run'); };
  prisma.locations.findMany = async () => { businessCalls += 1; throw new Error('location search must not run'); };
  try {
    const result = await askAssistant({ ip: 'assistant-no-language-model' }, 'mai giup toi xem mua o dn');
    assert.equal(result.needsClarification, true);
    assert.match(result.answer, /AI|diễn đạt lại|tra cứu/i);
    assert.equal(businessCalls, 0);
  } finally {
    axios.post = originalPost;
    axios.get = originalGet;
    prisma.locations.findMany = originalFindMany;
    if (originalKey === undefined) delete process.env.GEMINI_API_KEY; else process.env.GEMINI_API_KEY = originalKey;
    if (originalGoogleKey === undefined) delete process.env.GOOGLE_API_KEY; else process.env.GOOGLE_API_KEY = originalGoogleKey;
  }
});

test('uncertain places and add-place requests ask or wait for confirmation without business lookups', async () => {
  const originalPost = axios.post;
  const originalGet = axios.get;
  const originalFindMany = prisma.locations.findMany;
  let mode = 'uncertain';
  let businessCalls = 0;
  axios.post = async () => ({ status: 200, data: { candidates: [{ content: { parts: [{ text: mode === 'uncertain'
    ? semanticOutput('weather', { location: 'Atlantis', confidence: 0.32, needsClarification: true, clarifyingQuestion: 'Bạn muốn tra cứu tỉnh/thành phố nào?' })
    : semanticOutput('add_place', { destination: 'Đà Nẵng' }) }] } }] } });
  axios.get = async () => { businessCalls += 1; throw new Error('weather lookup must not run'); };
  prisma.locations.findMany = async () => { businessCalls += 1; throw new Error('place lookup must not run'); };
  try {
    const unclear = await askAssistant({ ip: 'assistant-uncertain-place' }, 'Thời tiết ở Atlanits ngày mai?', {}, 'uncertain-place');
    assert.equal(unclear.needsClarification, true);
    assert.match(unclear.answer, /tỉnh\/thành phố/i);
    assert.equal(businessCalls, 0);
    mode = 'add';
    const add = await askAssistant({ ip: 'assistant-add-place-confirmation' }, 'Thêm chỗ này vào chuyến đi Đà Nẵng', {}, 'add-place');
    assert.match(add.answer, /chọn chuyến đi và ngày/i);
    assert.equal(businessCalls, 0);
  } finally { axios.post = originalPost; axios.get = originalGet; prisma.locations.findMany = originalFindMany; }
});

test('location ranking rejects partial substring candidates', () => {
  const rows = [
    { city: 'Ap Ba', province: 'Long An', name: 'Ap Ba' },
    { city: 'Hà Nội', province: 'Hà Nội', name: 'Hà Nội' }
  ];
  assert.equal(assistantInternals.rankLocationRows(rows, 'Hà Nội')[0].city, 'Hà Nội');
  assert.deepEqual(assistantInternals.rankLocationRows(rows.slice(0, 1), 'Hà Nội'), []);
  assert.equal(assistantInternals.rankLocationRows([{ city: 'TP Đà Nẵng', name: 'Điểm tham quan' }], 'Đà Nẵng')[0].city, 'TP Đà Nẵng');
});

test('assistant does not use the retired hard-coded Gemini model', () => {
  assert.notEqual(assistantInternals.geminiModel, 'gemini-2.0-flash');
  assert.match(assistantInternals.geminiModel, /^gemini-/);
});

test('analysis schema separates topic selection from topic-specific fields', () => {
  const weather = assistantInternals.parseAnalysis('{"topic":"weather","fields":{"place":null,"date":"2026-12-11","dateRange":null,"hour":15,"missing":["place"]}}');
  assert.equal(weather.topic, 'weather');
  assert.equal(weather.fields.place, null);
  assert.equal(weather.fields.date, '2026-12-11');
  assert.equal(weather.fields.hour, 15);
  const place = assistantInternals.parseAnalysis('{"topic":"place","fields":{"area":"Quận 1","city":"TP.HCM","placeName":null,"category":"quán cà phê","purpose":"check-in","criteria":["góc chụp ảnh"],"missing":[]}}');
  assert.equal(place.topic, 'place');
  assert.equal(place.fields.area, 'Quận 1');
  assert.equal(place.fields.category, 'quán cà phê');
  const plan = assistantInternals.parseAnalysis('{"topic":"plan","fields":{"destination":"Đà Lạt","departure":null,"startDate":"2026-12-11","totalDays":2,"travelerCount":1,"budget":1000000,"budgetPerPerson":null,"interests":[],"selectedPlaces":[],"missing":["departure"]}}');
  assert.equal(plan.topic, 'plan');
  assert.equal(plan.fields.totalDays, 2);
  assert.equal(plan.fields.budget, 1000000);
});

test('semantic analysis parser validates the unified schema and preserves semantic intents', () => {
  const shape = Object.fromEntries(assistantAnalysisSchema.required.map(key => [key, null]));
  Object.assign(shape, { intent: 'weather', preferences: [], spatialRelation: null, confidence: 0.94, needsClarification: false, time: '15:00', date: '2026-12-19', location: 'Hà Nội' });
  const parsed = parseAssistantAnalysis(JSON.stringify(shape));
  assert.equal(parsed.intent, 'weather');
  assert.equal(parsed.semanticIntent, 'weather');
  assert.equal(parsed.fields.place, 'Hà Nội');
  assert.equal(parsed.hour, 15);
  assert.equal(parseAssistantAnalysis(JSON.stringify({ ...shape, confidence: 1.1 })), null);
  assert.equal(parseAssistantAnalysis(JSON.stringify({ ...shape, unexpected: 'value' })), null);
  assert.equal(parseAssistantAnalysis(JSON.stringify({ ...shape, intent: 'weather', date: 'ngày mai' })), null);
  assert.equal(parseAssistantAnalysis(JSON.stringify({ ...shape, intent: 'add_place' })).semanticIntent, 'add_place');
  assert.equal(parseAssistantAnalysis(JSON.stringify({ ...shape, intent: 'regenerate_plan' })).semanticIntent, 'regenerate_plan');
});

test('place topic fields are validated and forwarded to the public lookup', async () => {
  const originalPost = axios.post;
  const originalFindMany = prisma.locations.findMany;
  let prompt;
  let where;
  axios.post = async (_url, body) => {
    prompt = body.systemInstruction.parts[0].text;
    return {
      status: 200,
      data: {
        candidates: [{
          content: {
            parts: [{ text: semanticOutput('search_place', { location: 'Quận 1', city: 'TP.HCM', category: 'quán cà phê', description: 'check-in', preferences: ['góc chụp ảnh'] }) }]
          }
        }]
      }
    };
  };
  prisma.locations.findMany = async args => { where = args.where; return [{ id: 88n, name: 'Cà phê công khai', category: 'quán cà phê', address: 'Quận 1', rating: 4.2 }]; };
  try {
    const result = await askAssistant({ ip: 'assistant-place-two-step-regression' }, 'Địa điểm check in ở Quận 1, TP.HCM', {}, 'turn-place-two-step');
    assert.equal(result.analysis.topic, 'place');
    assert.match(prompt, /semantic language parser/i);
    assert.match(JSON.stringify(where), /quận 1/i);
    assert.match(JSON.stringify(where), /quán cà phê/);
  } finally { axios.post = originalPost; prisma.locations.findMany = originalFindMany; }
});

test('explicit place questions do not fall into weather when Gemini misclassifies the topic', async () => {
  const originalPost = axios.post;
  const originalGet = axios.get;
  const originalFindMany = prisma.locations.findMany;
  let weatherCalls = 0;
  let lookup;
  axios.post = async () => ({
    status: 200,
    data: { candidates: [{ content: { parts: [{ text: semanticOutput('search_place', { destination: 'Đà Lạt', location: 'Đà Lạt', category: 'nhà hàng' }) }] } }] }
  });
  axios.get = async () => { weatherCalls += 1; return { data: { city: 'Đà Lạt' } }; };
  prisma.locations.findMany = async args => {
    lookup = args.where;
    return [{ id: 101n, name: 'Quán ăn công khai', city: 'Đà Lạt', category: 'ăn uống', address: 'Đà Lạt', rating: 4.3 }];
  };
  try {
    const result = await askAssistant({ ip: 'assistant-topic-switch-regression' }, 'Gợi ý vài quán ăn ở Đà Lạt.', {}, 'turn-topic-switch');
    assert.equal(weatherCalls, 0);
    assert.match(JSON.stringify(lookup), /Đà Lạt|da lat/i);
    assert.equal(result.weather, null);
    assert.equal(result.places[0].name, 'Quán ăn công khai');
    assert.doesNotMatch(result.answer, /API trả về/i);
  } finally {
    axios.post = originalPost;
    axios.get = originalGet;
    prisma.locations.findMany = originalFindMany;
  }
});

test('check-in and rain-contingency questions share the public-place flow', async () => {
  const originalKey = process.env.GEMINI_API_KEY;
  const originalGoogleKey = process.env.GOOGLE_API_KEY;
  const originalGet = axios.get;
  const originalFindMany = prisma.locations.findMany;
  let weatherCalls = 0;
  delete process.env.GEMINI_API_KEY;
  delete process.env.GOOGLE_API_KEY;
  axios.get = async () => { weatherCalls += 1; return { data: {} }; };
  prisma.locations.findMany = async ({ where }) => {
    const serialized = JSON.stringify(where);
    if (serialized.includes('museum') || serialized.includes('mall') || serialized.includes('indoor')) {
      return [{ id: 202n, name: 'Bảo tàng công khai', address: 'Đà Lạt', rating: 4.4, category: 'museum' }];
    }
    return [{ id: 201n, name: 'Vườn hoa công khai', address: 'Đà Lạt', city: 'Đà Lạt', rating: 4.6, category: 'tourism' }];
  };
  try {
    const req = { ip: 'assistant-place-flow-regression' };
    const checkIn = await askAssistant(req, 'Ở Đà Lạt có chỗ nào đẹp để check-in?', {}, 'turn-check-in-flow');
    const rain = await askAssistant(req, 'Nếu trời mưa ở Đà Lạt thì nên đi đâu?', {}, 'turn-rain-flow');
    assert.equal(checkIn.analysis.topic, 'place');
    assert.equal(checkIn.places[0].name, 'Vườn hoa công khai');
    assert.equal(rain.analysis.topic, 'place');
    assert.equal(rain.places[0].name, 'Bảo tàng công khai');
    assert.equal(weatherCalls, 0);
  } finally {
    if (originalKey === undefined) delete process.env.GEMINI_API_KEY; else process.env.GEMINI_API_KEY = originalKey;
    if (originalGoogleKey === undefined) delete process.env.GOOGLE_API_KEY; else process.env.GOOGLE_API_KEY = originalGoogleKey;
    axios.get = originalGet;
    prisma.locations.findMany = originalFindMany;
  }
});

test('Vietnamese one-day plan extraction keeps Vũng Tàu, one day and one traveler', async () => {
  const originalKey = process.env.GEMINI_API_KEY;
  const originalGoogleKey = process.env.GOOGLE_API_KEY;
  const originalFindMany = prisma.locations.findMany;
  const originalPosts = prisma.trip_posts.findMany;
  delete process.env.GEMINI_API_KEY;
  delete process.env.GOOGLE_API_KEY;
  prisma.locations.findMany = async () => [{ id: 203n, name: 'Bãi biển công khai', address: 'Vũng Tàu', city: 'Vũng Tàu', rating: 4.2, category: 'nature' }];
  prisma.trip_posts.findMany = async () => [];
  try {
    const result = await askAssistant({ ip: 'assistant-vung-tau-plan-regression' }, 'Lên lịch đi Vũng Tàu một ngày cho một người.', {}, 'turn-vung-tau-plan');
    assert.equal(result.planningDefaults.destination, 'vũng tàu');
    assert.equal(result.planningDefaults.totalDays, 1);
    assert.equal(result.planningDefaults.travelerCount, 1);
  } finally {
    if (originalKey === undefined) delete process.env.GEMINI_API_KEY; else process.env.GEMINI_API_KEY = originalKey;
    if (originalGoogleKey === undefined) delete process.env.GOOGLE_API_KEY; else process.env.GOOGLE_API_KEY = originalGoogleKey;
    prisma.locations.findMany = originalFindMany;
    prisma.trip_posts.findMany = originalPosts;
  }
});

test('unqualified district asks for its parent area before listing public places', async () => {
  const originalPost = axios.post;
  const originalFindMany = prisma.locations.findMany;
  const originalGemini = process.env.GEMINI_API_KEY;
  const originalGoogle = process.env.GOOGLE_API_KEY;
  delete process.env.GEMINI_API_KEY;
  delete process.env.GOOGLE_API_KEY;
  prisma.locations.findMany = async args => {
    if (args.select?.city && args.select?.province && !args.select?.id) return [{ city: 'Thành phố Hồ Chí Minh', province: 'Hồ Chí Minh' }];
    throw new Error('place lookup must not run before area confirmation');
  };
  try {
    const result = await askAssistant({ ip: 'assistant-place-clarification-regression' }, 'Địa điểm check in ở Quận 1 ngày mai', {}, 'turn-place-clarification');
    assert.match(result.answer, /xác nhận|Quận 1/i);
    assert.match(result.answer, /check-in/i);
    assert.equal(result.places.length, 0);
    assert.equal(result.context.placeSearch.area, 'quận 1');
  } finally {
    axios.post = originalPost;
    prisma.locations.findMany = originalFindMany;
    if (originalGemini === undefined) delete process.env.GEMINI_API_KEY; else process.env.GEMINI_API_KEY = originalGemini;
    if (originalGoogle === undefined) delete process.env.GOOGLE_API_KEY; else process.env.GOOGLE_API_KEY = originalGoogle;
  }
});

test('confirmed district and city enforce geographic filters and preserve the original purpose', async () => {
  const originalPost = axios.post;
  const originalFindMany = prisma.locations.findMany;
  const originalGemini = process.env.GEMINI_API_KEY;
  const originalGoogle = process.env.GOOGLE_API_KEY;
  delete process.env.GEMINI_API_KEY;
  delete process.env.GOOGLE_API_KEY;
  const whereCalls = [];
  prisma.locations.findMany = async args => {
    whereCalls.push(args.where);
    if (args.select?.city && args.select?.province && !args.select?.id) return [{ city: 'Thành phố Hồ Chí Minh', province: 'Hồ Chí Minh' }];
    return [{ id: 91n, name: 'Điểm check-in Quận 1', address: 'Quận 1', district: 'Quận 1', city: 'Thành phố Hồ Chí Minh', province: 'Hồ Chí Minh', category: 'check-in', rating: 4.5 }];
  };
  try {
    const req = { ip: 'assistant-place-confirmation-regression' };
    await askAssistant(req, 'Địa điểm check in ở Quận 1 ngày mai', {}, 'turn-place-confirmation-1');
    const result = await askAssistant(req, 'Quận 1, TP.HCM', {}, 'turn-place-confirmation-2');
    assert.equal(result.places[0].name, 'Điểm check-in Quận 1');
    const lookup = JSON.stringify(whereCalls.at(-1));
    assert.match(lookup, /quận 1/i);
    assert.match(lookup, /hồ chí minh/i);
    assert.doesNotMatch(lookup, /Hội An|Hạ Long/i);
  } finally {
    axios.post = originalPost;
    prisma.locations.findMany = originalFindMany;
    if (originalGemini === undefined) delete process.env.GEMINI_API_KEY; else process.env.GEMINI_API_KEY = originalGemini;
    if (originalGoogle === undefined) delete process.env.GOOGLE_API_KEY; else process.env.GOOGLE_API_KEY = originalGoogle;
  }
});

test('nearby place search resolves a landmark dynamically and ranks by database coordinates', async () => {
  const originalFindMany = prisma.locations.findMany;
  const originalGemini = process.env.GEMINI_API_KEY;
  const originalGoogle = process.env.GOOGLE_API_KEY;
  delete process.env.GEMINI_API_KEY;
  delete process.env.GOOGLE_API_KEY;
  const queries = [];
  prisma.locations.findMany = async args => {
    queries.push(args);
    if (args.select?.raw_json) return [{ id: 7600n, name: 'Dinh Độc Lập', address: '135 Nam Kỳ Khởi Nghĩa', city: 'Thành phố Thủ Đức', province: null, region: null, latitude: 10.7770348, longitude: 106.695488, raw_json: null }];
    return [
      { id: 7601n, name: 'Quán gần mốc', address: 'Bến Thành', city: 'Thành phố Thủ Đức', province: null, region: null, category: 'cafe', rating: 4.8, latitude: 10.778, longitude: 106.696, distanceKm: null },
      { id: 7602n, name: 'Quán xa hơn', address: 'Bến Thành', city: 'Thành phố Thủ Đức', province: null, region: null, category: 'restaurant', rating: 4.2, latitude: 10.79, longitude: 106.71, distanceKm: null }
    ];
  };
  try {
    const result = await askAssistant({ ip: 'assistant-near-landmark-regression' }, 'Địa điểm check-in gần Dinh Độc Lập', {}, 'turn-near-landmark');
    assert.equal(result.places[0].id, '7601');
    assert.match(result.answer, /Dinh Độc Lập/i);
    assert.match(JSON.stringify(queries.at(-1).where), /Thành phố Thủ Đức/);
    assert.match(result.answer, /cách khoảng/);
  } finally {
    prisma.locations.findMany = originalFindMany;
    if (originalGemini === undefined) delete process.env.GEMINI_API_KEY; else process.env.GEMINI_API_KEY = originalGemini;
    if (originalGoogle === undefined) delete process.env.GOOGLE_API_KEY; else process.env.GOOGLE_API_KEY = originalGoogle;
  }
});

test('nearby area search uses the public administrative field without a hard-coded landmark map', async () => {
  const originalFindMany = prisma.locations.findMany;
  const originalGemini = process.env.GEMINI_API_KEY;
  const originalGoogle = process.env.GOOGLE_API_KEY;
  delete process.env.GEMINI_API_KEY;
  delete process.env.GOOGLE_API_KEY;
  const whereCalls = [];
  prisma.locations.findMany = async args => {
    whereCalls.push(args.where);
    if (args.select?.raw_json) return [{ id: 8800n, name: 'Cà phê khu vực', address: 'Thành phố Thủ Đức', city: 'Thành phố Thủ Đức', district: 'Khu phố 5', province: null, region: null, latitude: 10.75, longitude: 106.65, raw_json: null }];
    return [{ id: 8801n, name: 'Điểm công khai Thủ Đức', address: 'Thành phố Thủ Đức', city: 'Thành phố Thủ Đức', province: null, region: null, category: 'cafe', rating: 4.4 }];
  };
  try {
    const result = await askAssistant({ ip: 'assistant-near-area-regression' }, 'Địa điểm check-in gần Thủ Đức', {}, 'turn-near-area');
    assert.deepEqual(result.places.map(place => place.id), ['8801']);
    assert.match(JSON.stringify(whereCalls.at(-1)), /Thủ Đức/);
  } finally {
    prisma.locations.findMany = originalFindMany;
    if (originalGemini === undefined) delete process.env.GEMINI_API_KEY; else process.env.GEMINI_API_KEY = originalGemini;
    if (originalGoogle === undefined) delete process.env.GOOGLE_API_KEY; else process.env.GOOGLE_API_KEY = originalGoogle;
  }
});

test('nearby search reports duplicate landmarks and missing coordinates instead of guessing', async () => {
  const originalFindMany = prisma.locations.findMany;
  const originalGemini = process.env.GEMINI_API_KEY;
  const originalGoogle = process.env.GOOGLE_API_KEY;
  delete process.env.GEMINI_API_KEY;
  delete process.env.GOOGLE_API_KEY;
  let mode = 'duplicate';
  prisma.locations.findMany = async args => {
    if (args.select?.raw_json) {
      return mode === 'duplicate'
        ? [{ id: 1n, name: 'Mốc mới', city: 'Hà Nội', latitude: 1, longitude: 2, raw_json: null }, { id: 2n, name: 'Mốc mới', city: 'Đà Nẵng', latitude: 3, longitude: 4, raw_json: null }]
        : [{ id: 3n, name: 'Mốc thiếu tọa độ', city: 'Hà Nội', latitude: null, longitude: null, raw_json: null }];
    }
    return [];
  };
  try {
    const duplicate = await askAssistant({ ip: 'assistant-near-duplicate-regression' }, 'Địa điểm check-in gần Mốc mới', {}, 'turn-near-duplicate');
    assert.equal(duplicate.needsClarification, true);
    assert.match(duplicate.answer, /nhiều mốc/i);
    mode = 'missing';
    const missing = await askAssistant({ ip: 'assistant-near-missing-regression' }, 'Địa điểm check-in gần Mốc thiếu tọa độ', {}, 'turn-near-missing');
    assert.match(missing.answer, /thiếu tọa độ/i);
  } finally {
    prisma.locations.findMany = originalFindMany;
    if (originalGemini === undefined) delete process.env.GEMINI_API_KEY; else process.env.GEMINI_API_KEY = originalGemini;
    if (originalGoogle === undefined) delete process.env.GOOGLE_API_KEY; else process.env.GOOGLE_API_KEY = originalGoogle;
  }
});

test('weather accepts a known district when the API returns its administrative parent', () => {
  assert.equal(assistantInternals.weatherLocationMatches('Thủ Đức', 'Thành phố Hồ Chí Minh'), true);
  assert.equal(assistantInternals.weatherLocationMatches('Hà Nội', 'Huyện Ba Vì', { city: 'Hà Nội', province: 'Hà Nội' }), true);
  assert.equal(assistantInternals.weatherLocationMatches('Hà Nội', 'Quận Hoàn Kiếm', { city: 'Hà Nội', province: 'Hà Nội' }), true);
  assert.equal(assistantInternals.weatherLocationMatches('Đà Nẵng', 'Sơn Trà', { city: 'Đà Nẵng', province: 'Đà Nẵng' }), true);
  assert.equal(assistantInternals.weatherLocationMatches('Hà Nội', 'Ba Vì', { city: 'Đồng Nai', province: 'Đồng Nai' }), false);
  assert.equal(assistantInternals.weatherLocationMatches('Hà Nội', 'Huyện Ba Vì'), false);
  assert.equal(assistantInternals.weatherLocationMatches('Tây Ninh', 'Biên Hòa'), false);
});

test('weather accepts API district names only when public geography confirms their parent city', async () => {
  const originalPost = axios.post;
  const originalGet = axios.get;
  const originalFindMany = prisma.locations.findMany;
  const cases = [
    { requested: 'Hà Nội', actual: 'Huyện Ba Vì', city: 'Hà Nội', province: 'Hà Nội' },
    { requested: 'Hà Nội', actual: 'Quận Hoàn Kiếm', city: 'Hà Nội', province: 'Hà Nội' },
    { requested: 'Đà Nẵng', actual: 'Sơn Trà', city: 'Đà Nẵng', province: 'Đà Nẵng' },
    { requested: 'Hà Nội', actual: 'Biên Hòa', city: 'Biên Hòa', province: 'Đồng Nai', mismatch: true },
    { requested: 'Hà Nội', actual: 'Khu vực không rõ', city: null, province: null, unknown: true }
  ];
  let current;
  axios.post = async () => ({ status: 200, data: { candidates: [{ content: { parts: [{ text: semanticOutput('weather', { location: current.requested, date: '2026-12-19' }) }] } }] } });
  axios.get = async () => ({ data: { city: current.actual, date: '2026-12-19', hour: 12, condition: 'trời quang', temp: '28°C', rain_mm: 0, source: 'mock-weather' } });
  prisma.locations.findMany = async args => args.select?.latitude
    ? [{ latitude: 16, longitude: 108, city: current.requested, district: null, province: current.requested, region: null, name: current.requested }]
    : current.unknown ? [] : [{ city: current.city, district: current.actual, province: current.province, region: null, name: current.actual }];
  try {
    for (const [index, entry] of cases.entries()) {
      current = entry;
      const result = await askAssistant({ ip: `assistant-weather-admin-${index}` }, `Thời tiết ${entry.requested} ngày mai`, {}, `weather-admin-${index}`);
      if (entry.mismatch) {
        assert.equal(result.weather, null);
        assert.equal(result.weatherError, true);
        assert.match(result.answer, /không thuộc/i);
      } else if (entry.unknown) {
        assert.equal(result.weather, null);
        assert.equal(result.needsClarification, true);
        assert.match(result.answer, /chưa xác minh được/i);
      } else {
        assert.equal(result.weather.city, entry.actual);
        assert.match(result.answer, new RegExp(`Dự báo tại ${entry.actual}, ${entry.requested}`));
      }
    }
  } finally { axios.post = originalPost; axios.get = originalGet; prisma.locations.findMany = originalFindMany; }
});

test('weather location resolution ranks the requested administrative area before an unrelated first row', () => {
  const rows = [
    { city: 'Ấp Ba', district: null, province: 'Long An', region: null, name: 'Điểm A' },
    { city: 'Đà Nẵng', district: null, province: 'Đà Nẵng', region: null, name: 'Điểm B' }
  ];
  const ranked = assistantInternals.rankLocationRows(rows, 'Đà Nẵng');
  assert.equal(ranked[0].city, 'Đà Nẵng');
});

test('weather without a place uses permitted device location and defaults to today', async () => {
  const originalGet = axios.get;
  let params;
  axios.get = async (_url, config) => { params = config.params; return { data: { city: 'Vị trí hiện tại', date: params.date, hour: 12, condition: 'trời quang' } }; };
  try {
    const result = await askAssistant({ ip: 'assistant-device-weather-regression' }, 'Thời tiết thế nào?', { locationPermissionGranted: true, deviceLocation: { latitude: 10.8, longitude: 106.6 } });
    assert.ok(params, 'weather API should be called when device permission is granted');
    assert.equal(params.date, new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Ho_Chi_Minh' }).format(new Date()));
    assert.equal(params.hour, 12);
    assert.match(result.answer, /Vị trí hiện tại/);
  } finally { axios.get = originalGet; }
});

test('fallback parser keeps tomorrow as date and never sends a temporal word as place', async () => {
  const originalKey = process.env.GEMINI_API_KEY;
  const originalGoogleKey = process.env.GOOGLE_API_KEY;
  const originalGet = axios.get;
  let params;
  delete process.env.GEMINI_API_KEY;
  delete process.env.GOOGLE_API_KEY;
  axios.get = async (_url, config) => { params = config.params; return { data: { city: 'Ấp Ba', date: params.date, hour: params.hour, condition: 'trời quang' } }; };
  try {
    const result = await askAssistant({ ip: 'assistant-fallback-tomorrow-regression' }, 'thời tiết ngày mai', { locationPermissionGranted: true, deviceLocation: { latitude: 10.8, longitude: 106.6 } });
    assert.equal(assistantInternals.extractPlace('thời tiết ngày mai'), null);
    assert.equal(params.lat, 10.8);
    assert.equal(params.lon, 106.6);
    assert.equal(params.date, result.weather.date);
    assert.equal(result.context.place, undefined);
    assert.match(result.answer, /Ấp Ba/);
  } finally {
    if (originalKey === undefined) delete process.env.GEMINI_API_KEY; else process.env.GEMINI_API_KEY = originalKey;
    if (originalGoogleKey === undefined) delete process.env.GOOGLE_API_KEY; else process.env.GOOGLE_API_KEY = originalGoogleKey;
    axios.get = originalGet;
  }
});

test('AI analysis separates tomorrow and afternoon from an omitted place', async () => {
  const originalPost = axios.post;
  const originalGet = axios.get;
  let params;
  axios.post = async () => ({ data: { candidates: [{ content: { parts: [{ text: semanticOutput('weather', { date: '2099-01-02', time: '15:00', needsClarification: true, clarifyingQuestion: 'Bạn muốn xem thời tiết ở đâu?' }) }] } }] } });
  axios.get = async (_url, config) => { params = config.params; return { data: { city: 'Ấp Ba', date: config.params.date, hour: config.params.hour, condition: 'có mưa' } }; };
  try {
    const result = await askAssistant({ ip: 'assistant-ai-analysis-weather-regression' }, 'chiều hôm sau có mưa không?', { locationPermissionGranted: true, deviceLocation: { latitude: 10.8, longitude: 106.6 } });
    assert.equal(params.date, '2099-01-02');
    assert.equal(params.hour, 15);
    assert.match(result.answer, /Ấp Ba/);
  } finally { axios.post = originalPost; axios.get = originalGet; }
});

test('denied device location keeps tomorrow and asks for a place', async () => {
  const result = await askAssistant({ ip: 'assistant-denied-location-regression' }, 'thời tiết ngày mai', { locationPermissionGranted: false, deviceLocation: { latitude: 10.8, longitude: 106.6 } });
  assert.match(result.answer, /địa điểm/i);
  assert.equal(result.context.date, assistantInternals.extractDate('ngày mai'));
});

test('follow-up explicit place uses the remembered tomorrow date after location denial', async () => {
  const originalGet = axios.get;
  let params;
  axios.get = async (_url, config) => { params = config.params; return { data: { city: 'Tây Ninh', date: config.params.date, hour: 12, condition: 'trời quang' } }; };
  try {
    const req = { ip: 'assistant-followup-weather-regression' };
    await askAssistant(req, 'thời tiết ngày mai', { locationPermissionGranted: false });
    const result = await askAssistant(req, 'ở Tây Ninh ngày mai thì sao?');
    assert.equal(params.date, assistantInternals.extractDate('ngày mai'));
    assert.equal(result.context.place, 'tây ninh');
    assert.match(result.answer, /Tây Ninh/);
  } finally { axios.get = originalGet; }
});

test('weather uses one Gemini analysis call before the weather API', async () => {
  const originalPost = axios.post;
  const originalGet = axios.get;
  let geminiCalls = 0;
  let weatherParams;
  axios.post = async () => { geminiCalls += 1; return { status: 200, data: { candidates: [{ content: { parts: [{ text: semanticOutput('weather', { location: 'TP.HCM', date: '2026-12-19' }) }] } }] } }; };
  axios.get = async (_url, config) => { weatherParams = config.params; return { data: { city: 'Ấp Ba', date: config.params.date, hour: 12, condition: 'trời quang' } }; };
  try {
    const result = await askAssistant({ ip: 'assistant-one-gemini-weather-regression' }, 'thời tiết ngày mai', { locationPermissionGranted: true, deviceLocation: { latitude: 10.8, longitude: 106.6 } }, 'turn-one-gemini-weather');
    assert.equal(geminiCalls, 1);
    assert.equal(weatherParams.date, result.weather.date);
  } finally { axios.post = originalPost; axios.get = originalGet; }
});

test('two-day budget plan uses one Gemini analysis call before public data lookup', async () => {
  const originalPost = axios.post;
  const originalFindMany = prisma.locations.findMany;
  let geminiCalls = 0;
  axios.post = async () => { geminiCalls += 1; return { status: 200, data: { candidates: [{ content: { parts: [{ text: semanticOutput('create_itinerary', { destination: 'Đà Lạt', durationDays: 2, budget: 1000000, travelerCount: 1 }) }] } }] } }; };
  prisma.locations.findMany = async () => [{ id: 71n, name: 'Hồ Xuân Hương', category: 'nature', rating: 4.5, address: 'Đà Lạt' }];
  try {
    const result = await askAssistant({ ip: 'assistant-one-gemini-plan-regression' }, 'Một mình đi Đà Lạt hai ngày, ngân sách dưới 1 triệu', {}, 'turn-one-gemini-plan');
    assert.equal(geminiCalls, 1);
    assert.equal(result.planningDefaults.travelerCount, 1);
    assert.equal(result.planningDefaults.budget, 1000000);
  } finally { axios.post = originalPost; prisma.locations.findMany = originalFindMany; }
});

test('Gemini 503 retries once, then succeeds without a second analysis call', async () => {
  const originalPost = axios.post;
  const originalGet = axios.get;
  let calls = 0;
  axios.post = async () => {
    calls += 1;
    if (calls === 1) throw { response: { status: 503, headers: {} } };
    return { status: 200, data: { candidates: [{ content: { parts: [{ text: semanticOutput('weather', { location: 'TP.HCM', date: '2026-12-19' }) }] } }] } };
  };
  axios.get = async (_url, config) => ({ data: { city: 'Ấp Ba', date: config.params.date, hour: 12, condition: 'trời quang' } });
  try {
    const result = await askAssistant({ ip: 'assistant-retry-success-regression' }, 'thời tiết ngày mai', { locationPermissionGranted: true, deviceLocation: { latitude: 10.8, longitude: 106.6 } }, 'turn-retry-success');
    assert.equal(calls, 2);
    assert.equal(result.analysisError, false);
  } finally { axios.post = originalPost; axios.get = originalGet; }
});

test('Gemini 404 is treated as configuration failure and is not retried for the same request', async () => {
  const originalKey = process.env.GEMINI_API_KEY;
  const originalPost = axios.post;
  let calls = 0;
  process.env.GEMINI_API_KEY = 'test-key';
  axios.post = async () => {
    calls += 1;
    const error = new Error('model not found');
    error.response = { status: 404 };
    throw error;
  };
  try {
    const first = await askAssistant({ ip: 'assistant-404-regression' }, 'thời tiết ngày mai', { locationPermissionGranted: true, deviceLocation: { latitude: 10.8, longitude: 106.6 } }, 'turn-404');
    const second = await askAssistant({ ip: 'assistant-404-regression' }, 'thời tiết ngày mai', { locationPermissionGranted: true, deviceLocation: { latitude: 10.8, longitude: 106.6 } }, 'turn-404');
    assert.equal(calls, 1);
    assert.equal(first.retryable, false);
    assert.equal(second.answer, first.answer);
    assert.match(first.answer, /HTTP 404/);
  } finally {
    if (originalKey === undefined) delete process.env.GEMINI_API_KEY; else process.env.GEMINI_API_KEY = originalKey;
    axios.post = originalPost;
  }
});

test('continuous Gemini 503 keeps the turn retryable and does not retry the weather API', async () => {
  const originalPost = axios.post;
  const originalGet = axios.get;
  let calls = 0;
  let weatherCalls = 0;
  axios.post = async () => { calls += 1; throw { response: { status: 503, headers: {} } }; };
  axios.get = async () => { weatherCalls += 1; return { data: { city: 'Ấp Ba', date: '2099-01-02', hour: 12, condition: 'trời quang' } }; };
  try {
    const result = await askAssistant({ ip: 'assistant-retry-failure-regression' }, 'thời tiết ngày mai', { locationPermissionGranted: true, deviceLocation: { latitude: 10.8, longitude: 106.6 } }, 'turn-retry-failure');
    assert.equal(calls, 2);
    assert.equal(weatherCalls, 1);
    assert.equal(result.analysisError, true);
    assert.equal(result.retryable, true);
  } finally { axios.post = originalPost; axios.get = originalGet; }
});

test('duplicate request IDs share one in-flight Gemini task', async () => {
  const originalPost = axios.post;
  const originalGet = axios.get;
  let calls = 0;
  let release;
  const gate = new Promise(resolve => { release = resolve; });
  axios.post = async () => { calls += 1; await gate; return { status: 200, data: { candidates: [{ content: { parts: [{ text: semanticOutput('weather', { location: 'TP.HCM', date: '2026-12-19' }) }] } }] } }; };
  axios.get = async (_url, config) => ({ data: { city: 'Ấp Ba', date: config.params.date, hour: 12, condition: 'trời quang' } });
  try {
    const req = { ip: 'assistant-dedup-regression' };
    const first = askAssistant(req, 'thời tiết ngày mai', { locationPermissionGranted: true, deviceLocation: { latitude: 10.8, longitude: 106.6 } }, 'turn-dedup');
    const second = askAssistant(req, 'thời tiết ngày mai', { locationPermissionGranted: true, deviceLocation: { latitude: 10.8, longitude: 106.6 } }, 'turn-dedup');
    release();
    const [one, two] = await Promise.all([first, second]);
    assert.equal(calls, 1);
    assert.deepEqual(one, two);
  } finally { axios.post = originalPost; axios.get = originalGet; }
});

test('different request IDs represent separate sends even when the question is identical', async () => {
  const originalPost = axios.post;
  const originalGet = axios.get;
  let calls = 0;
  axios.post = async () => {
    calls += 1;
    return { status: 200, data: { candidates: [{ content: { parts: [{ text: semanticOutput('weather', { location: 'TP.HCM', date: '2026-12-19' }) }] } }] } };
  };
  axios.get = async (_url, config) => ({ data: { city: 'Ấp Ba', date: config.params.date, hour: 12, condition: 'trời quang' } });
  try {
    const req = { ip: 'assistant-distinct-send-regression' };
    const one = await askAssistant(req, 'thời tiết ngày mai', { locationPermissionGranted: true, deviceLocation: { latitude: 10.8, longitude: 106.6 } }, 'turn-distinct-1');
    const two = await askAssistant(req, 'thời tiết ngày mai', { locationPermissionGranted: true, deviceLocation: { latitude: 10.8, longitude: 106.6 } }, 'turn-distinct-2');
    assert.equal(calls, 2);
    assert.equal(one.requestId, 'turn-distinct-1');
    assert.equal(two.requestId, 'turn-distinct-2');
  } finally { axios.post = originalPost; axios.get = originalGet; }
});

test('Gemini analysis is capped at two concurrent requests', async () => {
  const originalPost = axios.post;
  let active = 0;
  let maxActive = 0;
  axios.post = async () => {
    active += 1;
    maxActive = Math.max(maxActive, active);
    await new Promise(resolve => setTimeout(resolve, 25));
    active -= 1;
    return { status: 200, data: { candidates: [{ content: { parts: [{ text: semanticOutput('weather', { location: 'TP.HCM', date: '2026-12-19' }) }] } }] } };
  };
  try {
    const req = { ip: 'assistant-concurrency-regression' };
    await Promise.all([1, 2, 3].map(index => askAssistant(req, 'thời tiết ngày mai', {}, `turn-concurrency-${index}`)));
    assert.equal(maxActive, 2);
  } finally { axios.post = originalPost; }
});

test('weather API location mismatch is not presented as the requested place', async () => {
  const originalPost = axios.post;
  const originalFindMany = prisma.locations.findMany;
  const originalGet = axios.get;
  axios.post = async () => ({ status: 200, data: { candidates: [{ content: { parts: [{ text: semanticOutput('weather', { location: 'Tây Ninh', date: '2026-12-19' }) }] } }] } });
  prisma.locations.findMany = async args => args.select?.latitude
    ? [{ latitude: 11.31, longitude: 106.1, city: 'Tây Ninh', province: 'Tây Ninh', name: 'Tây Ninh' }]
    : [{ city: 'Biên Hòa', province: 'Đồng Nai', name: 'Biên Hòa' }];
  axios.get = async () => ({ data: { city: 'Biên Hòa', date: '2026-12-11', condition: 'mưa' } });
  try {
    const result = await askAssistant({ ip: 'assistant-weather-mismatch-regression' }, 'Mai lúc 3 giờ chiều Tây Ninh có mưa không?');
    assert.equal(result.weatherError, true);
    assert.match(result.answer, /không thuộc/i);
  } finally { axios.post = originalPost; prisma.locations.findMany = originalFindMany; axios.get = originalGet; }
});

test('weather API errors are surfaced with the requested place and date', async () => {
  const originalFindMany = prisma.locations.findMany;
  const originalGet = axios.get;
  prisma.locations.findMany = async () => [{ latitude: 11.31, longitude: 106.1, city: 'Tây Ninh', province: 'Tây Ninh', name: 'Tây Ninh' }];
  axios.get = async () => { throw { response: { data: { detail: 'Ngày nằm ngoài tầm dự báo.' } } }; };
  try {
    const result = await askAssistant({ ip: 'assistant-weather-error-regression' }, 'Thời tiết Tây Ninh, ngày mai');
    assert.equal(result.weatherError, true);
    assert.match(result.answer, /Tây Ninh/i);
    assert.match(result.answer, /Ngày nằm ngoài tầm dự báo/i);
    assert.match(result.answer, /Không nên dùng số liệu ước đoán/);
  } finally {
    prisma.locations.findMany = originalFindMany;
    axios.get = originalGet;
  }
});

test('one-day and seasonal travel questions do not fall back to a generic capability message', async () => {
  const oneDay = await askAssistant({ ip: 'assistant-one-day-regression' }, 'Tôi muốn du lịch 1 ngày ở Đà Nẵng');
  assert.doesNotMatch(oneDay.answer, /Mình có thể hỗ trợ lịch trình/i);
  const season = await askAssistant({ ip: 'assistant-season-regression' }, 'Tháng nào phù hợp để đi Phú Quốc?');
  assert.doesNotMatch(season.answer, /Mình có thể hỗ trợ lịch trình/i);
  assert.match(season.answer, /dữ liệu mùa|tháng cụ thể|dự báo/i);
});

test('one-day destination without a preposition is extracted from the duration phrase', async () => {
  const originalFindMany = prisma.locations.findMany;
  const originalGemini = process.env.GEMINI_API_KEY;
  const originalGoogle = process.env.GOOGLE_API_KEY;
  delete process.env.GEMINI_API_KEY;
  delete process.env.GOOGLE_API_KEY;
  prisma.locations.findMany = async args => {
    if (args.select?.itinerary_snapshot || args.select?._count) return [];
    return [
      { id: 701n, name: 'Bãi Sau', address: 'Vũng Tàu', city: 'Vũng Tàu', province: 'Bà Rịa - Vũng Tàu', category: 'beach', rating: 4.5 },
      { id: 702n, name: 'Ngọn Hải Đăng', address: 'Vũng Tàu', city: 'Vũng Tàu', province: 'Bà Rịa - Vũng Tàu', category: 'tourism', rating: 4.2 }
    ];
  };
  try {
    const result = await askAssistant({ ip: 'assistant-vung-tau-one-day-regression' }, 'Lập kế hoạch du lịch 1 ngày Vũng Tàu', {}, 'turn-vung-tau-one-day');
    assert.equal(result.context.place, 'vũng tàu');
    assert.equal(result.planningDefaults.destination, 'vũng tàu');
    assert.match(result.answer, /Gợi ý tham khảo cho 1 ngày ở vũng tàu|lịch trình tham khảo/i);
    assert.deepEqual(result.places.map(place => place.id), ['701', '702']);
  } finally {
    prisma.locations.findMany = originalFindMany;
    if (originalGemini === undefined) delete process.env.GEMINI_API_KEY; else process.env.GEMINI_API_KEY = originalGemini;
    if (originalGoogle === undefined) delete process.env.GOOGLE_API_KEY; else process.env.GOOGLE_API_KEY = originalGoogle;
  }
});

test('solo trip request preserves tomorrow date, traveler count and estimated budget', async () => {
  const result = await askAssistant({ ip: 'assistant-solo-budget-regression' }, 'Tôi muốn du lịch một mình vào ngày mai, chi phí khoảng 1 triệu');
  assert.equal(result.planningDefaults.budget, 1000000);
  assert.equal(result.planningDefaults.travelerCount, 1);
  assert.equal(result.planningDefaults.totalDays, 1);
  assert.equal(result.planningDefaults.needsDeparture, true);
  assert.match(result.answer, /xuất phát từ đâu/i);
});

test('solo Da Lat budget question leads with feasibility and public places', async () => {
  const originalFindMany = prisma.locations.findMany;
  prisma.locations.findMany = async () => [{ id: 41n, name: 'Hồ Xuân Hương', category: 'nature', rating: 4.6, address: 'Đà Lạt' }, { id: 42n, name: 'Chợ Đà Lạt', category: 'food', rating: null, address: 'Đà Lạt' }];
  try {
    const result = await askAssistant({ ip: 'assistant-dalat-budget-regression' }, 'Một mình du lịch Đà Lạt dưới 1 triệu ổn không?');
    assert.match(result.answer, /Có thể phù hợp/i);
    assert.match(result.answer, /chưa tính được chi phí di chuyển/i);
    assert.deepEqual(result.places.map(place => place.id), ['41', '42']);
  } finally {
    prisma.locations.findMany = originalFindMany;
  }
});

test('solo destination request without duration asks for duration and keeps public place suggestions', async () => {
  const originalFindMany = prisma.locations.findMany;
  prisma.locations.findMany = async ({ where }) => {
    if (where?.AND?.some(item => item?.OR)) return [{ id: 91n, name: 'Bãi Sau', category: 'beach', rating: 4.2, address: 'Vũng Tàu' }];
    return [];
  };
  try {
    const result = await askAssistant({ ip: 'assistant-vung-tau-duration-regression' }, 'Tôi muốn đi du lịch 1 mình Vũng Tàu ngày mai');
    assert.equal(result.planningDefaults.needsDuration, true);
    assert.match(result.answer, /đi mấy ngày/i);
    assert.deepEqual(result.places.map(place => place.id), ['91']);
  } finally { prisma.locations.findMany = originalFindMany; }
});
