import { prepareTripPhotos } from './tripPhotos';

export const postPath = (id, sharedTrip = false) => `/community?post=${id}${sharedTrip ? '&kind=plans' : ''}`;
export const communityErrorText = error => error.response?.data?.message || 'Chưa kết nối được máy chủ. Vui lòng thử lại.';

export function itineraryPreview(trip, stopLabel) {
  return {
    ...trip,
    budget: trip.budget > 0 ? trip.budget : null,
    items: (trip.items || []).map(stop => ({
      name: stop.customName || stop.name || stop.location?.name || stopLabel,
      day: stop.day, startTime: stop.startTime, endTime: stop.endTime, durationMinutes: stop.durationMinutes,
      travelMinutes: stop.travelMinutes, address: stop.location?.address, latitude: stop.location?.latitude, longitude: stop.location?.longitude,
    })),
  };
}

export async function addCommunityPhotos(photos, files, t) {
  if (files.length + photos.length > 8) throw new Error(t('Mỗi bài viết được thêm tối đa 8 ảnh.', 'You can attach up to 8 photos to each post.'));
  const next = [...photos, ...await prepareTripPhotos(files)];
  if (next.reduce((size, photo) => size + (photo.startsWith('data:') ? photo.length * 0.75 : 0), 0) > 8 * 1024 * 1024) {
    throw new Error(t('Tổng ảnh mới vượt quá 8 MB. Hãy bớt ảnh trước khi đăng.', 'New photos exceed 8 MB. Remove a few before posting.'));
  }
  return next;
}
