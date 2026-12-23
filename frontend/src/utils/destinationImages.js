export const DESTINATION_PLACEHOLDER = '/images/destination-placeholder.svg';

const PHOTOS = {
  'da nang': 'da-nang', 'da lat': 'da-lat', 'phu quoc': 'phu-quoc',
  'hoi an': 'hoi-an', 'sapa': 'sa-pa', 'sa pa': 'sa-pa', 'nha trang': 'nha-trang',
  'hue': 'hue', 'ha long': 'ha-long', 'vung tau': 'vung-tau', 'quy nhon': 'quy-nhon', 'ha noi': 'ha-noi',
  'ninh binh': 'ninh-binh', 'ha giang': 'ha-giang', 'phong nha': 'phong-nha', 'can tho': 'can-tho',
  'con dao': 'con-dao', 'thanh pho ho chi minh': 'thanh-pho-ho-chi-minh', 'sai gon': 'thanh-pho-ho-chi-minh'
};

const BUNDLED_PHOTOS = {
  'ninh-binh': new URL('../assets/destinations/ninh-binh.jpg', import.meta.url).href,
  'ha-giang': new URL('../assets/destinations/ha-giang.jpg', import.meta.url).href,
  'phong-nha': new URL('../assets/destinations/phong-nha.jpg', import.meta.url).href,
  'can-tho': new URL('../assets/destinations/can-tho.jpg', import.meta.url).href,
  'con-dao': new URL('../assets/destinations/con-dao.jpg', import.meta.url).href,
  'thanh-pho-ho-chi-minh': new URL('../assets/destinations/thanh-pho-ho-chi-minh.jpg', import.meta.url).href,
};

export function destinationImage(name = '', source = '') {
  // Keep uploaded/custom images; replace the old stock Unsplash placeholders for known cities.
  if (source && !source.includes('images.unsplash.com')) return source;
  const key = String(name || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/đ/gi, 'd').toLowerCase().trim();
  const slug = PHOTOS[key];
  if (slug) return BUNDLED_PHOTOS[slug] || `/images/destinations/${slug}.jpg`;
  return source && !source.includes('photo-1476514525535-07fb3b4ae5f1') ? source : DESTINATION_PLACEHOLDER;
}

export function handleImageError(event) {
  const image = event.currentTarget;
  if (!image.src.endsWith(DESTINATION_PLACEHOLDER)) image.src = DESTINATION_PLACEHOLDER;
}
