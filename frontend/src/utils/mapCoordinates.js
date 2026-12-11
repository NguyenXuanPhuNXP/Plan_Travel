export function mapCoordinates(location) {
  const latitude = location?.latitude ?? location?.lat;
  const longitude = location?.longitude ?? location?.lng;
  if (![latitude, longitude].every(value =>
    (typeof value === 'number' || typeof value === 'string') && String(value).trim()
  )) return null;
  const lat = Number(latitude);
  const lng = Number(longitude);
  return Math.abs(lat) <= 90 && Math.abs(lng) <= 180 ? { lat, lng } : null;
}
