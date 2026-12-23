import apiClient from './apiClient';

export const WeatherService = {
  getForecast: async (lat, lon, date, hour = 12) => {
    const { data } = await apiClient.get('/weather/forecast', { params: { lat, lon, date, hour }, timeout: 15000 });
    // The upstream forecast endpoint selects the nearest time slot. Reject a
    // neighboring day so a forecast is never shown under the wrong date.
    return data?.date === date ? data : null;
  },
  getWeather: async (lat, lon) => {
    try {
      const { data } = await apiClient.get('/weather', { params: { lat, lon }, timeout: 15000 });
      return data;
    } catch (error) {
      console.error('Weather Service Error:', error);
      // Never invent weather when the current-conditions API is unavailable.
      return {
        temp: '—',
        condition: 'Không có dữ liệu',
        rain_mm: null,
        city: 'Không rõ',
        isFallback: true
      };
    }
  }
};
