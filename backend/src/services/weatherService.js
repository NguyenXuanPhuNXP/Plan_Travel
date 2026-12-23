import axios from 'axios';

const OPEN_WEATHER_URL = 'https://api.openweathermap.org/data/2.5';
const VIETNAM_TZ = 'Asia/Ho_Chi_Minh';

function localDate(value) {
  const parts = Object.fromEntries(new Intl.DateTimeFormat('en-CA', {
    timeZone: VIETNAM_TZ, year: 'numeric', month: '2-digit', day: '2-digit'
  }).formatToParts(value).map(part => [part.type, part.value]));
  return `${parts.year}-${parts.month}-${parts.day}`;
}

function credentials() {
  const key = process.env.OPEN_WEATHER_KEY || process.env.OPENWEATHER_API_KEY;
  if (!key) {
    const error = new Error('Chưa cấu hình khóa OpenWeatherMap.');
    error.status = 503;
    throw error;
  }
  return key;
}

function validateCoordinates(lat, lon) {
  const latitude = Number(lat);
  const longitude = Number(lon);
  if (!Number.isFinite(latitude) || !Number.isFinite(longitude) || latitude < 8.179 || latitude > 23.393 || longitude < 102.144 || longitude > 109.464) {
    const error = new Error('Chỉ hỗ trợ vị trí trong lãnh thổ Việt Nam.');
    error.status = 400;
    throw error;
  }
  return { latitude, longitude };
}

function normalizeProviderError(error) {
  const status = error.response?.status;
  if (status === 401 || status === 403) return Object.assign(new Error('Khóa OpenWeatherMap không hợp lệ hoặc chưa được cấp quyền.'), { status: 503 });
  if (status === 404) return Object.assign(new Error('Nguồn thời tiết không tìm thấy dữ liệu cho vị trí này.'), { status: 503 });
  if (status === 429) return Object.assign(new Error('Nguồn thời tiết đang giới hạn yêu cầu. Vui lòng thử lại sau.'), { status: 503 });
  return Object.assign(new Error('Nguồn thời tiết không phản hồi. Vui lòng thử lại sau.'), { status: 503 });
}

export async function getCurrentWeather(lat, lon, client = axios) {
  const { latitude, longitude } = validateCoordinates(lat, lon);
  const key = credentials();
  try {
    const { data } = await client.get(`${OPEN_WEATHER_URL}/weather`, {
      params: { lat: latitude, lon: longitude, appid: key, units: 'metric', lang: 'vi' }, timeout: 10000
    });
    const rain = data.rain?.['1h'] ?? data.rain?.['3h'] ?? 0;
    return { temp: `${data.main.temp}°C`, condition: data.weather?.[0]?.description || 'Không rõ', rain_mm: Number(rain), city: data.name || 'Không rõ' };
  } catch (error) {
    if (error.status) throw error;
    throw normalizeProviderError(error);
  }
}

export async function getWeatherForecast(lat, lon, date, hour = 12, client = axios, now = new Date()) {
  const { latitude, longitude } = validateCoordinates(lat, lon);
  const key = credentials();
  if (!/^\d{4}-\d{2}-\d{2}$/.test(String(date || '')) || !Number.isInteger(Number(hour)) || Number(hour) < 0 || Number(hour) > 23) {
    const error = new Error('Thông tin ngày dự báo không hợp lệ.');
    error.status = 400;
    throw error;
  }
  const target = new Date(`${date}T${String(hour).padStart(2, '0')}:00:00+07:00`);
  const targetLocalDate = localDate(target);
  if (!Number.isFinite(target.getTime()) || targetLocalDate !== date) {
    const error = new Error('Ngày dự báo không hợp lệ.');
    error.status = 400;
    throw error;
  }
  const today = localDate(now);
  const startOfToday = new Date(`${today}T00:00:00+07:00`);
  if (target < startOfToday || target.getTime() - now.getTime() > 5 * 86400000) {
    const error = new Error('Ngày nằm ngoài phạm vi dự báo hiện có.');
    error.status = 422;
    throw error;
  }
  try {
    const { data } = await client.get(`${OPEN_WEATHER_URL}/forecast`, {
      params: { lat: latitude, lon: longitude, appid: key, units: 'metric', lang: 'vi' }, timeout: 10000
    });
    const entries = data.list || [];
    if (!entries.length) throw Object.assign(new Error('Nguồn không trả về dữ liệu dự báo.'), { status: 503 });
    const selected = entries.reduce((best, item) => Math.abs(Number(item.dt) * 1000 - target.getTime()) < Math.abs(Number(best.dt) * 1000 - target.getTime()) ? item : best);
    const forecastAt = new Date(Number(selected.dt) * 1000);
    const formatter = new Intl.DateTimeFormat('en-CA', { timeZone: VIETNAM_TZ, year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', hourCycle: 'h23' });
    const parts = Object.fromEntries(formatter.formatToParts(forecastAt).map(part => [part.type, part.value]));
    const actualDate = `${parts.year}-${parts.month}-${parts.day}`;
    if (actualDate !== date) {
      const error = new Error('Nguồn chưa có dự báo chính xác cho ngày này.');
      error.status = 422;
      throw error;
    }
    const rain = selected.rain?.['3h'] ?? 0;
    return { temp: `${selected.main?.temp}°C`, condition: selected.weather?.[0]?.description || 'Không rõ', rain_mm: Number(rain), city: data.city?.name || 'Không rõ', forecast_at: forecastAt.toISOString(), source: 'OpenWeatherMap 5-day/3-hour forecast', date: actualDate, hour: Number(parts.hour) };
  } catch (error) {
    if (error.status) throw error;
    throw normalizeProviderError(error);
  }
}
