import express from "express";
import * as itineraryController from "../controllers/itineraryController.js";
import { asyncHandler } from "../middleware/asyncHandler.js";
import { authenticate, optionalAuth, userOnly } from "../middleware/authMiddleware.js";
import { savePlan } from '../services/planEditingService.js';
import { executionService } from '../services/executionService.js';
import { createManualItinerary, getProfileItineraries, getProfileItinerary, updateProfileVisibility } from '../services/profileItineraryService.js';

const router = express.Router();

// Packing catalog (accessible as reference catalog, must be before /:id)
router.get("/packing-catalog", optionalAuth, asyncHandler(itineraryController.getPackingCatalog));
router.get('/profile/:userId', optionalAuth, asyncHandler(async (req, res) => {
    res.set('Cache-Control', 'private, no-store');
    res.json(await getProfileItineraries(req.params.userId, req.user?.id));
}));
router.get('/profile/:userId/:id', optionalAuth, asyncHandler(async (req, res) => {
    res.set('Cache-Control', 'private, no-store');
    res.json(await getProfileItinerary(req.params.userId, req.params.id, req.user?.id));
}));

router.patch('/:id/profile-visibility', authenticate, asyncHandler(async (req, res) => {
    res.json(await updateProfileVisibility(req.params.id, req.user.id, req.body?.profileVisibility));
}));

router.use(authenticate, userOnly);
router.post('/manual', asyncHandler(async (req, res) => res.status(201).json(await createManualItinerary(req.user.id, req.body))));
router.get('/summary', asyncHandler(async (req, res) => res.json(await executionService.summaries(req.user.id, req.query))));
router.post('/:id/execution', asyncHandler(async (req, res) => res.json(await executionService.start(req.params.id, req.user.id))));
router.get('/:id/execution', asyncHandler(async (req, res) => res.json(await executionService.get(req.params.id, req.user.id))));
router.get('/:id/member-locations', asyncHandler(async (req, res) => res.json(await executionService.memberLocations(req.params.id, req.user.id))));

// Itinerary CRUD
router.post("/", asyncHandler(itineraryController.createItinerary));
router.get("/", asyncHandler(itineraryController.getUserItineraries));
router.get("/:id", asyncHandler(itineraryController.getItineraryById));
router.put("/:id", asyncHandler(itineraryController.updateItinerary));
router.put('/:id/plan', asyncHandler(async (req, res) => {
    res.json(await savePlan(req.params.id, req.user.id, req.body));
}));
router.delete("/:id", asyncHandler(itineraryController.deleteItinerary));

// Item routes
router.post("/:id/items", asyncHandler(itineraryController.addItem));
router.put("/:id/items/:itemId", asyncHandler(itineraryController.updateItem));
router.delete("/:id/items/:itemId", asyncHandler(itineraryController.removeItem));
router.put("/:id/reorder", asyncHandler(itineraryController.reorderItems));

// Packing checklist routes
router.post("/:id/packing", asyncHandler(itineraryController.addPackingItem));
router.put("/:id/packing/:packingId", asyncHandler(itineraryController.updatePackingItem));
router.delete("/:id/packing/:packingId", asyncHandler(itineraryController.removePackingItem));

export default router;
