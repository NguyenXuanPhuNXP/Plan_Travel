import express from "express";
import * as authController from "../controllers/authController.js";
import { asyncHandler } from "../middleware/asyncHandler.js";
import { authenticate } from "../middleware/authMiddleware.js";

import prisma from '../config/db.js';
import { createAuthResponse } from '../services/authService.js';
import { createGoogleAuth } from '../services/googleAuthService.js';
import { rateLimit } from '../middleware/rateLimit.js';
import { syncAchievements } from '../services/achievementService.js';

const router = express.Router();
const googleAuth = createGoogleAuth({ prisma, createSession: createAuthResponse });
router.post('/google/mobile', rateLimit({ limit: 10, windowMs: 60000 }), asyncHandler(async (req, res) => {
    res.set('Cache-Control', 'no-store').json(await googleAuth.loginMobile(req.body));
}));

router.get('/google/challenge', (_req, res, next) => {
    try { res.set('Cache-Control', 'no-store').json(googleAuth.challenge()); }
    catch (error) { next(error); }
});
router.post('/google', asyncHandler(async (req, res) => {
    // GIS callback uses JSON fetch; reject cross-origin login submissions.
    const allowedOrigins = (process.env.FRONTEND_ORIGIN || process.env.FRONTEND_URL || 'http://localhost:5173')
        .split(',').map(value => value.trim());
    if (!allowedOrigins.includes(req.get('origin'))) {
        throw { status: 403, message: 'Nguồn đăng nhập Google không hợp lệ.' };
    }
    res.set('Cache-Control', 'no-store').json(await googleAuth.login(req.body));
}));

router.post("/register", asyncHandler(authController.register));
router.post("/login", asyncHandler(authController.login));
router.post('/forgot-password', rateLimit({ limit: 8, windowMs: 15 * 60_000 }), asyncHandler(authController.forgotPassword));
router.post('/reset-password', rateLimit({ limit: 15, windowMs: 15 * 60_000 }), asyncHandler(authController.resetPassword));
router.post("/refresh", asyncHandler(authController.refreshToken));
router.post("/logout", asyncHandler(authController.logout));

router.get("/me", authenticate, asyncHandler(authController.getMe));
router.post('/achievements/sync', authenticate, asyncHandler(async (req, res) => {
    res.set('Cache-Control', 'private, no-store').json(await syncAchievements(req.user.id));
}));
const presenceWindowMs = 90_000;
router.post('/presence', authenticate, asyncHandler(async (req, res) => {
    const now = new Date();
    await prisma.users.updateMany({
        where: {
            id: BigInt(req.user.id),
            is_active: true,
            OR: [{ last_seen_at: null }, { last_seen_at: { lt: new Date(now.getTime() - 20_000) } }]
        },
        data: { last_seen_at: now }
    });
    res.set('Cache-Control', 'no-store').status(204).end();
}));
router.get('/presence/:userId', authenticate, asyncHandler(async (req, res) => {
    const { userId } = req.params;
    if (!/^[1-9]\d{0,19}$/.test(userId) || BigInt(userId) > 18446744073709551615n) {
        throw { status: 400, message: 'ID tài khoản không hợp lệ.' };
    }
    const account = await prisma.users.findUnique({
        where: { id: BigInt(userId), is_active: true },
        select: { last_seen_at: true }
    });
    if (!account) throw { status: 404, message: 'Không tìm thấy tài khoản.' };
    const online = account.last_seen_at !== null && Date.now() - account.last_seen_at.getTime() < presenceWindowMs;
    res.set('Cache-Control', 'no-store').json({ online });
}));
router.patch("/profile", authenticate, asyncHandler(authController.updateProfile));
router.patch("/change-password", authenticate, rateLimit({ limit: 10, windowMs: 15 * 60_000 }), asyncHandler(authController.changePassword));
router.post('/password-setup', authenticate, rateLimit({ limit: 8, windowMs: 15 * 60_000 }), asyncHandler(authController.startPasswordSetup));
router.patch('/password-setup', authenticate, rateLimit({ limit: 15, windowMs: 15 * 60_000 }), asyncHandler(authController.finishPasswordSetup));

export default router;
