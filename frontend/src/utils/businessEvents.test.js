import test from 'node:test';
import assert from 'node:assert/strict';
import { formatBusinessEventReason, getAdminApplicationAddress } from './businessEvents.js';

test('event reasons handle empty, plain legacy text, and JSON snapshots with Vietnamese UTF-8', () => {
  assert.equal(formatBusinessEventReason(null), null);
  assert.equal(formatBusinessEventReason(''), null);
  assert.equal(formatBusinessEventReason('Cần bổ sung giấy tờ'), 'Cần bổ sung giấy tờ');

  const reason = JSON.stringify({ before: { address: 'Tây Ninh' }, after: { address: 'Nguyễn Chí Thanh' } });
  const formatted = formatBusinessEventReason(reason);
  assert.match(formatted, /Tây Ninh/);
  assert.match(formatted, /Nguyễn Chí Thanh/);
  assert.equal(JSON.parse(formatted).before.address, 'Tây Ninh');
  assert.equal(formatBusinessEventReason('{old malformed event'), '{old malformed event');
});

test('Admin only uses a healthy linked Business address when submitted text shows encoding loss', () => {
  const damaged = { payload: { address: 'T�y Ninh' }, businessAddress: 'Tây Ninh' };
  assert.deepEqual(getAdminApplicationAddress(damaged), {
    address: 'Tây Ninh',
    recoveredFromCurrentBusiness: true,
    submittedAddress: 'T�y Ninh'
  });
  assert.deepEqual(getAdminApplicationAddress({ payload: { address: 'Nguy?n Ch� Thanh' }, businessAddress: 'Nguy?n Ch� Thanh' }), {
    address: 'Nguy?n Ch� Thanh',
    recoveredFromCurrentBusiness: false,
    submittedAddress: null
  });
  assert.deepEqual(getAdminApplicationAddress({ payload: { address: 'Tây Ninh' }, businessAddress: 'Tây Ninh' }), {
    address: 'Tây Ninh',
    recoveredFromCurrentBusiness: false,
    submittedAddress: null
  });
});
