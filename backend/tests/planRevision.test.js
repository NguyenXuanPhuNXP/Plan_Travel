import test from 'node:test';
import assert from 'node:assert/strict';
import { visitKey } from '../src/services/planRevisionService.js';

test('plan revision uses stable location keys and day-scoped custom activity keys', () => {
  assert.equal(visitKey({ locationId: '42', locationName: 'Bảo tàng' }, 1), 'location:42');
  assert.equal(visitKey({ customName: '  Ăn tối  ' }, 2), 'custom:an toi:2');
  assert.notEqual(visitKey({ customName: 'Ăn tối' }, 1), visitKey({ customName: 'Ăn tối' }, 2));
});

test('revision keys normalize Vietnamese custom activity names like the frontend', () => {
  assert.equal(visitKey({ customName: 'Ăn tối' }, 1), 'custom:an toi:1');
});
