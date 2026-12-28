const dateInVietnam = new Intl.DateTimeFormat('en-CA', {
  timeZone: 'Asia/Ho_Chi_Minh',
  calendar: 'gregory',
  numberingSystem: 'latn',
  month: '2-digit',
  day: '2-digit',
});

// Recurring travel windows, expressed as inclusive MMDD dates.
const seasons = [
  { slug: 'ha-giang', from: 1001, to: 1130, vi: 'Mùa hoa · Tam giác mạch', en: 'Flower season · Buckwheat',
    source: 'https://vietnam.travel/place-to-go/northern-midlands-mountains/ha-giang/' },
  { slug: 'ha-giang', from: 301, to: 331, vi: 'Mùa hoa · Hoa xuân cao nguyên đá', en: 'Flower season · Spring blossoms',
    source: 'https://vietnam.travel/things-to-do/ha-giang-loop/' },
  { slug: 'sa-pa', from: 901, to: 1015, vi: 'Mùa lúa chín · Thung lũng Mường Hoa', en: 'Rice harvest · Mường Hoa Valley',
    source: 'https://vietnam.travel/things-to-do/enjoy-early-autumn-northern-vietnam/' },
  { slug: 'ninh-binh', from: 520, to: 610, vi: 'Mùa lúa chín · Tam Cốc', en: 'Rice harvest · Tam Cốc',
    source: 'https://vietnam.travel/things-to-do/ninh-binh-journey-through-golden-valleys/' },
  { slug: 'da-lat', from: 201, to: 229, vi: 'Mùa hoa · Mai anh đào', en: 'Flower season · Cherry blossoms',
    source: 'https://vietnam.travel/things-to-do/vietnam-monthly-guide/' },
  { slug: 'da-lat', from: 801, to: 930, vi: 'Mùa săn mây · Đồi chè Cầu Đất', en: 'Cloud season · Cầu Đất tea hills',
    source: 'https://vietnam.travel/vi/things-to-do/chasing-gold-and-clouds-vietnam%E2%80%99s-best-september-escapes/' },
  { slug: 'phu-quoc', from: 1101, to: 430, vi: 'Mùa biển · Mùa khô ở Phú Quốc', en: 'Beach season · Phú Quốc’s dry season',
    source: 'https://vietnam.travel/place-to-go/mekong-delta/phu-quoc/' },
  { slug: 'vung-tau', from: 1101, to: 430, vi: 'Mùa biển · Dạo biển Bãi Sau', en: 'Beach season · Bãi Sau',
    source: 'https://vietnam.vnanet.vn/english/print/ba-ria-vung-tau-further-develops-its-tourism-353542.html' },
  { slug: 'da-nang', from: 501, to: 831, vi: 'Mùa biển · Mỹ Khê', en: 'Beach season · Mỹ Khê',
    source: 'https://vietnam.travel/place-to-go/south-central-coast-central-highlands/da-nang/' },
  { slug: 'quy-nhon', from: 501, to: 930, vi: 'Mùa biển · Kỳ Co', en: 'Beach season · Kỳ Co',
    source: 'https://vietnam.travel/things-to-do/3-august-destinations-vietnam-great-weather-and-thrilling-experiences/' },
  { slug: 'con-dao', from: 301, to: 930, vi: 'Mùa biển · Bãi Đầm Trầu', en: 'Beach season · Đầm Trầu Beach',
    source: 'https://vietnam.travel/place-to-go/southeastern-vietnam/con-dao/' },
];

export function getSeasonalDestinations(now = new Date()) {
  const parts = dateInVietnam.formatToParts(now);
  const month = Number(parts.find(part => part.type === 'month').value);
  const day = Number(parts.find(part => part.type === 'day').value);
  const date = month * 100 + day;
  return seasons.filter(({ from, to }) => from <= to ? date >= from && date <= to : date >= from || date <= to);
}
