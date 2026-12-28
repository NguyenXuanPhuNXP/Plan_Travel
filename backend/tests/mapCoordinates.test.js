import test from 'node:test';
import assert from 'node:assert/strict';
import { mapCoordinates } from '../../frontend/src/utils/mapCoordinates.js';

test('map coordinates preserve the point supplied by the result', () => {
  assert.deepEqual(mapCoordinates({ latitude: '10.78135', longitude: 106.69522 }), { lat: 10.78135, lng: 106.69522 });
  assert.deepEqual(mapCoordinates({ lat: 0, lng: 0 }), { lat: 0, lng: 0 });
});

test('invalid result coordinates never become Leaflet markers at zero', () => {
  for (const location of [
    null, {}, { latitude: null, longitude: null }, { latitude: ' ', longitude: 0 },
    { latitude: false, longitude: 0 }, { latitude: NaN, longitude: 0 },
    { latitude: 91, longitude: 106 }, { latitude: 10, longitude: -181 }
  ]) {
    assert.equal(mapCoordinates(location), null);
  }
});
