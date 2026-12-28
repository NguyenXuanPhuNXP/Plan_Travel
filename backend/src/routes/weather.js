import express from 'express';
import { asyncHandler } from '../middleware/asyncHandler.js';
import { rateLimit } from '../middleware/rateLimit.js';
import { fail } from '../services/mobileInput.js';
import { getCurrentWeather, getWeatherForecast } from '../services/weatherService.js';

export function weatherRouter(weather = { getCurrentWeather, getWeatherForecast }) {
    // Retain the old axios-shaped injection used by the isolated mobile tests;
    // production calls use the independent Node weather service above.
    if (typeof weather.getCurrentWeather !== 'function') {
        const client = weather;
        weather = {
            getCurrentWeather: async (lat, lon) => (await client.get('https://api.openweathermap.org/data/2.5/weather', { params: { lat, lon } })).data,
            getWeatherForecast: async (lat, lon, date, hour) => (await client.get('https://api.openweathermap.org/data/2.5/forecast', { params: { lat, lon, date, hour } })).data
        };
    }
    const router = express.Router();
    router.get('/', rateLimit({ limit: 60, windowMs: 60000 }), asyncHandler(async (req, res) => {
        const { lat, lon } = req.query;
        if (typeof lat !== 'string' || !lat.trim() || typeof lon !== 'string' || !lon.trim() ||
            !Number.isFinite(Number(lat)) || !Number.isFinite(Number(lon)) ||
            Math.abs(Number(lat)) > 90 || Math.abs(Number(lon)) > 180) fail(400, 'INVALID_COORDINATES', 'Tọa độ không hợp lệ.');
        try {
            res.json(await weather.getCurrentWeather(lat, lon));
        } catch (error) {
            fail(error.status || 503, error.status === 400 ? 'UNSUPPORTED_LOCATION' : 'WEATHER_UNAVAILABLE', error.message || 'Chưa lấy được thời tiết. Hãy thử lại sau.');
        }
    }));
    router.get('/forecast', rateLimit({ limit: 60, windowMs: 60000 }), asyncHandler(async (req, res) => {
        const { lat, lon, date, hour = '12' } = req.query;
        if (![lat, lon, date].every(value => typeof value === 'string' && value.trim()) || !Number.isFinite(Number(lat)) || !Number.isFinite(Number(lon)) || !Number.isInteger(Number(hour)) || Math.abs(Number(lat)) > 90 || Math.abs(Number(lon)) > 180) fail(400, 'INVALID_FORECAST_INPUT', 'Thông tin dự báo không hợp lệ.');
        try {
            res.json(await weather.getWeatherForecast(lat, lon, date, Number(hour)));
        } catch (error) {
            const status = error.status || 503;
            fail(status, status === 422 ? 'FORECAST_OUT_OF_RANGE' : status === 400 ? 'INVALID_FORECAST_INPUT' : 'WEATHER_FORECAST_UNAVAILABLE', error.message || 'Chưa lấy được dự báo thời tiết thực tế.');
        }
    }));
    return router;
}
export default weatherRouter();
