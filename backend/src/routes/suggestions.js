import express from "express";
import * as suggestionController from "../controllers/suggestionController.js";
import { asyncHandler } from "../middleware/asyncHandler.js";
import { authenticate, userOnly } from "../middleware/authMiddleware.js";

const router = express.Router();

router.use(authenticate, userOnly);

router.post("/destinations", asyncHandler(suggestionController.getDestinationSuggestions));
router.post("/auto-plan", asyncHandler(suggestionController.createAutoPlan));
router.post("/revise-plan", asyncHandler(suggestionController.reviseAutoPlan));
router.post("/places", asyncHandler(suggestionController.getManualPlaceSuggestions));
router.post('/manual-autofill', asyncHandler(suggestionController.autoFillManualDay));
router.post('/manual-optimize', asyncHandler(suggestionController.optimizeManualPlan));
router.post("/revise-trip", asyncHandler(suggestionController.reviseTrip));

export default router;
