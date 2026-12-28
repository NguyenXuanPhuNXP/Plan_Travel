import test from 'node:test';
import assert from 'node:assert/strict';
import { adjustPlanForActualTime, optimizePlanDraft } from '../src/services/aiV2Service.js';
import aiV2Routes from '../src/routes/aiV2.js';

const place = (id, name, latitude, longitude, extra = {}) => ({
  locationId: id,
  locationName: name,
  location: { id, name, latitude, longitude, ...extra },
  durationMinutes: 60,
  startTime: null,
  endTime: null
});

test('AI optimizer endpoint is registered as an authenticated user route', () => {
  const layer = aiV2Routes.stack.find(entry => entry.route?.path === '/planner/optimize' && entry.route.methods.post);
  assert.ok(layer);
  assert.ok(layer.route.stack.length >= 3, 'route should run authentication, user role, and controller middleware');
});

test('actual-time adjustment endpoint is registered as an authenticated user route', () => {
  const layer = aiV2Routes.stack.find(entry => entry.route?.path === '/planner/adjust-actual-time' && entry.route.methods.post);
  assert.ok(layer);
  assert.ok(layer.route.stack.length >= 3, 'route should run authentication, user role, and controller middleware');
});

test('actual-time adjustment keeps previous days and completed stops unchanged, and schedules the remaining day later', async () => {
  const completed = { ...place('done', 'Completed stop', null, null), startTime: '08:00', endTime: '09:00' };
  const pending = { ...place('next', 'Next stop', 21.001, 105.001), startTime: '10:00', endTime: '11:00' };
  const later = { ...place('later', 'Later stop', 21.002, 105.002), startTime: '15:00', endTime: '16:00', userTimeLocked: true };
  const previousDay = { dayNumber: 1, items: [{ ...place('yesterday', 'Previous day', null, null), startTime: '10:00', endTime: '11:00' }] };
  const plan = { departureTime: '08:00', days: [previousDay, { dayNumber: 2, items: [completed, pending, later] }] };
  const result = await adjustPlanForActualTime({ plan, adjustment: { dayNumber: 2, itemIndex: 1, scenario: 'later', minutes: 60 }, maxStopsPerDay: 8 });
  assert.deepEqual(result.plan.days[0], previousDay);
  assert.deepEqual(result.plan.days[1].items[0], completed);
  assert.equal(result.plan.days[1].items.length, 3);
  assert.ok(result.plan.days[1].items[1].startTime >= '11:00');
  assert.equal(result.plan.days[1].items[2].startTime, '15:00');
  assert.equal(result.plan.days[1].items[2].endTime, '16:00');
  assert.ok(result.changed);
});

test('actual-time adjustment supports earlier and exact actual times', async () => {
  const plan = { days: [{ dayNumber: 1, items: [place('first', 'First stop', 21, 105), place('second', 'Second stop', 21.001, 105.001)] }] };
  const earlier = await adjustPlanForActualTime({ plan, adjustment: { dayNumber: 1, itemIndex: 0, scenario: 'earlier', minutes: 30 } });
  assert.ok(earlier.plan.days[0].items[0].startTime < '08:00');
  const actual = await adjustPlanForActualTime({ plan, adjustment: { dayNumber: 1, itemIndex: 0, scenario: 'actual_time', actualTime: '10:15' } });
  assert.equal(actual.plan.days[0].items[0].startTime, '10:15');
  assert.ok(actual.plan.days[0].items[1].startTime >= '11:15');
});

test('the selected place remains the fixed actual-time anchor when optimizing its remaining stops', async () => {
  const first = { ...place('done', 'Already visited', 21, 105), startTime: '08:00', endTime: '09:00' };
  const anchor = { ...place('anchor', 'Arrival point', 21.002, 105.002), startTime: '14:00', endTime: '15:00' };
  const nearer = { ...place('nearer', 'Nearby next point', 21.0021, 105.0021), startTime: '15:30', endTime: '16:30' };
  const plan = { departureTime: '08:00', days: [{ dayNumber: 1, items: [first, anchor, nearer] }] };
  const result = await adjustPlanForActualTime({ plan, adjustment: { dayNumber: 1, itemIndex: 1, scenario: 'actual_time', actualTime: '12:00' } });
  assert.deepEqual(result.plan.days[0].items.slice(0, 2).map(item => item.locationId), ['done', 'anchor']);
  assert.equal(result.plan.days[0].items[1].startTime, '12:00');
  assert.equal(result.plan.days[0].items[1].endTime, '13:00');
  assert.ok(result.plan.days[0].items[2].startTime >= '13:00');
  assert.match(result.summary, /2 điểm chưa diễn ra/);
  assert.deepEqual(plan.days[0].items, [first, anchor, nearer], 'preview must not mutate its input plan');
});

test('unavailable stop is only proposed for skipping and is not removed from the input plan', async () => {
  const plan = { days: [{ dayNumber: 1, items: [place('blocked', 'Closed place', 21, 105), place('next', 'Next place', 21.001, 105.001)] }] };
  const result = await adjustPlanForActualTime({ plan, adjustment: { dayNumber: 1, itemIndex: 0, scenario: 'unavailable', note: 'Closed today' } });
  assert.equal(plan.days[0].items.length, 2);
  assert.equal(result.plan.days[0].items.some(item => item.locationId === 'blocked'), false);
  assert.deepEqual(result.skipped, [{ name: 'Closed place', reason: 'Closed today' }]);
});

test('actual-time adjustment validates day, anchor, scenario, and clock input', async () => {
  const plan = { days: [{ dayNumber: 1, items: [place('a', 'A', null, null)] }] };
  await assert.rejects(() => adjustPlanForActualTime({ plan, adjustment: { dayNumber: 2, itemIndex: 0, scenario: 'later', minutes: 20 } }), error => error.code === 'INVALID_ACTUAL_TIME_ANCHOR');
  await assert.rejects(() => adjustPlanForActualTime({ plan, adjustment: { dayNumber: 1, itemIndex: 0, scenario: 'actual_time', actualTime: '25:70' } }), error => error.code === 'INVALID_ACTUAL_TIME_VALUE');
  await assert.rejects(() => adjustPlanForActualTime({ plan, adjustment: { dayNumber: 1, itemIndex: 0, scenario: 'later', minutes: 800 } }), error => error.code === 'INVALID_ACTUAL_TIME_OFFSET');
});

test('optimizer keeps every selected stop, schedules unset times, and preserves a user-locked interval', async () => {
  const plan = {
    planName: 'Test draft', departureTime: '08:00', maxStopsPerDay: 4,
    startLocation: { name: 'Origin', latitude: 21.028, longitude: 105.854 },
    days: [{ dayNumber: 1, items: [
      place('late', 'Late stop', 21.04, 105.85),
      { ...place('locked', 'Locked stop', 21.03, 105.86), startTime: '13:00', endTime: '14:00', userTimeLocked: true },
      place('early', 'Early stop', 21.029, 105.855)
    ] }]
  };
  const result = await optimizePlanDraft({ plan, days: 1, maxStopsPerDay: 4, departureTime: '08:00', startLocation: plan.startLocation });
  const items = result.plan.days[0].items;
  assert.equal(items.length, 3);
  assert.deepEqual(new Set(items.map(item => item.locationId)), new Set(['late', 'locked', 'early']));
  assert.equal(items.find(item => item.locationId === 'locked').startTime, '13:00');
  assert.equal(items.find(item => item.locationId === 'locked').endTime, '14:00');
  assert.ok(items.filter(item => item.locationId !== 'locked').every(item => item.startTime && item.endTime));
});

test('optimizer proposes removing final-day stops that exceed the daily stop limit', async () => {
  const plan = { days: [{ dayNumber: 1, items: [
    place('a', 'A', 21, 105), place('b', 'B', 21.001, 105.001), place('c', 'C', 21.002, 105.002)
  ] }] };
  const result = await optimizePlanDraft({ plan, days: 1, maxStopsPerDay: 1 });
  assert.equal(result.plan.days[0].items.length, 1);
  assert.equal(result.removedCount, 2);
  assert.equal(result.changes.filter(change => change.removed).length, 2);
});

test('optimizer keeps an overrun stop on its original day and does not move it into the next day', async () => {
  const late = place('late', 'Late stop', 21, 105, { durationMinutes: 180 });
  const nextDay = place('next', 'Next day stop', 21.001, 105.001, { durationMinutes: 60 });
  const plan = {
    startLocation: { name: 'Origin', latitude: 21, longitude: 105 },
    days: [
      { dayNumber: 1, items: [late] },
      { dayNumber: 2, items: [nextDay] }
    ]
  };
  const result = await optimizePlanDraft({ plan, days: 2, departureTime: '21:00', startLocation: plan.startLocation });
  const lateInDayOne = result.plan.days[0].items.find(item => item.locationId === 'late');
  assert.ok(lateInDayOne);
  assert.equal(lateInDayOne.startTime, null);
  assert.match(lateInDayOne.scheduleConflict, /21:30/);
  assert.equal(result.plan.days[1].items.some(item => item.locationId === 'late'), false);
  assert.ok(result.plan.days[1].items.some(item => item.locationId === 'next'));
  assert.ok(result.conflicts.some(conflict => conflict.name === 'Late stop'));
});

test('optimizer proposes removing an infeasible final-day stop and keeps the source plan unchanged', async () => {
  const late = place('late-final', 'Late final stop', 21, 105, { durationMinutes: 180 });
  const plan = {
    startLocation: { name: 'Origin', latitude: 21, longitude: 105 },
    days: [
      { dayNumber: 1, items: [place('day-one', 'Day one stop', 21.001, 105.001)] },
      { dayNumber: 2, items: [{ ...late, notBeforeTime: '21:00' }] }
    ]
  };
  const result = await optimizePlanDraft({ plan, days: 2, departureTime: '21:00', startLocation: plan.startLocation });
  assert.equal(result.plan.days[1].items.some(item => item.locationId === 'late-final'), false);
  assert.equal(plan.days[1].items.some(item => item.locationId === 'late-final'), true);
  assert.equal(result.removedCount, 1);
  assert.ok(result.changes.some(change => change.removed && change.name === 'Late final stop'));
});

test('optimizer recalculates old warnings and returns warnings that still remain', async () => {
  const origin = { name: 'Origin', latitude: 21, longitude: 105 };
  const plan = {
    startLocation: origin,
    warnings: [{ day: 1, location: 'Old stop', reason: 'Old stale warning', severity: 'high' }],
    days: [{ dayNumber: 1, items: [place('current', 'Current stop', 21.001, 105.001)] }]
  };
  const result = await optimizePlanDraft({ plan, days: 1, startLocation: origin });
  assert.deepEqual(result.warnings, result.plan.warnings);
  assert.equal(result.warningSummary.checked, 1);
  assert.equal(result.warningSummary.noLongerReported, 1);
  assert.equal(result.warningSummary.remaining, result.warnings.length);
  assert.equal(result.warningSummary.remaining, 0);
});

test('optimizer clears a stale meal-window warning by rescheduling the meal place', async () => {
  const origin = { name: 'Origin', latitude: 21, longitude: 105 };
  const meal = {
    ...place('meal', 'Lunch restaurant', 21.001, 105.001, { category: 'restaurant' }),
    startTime: '20:00', endTime: '21:00',
    notBeforeTime: '20:00', latestStartTime: '21:00', scheduleSlot: 'lunch',
    scheduleConflict: 'Khung giờ ăn/nghỉ tham khảo đã bị vượt; cần điều chỉnh lịch'
  };
  const plan = {
    startLocation: origin,
    warnings: [{ day: 1, locationId: 'meal', location: 'Lunch restaurant', reason: meal.scheduleConflict, severity: 'high' }],
    days: [{ dayNumber: 1, items: [meal] }]
  };
  const result = await optimizePlanDraft({ plan, days: 1, startLocation: origin });
  const rescheduledMeal = result.plan.days[0].items.find(item => item.locationId === 'meal');
  assert.ok(rescheduledMeal);
  assert.ok(rescheduledMeal.startTime >= '07:00' && rescheduledMeal.startTime <= '20:00');
  assert.equal(rescheduledMeal.scheduleConflict, null);
  assert.equal(result.warningSummary.resolutions[0].status, 'rescheduled');
  assert.match(result.warningSummary.resolutions[0].message, /Đã xếp lại/);
});

test('optimizer uses the departure location to improve stop order and writes travel-aware times', async () => {
  const origin = { name: 'Origin', latitude: 21, longitude: 105 };
  const plan = { days: [{ dayNumber: 1, items: [
    place('far', 'Far stop', 22, 106),
    place('near', 'Near stop', 21.001, 105.001)
  ] }] };
  const result = await optimizePlanDraft({ plan, days: 1, startLocation: origin, departureTime: '08:00' });
  const items = result.plan.days[0].items;
  assert.equal(items[0].locationId, 'near');
  assert.ok(items[0].startTime >= '08:00');
  assert.ok(items[1].startTime >= items[0].endTime);
  assert.ok(result.changed);
  assert.ok(result.changes.some(change => change.fromPosition !== change.toPosition));
});

test('AI preference adjustment moves a liked stop earlier and a disliked stop later without removing it', async () => {
  const origin = { name: 'Origin', latitude: 21, longitude: 105 };
  const target = place('target', 'Target stop', 21.02, 105.02, { category: 'attraction' });
  const first = place('first', 'First option', 21.001, 105.001, { category: 'attraction' });
  const second = place('second', 'Second option', 21.002, 105.002, { category: 'attraction' });
  const plan = { startLocation: origin, days: [{ dayNumber: 1, items: [first, target, second] }] };
  const liked = await optimizePlanDraft({ plan: { ...plan, days: [{ ...plan.days[0], items: [first, { ...target, manualPreferenceRank: -100 }, second] }] }, days: 1, startLocation: origin, prioritizeRelevance: true });
  const disliked = await optimizePlanDraft({ plan: { ...plan, days: [{ ...plan.days[0], items: [first, { ...target, manualPreferenceRank: 100 }, second] }] }, days: 1, startLocation: origin, prioritizeRelevance: true });
  assert.equal(liked.plan.days[0].items[0].locationId, 'target');
  assert.equal(disliked.plan.days[0].items.at(-1).locationId, 'target');
  assert.equal(disliked.plan.days[0].items.length, 3);
});

test('optimizer preserves overlapping user-locked times and marks both stops as conflicts', async () => {
  const first = { ...place('first', 'First locked', 21, 105), startTime: '10:00', endTime: '11:00', userTimeLocked: true };
  const second = { ...place('second', 'Second locked', 21.001, 105.001), startTime: '10:30', endTime: '11:30', userTimeLocked: true };
  const result = await optimizePlanDraft({ plan: { days: [{ dayNumber: 1, items: [first, second] }] }, days: 1 });
  assert.deepEqual(result.plan.days[0].items.map(item => [item.startTime, item.endTime]), [['10:00', '11:00'], ['10:30', '11:30']]);
  assert.ok(result.plan.days[0].items.every(item => /chồng lấn/i.test(item.scheduleConflict || '')));
  assert.ok(result.conflicts.length >= 2);
});

test('optimizer validates day count, stop limit, and time values', async () => {
  await assert.rejects(() => optimizePlanDraft({ plan: { days: [] }, days: 0 }), error => error.code === 'INVALID_OPTIMIZATION_PLAN');
  await assert.rejects(() => optimizePlanDraft({ plan: { days: [{ items: [place('a', 'A', 21, 105)] }] }, days: 1, maxStopsPerDay: 21 }), error => error.code === 'INVALID_OPTIMIZATION_LIMIT');
  const badTime = { days: [{ items: [{ ...place('a', 'A', 21, 105), startTime: '25:70' }] }] };
  await assert.rejects(() => optimizePlanDraft({ plan: badTime, days: 1 }), error => error.code === 'INVALID_OPTIMIZATION_TIME');
  const badInterval = { days: [{ items: [{ ...place('a', 'A', 21, 105), startTime: '12:00', endTime: '11:00' }] }] };
  await assert.rejects(() => optimizePlanDraft({ plan: badInterval, days: 1 }), error => error.code === 'INVALID_OPTIMIZATION_INTERVAL');
});

test('optimizer keeps locations without coordinates and surfaces missing route data', async () => {
  const plan = { days: [{ dayNumber: 1, items: [place('no-coordinates', 'Unknown point', null, null)] }] };
  const result = await optimizePlanDraft({ plan, days: 1 });
  assert.equal(result.plan.days[0].items.length, 1);
  assert.equal(result.plan.days[0].items[0].locationId, 'no-coordinates');
  assert.ok(result.plan.warnings.some(item => /tọa độ/i.test(item.reason)));
});
