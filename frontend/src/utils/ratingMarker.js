export const RATING_MARKER_COLORS = {
  excellent: '#15803D',
  good: '#1D4ED8',
  fair: '#B45309',
  low: '#B91C1C',
  unrated: '#DDD6FE',
  unratedBorder: '#6D28D9'
};

export function ratingMarkerStyle(rating) {
  const value = Number(rating);
  if (!Number.isFinite(value)) return { background: RATING_MARKER_COLORS.unrated, border: RATING_MARKER_COLORS.unratedBorder, label: 'Chưa có đánh giá' };
  if (value >= 4.5) return { background: RATING_MARKER_COLORS.excellent, border: RATING_MARKER_COLORS.excellent, label: `${value.toFixed(1)} sao` };
  if (value >= 4) return { background: RATING_MARKER_COLORS.good, border: RATING_MARKER_COLORS.good, label: `${value.toFixed(1)} sao` };
  if (value >= 3) return { background: RATING_MARKER_COLORS.fair, border: RATING_MARKER_COLORS.fair, label: `${value.toFixed(1)} sao` };
  return { background: RATING_MARKER_COLORS.low, border: RATING_MARKER_COLORS.low, label: `${value.toFixed(1)} sao` };
}

