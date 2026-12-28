const listeners = new Set();
const timers = new Map();
const empty = [];
let messages = empty;
let sequence = 0;

function update(next) {
  messages = next;
  listeners.forEach(listener => listener());
}

export function dismissToast(id) {
  clearTimeout(timers.get(id));
  timers.delete(id);
  update(messages.filter(message => message.id !== id));
}

export function clearToasts() {
  for (const timer of timers.values()) clearTimeout(timer);
  timers.clear();
  if (messages.length) update(empty);
}

function show(type, text, title) {
  if (!text && !title) return;
  const duplicate = messages.find(item => item.type === type && item.text === text && item.title === title);
  const id = duplicate?.id ?? ++sequence;
  const next = [{ id, type, text, title }, ...messages.filter(item => item.id !== id)];
  for (const item of next.slice(4)) {
    clearTimeout(timers.get(item.id));
    timers.delete(item.id);
  }
  clearTimeout(timers.get(id));
  timers.set(id, setTimeout(() => dismissToast(id), type === 'error' ? 8000 : 5200));
  update(next.slice(0, 4));
  return id;
}

export const toast = {
  success: (text, title) => show('success', text, title),
  error: (text, title) => show('error', text, title),
  info: (text, title) => show('info', text, title),
};

export const toastStore = {
  subscribe(listener) {
    listeners.add(listener);
    return () => listeners.delete(listener);
  },
  getSnapshot: () => messages,
  getServerSnapshot: () => empty,
};
