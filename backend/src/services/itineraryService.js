import prisma from "../config/db.js";
import { createNotification } from './notificationService.js';
import { resolveManualPlanLocation } from './manualPlanLocation.js';
import { deletePlanWithExecutionGuard } from './executionService.js';
import { recordSignal } from './rankService.js';
import { readPlannerProof } from './plannerProof.js';
import { awardPlanXp } from './profileXpService.js';

/**
 * Lấy danh mục đồ cần chuẩn bị mặc định (dùng chung cho tất cả)
 */
export async function getPackingCatalog() {
    const items = await prisma.packing_items.findMany({
        orderBy: [{ category: "asc" }, { id: "asc" }]
    });
    return items.map(it => ({
        id: it.id.toString(),
        name: it.name,
        category: it.category,
        defaultQuantity: it.default_quantity,
        notes: it.notes
    }));
}

/**
 * Tạo itinerary mới kèm items và danh sách đồ mang theo
 */
export async function createItinerary(userId, data, { afterCreate, profileVisibility, planningSource } = {}) {
    const items = Array.isArray(data.items) ? data.items : [];
    const packingItems = Array.isArray(data.packingItems) ? data.packingItems : [];
    const collaboratorIds = Array.isArray(data.collaboratorIds) ? data.collaboratorIds : [];
    const proof = readPlannerProof(data.plannerProof, userId, items);
    let source = planningSource ?? 'manual';
    if (planningSource === undefined) {
        if (proof) source = proof.revised ? 'ai_revised' : 'ai';
        else if (typeof data.plannerProof === 'string' || data.status === 'generated') source = null;
    }

    const itinerary = await prisma.$transaction(async (tx) => {
        const requestedStartLocationId = toBigIntId(data.startLocationId);
        const startLocationExists = requestedStartLocationId
            ? await tx.locations.findUnique({ where: { id: requestedStartLocationId }, select: { id: true } })
            : null;
        const itineraryData = buildItineraryData(userId, data);
        if (requestedStartLocationId && !startLocationExists) itineraryData.start_location_id = null;
        const created = await tx.itineraries.create({
            data: {
                ...itineraryData,
                visibility: collaboratorIds.length > 0 ? "shared" : (data.visibility || "private"),
                profile_visibility: profileVisibility,
                planning_source: source
            }
        });

        const requestedLocationIds = [...new Set(items
            .map(item => toBigIntId(item?.locationId))
            .filter(Boolean)
            .map(String))].map(BigInt);
        const existingLocationRows = requestedLocationIds.length
            ? await tx.locations.findMany({ where: { id: { in: requestedLocationIds } }, select: { id: true } })
            : [];
        const existingLocationIds = new Set(existingLocationRows.map(row => String(row.id)));

        for (let index = 0; index < items.length; index++) {
            const sourceItem = { ...items[index] };
            if (sourceItem.locationId && !existingLocationIds.has(String(sourceItem.locationId))) {
                sourceItem.locationId = null;
                sourceItem.customName ||= sourceItem.locationName || sourceItem.name || sourceItem.title;
            }
            const itemData = buildItemData(created.id, sourceItem, index + 1);
            if (itemData) {
                if (!itemData.location_id && !itemData.business_id && sourceItem.manualLocation) {
                    itemData.location_id = await resolveManualPlanLocation(tx, sourceItem.manualLocation, itemData.custom_name);
                }
                await tx.itinerary_items.create({ data: itemData });
            }
        }

        // Lưu danh sách đồ cần mang theo
        for (const p of packingItems) {
            const name = p.itemName || p.name;
            if (name) {
                await tx.itinerary_packing_items.create({
                    data: {
                        itinerary_id: created.id,
                        item_name: String(name).trim(),
                        category: p.category || "other",
                        quantity: Math.max(1, Number(p.quantity) || 1),
                        notes: p.notes || null,
                        is_packed: Boolean(p.isPacked)
                    }
                });
            }
        }

        // Thêm bạn bè làm cộng tác viên
        for (const cId of collaboratorIds) {
            if (cId && String(cId) !== String(userId)) {
                await tx.itinerary_collaborators.create({
                    data: {
                        itinerary_id: created.id,
                        user_id: BigInt(cId),
                        permission: "edit"
                    }
                });
            }
        }

        // Khởi tạo tin nhắn chào mừng trong nhóm chat chuyến đi
        await tx.itinerary_messages.create({
            data: {
                itinerary_id: created.id,
                sender_id: BigInt(userId),
                content: `[Hệ thống] Nhóm chat cho chuyến đi "${created.name}" đã được tạo. Hãy cùng các thành viên thảo luận và lên lịch trình nhé!`
            }
        });

        if (afterCreate) await afterCreate(tx);
        const saved = await tx.itineraries.findUnique({
            where: { id: created.id },
            include: {
                itinerary_items: {
                    include: { locations: true, businesses: true },
                    orderBy: { sort_order: "asc" }
                },
                packing_items: {
                    orderBy: { id: "asc" }
                },
                collaborators: {
                    include: {
                        users: {
                            select: { id: true, full_name: true, email: true, avatar_url: true }
                        }
                    }
                }
            }
        });
        await awardPlanXp(tx, saved, saved.itinerary_items);
        return saved;
    });

    const result = serializeItinerary(itinerary);
    await notifyItineraryParticipants(itinerary.id, userId, {
        title: 'Lịch trình mới đã được tạo',
        message: `Lịch trình "${itinerary.name}" đã được tạo và sẵn sàng để cùng chuẩn bị.`
    });
    return result;
}

/**
 * Lấy tất cả itineraries của user (bao gồm cả shared)
 */
export async function getUserItineraries(userId) {
    const userIdBigInt = BigInt(userId);
    const itineraries = await prisma.itineraries.findMany({
        where: {
            OR: [
                { user_id: userIdBigInt },
                { collaborators: { some: { user_id: userIdBigInt } } }
            ]
        },
        include: {
            itinerary_items: {
                include: { locations: true, businesses: true },
                orderBy: { sort_order: "asc" }
            },
            packing_items: {
                orderBy: { id: "asc" }
            },
            users: {
                select: { id: true, full_name: true, email: true, avatar_url: true }
            },
            collaborators: {
                include: {
                    users: {
                        select: { id: true, full_name: true, email: true, avatar_url: true }
                    }
                },
                orderBy: { invited_at: "asc" }
            }
        },
        orderBy: { created_at: "desc" }
    });

    return itineraries.map(serializeItinerary);
}

/**
 * Lấy chi tiết 1 itinerary (kèm items, locations, packing_items)
 */
export async function getItineraryById(itineraryId, userId = null) {
    if (!/^\d+$/.test(String(itineraryId))) return null;
    const itinerary = await prisma.itineraries.findUnique({
        where: { id: BigInt(itineraryId) },
        include: {
            itinerary_items: {
                include: { locations: true, businesses: true },
                orderBy: { sort_order: "asc" }
            },
            packing_items: {
                orderBy: { id: "asc" }
            },
            users: {
                select: { id: true, full_name: true, email: true, avatar_url: true }
            },
            collaborators: {
                include: {
                    users: {
                        select: { id: true, full_name: true, email: true, avatar_url: true }
                    }
                }
            }
        }
    });

    if (!itinerary) return null;

    // Check access permission
    if (["private", "shared"].includes(itinerary.visibility)) {
        if (!userId) return null;
        const isOwner = itinerary.user_id === BigInt(userId);
        const isCollaborator = itinerary.collaborators.some(
            c => c.user_id === BigInt(userId)
        );
        if (!isOwner && !isCollaborator) return null;
    }

    return serializeItinerary(itinerary);
}

/**
 * Cập nhật itinerary (kèm chi phí, thông tin và packing checklist)
 */
export async function updateItinerary(itineraryId, userId, data) {
    const itinerary = await prisma.itineraries.findUnique({
        where: { id: BigInt(itineraryId) }
    });

    if (!itinerary) throw { status: 404, message: "Không tìm thấy lịch trình." };
    
    // Check ownership or edit permission
    const canEdit = await checkEditPermission(itineraryId, userId);
    if (!canEdit) throw { status: 403, message: "Bạn không có quyền chỉnh sửa." };

    const updateData = {};
    if (data.name !== undefined) updateData.name = data.name;
    if (data.destination !== undefined) updateData.destination = data.destination;
    if (data.startLocation !== undefined) updateData.start_location = startLocationName(data.startLocation);
    if (data.startLocationId !== undefined) updateData.start_location_id = toBigIntId(data.startLocationId);
    if (data.startLocationLatitude !== undefined || isStartLocationObject(data.startLocation)) {
        updateData.start_latitude = validLatitude(data.startLocationLatitude ?? data.startLocation.latitude ?? data.startLocation.lat);
    }
    if (data.startLocationLongitude !== undefined || isStartLocationObject(data.startLocation)) {
        updateData.start_longitude = validLongitude(data.startLocationLongitude ?? data.startLocation.longitude ?? data.startLocation.lng);
    }
    if (data.departureTime !== undefined) updateData.departure_time = validDepartureTime(data.departureTime);
    if (data.maxStopsPerDay !== undefined) updateData.max_stops_per_day = validMaxStops(data.maxStopsPerDay);
    if (data.endLocation !== undefined) updateData.end_location = data.endLocation;
    if (data.tripDate !== undefined) updateData.trip_date = data.tripDate ? new Date(data.tripDate) : null;
    if (data.startDate !== undefined) updateData.start_time = data.startDate ? new Date(data.startDate) : null;
    if (data.endDate !== undefined) updateData.end_time = data.endDate ? new Date(data.endDate) : null;
    if (data.totalDays !== undefined) updateData.total_days = data.totalDays;
    if (data.preferences !== undefined) updateData.preferences = data.preferences;
    if (data.description !== undefined) updateData.description = data.description;
    if (data.status !== undefined) updateData.status = data.status;

    // Các trường mới: số người, phương tiện, chi tiết chi phí
    const currentTravelerCount = data.travelerCount !== undefined ? Math.max(1, Number(data.travelerCount) || 1) : itinerary.traveler_count;
    if (data.travelerCount !== undefined) updateData.traveler_count = currentTravelerCount;
    if (data.transportMode !== undefined) updateData.transport_mode = data.transportMode;
    if (data.costScope !== undefined) updateData.cost_scope = data.costScope;
    if (data.costEstimates !== undefined) updateData.cost_estimates = data.costEstimates;

    const costTransport = data.costTransport !== undefined ? toDecimalNumber(data.costTransport) : nullableStoredCost(itinerary.cost_transport);
    const costMeals = data.costMeals !== undefined ? toDecimalNumber(data.costMeals) : nullableStoredCost(itinerary.cost_meals);
    const costAttractions = data.costAttractions !== undefined ? toDecimalNumber(data.costAttractions) : nullableStoredCost(itinerary.cost_attractions);
    const costAccommodation = data.costAccommodation !== undefined ? toDecimalNumber(data.costAccommodation) : nullableStoredCost(itinerary.cost_accommodation);
    const costContingency = data.costContingency !== undefined ? toDecimalNumber(data.costContingency) : nullableStoredCost(itinerary.cost_contingency);
    const costEstimates = data.costEstimates !== undefined ? data.costEstimates : itinerary.cost_estimates;

    if (data.costTransport !== undefined) updateData.cost_transport = costTransport;
    if (data.costMeals !== undefined) updateData.cost_meals = costMeals;
    if (data.costAttractions !== undefined) updateData.cost_attractions = costAttractions;
    if (data.costAccommodation !== undefined) updateData.cost_accommodation = costAccommodation;
    if (data.costContingency !== undefined) updateData.cost_contingency = costContingency;

    const perPersonSum = costTransport + costMeals + costAttractions + costAccommodation + costContingency;
    const scope = (data.costScope || itinerary.cost_scope || 'PERSON').toUpperCase();
    const hasUnknownCosts = Boolean(costEstimates?.unknownCategories?.length) || [costTransport, costMeals, costAttractions, costAccommodation, costContingency].some(value => value == null);
    const computedTotal = hasUnknownCosts ? null : scope === 'GROUP' ? perPersonSum : (perPersonSum * currentTravelerCount);
    updateData.total_cost = computedTotal;

    if (data.budget !== undefined) {
        updateData.budget = Number(data.budget) || computedTotal;
    } else if (computedTotal > 0) {
        updateData.budget = computedTotal;
    }

    updateData.updated_at = new Date();

    const updated = await prisma.itineraries.update({
        where: { id: BigInt(itineraryId) },
        data: updateData,
        include: {
            itinerary_items: {
                include: { locations: true, businesses: true },
                orderBy: { sort_order: "asc" }
            },
            packing_items: {
                orderBy: { id: "asc" }
            }
        }
    });

    const result = serializeItinerary(updated);
    await notifyItineraryParticipants(updated.id, userId, {
        title: 'Chuyến đi đã được cập nhật',
        message: `Chuyến đi "${updated.name}" vừa được cập nhật. Hãy mở PlanTravel để xem thay đổi.`
    });
    return result;
}

async function getItineraryName(itineraryId) {
    const itinerary = await prisma.itineraries.findUnique({ where: { id: BigInt(itineraryId) }, select: { name: true } });
    return itinerary?.name || 'chuyến đi của bạn';
}

export async function notifyItineraryParticipants(itineraryId, actorId, { title, message }) {
    const itinerary = await prisma.itineraries.findUnique({
        where: { id: BigInt(itineraryId) },
        include: {
            users: { select: { id: true } },
            collaborators: { select: { user_id: true } }
        }
    });
    if (!itinerary) return;

    const recipientIds = [itinerary.user_id, ...itinerary.collaborators.map(item => item.user_id)]
        .filter((id, index, ids) => ids.findIndex(item => String(item) === String(id)) === index);
    const itineraryLabel = itinerary.name || `#${itinerary.id}`;
    const notificationTitle = title.includes(itineraryLabel) ? title : `${title} — ${itineraryLabel}`;
    const notificationMessage = message.includes(itineraryLabel)
        ? message
        : `${message} Lịch trình: "${itineraryLabel}".`;

    await Promise.all(recipientIds.map(userId => createNotification({
        db: prisma,
        userId,
        type: 'itinerary_update',
        title: notificationTitle,
        message: notificationMessage,
        forceEmail: false
    }).catch(error => console.error('Không thể tạo notification chuyến đi:', error.message))));
}

/**
 * Xóa itinerary
 */
export async function deleteItinerary(itineraryId, userId) {
    const itinerary = await prisma.itineraries.findUnique({
        where: { id: BigInt(itineraryId) }
    });

    if (!itinerary) throw { status: 404, message: "Không tìm thấy lịch trình." };
    if (itinerary.user_id !== BigInt(userId)) {
        throw { status: 403, message: "Bạn không có quyền xóa." };
    }

    const deleted = await deletePlanWithExecutionGuard(prisma, itineraryId, userId);
    const recipients = new Set([String(deleted.user_id), ...deleted.collaborators.map(member => String(member.user_id))]);
    await Promise.all([...recipients].map(recipient => createNotification({
        userId: BigInt(recipient), type: 'itinerary_update', title: `Lịch trình đã bị xóa — ${deleted.name}`,
        message: `Lịch trình "${deleted.name}" đã được xóa khỏi PlanTravel.`
    }).catch(error => console.error('Không thể tạo notification xóa chuyến đi:', error.code || 'DB_ERROR'))));
}

/**
 * Thêm item vào itinerary
 */
export async function addItem(itineraryId, userId, data) {
    const planId = toBigIntId(itineraryId);
    if (!planId) throw { status: 403, message: "Bạn không có quyền chỉnh sửa." };

    const requestedLocationId = toBigIntId(data.locationId);
    const confirmed = data.confirmedPlace === true;
    const day = Number(data.day);
    const { item, created } = await prisma.$transaction(async tx => {
        await tx.$queryRaw`SELECT id FROM itineraries WHERE id = ${planId} FOR UPDATE`;
        const plan = await tx.itineraries.findUnique({
            where: { id: planId },
            select: {
                id: true, user_id: true, total_days: true, name: true, status: true, planning_source: true,
                collaborators: { where: { user_id: BigInt(userId), permission: 'edit' }, select: { user_id: true } },
            },
        });
        if (!plan || (plan.user_id !== BigInt(userId) && !plan.collaborators.length)) {
            throw { status: 403, message: "Bạn không có quyền chỉnh sửa." };
        }
        if (confirmed && (!requestedLocationId || !Number.isInteger(day) || day < 1 || day > (plan.total_days || 1))) {
            throw { status: 400, message: 'Hãy chọn địa điểm và ngày hợp lệ trong chuyến đi.' };
        }
        if ((confirmed || data.assistantSuggestion) && requestedLocationId) {
            const matches = await tx.itinerary_items.findMany({
                where: { itinerary_id: planId, location_id: requestedLocationId },
                include: { locations: true },
                orderBy: { id: 'asc' },
            });
            const existing = confirmed
                ? matches.find(stop => (Number(stop.note?.match(/\[DAY:(\d+)\]/i)?.[1]) || 1) === day)
                : matches[0];
            if (existing) return { item: existing, created: false };
        }
        if (confirmed && !await tx.locations.findUnique({ where: { id: requestedLocationId }, select: { id: true } })) {
            throw { status: 404, message: 'Không tìm thấy địa điểm.' };
        }
        const maxOrder = await tx.itinerary_items.aggregate({
            where: { itinerary_id: planId },
            _max: { sort_order: true },
        });
        const inserted = await tx.itinerary_items.create({
            data: {
                itinerary_id: BigInt(itineraryId),
                location_id: requestedLocationId,
                business_id: toBigIntId(data.businessId),
                custom_name: data.customName || null,
                sort_order: (maxOrder._max.sort_order || 0) + 1,
                planned_start_time: data.startTime ? new Date(data.startTime) : null,
                planned_end_time: data.endTime ? new Date(data.endTime) : null,
                duration_minutes: toPositiveInt(data.durationMinutes),
                travel_minutes: toPositiveInt(data.travelMinutes),
                travel_distance_km: data.travelDistanceKm || null,
                travel_is_estimated: Boolean(data.travelIsEstimated),
                travel_minutes_from_previous: toPositiveInt(data.travelMinutesFromPrevious),
                travel_distance_from_previous_km: data.travelDistanceFromPreviousKm == null || data.travelDistanceFromPreviousKm === '' ? null : Number(data.travelDistanceFromPreviousKm),
                travel_is_estimated_from_previous: Boolean(data.travelIsEstimatedFromPrevious),
                note: data.day == null ? (data.note || null) : formatStopNote(data.day, data.note)
            },
            include: { locations: true }
        });

        await tx.itineraries.update({ where: { id: planId }, data: { updated_at: new Date() } });
        await awardPlanXp(tx, plan, [inserted]);
        return { item: inserted, created: true };
    }, { isolationLevel: 'ReadCommitted' });
    if (!created) return serializeItem(item);

    await notifyItineraryParticipants(itineraryId, userId, {
        title: 'Đã thêm điểm dừng vào lịch trình',
        message: `Một điểm dừng mới đã được thêm vào chuyến đi "${await getItineraryName(itineraryId)}".`
    });

    if (item.location_id) recordSignal({ locationId: item.location_id, signal: 'adds', subjectKey: String(userId), tripKey: String(itineraryId) }).catch(() => {});

    return serializeItem(item);
}

/**
 * Cập nhật item
 */
export async function updateItem(itineraryId, itemId, userId, data) {
    const canEdit = await checkEditPermission(itineraryId, userId);
    if (!canEdit) throw { status: 403, message: "Bạn không có quyền chỉnh sửa." };
    const belongsToPlan = await prisma.itinerary_items.findFirst({ where: { id: BigInt(itemId), itinerary_id: BigInt(itineraryId) } });
    if (!belongsToPlan) throw { status: 404, message: 'Điểm dừng không thuộc kế hoạch này.' };

    const updateData = {};
    if (data.customName !== undefined) updateData.custom_name = data.customName;
    if (data.note !== undefined) updateData.note = data.note;
    if (data.startTime !== undefined) updateData.planned_start_time = data.startTime ? new Date(data.startTime) : null;
    if (data.endTime !== undefined) updateData.planned_end_time = data.endTime ? new Date(data.endTime) : null;
    if (data.durationMinutes !== undefined) updateData.duration_minutes = toPositiveInt(data.durationMinutes);
    if (data.travelMinutes !== undefined) updateData.travel_minutes = toPositiveInt(data.travelMinutes);
    if (data.travelIsEstimated !== undefined) updateData.travel_is_estimated = Boolean(data.travelIsEstimated);
    if (data.travelMinutesFromPrevious !== undefined) updateData.travel_minutes_from_previous = toPositiveInt(data.travelMinutesFromPrevious);
    if (data.travelDistanceFromPreviousKm !== undefined) updateData.travel_distance_from_previous_km = data.travelDistanceFromPreviousKm === '' || data.travelDistanceFromPreviousKm == null ? null : Number(data.travelDistanceFromPreviousKm);
    if (data.travelIsEstimatedFromPrevious !== undefined) updateData.travel_is_estimated_from_previous = Boolean(data.travelIsEstimatedFromPrevious);
    if (data.scheduleConflict !== undefined) updateData.schedule_conflict = data.scheduleConflict ? String(data.scheduleConflict).slice(0, 255) : null;

    const item = await prisma.itinerary_items.update({
        where: { id: BigInt(itemId) },
        data: updateData,
        include: { locations: true }
    });

    await notifyItineraryParticipants(itineraryId, userId, {
        title: 'Điểm dừng đã được chỉnh sửa',
        message: `Một điểm dừng trong chuyến đi "${await getItineraryName(itineraryId)}" vừa được chỉnh sửa.`
    });

    return serializeItem(item);
}

/**
 * Xóa item
 */
export async function removeItem(itineraryId, itemId, userId) {
    const canEdit = await checkEditPermission(itineraryId, userId);
    if (!canEdit) throw { status: 403, message: "Bạn không có quyền chỉnh sửa." };
    const belongsToPlan = await prisma.itinerary_items.findFirst({ where: { id: BigInt(itemId), itinerary_id: BigInt(itineraryId) } });
    if (!belongsToPlan) throw { status: 404, message: 'Điểm dừng không thuộc kế hoạch này.' };

    await prisma.itinerary_items.delete({
        where: { id: BigInt(itemId) }
    });

    // Re-order remaining items
    const remaining = await prisma.itinerary_items.findMany({
        where: { itinerary_id: BigInt(itineraryId) },
        orderBy: { sort_order: "asc" }
    });

    for (let i = 0; i < remaining.length; i++) {
        await prisma.itinerary_items.update({
            where: { id: remaining[i].id },
            data: { sort_order: i + 1 }
        });
    }

    await notifyItineraryParticipants(itineraryId, userId, {
        title: 'Đã xóa điểm dừng khỏi lịch trình',
        message: `Một điểm dừng trong chuyến đi "${await getItineraryName(itineraryId)}" vừa được xóa.`
    });
}

/**
 * Sắp xếp lại thứ tự items
 */
export async function reorderItems(itineraryId, userId, orderedItemIds) {
    const canEdit = await checkEditPermission(itineraryId, userId);
    if (!canEdit) throw { status: 403, message: "Bạn không có quyền chỉnh sửa." };
    const planItems = await prisma.itinerary_items.findMany({ where: { itinerary_id: BigInt(itineraryId) }, select: { id: true } });
    const allowed = new Set(planItems.map(item => String(item.id)));
    if (!Array.isArray(orderedItemIds) || orderedItemIds.length !== allowed.size || new Set(orderedItemIds.map(String)).size !== allowed.size || orderedItemIds.some(itemId => !allowed.has(String(itemId)))) {
        throw { status: 400, message: 'Thứ tự điểm dừng không hợp lệ hoặc có điểm thuộc kế hoạch khác.' };
    }

    await prisma.$transaction(async (tx) => {
        for (let i = 0; i < orderedItemIds.length; i++) {
            await tx.itinerary_items.update({
                where: { id: BigInt(orderedItemIds[i]) },
                data: { sort_order: 10000 + i }
            });
        }
        for (let i = 0; i < orderedItemIds.length; i++) {
            await tx.itinerary_items.update({
                where: { id: BigInt(orderedItemIds[i]) },
                data: { sort_order: i + 1 }
            });
        }
    });

    await notifyItineraryParticipants(itineraryId, userId, {
        title: 'Lịch trình đã được sắp xếp lại',
        message: `Thứ tự điểm dừng trong chuyến đi "${await getItineraryName(itineraryId)}" vừa được cập nhật.`
    });
}

// ===== PACKING ITEMS SERVICE =====

export async function addPackingItem(itineraryId, userId, data) {
    const canEdit = await checkEditPermission(itineraryId, userId);
    if (!canEdit) throw { status: 403, message: "Bạn không có quyền chỉnh sửa." };

    const item = await prisma.itinerary_packing_items.create({
        data: {
            itinerary_id: BigInt(itineraryId),
            item_name: String(data.itemName || data.name || "").trim(),
            category: data.category || "other",
            quantity: Math.max(1, Number(data.quantity) || 1),
            notes: data.notes || null,
            is_packed: Boolean(data.isPacked)
        }
    });

    return {
        id: item.id.toString(),
        itineraryId: item.itinerary_id.toString(),
        itemName: item.item_name,
        category: item.category,
        quantity: item.quantity,
        notes: item.notes,
        isPacked: item.is_packed
    };
}

export async function updatePackingItem(itineraryId, packingItemId, userId, data) {
    const canEdit = await checkEditPermission(itineraryId, userId);
    if (!canEdit) throw { status: 403, message: "Bạn không có quyền chỉnh sửa." };
    const belongsToPlan = await prisma.itinerary_packing_items.findFirst({ where: { id: BigInt(packingItemId), itinerary_id: BigInt(itineraryId) } });
    if (!belongsToPlan) throw { status: 404, message: 'Vật dụng không thuộc kế hoạch này.' };

    const updateData = {};
    if (data.isPacked !== undefined) updateData.is_packed = Boolean(data.isPacked);
    if (data.quantity !== undefined) updateData.quantity = Math.max(1, Number(data.quantity) || 1);
    if (data.notes !== undefined) updateData.notes = data.notes;
    if (data.itemName !== undefined) updateData.item_name = data.itemName;
    if (data.category !== undefined) updateData.category = data.category;

    const updated = await prisma.itinerary_packing_items.update({
        where: { id: BigInt(packingItemId) },
        data: updateData
    });

    return {
        id: updated.id.toString(),
        itineraryId: updated.itinerary_id.toString(),
        itemName: updated.item_name,
        category: updated.category,
        quantity: updated.quantity,
        notes: updated.notes,
        isPacked: updated.is_packed
    };
}

export async function removePackingItem(itineraryId, packingItemId, userId) {
    const canEdit = await checkEditPermission(itineraryId, userId);
    if (!canEdit) throw { status: 403, message: "Bạn không có quyền chỉnh sửa." };
    const belongsToPlan = await prisma.itinerary_packing_items.findFirst({ where: { id: BigInt(packingItemId), itinerary_id: BigInt(itineraryId) } });
    if (!belongsToPlan) throw { status: 404, message: 'Vật dụng không thuộc kế hoạch này.' };

    await prisma.itinerary_packing_items.delete({
        where: { id: BigInt(packingItemId) }
    });
}

// ===== HELPERS =====

function toDecimalNumber(val) {
    if (val === null || val === '') return null;
    const num = Number(val);
    return Number.isFinite(num) && num >= 0 ? num : 0;
}

function nullableStoredCost(value) {
    return value == null ? null : Number(value);
}

function buildItineraryData(userId, data) {
    const startLocation = isStartLocationObject(data.startLocation) ? data.startLocation : null;
    const travelerCount = Math.max(1, Number(data.travelerCount) || 1);
    const costTransport = toDecimalNumber(data.costTransport);
    const costMeals = toDecimalNumber(data.costMeals);
    const costAttractions = toDecimalNumber(data.costAttractions);
    const costAccommodation = toDecimalNumber(data.costAccommodation);
    const costContingency = toDecimalNumber(data.costContingency);
    const costScope = String(data.costScope || 'PERSON').toUpperCase() === 'GROUP' ? 'GROUP' : 'PERSON';

    // Tổng chi phí = theo người * số người (nếu scope là PERSON), hoặc tổng nếu scope là GROUP
    const perPersonSum = costTransport + costMeals + costAttractions + costAccommodation + costContingency;
    const hasUnknownCosts = Boolean(data.costEstimates?.unknownCategories?.length) || [costTransport, costMeals, costAttractions, costAccommodation, costContingency].some(value => value == null);
    const computedTotal = hasUnknownCosts ? null : costScope === 'GROUP' ? perPersonSum : (perPersonSum * travelerCount);
    
    const rawBudget = Number(data.budget);
    const finalBudget = Number.isFinite(rawBudget) && rawBudget > 0 ? rawBudget : (computedTotal > 0 ? computedTotal : null);

    return {
        user_id: BigInt(userId),
        name: data.name || data.title,
        destination: data.destination || null,
        start_location: startLocationName(data.startLocation),
        start_location_id: toBigIntId(data.startLocationId),
        start_latitude: validLatitude(data.startLocationLatitude ?? startLocation?.latitude ?? startLocation?.lat),
        start_longitude: validLongitude(data.startLocationLongitude ?? startLocation?.longitude ?? startLocation?.lng),
        departure_time: validDepartureTime(data.departureTime),
        max_stops_per_day: validMaxStops(data.maxStopsPerDay),
        end_location: data.endLocation || null,
        trip_date: data.tripDate ? new Date(data.tripDate) : null,
        start_time: data.startDate ? new Date(data.startDate) : null,
        end_time: data.endDate ? new Date(data.endDate) : null,
        total_days: data.totalDays || null,
        traveler_count: travelerCount,
        transport_mode: data.transportMode || null,
        cost_scope: costScope,
        cost_transport: costTransport,
        cost_meals: costMeals,
        cost_attractions: costAttractions,
        cost_accommodation: costAccommodation,
        cost_contingency: costContingency,
        total_cost: computedTotal,
        cost_estimates: data.costEstimates || null,
        budget: finalBudget,
        preferences: data.preferences || null,
        description: data.description || data.notes || null,
        status: data.status || "draft",
        visibility: data.visibility || "private"
    };
}

function isStartLocationObject(value) {
    return value !== null && typeof value === 'object' && !Array.isArray(value);
}

function startLocationName(value) {
    if (value == null || value === '') return null;
    if (!isStartLocationObject(value)) return String(value);
    return String(value.address ?? value.name ?? '').trim() || null;
}

function buildItemData(itineraryId, item, sortOrder) {
    const locationId = toBigIntId(item?.locationId);
    const businessId = toBigIntId(item?.businessId);
    const customName = item?.customName || item?.name || item?.title || null;

    if (!locationId && !businessId && !customName) return null;

    return {
        itinerary_id: itineraryId,
        location_id: locationId,
        business_id: businessId,
        custom_name: customName,
        sort_order: sortOrder,
        planned_start_time: item.startTime ? new Date(item.startTime) : null,
        planned_end_time: item.endTime ? new Date(item.endTime) : null,
        duration_minutes: toPositiveInt(item.durationMinutes),
        travel_minutes: toPositiveInt(item.travelMinutes ?? item.travelMinutesToNext),
        travel_distance_km: item.travelDistanceKm || null,
        travel_is_estimated: Boolean(item.travelIsEstimated ?? item.travelIsEstimatedToNext),
        travel_minutes_from_previous: toPositiveInt(item.travelMinutesFromPrevious),
        travel_distance_from_previous_km: item.travelDistanceFromPreviousKm == null || item.travelDistanceFromPreviousKm === '' ? null : Number(item.travelDistanceFromPreviousKm),
        travel_is_estimated_from_previous: Boolean(item.travelIsEstimatedFromPrevious),
        schedule_conflict: item.scheduleConflict ? String(item.scheduleConflict).slice(0, 255) : null,
        note: item.day == null ? (item.note || null) : formatStopNote(item.day, item.note)
    };
}

export function formatStopNote(day, note) {
    const dayNumber = Number(day);
    if (!Number.isInteger(dayNumber) || dayNumber < 1) throw { status: 400, message: 'Ngày của điểm dừng không hợp lệ.' };
    const content = String(note ?? '').replace(/\[DAY:\d+\]\s*/gi, '').trim();
    const result = `[DAY:${dayNumber}] ${content}`.trim();
    if (result.length > 500) throw { status: 400, message: 'Ghi chú điểm dừng quá 500 ký tự.' };
    return result;
}

function toBigIntId(value) {
    const text = String(value ?? "").trim();
    return /^\d+$/.test(text) ? BigInt(text) : null;
}

function toPositiveInt(value) {
    if (value == null || value === '') return null;
    const number = Number(value);
    return Number.isInteger(number) && number >= 0 ? number : null;
}

function validLatitude(value) {
    if (value == null || value === '') return null;
    const number = Number(value);
    return Number.isFinite(number) && number >= -90 && number <= 90 ? number : null;
}

function validLongitude(value) {
    if (value == null || value === '') return null;
    const number = Number(value);
    return Number.isFinite(number) && number >= -180 && number <= 180 ? number : null;
}

function validDepartureTime(value) {
    return /^([01]\d|2[0-3]):[0-5]\d$/.test(String(value || '')) ? String(value) : '08:00';
}

function validMaxStops(value) {
    const number = Number(value);
    return Number.isInteger(number) && number >= 1 && number <= 8 ? number : 8;
}

async function checkEditPermission(itineraryId, userId) {
    if (!/^\d+$/.test(String(itineraryId))) return false;
    const itinerary = await prisma.itineraries.findUnique({
        where: { id: BigInt(itineraryId) },
        include: { collaborators: true }
    });

    if (!itinerary) return false;
    if (itinerary.user_id === BigInt(userId)) return true;

    const collab = itinerary.collaborators.find(
        c => c.user_id === BigInt(userId) && c.permission === "edit"
    );
    return !!collab;
}

function serializeItinerary(it) {
    const rawTotalCost = Number(it.total_cost || 0);
    const rawBudget = it.budget ? Number(it.budget) : 0;
    const storedCostValues = [it.cost_transport, it.cost_meals, it.cost_attractions, it.cost_accommodation, it.cost_contingency];
    const hasUnknownCosts = Boolean(it.cost_estimates?.unknownCategories?.length) || storedCostValues.some(value => value == null);
    const resolvedTotalCost = hasUnknownCosts ? null : it.total_cost != null ? rawTotalCost : rawBudget;
    const items = it.itinerary_items?.map(serializeItem) || [];

    return {
        id: it.id?.toString(),
        userId: it.user_id?.toString(),
        name: it.name,
        title: it.name,
        destination: it.destination,
        startLocation: it.start_location,
        startLocationId: it.start_location_id?.toString() || null,
        startLocationLatitude: it.start_latitude != null ? Number(it.start_latitude) : null,
        startLocationLongitude: it.start_longitude != null ? Number(it.start_longitude) : null,
        departureTime: it.departure_time || '08:00',
        maxStopsPerDay: it.max_stops_per_day || 8,
        endLocation: it.end_location,
        tripDate: it.trip_date,
        startDate: it.start_time,
        endDate: it.end_time,
        totalDays: it.total_days,
        budget: it.budget != null ? Number(it.budget) : (resolvedTotalCost || 0),
        travelerCount: it.traveler_count ?? 1,
        transportMode: it.transport_mode ?? null,
        costScope: it.cost_scope ?? "PERSON",
        costTransport: nullableStoredCost(it.cost_transport),
        costMeals: nullableStoredCost(it.cost_meals),
        costAttractions: nullableStoredCost(it.cost_attractions),
        costAccommodation: nullableStoredCost(it.cost_accommodation),
        costContingency: nullableStoredCost(it.cost_contingency),
        costEstimates: it.cost_estimates || null,
        totalCost: resolvedTotalCost,
        expenses: Array.isArray(it.expenses) ? it.expenses : null,
        preferences: it.preferences,
        description: it.description,
        status: it.status,
        visibility: it.visibility,
        profileVisibility: it.profile_visibility,
        shareToken: it.share_token,
        createdAt: it.created_at,
        updatedAt: it.updated_at,
        owner: it.users ? {
            id: it.users.id?.toString(),
            name: it.users.full_name,
            email: it.users.email,
            avatar: it.users.avatar_url
        } : undefined,
        items,
        locations: items,
        packingItems: it.packing_items?.map(p => ({
            id: p.id?.toString(),
            itemName: p.item_name,
            category: p.category,
            quantity: p.quantity,
            notes: p.notes,
            isPacked: p.is_packed
        })) || [],
        collaborators: it.collaborators?.map(c => ({
            userId: c.user_id?.toString(),
            permission: c.permission,
            invitedAt: c.invited_at,
            acceptedAt: c.accepted_at,
            user: c.users ? {
                id: c.users.id?.toString(),
                name: c.users.full_name,
                email: c.users.email,
                avatar: c.users.avatar_url
            } : undefined
        })) || []
    };
}

function serializeItem(item) {
    const loc = item.locations || item.businesses;
    return {
        id: item.id?.toString(),
        itineraryId: item.itinerary_id?.toString(),
        locationId: item.location_id?.toString(),
        businessId: item.business_id?.toString(),
        customName: item.custom_name,
        sortOrder: item.sort_order,
        startTime: item.planned_start_time,
        endTime: item.planned_end_time,
        durationMinutes: item.duration_minutes,
        travelMinutes: item.travel_minutes,
        travelMinutesToNext: item.travel_minutes,
        travelDistanceKm: item.travel_distance_km ? Number(item.travel_distance_km) : null,
        travelIsEstimated: Boolean(item.travel_is_estimated),
        travelIsEstimatedToNext: Boolean(item.travel_is_estimated),
        travelMinutesFromPrevious: item.travel_minutes_from_previous,
        travelDistanceFromPreviousKm: item.travel_distance_from_previous_km != null ? Number(item.travel_distance_from_previous_km) : null,
        travelIsEstimatedFromPrevious: Boolean(item.travel_is_estimated_from_previous),
        scheduleConflict: item.schedule_conflict || null,
        day: Number(String(item.note || '').match(/\[DAY:(\d+)\]/i)?.[1]) || 1,
        note: item.note,
        createdAt: item.created_at,
        location: loc ? {
            id: loc.id?.toString(),
            name: loc.name,
            address: loc.address,
            latitude: Number(loc.latitude),
            longitude: Number(loc.longitude),
            category: loc.category,
            imageUrl: loc.image_url,
            estimatedCost: loc.estimated_cost,
            suggestedDuration: loc.suggested_duration,
            rating: loc.rating ? Number(loc.rating) : null,
            tags: loc.tags
        } : (item.custom_name ? {
            id: `custom_${item.id}`,
            name: item.custom_name,
            address: '',
            latitude: null,
            longitude: null,
            category: 'custom',
            imageUrl: 'https://images.unsplash.com/photo-1476514525535-07fb3b4ae5f1?auto=format&fit=crop&q=80&w=800',
            estimatedCost: 0,
            suggestedDuration: item.duration_minutes ? `${item.duration_minutes} phút` : null,
            rating: null,
            tags: null
        } : null)
    };
}
