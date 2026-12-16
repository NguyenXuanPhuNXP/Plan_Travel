import { normalizeDestination } from './vietnamDestinations.js';

export const TRIP_PREFERENCES = [
  ['beach', 'Biển'],
  ['mountain', 'Núi rừng'],
  ['food', 'Ẩm thực'],
  ['culture', 'Văn hóa'],
  ['nature', 'Thiên nhiên'],
  ['shopping', 'Mua sắm'],
  ['nightlife', 'Về đêm'],
  ['adventure', 'Mạo hiểm'],
  ['relax', 'Nghỉ dưỡng'],
  ['photography', 'Chụp ảnh'],
];

export const tripPreferenceLabel = value => TRIP_PREFERENCES.find(([code]) => code === value)?.[1] ?? value;

export function normalizeTripPreferences(preferences) {
  const values = Array.isArray(preferences) ? preferences : typeof preferences === 'string' ? preferences.split(',') : [];
  const normalized = values.filter(value => typeof value === 'string').map(value => value.trim()).filter(Boolean).map(value => {
    const normalizedValue = normalizeDestination(value);
    return TRIP_PREFERENCES.find(([code, label]) => normalizedValue === code || normalizedValue === normalizeDestination(label))?.[0] ?? value;
  });
  return [...new Set(normalized)];
}
