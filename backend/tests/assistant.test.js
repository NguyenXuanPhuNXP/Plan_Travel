import test from 'node:test';
import assert from 'node:assert/strict';
import { askAssistant, OUT_OF_SCOPE } from '../src/services/assistantService.js';

test('assistant rejects out-of-scope questions before model calls', async () => {
  const result = await askAssistant({ ip: 'test-assistant' }, 'Giúp tôi chọn một chiếc điện thoại');
  assert.equal(result.outOfScope, true);
  assert.equal(result.answer, OUT_OF_SCOPE);
});

test('assistant supports temporary travel sessions without a configured model key', async () => {
  const result = await askAssistant({ ip: 'test-assistant-valid' }, 'Nên đi đâu ở Đà Nẵng trong một ngày?');
  assert.equal(result.outOfScope, false);
  assert.match(result.answer, /địa điểm|lịch trình/i);
  assert.equal(result.session, 'temporary');
});
