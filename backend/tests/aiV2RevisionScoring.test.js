import test from 'node:test';
import assert from 'node:assert/strict';
import axios from 'axios';
import prisma from '../src/config/db.js';
import { aiV2Internals, generatePlanDraft, revisePlanDraft } from '../src/services/aiV2Service.js';

const { scoreRevisionCandidates, prioritizeRevisionCandidates, ensureRevisionDiffers, plannerStartLocation, selectPlannerCandidates, compactPlannerCandidate, isAccessibleCandidate, completePlanDailyRhythm } = aiV2Internals;

test('new and regenerated drafts are completed with meal, rest, and attraction stops from ranked data', () => {
  const row = (id, name, category, longitude) => ({ id, name, category, latitude: 10.3, longitude, aiScore: 0.8 });
  const ranked = [row('a', 'Waterfall', 'tourism', 107), row('b', 'Museum', 'culture', 107.01), row('c', 'Viewpoint', 'tourism', 107.02),
    row('l', 'Lunch House', 'restaurant', 107.03), row('d', 'Dinner House', 'restaurant', 107.04), row('r', 'City Garden', 'park', 107.05)];
  const result = completePlanDailyRhythm({ days: [{ dayNumber: 1, items: [{ locationId: 'a', locationName: 'Waterfall', location: ranked[0] }] }] }, ranked, { maxStopsPerDay: 8 });
  const items = result.days[0].items;
  assert.equal(items.length, 6);
  assert.deepEqual(new Set(items.map(item => item.scheduleSlot).filter(Boolean)), new Set(['lunch', 'dinner', 'rest']));
  assert.ok(items.every(item => ranked.some(row => row.id === item.locationId)));
  assert.ok(items.find(item => item.scheduleSlot === 'lunch').notBeforeTime === '11:30');
  assert.ok(items.find(item => item.scheduleSlot === 'dinner').notBeforeTime === '17:30');
  assert.ok(items.find(item => item.scheduleSlot === 'rest').notBeforeTime === '14:00');
});

test('planner keeps pinned places while limiting and compacting model candidates', () => {
  const rows = Array.from({ length: 50 }, (_, index) => ({ id: String(index), stableId: `loc-${index}`, name: `Place ${index}`, description: 'd'.repeat(500), tags: ['a','b','c','d','e','f'] }));
  const selected = selectPlannerCandidates(rows, ['loc-49'], 8);
  assert.equal(selected.length, 8);
  assert.equal(selected[0].stableId, 'loc-49');
  const compact = compactPlannerCandidate(selected[0]);
  assert.equal(compact.description.length, 240);
  assert.equal(compact.tags.length, 5);
  assert.equal(plannerStartLocation({ latitude: 10.7, longitude: 106.6, address: 'HCMC' }).name, 'HCMC');
  assert.equal(plannerStartLocation({ latitude: 100, longitude: 106.6 }), null);
  assert.equal(isAccessibleCandidate({ category: 'no_access' }), false);
  assert.equal(isAccessibleCandidate({ category: 'tourism', subcategory: 'museum' }), true);
});

test('revision score boosts need-matching locations of similar type and lowers dropped types', () => {
  const rows = [
    { id: 'cafe-new', category: 'Food', subcategory: 'Cafe', tags: ['quiet'], aiScore: 0.4 },
    { id: 'museum', category: 'Culture', subcategory: 'Museum', tags: ['quiet'], aiScore: 0.4 },
  ];
  const scored = scoreRevisionCandidates(rows, {
    needs: ['quiet'],
    similarRows: [{ category: 'Food', subcategory: 'Cafe' }],
    droppedRows: [{ category: 'Culture', subcategory: 'Museum' }],
  });
  assert.equal(scored[0].id, 'cafe-new');
  assert.ok(scored[0].aiScore > 0.5);
  assert.ok(scored[1].aiScore < 0.4);
  assert.match(scored[0].aiReason, /cùng loại/i);
  assert.match(scored[1].aiReason, /đã bỏ/i);
});

test('newly added stops gain priority and unmarked old stops lose priority on a no-instruction revision', () => {
  const rows = [
    { id: 'old', category: 'Nature', aiScore: 0.6 },
    { id: 'added', category: 'Food', aiScore: 0.4 },
  ];
  const scored = scoreRevisionCandidates(rows, { addedIds: ['added'], currentIds: ['old'], avoidCurrent: true });
  assert.equal(scored[0].id, 'added');
  assert.match(scored[0].aiReason, /mới được thêm/i);
  assert.match(scored[1].aiReason, /thay đổi/i);
});

test('revision changes at least one unkept stop when a new candidate exists', () => {
  const current = { days: [{ items: [{ locationId: 'keep' }, { locationId: 'old' }] }] };
  const draft = { days: [{ items: [{ locationId: 'keep' }, { locationId: 'old' }] }] };
  const result = ensureRevisionDiffers(draft, current, [{ id: 'new', name: 'New place' }], ['keep']);
  assert.deepEqual(result.days[0].items.map(item => item.locationId), ['keep', 'new']);
  const allKept = ensureRevisionDiffers(draft, current, [{ id: 'new' }], ['keep', 'old']);
  assert.deepEqual(allKept.days[0].items.map(item => item.locationId), ['keep', 'old']);
});

test('revision replaces at least 35 percent of unmarked old stops even when the model only changes order', () => {
  const ids = Array.from({ length: 10 }, (_, index) => `old-${index}`);
  const current = { days: [{ items: ids.map(locationId => ({ locationId })) }] };
  const reordered = { days: [{ items: [...ids].reverse().map(locationId => ({ locationId })) }] };
  const ranked = Array.from({ length: 5 }, (_, index) => ({ id: `new-${index}`, name: `New ${index}` }));
  const result = ensureRevisionDiffers(reordered, current, ranked, []);
  const newIds = result.days[0].items.map(item => item.locationId);
  assert.ok(newIds.filter(id => id.startsWith('new-')).length >= 4);
});

test('revision candidate limit retains every kept, similar, and newly added location', () => {
  const rows = Array.from({ length: 120 }, (_, index) => ({ stableId: `loc-${index}`, id: `loc-${index}`, aiScore: 1 - index / 200 }));
  const selected = prioritizeRevisionCandidates(rows, ['loc-118', 'loc-119'], 100, ['loc-119']);
  assert.equal(selected.length, 100);
  assert.ok(selected.some(row => row.stableId === 'loc-118'));
  assert.ok(selected.some(row => row.stableId === 'loc-119'));
  assert.equal(selected.at(-1).stableId, 'loc-119');
});

test('revision sends rescored similar, dropped, and newly added locations to the planner', async () => {
  const originalFindMany = prisma.locations.findMany;
  const originalQueryRaw = prisma.$queryRaw;
  const originalPost = axios.post;
  const locations = [
    { id: 1n, external_id: 'ext-1', name: 'Old quiet cafe', region: 'Da Lat', city: 'Da Lat', country: 'Vietnam', category: 'Food', subcategory: 'Cafe', description: '', tags: [], updated_at: new Date('2026-01-01') },
    { id: 2n, external_id: 'ext-2', name: 'New quiet cafe', region: 'Da Lat', city: 'Da Lat', country: 'Vietnam', category: 'Food', subcategory: 'Cafe', description: 'quiet', tags: ['quiet'], updated_at: new Date('2026-01-01') },
    { id: 3n, external_id: 'ext-3', name: 'Old museum', region: 'Da Lat', city: 'Da Lat', country: 'Vietnam', category: 'Culture', subcategory: 'Museum', description: '', tags: [], updated_at: new Date('2026-01-01') },
    { id: 4n, external_id: 'ext-4', name: 'Newly added park', region: 'Da Lat', city: 'Da Lat', country: 'Vietnam', category: 'Nature', subcategory: 'Park', description: '', tags: [], updated_at: new Date('2026-01-01') },
    { id: 5n, external_id: 'ext-5', name: 'Other museum', region: 'Da Lat', city: 'Da Lat', country: 'Vietnam', category: 'Culture', subcategory: 'Museum', description: '', tags: [], updated_at: new Date('2026-01-01') },
  ];
  let plannerRequest;
  prisma.locations.findMany = async () => locations;
  prisma.$queryRaw = async () => [];
  axios.post = async (url, body) => {
    if (url.endsWith('/places/rank')) return { data: { results: body.candidates.map((row, index) => ({ id: row.id, score: 0.4 + index / 100, reason: 'ranked' })) } };
    if (url.endsWith('/planner/revise')) {
      plannerRequest = body;
      return { data: { days: [{ dayNumber: 1, title: 'Updated', items: [
        { locationId: 'ext-2', locationName: 'New quiet cafe', startTime: '08:00', endTime: '09:30' },
        { locationId: 'ext-4', locationName: 'Newly added park', startTime: '10:00', endTime: '11:30' },
      ] }] } };
    }
    throw new Error(`Unexpected AI URL: ${url}`);
  };
  try {
    const result = await revisePlanDraft({
      region: 'Da Lat', days: 1, maxStopsPerDay: 3, preferences: ['quiet'], addedLocationIds: ['4'],
      states: { 'location:1': 'similar', 'location:3': 'drop' },
      plan: { region: 'Da Lat', days: [{ dayNumber: 1, items: [
        { locationId: '1', locationName: 'Old quiet cafe' }, { locationId: '3', locationName: 'Old museum' },
      ] }] },
    });
    const byId = new Map(plannerRequest.candidateLocations.map(row => [row.id, row]));
    assert.deepEqual(plannerRequest.similarIds, ['ext-1']);
    assert.deepEqual(plannerRequest.dropIds, ['ext-3']);
    assert.deepEqual(plannerRequest.selectedIds, ['ext-4']);
    assert.equal(plannerRequest.candidateLocations.at(-1).id, 'ext-1');
    assert.ok(byId.get('ext-2').aiScore > byId.get('ext-5').aiScore);
    assert.ok(result.diff.added.includes('2'));
    assert.ok(result.diff.added.includes('4'));
    assert.ok(result.diff.removed.includes('1'));
    assert.ok(result.diff.removed.includes('3'));
  } finally {
    prisma.locations.findMany = originalFindMany;
    prisma.$queryRaw = originalQueryRaw;
    axios.post = originalPost;
  }
});

test('regenerated two-stop day is rebuilt with meal, rest, and attraction slots', async () => {
  const originalFindMany = prisma.locations.findMany;
  const originalQueryRaw = prisma.$queryRaw;
  const originalPost = axios.post;
  const locations = [
    { id: 21n, external_id: 'meal-a', name: 'Hoa Sen', region: 'Vũng Tàu', city: 'Vũng Tàu', country: 'Vietnam', category: 'building', subcategory: 'catering', latitude: 10.3, longitude: 107, tags: [] },
    { id: 22n, external_id: 'meal-b', name: 'Vườn Ốc WongNai', region: 'Vũng Tàu', city: 'Vũng Tàu', country: 'Vietnam', category: 'building', subcategory: 'catering', latitude: 10.31, longitude: 107.01, tags: [] },
    { id: 23n, external_id: 'park-a', name: 'Công viên ven biển', region: 'Vũng Tàu', city: 'Vũng Tàu', country: 'Vietnam', category: 'leisure', subcategory: 'park', latitude: 10.32, longitude: 107.02, tags: [] },
    { id: 24n, external_id: 'attr-a', name: 'Bãi biển', region: 'Vũng Tàu', city: 'Vũng Tàu', country: 'Vietnam', category: 'tourism', subcategory: 'attraction', latitude: 10.33, longitude: 107.03, tags: [] },
    { id: 25n, external_id: 'attr-b', name: 'Ngọn hải đăng', region: 'Vũng Tàu', city: 'Vũng Tàu', country: 'Vietnam', category: 'tourism', subcategory: 'attraction', latitude: 10.34, longitude: 107.04, tags: [] },
    { id: 26n, external_id: 'attr-c', name: 'Bảo tàng', region: 'Vũng Tàu', city: 'Vũng Tàu', country: 'Vietnam', category: 'tourism', subcategory: 'museum', latitude: 10.35, longitude: 107.05, tags: [] },
  ];
  prisma.locations.findMany = async () => locations;
  prisma.$queryRaw = async () => [];
  axios.post = async (url, body) => {
    if (url.endsWith('/places/rank')) return { data: { results: body.candidates.map((row, index) => ({ id: row.id, score: 0.9 - index / 100, reason: 'fit' })) } };
    if (url.endsWith('/planner/revise')) return { data: { days: [{ dayNumber: 1, items: [
      { locationId: 'meal-a', locationName: 'Hoa Sen' }, { locationId: 'meal-b', locationName: 'Vườn Ốc WongNai' },
    ] }] } };
    throw new Error(`Unexpected AI URL: ${url}`);
  };
  try {
    const result = await revisePlanDraft({ region: 'Vũng Tàu', maxStopsPerDay: 8, departureTime: '08:00', transportMode: 'walk',
      plan: { region: 'Vũng Tàu', startLocation: { name: 'Bến xe', latitude: 10.2, longitude: 106.9 }, days: [{ dayNumber: 1, items: [
        { locationId: '21', locationName: 'Hoa Sen' }, { locationId: '22', locationName: 'Vườn Ốc WongNai' },
      ] }] } });
    const items = result.newPlan.days[0].items;
    assert.equal(items.length, 6);
    assert.deepEqual(new Set(items.map(item => item.scheduleSlot).filter(Boolean)), new Set(['lunch', 'dinner', 'rest']));
    assert.ok(items.every(item => item.startTime && item.endTime), JSON.stringify(items.map(item => ({ name: item.locationName, slot: item.scheduleSlot, start: item.startTime, conflict: item.scheduleConflict }))));
    assert.match(items.find(item => item.scheduleSlot === 'dinner').note, /Ăn tối/);
    assert.equal(result.newPlan.maxStopsPerDay, 8);
  } finally {
    prisma.locations.findMany = originalFindMany;
    prisma.$queryRaw = originalQueryRaw;
    axios.post = originalPost;
  }
});

test('revision rejects kept and added locations that exceed daily capacity before database work', async () => {
  await assert.rejects(revisePlanDraft({
    region: 'Da Lat', days: 1, maxStopsPerDay: 1, addedLocationIds: ['2'],
    states: { 'location:1': 'keep' },
    plan: { region: 'Da Lat', days: [{ dayNumber: 1, items: [{ locationId: '1', locationName: 'Kept place' }] }] },
  }), error => error.code === 'REVISION_SELECTION_OVER_CAPACITY');
});

test('AI v2 draft schedules every day with origin travel and visit durations', async () => {
  const originalFindMany = prisma.locations.findMany;
  const originalQueryRaw = prisma.$queryRaw;
  const originalPost = axios.post;
  const oldGeoapifyKey = process.env.GEOAPIFY_API_KEY;
  process.env.GEOAPIFY_API_KEY = '';
  const locations = [
    { id: 1n, external_id: 'ext-a', name: 'A', region: 'Vũng Tàu', city: 'Vũng Tàu', country: 'Vietnam', category: 'tourism',
      suggested_duration: '2 giờ', latitude: 10.3, longitude: 107.0, estimated_cost: null, rating: null, tags: [], updated_at: new Date() },
    { id: 2n, external_id: 'ext-b', name: 'B', region: 'Vũng Tàu', city: 'Vũng Tàu', country: 'Vietnam', category: 'catering',
      suggested_duration: '1 giờ', latitude: 10.31, longitude: 107.01, estimated_cost: null, rating: null, tags: [], updated_at: new Date() },
    { id: 3n, external_id: 'ext-c', name: 'C', region: 'Vũng Tàu', city: 'Vũng Tàu', country: 'Vietnam', category: 'tourism',
      suggested_duration: '90 phút', latitude: 10.32, longitude: 107.02, estimated_cost: null, rating: null, tags: [], updated_at: new Date() },
  ];
  prisma.locations.findMany = async () => locations;
  prisma.$queryRaw = async () => [];
  axios.post = async (url, body) => {
    if (url.endsWith('/places/rank')) return { data: { results: body.candidates.map((row, index) => ({ id: row.id, score: 1 - index / 10, reason: 'fit' })) } };
    if (url.endsWith('/planner/generate')) return { data: { generationMethod: 'local-model-v2', days: [
      { dayNumber: 1, items: [{ locationId: 'ext-a', locationName: 'A' }, { locationId: 'ext-b', locationName: 'B' }] },
      { dayNumber: 2, items: [{ locationId: 'ext-c', locationName: 'C' }] },
    ] } };
    throw new Error(`Unexpected planner URL: ${url}`);
  };
  try {
    const plan = await generatePlanDraft({ region: 'Vũng Tàu', days: 2, departureTime: '08:00', travelerCount: 1,
      maxStopsPerDay: 4, transportMode: 'car', startLocation: { latitude: 10.2, longitude: 106.9, name: 'Điểm khởi hành' } });
    assert.ok(plan.days.every(day => day.items.length > 0));
    assert.ok(plan.days[0].items[0].travelMinutesFromStart > 0);
    assert.equal(plan.days[0].items[0].durationMinutes, 120);
    assert.ok(plan.days[1].items[0].travelMinutesFromPrevious > 0);
    assert.equal(plan.startLocation.name, 'Điểm khởi hành');
  } finally {
    prisma.locations.findMany = originalFindMany;
    prisma.$queryRaw = originalQueryRaw;
    axios.post = originalPost;
    if (oldGeoapifyKey === undefined) delete process.env.GEOAPIFY_API_KEY;
    else process.env.GEOAPIFY_API_KEY = oldGeoapifyKey;
  }
});


test('two-day drafts add a sourced nearby overnight stay only between days', () => {
 const attraction={id:'a',name:'Museum',category:'tourism',latitude:10.3,longitude:107};
 const near={id:'hotel',name:'Source hotel',category:'accommodation',latitude:10.301,longitude:107.001,lodgingEvidence:true,estimatedCost:800000};
 const unsourced={...near,id:'unverified',lodgingEvidence:false};
 const result=completePlanDailyRhythm({days:[{dayNumber:1,items:[{locationId:'a',location:attraction}]},{dayNumber:2,items:[]}]},[attraction,unsourced,near]);
 const stay=result.days[0].items.find(x=>x.scheduleSlot==='overnight');
 assert.equal(stay.locationId,'hotel');
 assert.equal(stay.location.estimatedCost,null,'unverified nightly price must not be quoted');
 assert.ok(!result.days[1].items.some(x=>x.scheduleSlot==='overnight'));
});

test('review quarantine excludes uncertain classifications without deleting locations', () => {
 const row=aiV2Internals.serialize({id:1n,name:'Needs review',category:'tourism',raw_json:{classificationReview:{autoPlanEligible:false}}});
 assert.equal(row.name,'Needs review');
 assert.equal(isAccessibleCandidate(row),false);
});
