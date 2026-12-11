const STORAGE_PREFIX = 'plantravel:assistant-chat:v1:';

export function assistantStorageKey(user, authSessionId) {
  if (user?.id && authSessionId) return `${STORAGE_PREFIX}account:${user.id}:${authSessionId}`;
  return null;
}

export function parseAssistantState(raw) {
  if (!raw) return { messages: [], context: {}, chatPlan: null };
  try {
    const value = JSON.parse(raw);
    return {
      messages: Array.isArray(value.messages) ? value.messages.filter(message => message?.role && message?.text && !message.pending) : [],
      context: value.context && typeof value.context === 'object' ? value.context : {},
      chatPlan: value.chatPlan && typeof value.chatPlan === 'object' ? value.chatPlan : null
    };
  } catch {
    return { messages: [], context: {}, chatPlan: null };
  }
}

export function serializeAssistantState(messages, context, chatPlan) {
  return JSON.stringify({
    messages: (messages || []).filter(message => !message.pending).slice(-40),
    context: context || {},
    chatPlan: chatPlan || null,
    savedAt: Date.now()
  });
}

