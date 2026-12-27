import test from 'node:test';
import assert from 'node:assert/strict';
import { optimizePlanDraft } from '../src/services/aiV2Service.js';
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

test('optimizer keeps over-capacity stops visible and reports a schedule conflict', async () => {
  const plan = { days: [{ dayNumber: 1, items: [
    place('a', 'A', 21, 105), place('b', 'B', 21.001, 105.001), place('c', 'C', 21.002, 105.002)
  ] }] };
  const result = await optimizePlanDraft({ plan, days: 1, maxStopsPerDay: 1 });
  assert.equal(result.plan.days[0].items.length, 3);
  assert.ok(result.plan.days[0].items.some(item => item.scheduleConflict));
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
