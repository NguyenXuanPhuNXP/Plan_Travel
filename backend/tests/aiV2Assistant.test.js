import test from 'node:test';
import assert from 'node:assert/strict';
import axios from 'axios';
import prisma from '../src/config/db.js';
import { askAssistantV2, aiV2AssistantInternals } from '../src/services/aiV2AssistantService.js';

test('PlanTravel assistant bridge calls local triage before local answer generation', async () => {
  const originalPost = axios.post;
  const calls = [];
  axios.post = async (url, body) => {
    calls.push({ url, body });
    if (url.endsWith('/assistant/triage')) return { data: { inScope: true, intent: 'system_help', place: null, date: null, missing: [] } };
    if (url.endsWith('/assistant/respond')) return { data: { inScope: true, intent: 'system_help', answer: 'Mở kế hoạch và chọn ngày cần chỉnh.', sources: [] } };
    throw new Error(`Unexpected assistant route: ${url}`);
  };
  try {
    const result = await askAssistantV2({}, 'Làm thế nào để chỉnh một ngày trong lịch?', {});
    assert.equal(calls.length, 2);
    assert.match(calls[0].url, /\/assistant\/triage$/);
    assert.match(calls[1].url, /\/assistant\/respond$/);
    assert.equal(result.answer, 'Mở kế hoạch và chọn ngày cần chỉnh.');
  } finally {
    axios.post = originalPost;
  }
});

test('assistant asks for a place instead of reusing a stale context place', async () => {
  const originalPost = axios.post;
  axios.post = async () => ({ data: { inScope: true, intent: 'place', place: null, query: null, missing: ['place'] } });
  try {
    const result = await askAssistantV2({}, 'Địa điểm nào đông khách?', { place: 'Đà Lạt' });
    assert.equal(result.needsClarification, true);
    assert.match(result.answer, /tỉnh hoặc thành phố nào/i);
    assert.equal(result.context.place, null);
  } finally { axios.post = originalPost; }
});

test('assistant carries an explicitly named city into place search without asking for it again', async () => {
  const originalPost = axios.post;
  const originalFindMany = prisma.locations.findMany;
  const originalReviewGroupBy = prisma.reviews.groupBy;
  const calls = [];
  prisma.locations.findMany = async () => [{ id: 11n, external_id: 'dalat-1', name: 'Hồ Xuân Hương', address: 'Đà Lạt', region: 'Đà Lạt', city: 'Đà Lạt', country: 'Vietnam', category: 'tourism', subcategory: 'lake', latitude: 11.94, longitude: 108.44, rating: 4.5, tags: [] }];
  prisma.reviews.groupBy = async () => [];
  axios.post = async (url, body) => {
    calls.push({ url, body });
    if (url.endsWith('/assistant/triage')) return { data: { inScope: true, intent: 'place', place: 'Đà Lạt', purpose: 'check-in', query: 'địa điểm check-in đẹp', missing: [] } };
    if (url.endsWith('/places/rank')) return { data: { results: [{ id: 'dalat-1', score: 0.9, reason: 'check-in' }] } };
    if (url.endsWith('/assistant/respond')) return { data: { inScope: true, intent: 'place', needsClarification: false, answer: 'Hồ Xuân Hương phù hợp để check-in.', sources: [{ stableId: 'dalat-1', fields: ['name'] }] } };
    throw new Error(`Unexpected assistant URL: ${url}`);
  };
  try {
    const result = await askAssistantV2({}, 'Ở Đà Lạt có chỗ nào đẹp để check-in?', {});
    assert.equal(calls[0].body.question, 'Ở Đà Lạt có chỗ nào đẹp để check-in?');
    assert.ok(calls.some(call => call.url.endsWith('/places/rank')));
    assert.equal(result.needsClarification, false);
    assert.equal(result.places[0].name, 'Hồ Xuân Hương');
  } finally {
    axios.post = originalPost;
    prisma.locations.findMany = originalFindMany;
    prisma.reviews.groupBy = originalReviewGroupBy;
  }
});

test('assistant place rank excludes locations whose structured city contradicts the requested destination', async () => {
  const originalPost = axios.post;
  const originalFindMany = prisma.locations.findMany;
  const originalReviewGroupBy = prisma.reviews.groupBy;
  const calls = [];
  prisma.locations.findMany = async () => [
    { id: 21n, external_id: 'vt-1', name: 'Bãi Sau', address: 'Vũng Tàu', city: 'Vũng Tàu', province: 'Bà Rịa - Vũng Tàu', country: 'Vietnam', category: 'tourism', tags: [] },
    { id: 22n, external_id: 'vt-old-1', name: 'Võ Nguyên Giáp', address: 'Võ Nguyên Giáp, Thành phố Hồ Chí Minh', city: 'Thành phố Hồ Chí Minh', region: 'Ba Ria - Vung Tau', district: 'Phường Phước Thắng', province: null, country: 'Vietnam', category: 'tourism', tags: [] },
    { id: 23n, external_id: 'hcm-1', name: 'Phan Văn Trị', address: 'Phan Văn Trị, Thành phố Hồ Chí Minh', city: 'Thành phố Hồ Chí Minh', region: 'Ba Ria - Vung Tau', district: 'Phường Bà Rịa', province: null, country: 'Vietnam', category: 'tourism', tags: [] },
  ];
  prisma.reviews.groupBy = async () => [];
  axios.post = async (url, body) => {
    calls.push({ url, body });
    if (url.endsWith('/assistant/triage')) return { data: { inScope: true, intent: 'plan', place: 'Vũng Tàu', missing: [] } };
    if (url.endsWith('/places/rank')) {
      assert.deepEqual(body.candidates.map(row => row.id), ['vt-1', 'vt-old-1']);
      return { data: { results: [{ id: 'vt-1', score: 0.91, reason: 'đúng khu vực' }, { id: 'vt-old-1', score: 0.82, reason: 'thuộc địa bàn Vũng Tàu cũ' }] } };
    }
    if (url.endsWith('/assistant/respond')) return { data: { answer: 'Bãi Sau phù hợp.', sources: [{ stableId: 'vt-1', fields: ['name'] }] } };
    throw new Error(`Unexpected assistant URL: ${url}`);
  };
  try {
    const result = await askAssistantV2({}, 'Lập kế hoạch du lịch Vũng Tàu 1 ngày', {});
    assert.equal(result.places.length, 2);
    assert.deepEqual(result.places.map(item => item.id), ['21', '22']);
    assert.ok(calls.some(call => call.url.endsWith('/places/rank')));
  } finally {
    axios.post = originalPost;
    prisma.locations.findMany = originalFindMany;
    prisma.reviews.groupBy = originalReviewGroupBy;
  }
});

test('assistant recognizes Vung Tau places under the current HCMC city when the old Vung Tau locality is preserved', async () => {
  const { matchesRequestedPlace } = aiV2AssistantInternals;
  assert.equal(matchesRequestedPlace({ city: 'Thành phố Hồ Chí Minh', region: 'Ba Ria - Vung Tau', district: 'Phường Phước Thắng' }, 'Vũng Tàu'), true);
  assert.equal(matchesRequestedPlace({ city: 'Thành phố Hồ Chí Minh', region: 'Ba Ria - Vung Tau', district: 'Phường Bà Rịa' }, 'Vũng Tàu'), false);
  assert.equal(matchesRequestedPlace({ city: 'Thành phố Hồ Chí Minh', region: 'Ba Ria - Vung Tau', district: 'Phường Tam Long' }, 'Vũng Tàu'), false);
});

test('assistant does not query weather with a stale place when the new place name is ambiguous', async () => {
  const originalPost = axios.post;
  const calls = [];
  axios.post = async (url, body) => {
    calls.push(url);
    return { data: { inScope: true, intent: 'weather', place: null, date: '2026-12-25', missing: ['place'] } };
  };
  try {
    const result = await askAssistantV2({}, 'Thời tiết tại ninh 3 ngày tới thế nào?', { place: 'Vũng Tàu', date: '2026-12-23' });
    assert.equal(result.needsClarification, true);
    assert.match(result.answer, /ở đâu/i);
    assert.equal(result.context.place, null);
    assert.equal(calls.length, 1, 'must stop before weather, place, or answer requests');
  } finally { axios.post = originalPost; }
});

test('assistant refuses to query a different city when triage place does not match an explicit request', async () => {
  const originalPost = axios.post;
  const calls = [];
  axios.post = async (url, body) => {
    calls.push(url);
    assert.equal(body.question, 'Thời tiết Tây Ninh ngày mai');
    return { data: { inScope: true, intent: 'weather', place: null, date: '2026-12-25', missing: ['place'], placeMismatch: true } };
  };
  try {
    const result = await askAssistantV2({}, 'Thời tiết Tây Ninh ngày mai', { place: 'Sài Gòn', date: '2026-12-26' });
    assert.equal(result.needsClarification, true);
    assert.match(result.answer, /tránh trả nhầm thành phố/i);
    assert.equal(result.context.place, null);
    assert.equal(calls.length, 1, 'must not query weather or rank locations after an explicit place mismatch');
  } finally { axios.post = originalPost; }
});

test('weather fetch compacts daily forecast into a short summary', async () => {
  const originalGet = axios.get;
  process.env.OPEN_WEATHER_KEY = 'test-key';
  axios.get = async () => ({ data: { city: { timezone: 0 }, list: [
    { dt: Date.parse('2026-01-02T09:00:00Z') / 1000, main: { temp: 18 }, weather: [{ description: 'mây' }], rain: { '3h': 0 } },
    { dt: Date.parse('2026-01-02T12:00:00Z') / 1000, main: { temp: 22 }, weather: [{ description: 'mây' }], rain: { '3h': 1.5 } },
  ] } });
  try {
    const result = await aiV2AssistantInternals.fetchWeather('Đà Lạt', '2026-01-02', { latitude: 11, longitude: 108, stableId: 'loc-1' });
    assert.deepEqual(result.summary.conditions, ['mây']);
    assert.equal(result.summary.minTemperatureC, 18);
    assert.equal(result.summary.maxTemperatureC, 22);
    assert.equal(result.summary.maxRainMm3h, 1.5);
    assert.equal('forecasts' in result, false);
  } finally { axios.get = originalGet; delete process.env.OPEN_WEATHER_KEY; }
});


test('conditional rain recommendation filters outdoor and quarantined records without weather calls', async () => {
 const post=axios.post,get=axios.get,find=prisma.locations.findMany,reviewGroupBy=prisma.reviews.groupBy;
 const row=(id,sub,raw_json={})=>({id:BigInt(id),name:sub,external_id:'p'+id,category:'tourism',subcategory:sub,tags:[],raw_json});
 prisma.locations.findMany=async()=>[row(1,'museum'),row(2,'lake'),row(3,'museum',{classificationReview:{autoPlanEligible:false}})];
 prisma.reviews.groupBy=async()=>[];
 axios.get=async()=>{throw new Error('Weather must not be called for conditional advice');};
 axios.post=async(url,body)=>{
  if(url.endsWith('/assistant/triage'))return {data:{inScope:true,intent:'place',place:'Đà Lạt',indoorPreferred:true,missing:[]}};
  if(url.endsWith('/places/rank')){assert.deepEqual(body.candidates.map(x=>x.id),['p1']);return {data:{results:[{id:'p1',score:0.9}]}};}
  if(url.endsWith('/assistant/respond')){assert.equal(body.context.indoorPreferred,true);return {data:{answer:'Museum',sources:[]}};}
  throw new Error('Unexpected route');
 };
 try{const result=await askAssistantV2({},'Nếu trời mưa ở Đà Lạt nên đi đâu?',{});assert.equal(result.places.length,1);}
 finally{axios.post=post;axios.get=get;prisma.locations.findMany=find;prisma.reviews.groupBy=reviewGroupBy;}
});

test('system help is grounded in the editable Markdown guide', async () => {
  const originalPost = axios.post;
  const calls = [];
  axios.post = async (url, body) => {
    calls.push({ url, body });
      if (url.endsWith('/assistant/triage')) return { data: { inScope: true, intent: 'system_help', purpose: 'revise_plan', missing: [] } };
    if (url.endsWith('/assistant/respond')) return { data: { answer: 'Theo hướng dẫn: tạo bản nháp rồi kiểm tra trước khi lưu.', sources: [{ stableId: 'plantravel:system-help', fields: ['content'] }] } };
    throw new Error(`Unexpected route ${url}`);
  };
  try {
    const result = await askAssistantV2({}, 'Cách tạo lịch trình bằng AI?', {});
      assert.match(calls[1].body.evidence[0].content, /## Lập lại kế hoạch/);
      assert.equal(calls[1].body.context.purpose, 'revise_plan');
      assert.doesNotMatch(calls[1].body.evidence[0].content, /## Dữ liệu tài khoản/);
    assert.equal(result.sources[0].stableId, 'plantravel:system-help');
  } finally { axios.post = originalPost; }
});

test('account questions only query the authenticated user and include only own visits/posts', async () => {
  const originalPost = axios.post;
  const originals = { trips: prisma.itineraries.findMany, visits: prisma.visit_history.findMany, posts: prisma.trip_posts.findMany };
  const selectors = [];
  prisma.itineraries.findMany = async args => { selectors.push(['trips', args.where]); return [{ id: 8n, user_id: 42n, name: 'Vũng Tàu', destination: 'Vũng Tàu', itinerary_items: [] }]; };
  prisma.visit_history.findMany = async args => { selectors.push(['visits', args.where]); return [{ id: 9n, check_in_time: new Date(), locations: { name: 'Bãi Sau', city: 'Vũng Tàu' } }]; };
  prisma.trip_posts.findMany = async args => { selectors.push(['posts', args.where]); return []; };
  axios.post = async (url, body) => {
    if (url.endsWith('/assistant/triage')) return { data: { inScope: true, intent: 'account', missing: [] } };
    if (url.endsWith('/assistant/respond')) {
      assert.equal(body.evidence[0].visited[0].location, 'Bãi Sau');
      assert.equal(body.evidence[0].trips[0].id, '8');
      return { data: { answer: 'Bạn đã ghé Bãi Sau.', sources: [{ stableId: 'account:42', fields: ['visited'] }] } };
    }
    throw new Error(`Unexpected route ${url}`);
  };
  try {
    await askAssistantV2({ user: { id: 42n } }, 'Tôi đã ghé những đâu?', {});
    assert.deepEqual(selectors.map(([kind, where]) => [kind, where.user_id]).slice(1), [['visits', 42n], ['posts', 42n]]);
    assert.equal(selectors[0][1].OR[0].user_id, 42n);
  } finally {
    axios.post = originalPost;
    prisma.itineraries.findMany = originals.trips;
    prisma.visit_history.findMany = originals.visits;
    prisma.trip_posts.findMany = originals.posts;
  }
});

test('account questions require login and make no account database query', async () => {
  const originalPost = axios.post;
  const old = prisma.visit_history.findMany;
  prisma.visit_history.findMany = async () => { throw new Error('must not query account without login'); };
  axios.post = async () => ({ data: { inScope: true, intent: 'account', missing: [] } });
  try {
    const result = await askAssistantV2({}, 'Tôi đã đi đâu?', {});
    assert.equal(result.needsClarification, true);
    assert.match(result.answer, /Đăng nhập/);
  } finally { axios.post = originalPost; prisma.visit_history.findMany = old; }
});
