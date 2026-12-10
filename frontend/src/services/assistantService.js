import apiClient from './apiClient';

export const ASSISTANT_PROMPTS = [
  'Hôm nay thời tiết có hợp đi chơi không?',
  'Cuối tuần này Đà Lạt có mưa không?',
  'Nên đi đâu ở Đà Nẵng trong một ngày?',
  'Gia đình có trẻ nhỏ nên ghé đâu ở Hội An?',
  'Tháng nào phù hợp để đi Phú Quốc?'
];

export const assistantService = {
  ask: async (question, context, requestId) => (await apiClient.post('/assistant', { question, context, requestId }, { timeout: 30000 })).data
};
