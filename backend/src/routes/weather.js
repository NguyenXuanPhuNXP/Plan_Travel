import express from 'express';
import axios from 'axios';
import { asyncHandler } from '../middleware/asyncHandler.js';
import { rateLimit } from '../middleware/rateLimit.js';
import { fail } from '../services/mobileInput.js';

export function weatherRouter(client = axios) {
    const router = express.Router();
    router.get('/', rateLimit({ limit: 60, windowMs: 60000 }), asyncHandler(async (req, res) => {
        const { lat, lon } = req.query;
        if (typeof lat !== 'string' || !lat.trim() || typeof lon !== 'string' || !lon.trim() ||
            !Number.isFinite(Number(lat)) || !Number.isFinite(Number(lon)) ||
            Math.abs(Number(lat)) > 90 || Math.abs(Number(lon)) > 180) fail(400, 'INVALID_COORDINATES', 'Tọa độ không hợp lệ.');
        try {
            const { data } = await client.get(`${process.env.PYTHON_AI_URL || 'http://localhost:8001'}/api/weather`, { params: { lat, lon }, timeout: 12000 });
            res.json(data);
        } catch (error) {
            if (error.response?.status === 400) fail(400, 'UNSUPPORTED_LOCATION', 'Chỉ hỗ trợ thời tiết tại Việt Nam.');
            fail(503, 'WEATHER_UNAVAILABLE', 'Chưa lấy được thời tiết. Hãy thử lại sau.');
        }
    }));
    router.get('/forecast', rateLimit({ limit: 60, windowMs: 60000 }), asyncHandler(async (req, res) => {
        const { lat, lon, date, hour = '12' } = req.query;
        if (![lat, lon, date].every(value => typeof value === 'string' && value.trim()) || !Number.isFinite(Number(lat)) || !Number.isFinite(Number(lon)) || !Number.isInteger(Number(hour)) || Math.abs(Number(lat)) > 90 || Math.abs(Number(lon)) > 180) fail(400, 'INVALID_FORECAST_INPUT', 'Thông tin dự báo không hợp lệ.');
        try {
            const { data } = await client.get(`${process.env.PYTHON_AI_URL || 'http://localhost:8001'}/api/weather/forecast`, { params: { lat, lon, date, hour }, timeout: 12000 });
            res.json(data);
        } catch (error) {
            const status = error.response?.status;
            if ([400, 422].includes(status)) fail(status, status === 422 ? 'FORECAST_OUT_OF_RANGE' : 'INVALID_FORECAST_INPUT', error.response?.data?.detail || 'Ngày nằm ngoài tầm dự báo.');
            fail(503, 'WEATHER_FORECAST_UNAVAILABLE', error.response?.data?.detail || 'Chưa lấy được dự báo thời tiết thực tế.');
        }
    }));
    return router;
}
export default weatherRouter();
