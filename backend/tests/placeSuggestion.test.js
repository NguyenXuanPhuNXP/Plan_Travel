import test from 'node:test';
import assert from 'node:assert/strict';
import { parsePlaceIntent, rankPlaceCandidates } from '../src/services/placeSuggestionService.js';

test('place intent extracts category and descriptive terms', () => {
  const intent = parsePlaceIntent('quán cà phê yên tĩnh gần biển');
  assert.deepEqual(intent.categories, ['cafe', 'beach']);
  assert.ok(intent.terms.includes('yen'));
  assert.ok(intent.terms.includes('tinh'));
  assert.ok(intent.terms.includes('bien'));
});

test('relevance comes before distance and missing rank/rating do not remove a match', () => {
  const result = rankPlaceCandidates([
    { id: '1', name: 'Quán cà phê yên tĩnh', category: 'catering.cafe', distanceKm: 10, rank: null, rating: null },
    { id: '2', name: 'Quán cà phê', category: 'catering.cafe', distanceKm: 1, rank: 1, rating: 5 },
    { id: '3', name: 'Bãi biển', category: 'beach', distanceKm: 1, rank: 2, rating: 5 }
  ], 'quán cà phê yên tĩnh');
  assert.equal(result[0].id, '1');
  assert.ok(result.some(item => item.id === '1'));
});
