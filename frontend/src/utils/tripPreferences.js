import { normalizeDestination } from './vietnamDestinations.js';

export const TRIP_PREFERENCES = [
  ['beach', 'Biển', 'Beach'],
  ['mountain', 'Núi rừng', 'Mountains'],
  ['food', 'Ẩm thực', 'Food'],
  ['culture', 'Văn hóa', 'Culture'],
  ['nature', 'Thiên nhiên', 'Nature'],
  ['shopping', 'Mua sắm', 'Shopping'],
  ['nightlife', 'Về đêm', 'Nightlife'],
  ['adventure', 'Mạo hiểm', 'Adventure'],
  ['relax', 'Nghỉ dưỡng', 'Relaxation'],
  ['photography', 'Chụp ảnh', 'Photography'],
];

export const tripPreferenceLabel = (value, language) => TRIP_PREFERENCES.find(([code]) => code === value)?.[language === 'en' ? 2 : 1] ?? value;

export const TRIP_TRANSPORT = [
  ['flight', 'Máy bay', 'Flight'],
  ['coach', 'Xe khách', 'Coach'],
  ['train', 'Tàu hỏa', 'Train'],
  ['motorbike', 'Xe máy', 'Motorbike'],
  ['car', 'Ô tô', 'Car'],
  ['other', 'Đi bộ / Khác', 'Walking / Other'],
];

export const tripTransportLabel = (value, language) => TRIP_TRANSPORT.find(([code]) => code === value)?.[language === 'en' ? 2 : 1] ?? value;

export function normalizeTripPreferences(preferences) {
  const values = Array.isArray(preferences) ? preferences : typeof preferences === 'string' ? preferences.split(',') : [];
  const normalized = values.filter(value => typeof value === 'string').map(value => value.trim()).filter(Boolean).map(value => {
    const normalizedValue = normalizeDestination(value);
    return TRIP_PREFERENCES.find(([code, label]) => normalizedValue === code || normalizedValue === normalizeDestination(label))?.[0] ?? value;
  });
  return [...new Set(normalized)];
}
