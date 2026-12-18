import test from 'node:test';
import assert from 'node:assert/strict';
import { assistantStorageKey, parseAssistantState, serializeAssistantState } from '../../frontend/src/utils/assistantSession.js';

test('assistant history is scoped to the login session and drops pending replies', () => {
  const key = assistantStorageKey({ id: 7 }, 'session-a');
  assert.equal(key, 'plantravel:assistant-chat:v1:account:7:session-a');
  assert.notEqual(key, assistantStorageKey({ id: 7 }, 'session-b'));
  const restored = parseAssistantState(serializeAssistantState([
    { role: 'user', text: 'Đà Lạt' },
    { role: 'assistant', text: 'Đang tìm…', pending: true }
  ], { place: 'đà lạt' }, null));
  assert.equal(restored.messages.length, 1);
  assert.equal(restored.context.place, 'đà lạt');
});

test('assistant state parser safely resets malformed storage', () => {
  assert.deepEqual(parseAssistantState('{oops'), { messages: [], context: {}, chatPlan: null });
  assert.equal(assistantStorageKey(null, 'session-a'), null);
});
