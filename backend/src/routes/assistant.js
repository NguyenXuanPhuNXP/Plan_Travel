import express from 'express';
import { asyncHandler } from '../middleware/asyncHandler.js';
import { optionalAuth } from '../middleware/authMiddleware.js';
import { rateLimit } from '../middleware/rateLimit.js';
import * as assistantController from '../controllers/assistantController.js';

const router = express.Router();
router.use(optionalAuth, rateLimit({ limit: 60, windowMs: 60 * 60 * 1000 }));
router.post('/', asyncHandler(assistantController.ask));
export default router;
