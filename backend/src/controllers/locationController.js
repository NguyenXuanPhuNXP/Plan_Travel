import prisma from "../config/db.js";
import { ensureDestinationLocations } from '../services/aiSuggestionService.js';
import { geocodeRegionInVietnam, fetchPlacesByBbox } from "../services/geoapify.js";
import {
    mapGeoapifyFeatureToLocation,
    isVietnamLocation
} from "../services/locationMapper.js";
import { generateLocationEmbedding, refreshSearchCache } from "../services/embeddingService.js";
import { EXPLORE_PUBLIC_SOURCES, getTrendingLocations, recordSignal, removeSignal } from '../services/rankService.js';
import { awardActivityXp } from '../services/profileXpService.js';
import { idOf } from '../services/mobileInput.js';

const DEFAULT_CATEGORIES = [
    "tourism",
    "entertainment.museum",
    "catering.cafe",
    "catering.restaurant",
    "accommodation.hotel"
];

const toJsonObject = (value) => {
    if (!value) return {};
    if (typeof value === "string") {
        try {
            const parsed = JSON.parse(value);
            return parsed && typeof parsed === "object" && !Array.isArray(parsed) ? parsed : {};
        } catch {
            return {};
        }
    }
    return typeof value === "object" && !Array.isArray(value) ? value : {};
};

const toJsonArray = (value) => {
    if (!value) return [];
    if (Array.isArray(value)) return value;
    if (typeof value === "string") {
        try {
            const parsed = JSON.parse(value);
            return Array.isArray(parsed) ? parsed : [];
        } catch {
            return value.split(",").map((item) => item.trim()).filter(Boolean);
        }
    }
    return [];
};

const normalizeGallerySlides = (value, fallbackName = "") => toJsonArray(value)
    .map((slide) => {
        if (typeof slide === "string") {
            return { image: slide, name: fallbackName };
        }

        const item = toJsonObject(slide);
        const image = String(item.image || item.imageUrl || item.url || "").trim();
        if (!image) return null;

        return {
            image,
            name: String(item.name || fallbackName || "").trim()
        };
    })
    .filter(Boolean);

const serializeLocation = (loc) => {
    const rawJson = toJsonObject(loc.raw_json);
    const display = toJsonObject(rawJson.adminDisplay);
    const savedSlides = toJsonArray(display.gallerySlides);
    const gallerySlides = normalizeGallerySlides(savedSlides.length ? savedSlides : display.galleryImages, loc.name);
    const hours = rawJson.properties?.opening_hours ?? rawJson.properties?.openingHours ??
        rawJson.opening_hours ?? rawJson.openingHours;
    return {
        id: loc.id?.toString(),
        name: loc.name,
        description: loc.description,
        address: loc.address,
        country: loc.country,
        province: loc.province,
        city: loc.city,
        district: loc.district,
        region: loc.region,
        category: loc.category,
        openingHours: typeof hours === 'string' ? hours : null,
        latitude: Number(loc.latitude),
        longitude: Number(loc.longitude),
        imageUrl: loc.image_url,
        image_url: loc.image_url,
        galleryImages: gallerySlides.map((slide) => slide.image),
        gallerySlides,
        estimatedCost: loc.estimated_cost,
        estimated_cost: loc.estimated_cost,
        suggestedDuration: loc.suggested_duration,
        suggested_duration: loc.suggested_duration,
        rating: loc.rating ? Number(loc.rating) : null,
        bestSeason: display.bestSeason || "Quanh năm",
        tags: toJsonArray(loc.tags),
        planCount: Number(loc.plan_count || 0)
    };
};

export async function listLocations(req, res) {
    return findLocations(req, res);
}

export async function searchExploreLocations(req, res) {
    return findLocations(req, res, true);
}

const exploreSearchKey = value => String(value ?? '').normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '').replace(/đ/gi, 'd').toLowerCase().replace(/[^a-z0-9]/g, '');

async function findLocations(req, res, trackSearch = false) {
    const { region, category, tag, limit = 100, offset = 0 } = req.query;
    const pageSize = Number(limit);
    const pageOffset = Number(offset);
    if (trackSearch && (typeof region !== 'string' || region.trim().length < 3 || region.length > 200)) {
        throw { status: 400, message: 'Từ khóa phải có từ 3 đến 200 ký tự.' };
    }
    if (!Number.isSafeInteger(pageSize) || pageSize < 1 || !Number.isSafeInteger(pageOffset) || pageOffset < 0) {
        throw { status: 400, message: 'Phân trang không hợp lệ.' };
    }

    const catalog = trackSearch ? 'public_vietnam_locations' : 'locations';
    let sql = `SELECT * FROM ${catalog} WHERE (country = 'Vietnam' OR country IS NULL)`;
    const params = [];

    if (region) {
        sql += " AND (region LIKE ? OR city LIKE ? OR province LIKE ? OR name LIKE ? OR address LIKE ?)";
        const pattern = `%${region}%`;
        params.push(pattern, pattern, pattern, pattern, pattern);
    }

    if (category) {
        sql += " AND category LIKE ?";
        params.push(`${category}%`);
    }

    if (tag) {
        sql += " AND JSON_CONTAINS(tags, JSON_QUOTE(?))";
        params.push(tag);
    }

    sql += region ? ' ORDER BY CASE WHEN name = ? THEN 0 WHEN name LIKE ? THEN 1 ELSE 2 END, updated_at DESC, id DESC' : ' ORDER BY updated_at DESC, id DESC';
    if (region) params.push(region, `${region}%`);
    sql += ` LIMIT ${Math.min(pageSize, 1000)} OFFSET ${pageOffset}`;

    const rows = await prisma.$queryRawUnsafe(sql, ...params);
    if (trackSearch) {
        res.set('Cache-Control', 'private, no-store');
        const key = exploreSearchKey(region);
        const match = req.user && pageOffset === 0 && key.length >= 3 && rows.find(row =>
            EXPLORE_PUBLIC_SOURCES.includes(row.source) && [row.name, row.region, row.city, row.province]
                .some(value => exploreSearchKey(value) === key));
        if (match) {
            await recordSignal({
                locationId: match.id,
                signal: 'searches',
                subjectKey: `${req.user.id}:${new Date().toISOString().slice(0, 10)}`,
                tripKey: 'explore-search',
            }).catch(() => {});
        }
    }
    res.json(rows.map(serializeLocation));
}

export async function listTrendingLocations(_req, res) {
    const rows = await getTrendingLocations();
    res.set('Cache-Control', 'no-store').json(rows.map(row => ({
        ...serializeLocation(row),
        region: row.destination,
    })));
}

export async function createManualLocation(req, res) {
    const {
        name,
        address,
        latitude,
        longitude,
        category,
        region,
        country = "Vietnam",
        imageUrl,
        estimatedCost = 0,
        suggestedDuration
    } = req.body;

    if (!name || latitude === undefined || longitude === undefined) {
        throw { status: 400, message: "name, latitude and longitude are required" };
    }

    const lat = Number(latitude);
    const lng = Number(longitude);
    if (latitude == null || longitude == null || !Number.isFinite(lat) || !Number.isFinite(lng) || Math.abs(lat) > 90 || Math.abs(lng) > 180) {
        throw { status: 400, message: "latitude and longitude must be valid numbers" };
    }

    const externalId = `manual_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`;

    const embedding = await generateLocationEmbedding({
        name,
        address,
        country,
        region,
        category,
        latitude: lat,
        longitude: lng
    });

    await prisma.$executeRaw`
        INSERT INTO locations
        (
            external_id, source, name, address, country, region, category,
            latitude, longitude, geo_point, estimated_cost, suggested_duration, image_url, tags, raw_json, embedding
        )
        VALUES
        (
            ${externalId}, 'manual', ${name}, ${address || null}, ${country}, ${region || null}, ${category || null},
            ${lat}, ${lng}, ST_SRID(POINT(${lng}, ${lat}), 4326), ${Number(estimatedCost) || 0}, ${suggestedDuration || null}, ${imageUrl || null}, JSON_ARRAY(), JSON_OBJECT(),
            CAST(${JSON.stringify(embedding ?? [])} AS JSON)
        )
    `;
    await refreshSearchCache();

    const rows = await prisma.$queryRaw`
        SELECT id, name, address, country, region, category, latitude, longitude, estimated_cost, suggested_duration, image_url
        FROM locations
        WHERE external_id = ${externalId}
        LIMIT 1
    `;
    const created = rows?.[0];

    res.status(201).json({
        id: created.id?.toString(),
        name: created.name,
        address: created.address,
        country: created.country,
        region: created.region,
        category: created.category,
        latitude: Number(created.latitude),
        longitude: Number(created.longitude),
        estimatedCost: created.estimated_cost,
        suggestedDuration: created.suggested_duration,
        imageUrl: created.image_url
    });
}

export async function ensureDestinationCatalog(req, res) {
    const region = typeof req.body?.region === 'string' ? req.body.region.trim() : '';
    if (!region || region.length > 200) throw { status: 400, message: 'Hãy nhập điểm đến hợp lệ trong tối đa 200 ký tự.' };
    const locations = await ensureDestinationLocations(region);
    res.json({ region, total: locations.length });
}

export async function cacheLocations(req, res) {
    const {
        region = "Da Nang",
        categories = DEFAULT_CATEGORIES,
        limit = 50
    } = req.body;

    const geocoded = await geocodeRegionInVietnam(region);

    const features = await fetchPlacesByBbox({
        bbox: geocoded.bbox,
        center: geocoded.center,
        categories,
        limit: Number(limit),
        offset: 0
    });

    let insertedOrUpdated = 0;
    let skipped = 0;

    for (const feature of features) {
        const mapped = mapGeoapifyFeatureToLocation(feature, region);

        if (!isVietnamLocation(mapped)) {
            skipped += 1;
            continue;
        }

        if (!mapped.external_id || !Number.isFinite(mapped.latitude) || !Number.isFinite(mapped.longitude) || Math.abs(mapped.latitude) > 90 || Math.abs(mapped.longitude) > 180) {
            skipped += 1;
            continue;
        }

        await upsertLocation(mapped);
        insertedOrUpdated += 1;
    }

    res.json({
        message: "Cache completed",
        region,
        categories,
        totalFetched: features.length,
        insertedOrUpdated,
        skipped
    });
}

export async function testCacheLocations(req, res) {
    const region = req.query.region || "Da Nang";

    const result = await fetch(`http://localhost:${process.env.PORT || 5000}/api/locations/cache`, {
        method: "POST",
        headers: {
            "Content-Type": "application/json"
        },
        body: JSON.stringify({ region })
    });

    const data = await result.json();
    res.json(data);
}

export async function getDestinationStats(_req, res) {
    const rows = await prisma.$queryRawUnsafe(
        `SELECT destination, COUNT(*) as plan_count
         FROM itineraries
         WHERE destination IS NOT NULL AND destination != ''
         GROUP BY destination
         ORDER BY plan_count DESC
         LIMIT 50`
    );

    const stats = {};
    for (const row of rows) {
        stats[row.destination] = Number(row.plan_count);
    }

    res.json(stats);
}

export async function getHotLocations(req, res) {
    const limit = Math.min(Number(req.query.limit || 10), 50);
    let rows = await prisma.$queryRaw`
        SELECT l.*,
               COALESCE(pc.plan_count, 0) AS plan_count
        FROM locations l
        LEFT JOIN (
            SELECT location_id, COUNT(*) AS plan_count
            FROM itinerary_items
            WHERE location_id IS NOT NULL
            GROUP BY location_id
        ) pc ON pc.location_id = l.id
        WHERE l.source = 'explore_sample'
        ORDER BY plan_count DESC, l.updated_at DESC
        LIMIT ${limit}
    `;

    if (!rows || rows.length === 0) {
        rows = await prisma.$queryRaw`
            SELECT l.*,
                   COALESCE(pc.plan_count, 0) AS plan_count
            FROM locations l
            LEFT JOIN (
                SELECT location_id, COUNT(*) AS plan_count
                FROM itinerary_items
                WHERE location_id IS NOT NULL
                GROUP BY location_id
            ) pc ON pc.location_id = l.id
            ORDER BY plan_count DESC, l.updated_at DESC
            LIMIT ${limit}
        `;
    }

    res.json((rows || []).map(serializeLocation));
}

export async function getLocationById(req, res) {
    const rawId = String(req.params.id || "").trim();
    if (!rawId) {
        throw { status: 400, message: "Invalid location id" };
    }

    let loc = null;
    if (/^\d+$/.test(rawId)) {
        const rows = await prisma.$queryRaw`
            SELECT id, name, address, country, province, city, district, region, category,
                   latitude, longitude, estimated_cost, suggested_duration, image_url, rating, tags, raw_json
            FROM locations
            WHERE id = ${BigInt(rawId)}
            LIMIT 1
        `;
        loc = rows?.[0];
    } else {
        const rows = await prisma.$queryRaw`
            SELECT id, name, address, country, province, city, district, region, category,
                   latitude, longitude, estimated_cost, suggested_duration, image_url, rating, tags, raw_json
            FROM locations
            WHERE external_id = ${rawId}
            LIMIT 1
        `;
        loc = rows?.[0];
    }

    if (!loc) {
        throw { status: 404, message: "Location not found" };
    }

    recordSignal({ locationId: loc.id, signal: 'views', subjectKey: `${req.user?.id || req.ip || 'guest'}:${new Date().toISOString().slice(0, 10)}` }).catch(() => {});

    res.json(serializeLocation(loc));
}

export async function listSavedLocations(req, res) {
    const rows = await prisma.$queryRaw`
        SELECT l.* FROM locations l
        JOIN (
            SELECT location_id, MAX(observed_at) AS saved_at FROM location_rank_signals
            WHERE signal_type = 'saves' AND subject_key = ${String(req.user.id)}
            GROUP BY location_id
        ) s ON s.location_id = l.id
        ORDER BY s.saved_at DESC, l.id DESC
    `;
    res.json(rows.map(serializeLocation));
}

export async function saveLocation(req, res) {
    const locationId = String(req.params.id || '');
    if (!/^\d+$/.test(locationId)) throw { status: 400, message: 'Mã địa điểm không hợp lệ.' };
    const id = BigInt(locationId);
    const subject = String(req.user.id);
    await prisma.$transaction(async tx => {
        const rows = await tx.$queryRaw`SELECT id FROM locations WHERE id = ${id} FOR UPDATE`;
        if (!rows.length) throw { status: 404, message: 'Không tìm thấy địa điểm.' };
        const inserted = await tx.$executeRaw`
            INSERT INTO location_rank_signals (location_id, signal_type, subject_key)
            SELECT ${id}, 'saves', ${subject}
            WHERE NOT EXISTS (
                SELECT 1 FROM location_rank_signals
                WHERE location_id = ${id} AND signal_type = 'saves' AND subject_key = ${subject}
            )
        `;
        if (inserted) await awardActivityXp(tx, req.user.id, 'favorite', id);
    }, { isolationLevel: 'ReadCommitted' });
    res.status(201).json({ saved: true, locationId });
}

export async function unsaveLocation(req, res) {
    const locationId = String(req.params.id || '');
    if (!/^\d+$/.test(locationId)) throw { status: 400, message: 'Mã địa điểm không hợp lệ.' };
    await removeSignal({ locationId, signal: 'saves', subjectKey: String(req.user.id) });
    res.json({ saved: false, locationId });
}

const locationReviewFields = { id: true, rating: true, content: true };
const findLocationReview = (db, locationId, userId) => db.reviews.findFirst({
    where: { user_id: userId, location_id: locationId, business_id: null },
    orderBy: { id: 'desc' },
    select: locationReviewFields,
});
const locationReviewView = review => review ? { ...review, id: String(review.id) } : null;

export async function getLocationReview(req, res) {
    const review = await findLocationReview(prisma, idOf(req.params.id), idOf(req.user.id));
    res.set('Cache-Control', 'private, no-store').json(locationReviewView(review));
}

export async function saveLocationReview(req, res) {
    const locationId = idOf(req.params.id);
    const userId = idOf(req.user.id);
    const rating = Number(req.body?.rating);
    const content = typeof req.body?.content === 'string' ? req.body.content.trim() : '';
    if (!Number.isInteger(rating) || rating < 1 || rating > 5 || !content || content.length > 5000) {
        throw { status: 400, message: 'Hãy chọn từ 1 đến 5 sao và nhập nhận xét tối đa 5.000 ký tự.' };
    }
    const review = await prisma.$transaction(async tx => {
        const rows = await tx.$queryRaw`SELECT id FROM locations WHERE id = ${locationId} FOR UPDATE`;
        if (!rows.length) throw { status: 404, message: 'Không tìm thấy địa điểm.' };
        const existing = await findLocationReview(tx, locationId, userId);
        if (existing) return tx.reviews.update({
            where: { id: existing.id }, data: { rating, content }, select: locationReviewFields,
        });
        const created = await tx.reviews.create({
            data: { user_id: userId, location_id: locationId, rating, content }, select: locationReviewFields,
        });
        await awardActivityXp(tx, userId, 'location_review', locationId);
        return created;
    });
    res.json(locationReviewView(review));
}

async function upsertLocation(location) {
    const embedding = await generateLocationEmbedding(location);

    await prisma.$executeRaw`
        INSERT INTO locations (
            external_id, source, name, address, country, province, city, district, region,
            category, subcategory, description, latitude, longitude, geo_point,
            estimated_cost, suggested_duration, image_url, rating, tags, raw_json, embedding
        )
        VALUES (
            ${location.external_id}, ${location.source}, ${location.name}, ${location.address}, ${location.country}, ${location.province}, ${location.city}, ${location.district}, ${location.region},
            ${location.category}, ${location.subcategory}, ${location.description}, ${location.latitude}, ${location.longitude}, ST_SRID(POINT(${location.longitude}, ${location.latitude}), 4326),
            ${location.estimated_cost}, ${location.suggested_duration}, ${location.image_url}, ${location.rating}, CAST(${JSON.stringify(location.tags || [])} AS JSON), CAST(${JSON.stringify(location.raw_json || {})} AS JSON), CAST(${JSON.stringify(embedding ?? [])} AS JSON)
        )
        ON DUPLICATE KEY UPDATE
            source = VALUES(source),
            name = VALUES(name),
            address = VALUES(address),
            country = VALUES(country),
            province = VALUES(province),
            city = VALUES(city),
            district = VALUES(district),
            region = VALUES(region),
            category = VALUES(category),
            subcategory = VALUES(subcategory),
            description = VALUES(description),
            latitude = VALUES(latitude),
            longitude = VALUES(longitude),
            geo_point = VALUES(geo_point),
            estimated_cost = VALUES(estimated_cost),
            suggested_duration = VALUES(suggested_duration),
            image_url = VALUES(image_url),
            rating = VALUES(rating),
            tags = VALUES(tags),
            raw_json = VALUES(raw_json),
            embedding = VALUES(embedding),
            updated_at = CURRENT_TIMESTAMP
    `;
    await refreshSearchCache();
}
