import test from 'node:test';
import assert from 'node:assert/strict';
import { getSeasonalDestinations } from '../../frontend/src/utils/seasonalDestinations.js';
import { DESTINATION_HIGHLIGHTS } from '../../frontend/src/utils/destinationHighlights.js';

const slugsAt = timestamp => getSeasonalDestinations(new Date(timestamp)).map(season => season.slug);

test('Explore seasons switch at midnight in Vietnam and include year-crossing windows', () => {
  assert.ok(!slugsAt('2026-05-19T16:59:59Z').includes('ninh-binh'));
  assert.ok(slugsAt('2026-05-19T17:00:00Z').includes('ninh-binh'));
  assert.ok(slugsAt('2026-06-10T16:59:59Z').includes('ninh-binh'));
  assert.ok(!slugsAt('2026-06-10T17:00:00Z').includes('ninh-binh'));
  assert.ok(slugsAt('2026-12-31T16:59:59Z').includes('phu-quoc'));
  assert.ok(slugsAt('2026-12-31T17:00:00Z').includes('phu-quoc'));
  assert.ok(!slugsAt('2027-04-30T17:00:00Z').includes('phu-quoc'));
});

test('Every day has a seasonal recommendation with an existing destination guide', () => {
  const guides = new Set(DESTINATION_HIGHLIGHTS.map(guide => guide.slug));
  for (const date = new Date('2028-01-01T00:00:00Z'); date.getUTCFullYear() === 2028; date.setUTCDate(date.getUTCDate() + 1)) {
    const items = getSeasonalDestinations(date);
    assert.ok(items.length > 0, date.toISOString());
    assert.equal(new Set(items.map(item => item.slug)).size, items.length);
    assert.ok(items.every(item => guides.has(item.slug) && new URL(item.source).protocol === 'https:'));
  }
});
