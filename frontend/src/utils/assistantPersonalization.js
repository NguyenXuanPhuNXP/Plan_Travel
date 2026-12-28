export function familiarUserName(user) {
  const fullName = String(user?.fullName || user?.name || '').trim();
  return fullName.split(/\s+/).filter(Boolean).at(-1) || '';
}

export function normalizeAssistantQuestionCase(question) {
  return String(question || '').replace(/\p{L}+/gu, word => {
    const tail = word.slice(1);
    return [...tail].some(char => char.toLocaleUpperCase('vi') === char && char.toLocaleLowerCase('vi') !== char)
      && [...word].some(char => char.toLocaleLowerCase('vi') === char && char.toLocaleUpperCase('vi') !== char)
      ? word[0].toLocaleUpperCase('vi') + tail.toLocaleLowerCase('vi')
      : word;
  });
}

export function addressByName(answer, name) {
  const text = String(answer || '').trim();
  if (!text || !name || text.toLocaleLowerCase('vi').startsWith(`${name.toLocaleLowerCase('vi')} ơi`)) return text;
  return `${name} ơi, ${text[0].toLocaleLowerCase('vi')}${text.slice(1)}`;
}

export function friendlyAssistantAnswer(answer, question, t) {
  let text = String(answer || '').replace(/^#{1,6}\s+[^\n]*(?:\n|$)/gm, '').replace(/\*\*/g, '').trim();
  if (/^(?:\d+\.\s)/.test(text)) text = `${t('Bạn có thể làm theo các bước này:', 'You can follow these steps:')}\n${text}`;
  if (/giới thiệu|bạn trả lời về những gì|bạn làm được gì/i.test(String(question || ''))) {
    text = t('Mình có thể giúp bạn tìm địa điểm, tạo hoặc chỉnh lịch trình, theo dõi chuyến đi và hướng dẫn cách dùng PlanTravel. Bạn muốn tìm hiểu phần nào trước?',
      'I can help you find places, create or adjust itineraries, keep track of trips, and use PlanTravel. What would you like to learn about first?');
  }
  return text;
}

export function friendlyAssistantFailure(error, t) {
  const raw = String(error?.response?.data?.message || error?.message || '');
  if (/json|model|local|cấu trúc|định dạng/i.test(raw)) {
    if (/json|cấu trúc|định dạng|bản nháp/i.test(raw)) {
      return t('Mình chưa tạo được bản nháp lần này vì kết quả AI chưa đúng định dạng. Lịch hiện tại vẫn được giữ; bạn thử lại giúp mình nhé.',
        "I couldn't create this draft because the AI response had an invalid format. Your current itinerary is unchanged; please try again.");
    }
    return t('Mình đang gặp trục trặc kết nối với trợ lý. Bạn thử lại sau ít phút nhé.',
      "I'm having trouble connecting to the assistant. Please try again in a few minutes.");
  }
  return raw || t('Mình chưa phản hồi được lúc này. Bạn thử lại sau ít phút nhé.', "I can't respond right now. Please try again in a few minutes.");
}
