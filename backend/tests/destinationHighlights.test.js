import test from 'node:test';
import assert from 'node:assert/strict';
import { access } from 'node:fs/promises';
import { DESTINATION_HIGHLIGHTS, destinationHighlights } from '../../frontend/src/utils/destinationHighlights.js';
import { destinationImage } from '../../frontend/src/utils/destinationImages.js';

test('Destination guides include local covers and resolve only matching names', async () => {
  assert.equal(DESTINATION_HIGHLIGHTS.length, 17);
  assert.equal(new Set(DESTINATION_HIGHLIGHTS.map(item => item.slug)).size, 17);
  assert.equal(DESTINATION_HIGHLIGHTS.reduce((sum, item) => sum + item.places.length, 0), 68);
  assert.equal(destinationHighlights(' DA NANG ').destination, 'Đà Nẵng');
  assert.equal(destinationHighlights('sapa').destination, 'Sa Pa');
  assert.equal(destinationHighlights('sai gon').destination, 'Thành phố Hồ Chí Minh');
  assert.equal(destinationHighlights('Unknown city'), null);
  assert.ok(destinationHighlights('Hạ Long').places.some(([name]) => name === 'Hang Sửng Sốt'));
  for (const item of DESTINATION_HIGHLIGHTS) {
    assert.ok(item.description && item.idealDays);
    assert.equal(new Set(item.places.map(([name]) => name)).size, item.places.length);
    assert.equal(new URL(item.source).protocol, 'https:');
    assert.ok(item.places.every(([name, description]) => name && description));
    const cover = destinationImage(item.destination);
    const coverFile = cover.startsWith('file:')
      ? new URL(cover)
      : new URL(`../../frontend/public${cover}`, import.meta.url);
    assert.ok(coverFile.pathname.endsWith(`/destinations/${item.slug}.jpg`));
    await access(coverFile);
  }
});
