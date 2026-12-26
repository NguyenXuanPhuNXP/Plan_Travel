import test from 'node:test';
import assert from 'node:assert/strict';
import prisma from '../src/config/db.js';
import { autoFillManualDay, getManualMealSlots } from '../src/controllers/suggestionController.js';

test('manual meal count requires distinct breakfast, lunch and dinner windows', () => {
  const items = [
    { locationName: 'Quán cơm A', startTime: '11:30', location: { category: 'catering', subcategory: 'catering.restaurant' } },
    { locationName: 'Quán cơm B', startTime: '12:45', location: { category: 'catering', subcategory: 'catering.restaurant' } },
    { locationName: 'Cafe tối', startTime: '18:00', location: { category: 'catering', subcategory: 'catering.cafe' } }
  ];
  assert.deepEqual([...getManualMealSlots(items)], ['lunch']);
  items.push({ locationName: 'Bánh mì sáng', startTime: '08:00', location: { category: 'catering', subcategory: 'catering.restaurant' } });
  items.push({ locationName: 'Hải sản tối', startTime: '18:30', location: { category: 'catering', subcategory: 'catering.restaurant' } });
  assert.deepEqual([...getManualMealSlots(items)], ['lunch', 'breakfast', 'dinner']);
  items.push({ locationName: 'Ăn khuya', startTime: '22:00', location: { category: 'catering', subcategory: 'catering.restaurant' } });
  assert.ok(!getManualMealSlots(items).has('late-night'));
  assert.ok(getManualMealSlots(items, true).has('late-night'));
});

test('manual autofill retains the validated requested day number', async () => {
  const originalFindUnique = prisma.itineraries.findUnique;
  const updatedAt = new Date('2026-12-26T10:00:00.000Z');
  prisma.itineraries.findUnique = async () => ({ user_id: 5n, collaborators: [], updated_at: updatedAt });
  const plan = {
    destination: 'Vũng Tàu', maxStopsPerDay: 8,
    days: [
      { dayNumber: 1, items: [] },
      { dayNumber: 2, items: Array.from({ length: 8 }, (_, index) => ({ locationId: String(index + 1), locationName: `Activity ${index + 1}` })) }
    ]
  };
  const request = {
    user: { id: '5' },
    body: { itineraryId: '9', expectedUpdatedAt: updatedAt.toISOString(), dayNumber: 2, maxStopsPerDay: 8, preferences: [], plan }
  };
  let response;
  try {
    await autoFillManualDay(request, { json: value => { response = value; } });
    assert.equal(response.added, 0);
    assert.match(response.reason, /đạt giới hạn/);
    assert.equal(response.plan.days[1].items.length, 8);
  } finally {
    prisma.itineraries.findUnique = originalFindUnique;
  }
});

test('manual autofill validation accepts multi-day accommodation durations but bounds activities', async () => {
  const originalFindUnique = prisma.itineraries.findUnique;
  const updatedAt = new Date('2026-12-26T10:00:00.000Z');
  prisma.itineraries.findUnique = async () => ({ user_id: 5n, collaborators: [], updated_at: updatedAt });
  const base = {
    itineraryId: '9', expectedUpdatedAt: updatedAt.toISOString(), dayNumber: 2,
    maxStopsPerDay: 8, preferences: [], plan: {
      destination: 'Vũng Tàu', maxStopsPerDay: 8,
      days: [
        { dayNumber: 1, items: [{ locationId: 'hotel', locationName: 'Vũng Tàu', location: { category: 'accommodation.hotel' }, durationMinutes: 2880 }] },
        { dayNumber: 2, items: Array.from({ length: 8 }, (_, index) => ({ locationId: String(index + 1), locationName: `Activity ${index + 1}` })) }
      ]
    }
  };
  const request = { user: { id: '5' }, body: base };
  let response;
  try {
    await autoFillManualDay(request, { json: value => { response = value; } });
    assert.equal(response.added, 0);
    request.body.plan.days[0].items[0] = { locationId: 'activity', locationName: 'Long activity', durationMinutes: 2880 };
    await assert.rejects(autoFillManualDay(request, { json: () => {} }), error => error.status === 400);
  } finally {
    prisma.itineraries.findUnique = originalFindUnique;
  }
});
