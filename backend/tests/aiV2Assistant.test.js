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
  const calls = [];
  prisma.locations.findMany = async () => [{ id: 11n, external_id: 'dalat-1', name: 'Hồ Xuân Hương', address: 'Đà Lạt', region: 'Đà Lạt', city: 'Đà Lạt', country: 'Vietnam', category: 'tourism', subcategory: 'lake', latitude: 11.94, longitude: 108.44, rating: 4.5, tags: [] }];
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
  }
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
 const post=axios.post,get=axios.get,find=prisma.locations.findMany;
 const row=(id,sub,raw_json={})=>({id:BigInt(id),name:sub,external_id:'p'+id,category:'tourism',subcategory:sub,tags:[],raw_json});
 prisma.locations.findMany=async()=>[row(1,'museum'),row(2,'lake'),row(3,'museum',{classificationReview:{autoPlanEligible:false}})];
 axios.get=async()=>{throw new Error('Weather must not be called for conditional advice');};
 axios.post=async(url,body)=>{
  if(url.endsWith('/assistant/triage'))return {data:{inScope:true,intent:'place',place:'Đà Lạt',indoorPreferred:true,missing:[]}};
  if(url.endsWith('/places/rank')){assert.deepEqual(body.candidates.map(x=>x.id),['p1']);return {data:{results:[{id:'p1',score:0.9}]}};}
  if(url.endsWith('/assistant/respond')){assert.equal(body.context.indoorPreferred,true);return {data:{answer:'Museum',sources:[]}};}
  throw new Error('Unexpected route');
 };
 try{const result=await askAssistantV2({},'Nếu trời mưa ở Đà Lạt nên đi đâu?',{});assert.equal(result.places.length,1);}
 finally{axios.post=post;axios.get=get;prisma.locations.findMany=find;}
});
