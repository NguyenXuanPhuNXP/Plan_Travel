import express from 'express';
import { asyncHandler } from '../middleware/asyncHandler.js';
import { authenticate, optionalAuth, userOnly } from '../middleware/authMiddleware.js';
import { rateLimit } from '../middleware/rateLimit.js';
import * as controller from '../controllers/aiV2Controller.js';

const router = express.Router();
router.get('/health', asyncHandler(controller.health));
router.post('/assistant', optionalAuth, rateLimit({ limit: 60, windowMs: 60 * 60 * 1000 }), asyncHandler(controller.askAssistant));
router.post('/planner/locations', authenticate, userOnly, asyncHandler(controller.getPlannerLocations));
router.post('/planner/generate', authenticate, userOnly, asyncHandler(controller.generatePlan));
router.post('/planner/revise', authenticate, userOnly, asyncHandler(controller.revisePlan));
router.post('/planner/optimize', authenticate, userOnly, asyncHandler(controller.optimizePlan));
router.post('/planner/adjust-actual-time', authenticate, userOnly, asyncHandler(controller.adjustPlanTime));
router.post('/places/search', authenticate, userOnly, asyncHandler(controller.searchPlaces));
router.post('/places/search-image', authenticate, userOnly, asyncHandler(controller.searchPlacesByImage));
export default router;
