import apiClient from './apiClient';

export const ASSISTANT_PROMPTS = [
  'Ngày mai Đà Lạt có mưa không?',
  'Ở Đà Lạt có chỗ nào đẹp để check-in?',
  'Lên lịch đi Vũng Tàu một ngày cho một người.',
  'Gợi ý vài quán ăn ở Đà Lạt.',
  'Nếu trời mưa ở Đà Lạt thì nên đi đâu?'
];

// A prompt label identifies a UI suggestion; it must never become the
// deduplication key. Every new send gets a fresh id, while retryAssistant
// deliberately passes the original message.requestId back to the API.
export function createAssistantRequestId() {
  const uuid = globalThis.crypto?.randomUUID?.();
  return `assistant-${Date.now()}-${uuid || Math.random().toString(36).slice(2)}`;
}

export const assistantService = {
  ask: async (question, context, requestId) => (await apiClient.post('/ai-v2/assistant', { question, context, requestId }, { timeout: 30000 })).data
};
