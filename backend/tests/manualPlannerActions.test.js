import test from 'node:test';
import assert from 'node:assert/strict';
import { isManualLocationAlreadyPlanned, locationDuplicateKeys, manualAutofillExcludeKeys, mergeManualRankingPool, rankAndFilterManualCandidates, scheduleManualDraft, selectManualAutofillCandidates } from '../src/services/aiSuggestionService.js';

test('manual planner duplicate keys use stable IDs and normalized names with coordinates', () => {
  const keys = locationDuplicateKeys({ id: '12', externalId: 'OSM:AbC', name: 'Cafe Sáng', latitude: 10.123456, longitude: 106.123456 });
  assert.ok(keys.includes('id:12'));
  assert.ok(keys.includes('external:osm:abc'));
  assert.ok(keys.includes('place:cafe sang:10.1235:106.1235'));
  assert.ok(locationDuplicateKeys({ name: 'Vũng Tàu', address: 'Bà Rịa - Vũng Tàu, Việt Nam' }).includes('place-address:vung tau:ba ria vung tau viet nam'));
  assert.ok(locationDuplicateKeys({ name: 'Museum', city: 'Vũng Tàu' }).includes('place-locality:museum:vung tau'));
  assert.ok(!locationDuplicateKeys({ name: 'Museum', city: 'Hà Nội' }).includes('place-locality:museum:vũng tàu'));
  assert.deepEqual(locationDuplicateKeys({ name: 'Same name' }), []);
});

test('autofill excludes existing activities across days but does not consume overnight stays', () => {
  const keys = manualAutofillExcludeKeys({ days: [
    { dayNumber: 1, items: [
      { locationId: '12', locationName: 'Cafe Sáng', location: { externalId: 'OSM:AbC', latitude: 10.123456, longitude: 106.123456 } },
      { locationId: '99', locationName: 'Hotel Vung Tau', location: { category: 'accommodation.hotel', latitude: 10.1, longitude: 106.1 } }
    ] },
    { dayNumber: 2, items: [{ locationId: '13', customName: 'Private activity' }] }
  ] });
  assert.ok(keys.includes('id:12'));
  assert.ok(keys.includes('external:osm:abc'));
  assert.ok(keys.includes('place:cafe sang:10.1235:106.1235'));
  assert.ok(keys.includes('id:13'));
  assert.ok(!keys.includes('id:99'), 'A hotel does not consume the ranked location from the activity pool');
});

test('same named places in the same locality deduplicate without merging different localities', () => {
  const existing = manualAutofillExcludeKeys({ days: [{ items: [{ locationId: 'old', locationName: 'Museum', location: { city: 'Vũng Tàu' } }] }] });
  const candidate = { id: 'new', name: 'Museum', city: 'Vũng Tàu' };
  const otherCity = { id: 'new2', name: 'Museum', city: 'Hà Nội' };
  assert.ok(locationDuplicateKeys(candidate).some(key => existing.includes(key)));
  assert.ok(!locationDuplicateKeys(otherCity).some(key => existing.includes(key)));
});

test('manual autofill rechecks same POI under a changed ID but keeps same name elsewhere', () => {
  const plan = { days: [{ dayNumber: 1, items: [{ locationId: 'old-id', locationName: 'Maison Long Hai', location: { latitude: 10.1, longitude: 107.2 } }] }] };
  assert.equal(isManualLocationAlreadyPlanned({ id: 'new-id', name: 'Maison Long Hai', latitude: 10.1001, longitude: 107.2001 }, plan), true);
  assert.equal(isManualLocationAlreadyPlanned({ id: 'other-id', name: 'Maison Long Hai', latitude: 21.03, longitude: 105.84 }, plan), false);
});

test('manual autofill matches changed IDs when the normalized address identifies the same place', () => {
  const plan = { days: [{ dayNumber: 1, items: [{
    locationId: 'old-id', locationName: 'Kỳ', address: 'Đường ven biển Vũng Tàu - Bình Thuận',
    location: { name: 'Kỳ', address: 'Đường ven biển Vũng Tàu - Bình Thuận' }
  }] }] };
  assert.equal(isManualLocationAlreadyPlanned({ id: 'new-id', name: 'Kỳ', address: 'Duong ven bien Vung Tau - Binh Thuan' }, plan), true);
  assert.equal(isManualLocationAlreadyPlanned({ id: 'other-id', name: 'Kỳ', address: 'Đường khác, Hà Nội' }, plan), false);
});

test('local ranker order is retained after duplicate filtering; unavailable model uses labeled rule fallback', () => {
  const locations = [
    { id: 'a', name: 'Bãi biển', category: 'beach', tags: ['beach'] },
    { id: 'b', name: 'Bảo tàng', category: 'museum', tags: ['culture'] }
  ];
  const local = rankAndFilterManualCandidates({
    locations,
    rankings: [{ id: 'b', score: 0.91, reason: 'Khớp văn hóa' }, { id: 'a', score: 0.72, reason: 'Khớp biển' }],
    excludeKeys: ['id:b']
  });
  assert.equal(local.rankingFallback, false);
  assert.deepEqual(local.locations.map(location => location.id), ['a']);
  const fallback = rankAndFilterManualCandidates({ locations, rankings: null, preferences: ['beach'] });
  assert.equal(fallback.rankingFallback, true);
  assert.equal(fallback.locations[0].id, 'a');
});

test('autofill never adds a lodging candidate and caps activity candidates', () => {
  const candidates = [
    { id: '1', name: 'Museum', category: 'museum' },
    { id: '2', name: 'Hotel', category: 'accommodation.hotel' },
    { id: '3', name: 'Beach', category: 'beach' }
  ];
  assert.deepEqual(selectManualAutofillCandidates(candidates, 2).map(item => item.id), ['1', '3']);
});

test('manual autofill reserves ranked main-meal choices when attractions rank first', () => {
  const candidates = [
    { id: 'destination', name: 'Vũng Tàu', category: 'food', suggestedDuration: '2-3 days', durationMinutes: 2880 },
    { id: 'a1', name: 'Beach', category: 'tourism.attraction' },
    { id: 'a2', name: 'Museum', category: 'museum' },
    { id: 'a3', name: 'Viewpoint', category: 'tourism' },
    { id: 'lunch', name: 'Restaurant lunch', category: 'catering', subcategory: 'catering.restaurant' },
    { id: 'dinner', name: 'Restaurant dinner', category: 'catering', subcategory: 'catering.restaurant' },
    { id: 'cafe', name: 'Cafe', category: 'catering', subcategory: 'catering.cafe' }
  ];
  const selected = selectManualAutofillCandidates(candidates, 4);
  assert.equal(selected.length, 4);
  assert.ok(selected.some(location => location.id === 'lunch'));
  assert.ok(selected.some(location => location.id === 'dinner'));
  assert.ok(!selected.some(location => location.id === 'cafe' && location.subcategory === 'accommodation'));
});

test('manual autofill reserves three main-meal candidates and skips surplus restaurants', () => {
  const candidates = [
    { id: 'a1', name: 'Beach', category: 'tourism.attraction' },
    { id: 'm1', name: 'Cơm Hải Sản', category: 'catering', subcategory: 'catering.restaurant' },
    { id: 'a2', name: 'Museum', category: 'museum' },
    { id: 'm2', name: 'Bánh Canh', category: 'catering', subcategory: 'catering.restaurant' },
    { id: 'm3', name: 'Bê Thui', category: 'catering', subcategory: 'catering.restaurant' },
    { id: 'm4', name: 'Lẩu Hải Sản', category: 'catering', subcategory: 'catering.restaurant' },
    { id: 'cafe', name: 'Cafe', category: 'catering', subcategory: 'catering.cafe' }
  ];
  const selected = selectManualAutofillCandidates(candidates, 6);
  assert.ok(!selected.some(location => location.id === 'destination'));
  assert.equal(selected.filter(location => location.subcategory === 'catering.restaurant').length, 3);
  assert.deepEqual(selected.map(location => location.id), ['a1', 'm1', 'a2', 'm2', 'm3', 'cafe']);
  const lateNight = selectManualAutofillCandidates(candidates, 6, { includeLateNightMeal: true });
  assert.equal(lateNight.filter(location => location.subcategory === 'catering.restaurant').length, 4);
  assert.ok(lateNight.some(location => location.id === 'm4'));
});

test('manual AI rank pool keeps meal candidates even when the general DB list is full', () => {
  const general = Array.from({ length: 100 }, (_, index) => ({ id: `sight-${index}`, name: `Sight ${index}`, category: 'tourism.attraction' }));
  const meals = [
    { id: 'breakfast', name: 'Cơm sáng', category: 'catering.restaurant' },
    { id: 'lunch', name: 'Bún trưa', category: 'catering.restaurant' },
    { id: 'dinner', name: 'Lẩu tối', category: 'catering.restaurant' }
  ];
  const rankedPool = mergeManualRankingPool(general, meals);
  assert.deepEqual(rankedPool.slice(0, 3).map(item => item.id), ['breakfast', 'lunch', 'dinner']);
  assert.equal(rankedPool.length, 103);
  assert.equal(mergeManualRankingPool(general, [...meals, meals[0]]).length, 103, 'duplicate meal records are removed');
});

test('manual optimization retains all stops, preserves entered times and fills unscheduled times', async () => {
  const plan = {
    departureTime: '08:00', maxStopsPerDay: 8, transportMode: 'car',
    startLocationPoint: { latitude: 21, longitude: 105 },
    days: [{ dayNumber: 1, items: [
      { locationId: 'a', locationName: 'A', location: { id: 'a', name: 'A', latitude: 21.001, longitude: 105 }, startTime: '10:00', endTime: '11:00', durationMinutes: 60 },
      { locationId: 'b', locationName: 'B', location: { id: 'b', name: 'B', latitude: 21.002, longitude: 105 }, startTime: null, durationMinutes: 60 }
    ] }, { dayNumber: 2, items: [{ locationId: 'c', locationName: 'C', location: { id: 'c', name: 'C', latitude: 21.003, longitude: 105 }, startTime: null, durationMinutes: 60 }] }]
  };
  const result = await scheduleManualDraft({ plan, optimize: true });
  assert.deepEqual(result.days.map(day => day.items.length), [2, 1]);
  const locked = result.days[0].items.find(item => item.locationId === 'a');
  assert.equal(locked.startTime, '10:00');
  assert.equal(locked.endTime, '11:00');
  assert.ok(result.days[0].items.find(item => item.locationId === 'b').startTime);
  assert.ok(result.days[1].items.find(item => item.locationId === 'c').startTime);
  assert.deepEqual(plan.days[0].items.map(item => item.locationId), ['a', 'b'], 'source draft is not mutated');
});

test('manual optimization keeps locked stops in chronological order', async () => {
  const plan = { departureTime: '08:00', transportMode: 'other', days: [{ dayNumber: 1, items: [
    { locationId: 'late', locationName: 'Bữa tối', startTime: '2026-12-27T18:00', endTime: '2026-12-27T19:00', durationMinutes: 60 },
    { locationId: 'early', locationName: 'Bữa sáng', startTime: '2026-12-27T08:00', endTime: '2026-12-27T09:00', durationMinutes: 60 }
  ] }] };
  const result = await scheduleManualDraft({ plan, optimize: true });
  assert.deepEqual(result.days[0].items.map(item => item.locationId), ['early', 'late']);
  assert.deepEqual(result.days[0].items.map(item => item.startTime), ['08:00', '18:00']);
});

test('manual optimization keeps six pinned times chronological around unscheduled stops', async () => {
  const times = ['08:01', '10:47', '13:49', '15:02', '18:14', '20:04'];
  const points = [
    ['Hồ Tràm Complex', 10.48, 107.42], ['Great View of the Bay', 10.49, 107.43],
    ['Kỳ', 10.50, 107.44], ['Viễn Đông', 10.51, 107.45],
    ['Maison Long Hai', 10.52, 107.46], ['Thanh Hà', 10.53, 107.47]
  ];
  const locked = times.map((time, index) => ({
    locationId: `locked-${index + 1}`, locationName: points[index][0],
    startTime: time, endTime: `${String(Math.floor((Number(time.slice(0, 2)) * 60 + Number(time.slice(3, 5)) + 60) / 60) % 24).padStart(2, '0')}:${String((Number(time.slice(0, 2)) * 60 + Number(time.slice(3, 5)) + 60) % 60).padStart(2, '0')}`,
    durationMinutes: index === 0 || index === 1 || index === 3 ? 120 : 60,
    location: { name: points[index][0], latitude: points[index][1], longitude: points[index][2] }
  }));
  const plan = { departureTime: '08:00', transportMode: 'other', days: [{ dayNumber: 1, items: [
    locked[4], { locationId: 'new-cafe', locationName: 'Cafe Võng Đầm Sen', durationMinutes: 60, location: { latitude: 10.54, longitude: 107.48 } },
    locked[0], locked[2], { locationId: 'new-museum', locationName: 'Bảo tàng địa đạo Long Phước', durationMinutes: 120, location: { latitude: 10.55, longitude: 107.49 } },
    locked[5], locked[1], locked[3]
  ] }] };
  const result = await scheduleManualDraft({ plan, optimize: true });
  const lockedOrder = result.days[0].items.filter(item => item.locationId?.startsWith('locked-')).map(item => item.locationId);
  assert.deepEqual(lockedOrder, locked.map(item => item.locationId));
  const scheduledTimes = result.days[0].items.map(item => item.startTime).filter(Boolean);
  assert.deepEqual(scheduledTimes, [...scheduledTimes].sort(), 'visible scheduled stops must stay chronological around locked times');
});

test('manual optimization keeps an overlong stop on its selected day instead of carrying it over', async () => {
  const plan = { departureTime: '08:00', transportMode: 'car', startLocationPoint: { latitude: 21, longitude: 105 }, days: [
    { dayNumber: 1, items: [{ locationId: 'long', locationName: 'Long visit', location: { latitude: 21.001, longitude: 105 }, durationMinutes: 900 }] },
    { dayNumber: 2, items: [{ locationId: 'second', locationName: 'Second day', location: { latitude: 21.002, longitude: 105 }, durationMinutes: 60 }] }
  ] };
  const result = await scheduleManualDraft({ plan, optimize: true });
  assert.deepEqual(result.days.map(day => day.items.map(item => item.locationId)), [['long'], ['second']]);
  assert.match(result.days[0].items[0].scheduleConflict || '', /vượt quá 21:30/);
  assert.ok(result.days[1].items[0].startTime);
});

test('manual day scheduling returns other days unchanged and flags overlapping locked times', async () => {
  const plan = { days: [
    { dayNumber: 1, items: [{ locationId: 'x', locationName: 'X', startTime: '10:00', endTime: '12:00' }, { locationId: 'y', locationName: 'Y', startTime: '11:00', endTime: '13:00' }] },
    { dayNumber: 2, items: [{ locationId: 'z', locationName: 'Z', startTime: null }] }
  ] };
  const result = await scheduleManualDraft({ plan, dayNumber: 1 });
  assert.equal(result.days[0].items.length, 2);
  assert.equal(result.days[0].items.find(item => item.locationId === 'x').startTime, '10:00');
  assert.ok(result.days[0].items.some(item => /chồng lấn/.test(item.scheduleConflict || '')));
  assert.deepEqual(result.days[1], plan.days[1]);
});

test('manual autofill uses the first known itinerary point as the start when no start location is set', async () => {
  const plan = { departureTime: '08:00', transportMode: 'car', days: [
    { dayNumber: 1, items: [{ locationId: 'first', locationName: 'First stop', location: { latitude: 21, longitude: 105 }, durationMinutes: 60 }] },
    { dayNumber: 2, items: [{ locationId: 'next', locationName: 'Next stop', location: { latitude: 21.02, longitude: 105.02 }, durationMinutes: 60 }] }
  ] };
  const result = await scheduleManualDraft({ plan, dayNumber: 2 });
  const secondDayStop = result.days[1].items[0];
  assert.ok(secondDayStop.startTime);
  assert.doesNotMatch(secondDayStop.scheduleConflict || '', /Chưa xác định được tọa độ điểm xuất phát/);
});

test('manual autofill safely accepts an explicit null start point', async () => {
  const plan = { departureTime: '08:00', transportMode: 'car', startLocationPoint: null, days: [
    { dayNumber: 1, items: [{ locationId: 'first', locationName: 'First stop', location: { latitude: 21, longitude: 105 }, durationMinutes: 60 }] }
  ] };
  const result = await scheduleManualDraft({ plan, dayNumber: 1 });
  assert.match(result.days[0].items[0].startTime, /^08:/);
});

test('manual scheduler treats missing and sentinel restaurant coordinates as unknown and still schedules meals', async () => {
  const plan = { departureTime: '08:00', transportMode: 'car', startLocationPoint: { latitude: 0, longitude: 0 }, days: [
    { dayNumber: 1, items: [{ locationId: 'meal', locationName: 'Cơm Quán Lá', location: { id: 'meal', name: 'Cơm Quán Lá', category: 'catering', subcategory: 'catering.restaurant', latitude: 0, longitude: 0 }, durationMinutes: 60 }] }
  ] };
  const result = await scheduleManualDraft({ plan, dayNumber: 1 });
  const meal = result.days[0].items[0];
  assert.equal(meal.startTime, '08:00');
  assert.equal(meal.endTime, '09:00');
  assert.equal(meal.travelDataMissing, true);
  assert.equal(meal.scheduleConflict, null);
});

test('manual scheduler places breakfast lunch dinner in separate meal windows', async () => {
  const meals = [
    ['breakfast', 'Bánh mì sáng'], ['lunch', 'Cơm trưa'], ['dinner', 'Hải sản tối']
  ].map(([id, name], index) => ({ locationId: id, locationName: name, manualPreferenceRank: index + 1, durationMinutes: 60, location: { id, name, category: 'catering', subcategory: 'catering.restaurant' } }));
  const plan = { departureTime: '08:00', transportMode: 'other', days: [{ dayNumber: 1, items: [
    { locationId: 'beach', locationName: 'Bãi biển', manualPreferenceRank: 0, durationMinutes: 60, location: { name: 'Bãi biển', category: 'attraction' } },
    ...meals,
    { locationId: 'museum', locationName: 'Bảo tàng', manualPreferenceRank: 4, durationMinutes: 60, location: { name: 'Bảo tàng', category: 'museum' } }
  ] }] };
  const result = await scheduleManualDraft({ plan });
  const scheduledMeals = result.days[0].items.filter(item => ['breakfast', 'lunch', 'dinner'].includes(item.locationId));
  assert.equal(scheduledMeals.length, 3);
  const starts = Object.fromEntries(scheduledMeals.map(item => [item.locationId, Number(item.startTime.slice(0, 2)) * 60 + Number(item.startTime.slice(3, 5))]));
  assert.ok(starts.breakfast >= 7 * 60 && starts.breakfast <= 9 * 60 + 30);
  assert.ok(starts.lunch >= 11 * 60 && starts.lunch <= 14 * 60);
  assert.ok(starts.dinner >= 17 * 60 && starts.dinner <= 20 * 60 + 30);
  assert.ok(scheduledMeals.every(item => !item.scheduleConflict));
});

test('manual scheduler adds a late-night meal window only when requested', async () => {
  const plan = { departureTime: '08:00', transportMode: 'other', days: [{ dayNumber: 1, items: [
    ...[['breakfast', 'Bánh mì sáng'], ['lunch', 'Cơm trưa'], ['dinner', 'Hải sản tối'], ['late', 'Ăn khuya']].map(([id, name], index) => ({
      locationId: id, locationName: name, manualPreferenceRank: index, durationMinutes: 45,
      location: { id, name, category: 'catering', subcategory: 'catering.restaurant' }
    }))
  ] }] };
  const regular = await scheduleManualDraft({ plan });
  const requested = await scheduleManualDraft({ plan, preferences: ['nightlife'] });
  assert.match(regular.days[0].items.find(item => item.locationId === 'late').scheduleConflict || '', /khung giờ ăn/);
  const lateMeal = requested.days[0].items.find(item => item.locationId === 'late');
  assert.equal(lateMeal.startTime, '21:30');
  assert.equal(lateMeal.scheduleConflict, null);
});
