import { Prisma } from '@prisma/client';
import { buildLocationEmbeddingText } from './embeddingService.js';
import { vietnamScope } from './placeCatalog.js';

const categories = {
    amenity: {
        restaurant: 'catering.restaurant', cafe: 'catering.cafe', fast_food: 'catering.fast_food',
        food_court: 'catering.food_court', bar: 'catering.bar', pub: 'catering.pub',
        ice_cream: 'catering.ice_cream', marketplace: 'commercial.marketplace', theatre: 'entertainment.theatre',
        cinema: 'entertainment.cinema', place_of_worship: 'heritage.place_of_worship'
    },
    tourism: {
        attraction: 'tourism.attraction', viewpoint: 'tourism.sights', museum: 'entertainment.museum',
        gallery: 'entertainment.gallery', zoo: 'entertainment.zoo', theme_park: 'entertainment.theme_park',
        hotel: 'accommodation.hotel', hostel: 'accommodation.hostel', guest_house: 'accommodation.guest_house',
        resort: 'accommodation.resort', camp_site: 'accommodation.camp_site'
    },
    leisure: { park: 'leisure.park', garden: 'leisure.park', playground: 'leisure.playground' },
    natural: { beach: 'beach', peak: 'natural.peak', cave_entrance: 'natural.cave', waterfall: 'natural.waterfall' },
    shop: { mall: 'commercial.shopping_mall' }
};

const clean = (value, limit = 255) => typeof value === 'string' ? value.trim().slice(0, limit) || null : null;
const normalized = value => String(value || '').normalize('NFD').replace(/\p{M}/gu, '').toLowerCase()
    .replace(/đ/g, 'd').replace(/[^a-z0-9]+/g, ' ').trim();
const osmTypes = { n: 'node', w: 'way', r: 'relation', node: 'node', way: 'way', relation: 'relation' };

export function osmIdentity(type, id) {
    const osmType = Object.hasOwn(osmTypes, type) ? osmTypes[type] : null;
    const value = String(id ?? '');
    if (!osmType || !/^[1-9]\d{0,18}$/.test(value)) return null;
    return { osm_type: osmType, osm_id: BigInt(value) };
}

// Intersect a scanline with shell and holes. Use the midpoint of the widest interior segment.
function polygonPoint(polygons) {
    let best = null;
    for (const rings of polygons) {
        if (!rings[0]?.length) continue;
        const ys = rings[0].map(point => point[1]);
        const middle = (Math.min(...ys) + Math.max(...ys)) / 2;
        const scanlines = [middle, (middle + Math.min(...ys)) / 2, (middle + Math.max(...ys)) / 2];
        for (const y of scanlines) {
            const crosses = [];
            for (const ring of rings) {
                for (let i = 1; i < ring.length; i++) {
                    const [ax, ay] = ring[i - 1];
                    const [bx, by] = ring[i];
                    if ((ay > y) !== (by > y)) crosses.push(ax + (y - ay) * (bx - ax) / (by - ay));
                }
            }
            crosses.sort((a, b) => a - b);
            for (let i = 1; i < crosses.length; i += 2) {
                const width = crosses[i] - crosses[i - 1];
                if (width > (best?.width || 0)) best = { width, point: [(crosses[i] + crosses[i - 1]) / 2, y] };
            }
        }
    }
    return best?.point;
}

function representative(element) {
    const geometry = element.geometry;
    switch (geometry?.type) {
        case 'Point': return geometry.coordinates;
        case 'LineString': return geometry.coordinates[Math.floor(geometry.coordinates.length / 2)];
        case 'MultiLineString': {
            const line = geometry.coordinates.reduce((best, item) => item.length > best.length ? item : best, []);
            return line[Math.floor(line.length / 2)];
        }
        case 'Polygon': return polygonPoint([geometry.coordinates]);
        case 'MultiPolygon': return polygonPoint(geometry.coordinates);
        default: {
            const point = element.center || element;
            return [point.lon, point.lat];
        }
    }
}

export function normalizeOsmPlace(input) {
    const properties = input.properties || {};
    const identity = osmIdentity(input.type, input.id) || osmIdentity(properties['@type'], properties['@id'])
        || osmIdentity(...String(input.id || '').split('/'));
    if (!identity) return null;
    const type = identity.osm_type;
    const categoryTags = input.tags || properties;
    const name = clean(categoryTags['name:vi'] || categoryTags.name || categoryTags['name:en']);
    const version = Number(input.version || properties['@version']);
    const metadata = { ...identity, osm_version: Number.isSafeInteger(version) && version > 0 && version <= 4294967295 ? version : null };
    if (input.visible === false) return { ...metadata, retired: true };
    const category = Object.entries(categories).map(([key, values]) =>
        Object.hasOwn(values, categoryTags[key]) ? values[categoryTags[key]] : null
    ).find(Boolean) || (categoryTags.historic ? 'heritage.historic' : null);
    if (!name || !category) return { ...metadata, skipped: true };
    const [lng, lat] = representative(input) || [];
    const scope = vietnamScope(lat, lng);
    const city = clean(categoryTags['addr:city'] || categoryTags['addr:town'], 100);
    const district = clean(categoryTags['addr:district'] || categoryTags['addr:suburb'], 100);
    const province = clean(categoryTags['addr:province'] || categoryTags['addr:state'], 100);
    const address = clean(categoryTags['addr:full'] || [
        [categoryTags['addr:housenumber'], categoryTags['addr:street']].filter(Boolean).join(' '), district, city, province
    ].filter(Boolean).join(', '), 1000);
    return {
        ...metadata, scope, name, category, address, city, province, district, region: city || province,
        geometryType: input.geometry?.type || (type === 'node' ? 'Point' : 'Center'),
        latitude: scope === 'unknown' ? null : Number(lat), longitude: scope === 'unknown' ? null : Number(lng),
        description: clean(categoryTags['description:vi'] || categoryTags.description, 2000),
        tags: [...new Set([category.split('.').at(-1), categoryTags.brand, categoryTags.operator,
            categoryTags.cuisine, categoryTags.wheelchair === 'yes' ? 'wheelchair' : null].filter(value => typeof value === 'string' && value))],
        osm_tags: Object.fromEntries(Object.entries(categoryTags).filter(([key, value]) => !key.startsWith('@') && typeof value === 'string')),
        external_id: `osm_${type}_${identity.osm_id}`
    };
}

export async function loadHistoricalOsmIdentities(db) {
    const keys = new Map();
    let cursor = 0n;
    for (;;) {
        const rows = await db.$queryRaw`
            SELECT id, catalog_scope, JSON_UNQUOTE(JSON_EXTRACT(raw_json, '$.properties.datasource.raw.osm_type')) AS osm_type,
                JSON_UNQUOTE(JSON_EXTRACT(raw_json, '$.properties.datasource.raw.osm_id')) AS osm_id
            FROM locations WHERE id > ${cursor} AND source = 'geoapify'
                AND JSON_UNQUOTE(JSON_EXTRACT(raw_json, '$.properties.datasource.sourcename')) = 'openstreetmap'
            ORDER BY id LIMIT 1000`;
        if (!rows.length) return keys;
        for (const row of rows) {
            const identity = osmIdentity(row.osm_type, row.osm_id);
            if (!identity) continue;
            const key = `${identity.osm_type}/${identity.osm_id}`;
            keys.set(key, [...(keys.get(key) || []), row]);
        }
        cursor = rows.at(-1).id;
    }
}

export async function syncOsmPlace(db, place, { historical = [], dryRun = false } = {}) {
    if (!place || place.skipped) return 'skipped';
    const { osm_type, osm_id } = place;
    const unique = { osm_type_osm_id: { osm_type, osm_id } };
    const review = async (reason, candidates = []) => {
        if (!dryRun) {
            const payload = { name: place.name || null, latitude: place.latitude ?? null, longitude: place.longitude ?? null,
                category: place.category || null, address: place.address || null, tags: place.osm_tags || {}, candidates: candidates.map(row => String(row.id)) };
            await db.osm_place_reviews.upsert({ where: unique, create: { osm_type, osm_id, reason, payload }, update: { reason, payload } });
        }
        return reason === 'outside' ? 'outside' : 'review';
    };

    const current = await db.locations.findUnique({ where: unique, include: { business_profile: { select: { id: true } } } });
    if (current?.osm_version && place.osm_version && current.osm_version > place.osm_version) return 'unchanged';
    if (place.retired || (current && place.scope === 'outside')) {
        if (!current) return 'skipped';
        if (current.osm_status === 'retired') return 'unchanged';
        if (!dryRun) {
            const result = await db.locations.updateMany({ where: { id: current.id, osm_version: current.osm_version }, data: {
                osm_status: 'retired', osm_version: place.osm_version ?? current.osm_version, osm_synced_at: new Date()
            } });
            if (!result.count) return 'unchanged';
        }
        return 'retired';
    }
    if (place.scope !== 'verified') return review(place.scope);

    const { name, address, district, city, province, region, category, description, latitude, longitude, tags, osm_tags, external_id } = place;
    const normalizedRow = { name, address, district, city, province, region: region || current?.region || null, category, description, latitude, longitude, tags };
    const geometryRank = value => value?.includes('Polygon') ? 2 : value?.includes('LineString') ? 1 : 0;
    if (current?.source === 'osm' && current.osm_status === 'active'
        && current.osm_version === place.osm_version && geometryRank(current.raw_json?.osmGeometry) > geometryRank(place.geometryType)) return 'unchanged';
    const rawJson = { osmGeometry: place.geometryType };
    const geoData = { osm_type, osm_id, osm_tags, osm_version: place.osm_version ?? current?.osm_version ?? null, osm_synced_at: new Date(), osm_status: 'active' };
    const identical = current?.osm_status === 'active' && current.osm_version === geoData.osm_version
        && JSON.stringify(Object.entries(current.osm_tags || {}).sort()) === JSON.stringify(Object.entries(osm_tags).sort())
        && (current.source !== 'osm' || current.business_profile
            || (Math.abs(Number(current.latitude) - latitude) < 1e-7 && Math.abs(Number(current.longitude) - longitude) < 1e-7));

    if (identical) return 'unchanged';
    if (current) {
        if (!dryRun) return db.$transaction(async tx => {
            const where = { id: current.id, osm_version: current.osm_version, osm_status: current.osm_status };
            const managed = current.source === 'osm' && !current.business_profile;
            const changed = managed && buildLocationEmbeddingText(current) !== buildLocationEmbeddingText(normalizedRow);
            const result = await tx.locations.updateMany({
                where: managed ? { ...where, source: 'osm', business_profile: { is: null } } : where,
                data: managed ? { ...geoData, ...normalizedRow, raw_json: rawJson, ...(changed ? { embedding: Prisma.DbNull } : {}) } : geoData
            });
            if (!result.count) return 'unchanged';
            if (managed) {
                await tx.$executeRaw`UPDATE locations SET geo_point = ST_SRID(POINT(${longitude}, ${latitude}), 4326) WHERE id = ${current.id}`;
            }
            await tx.osm_place_reviews.deleteMany({ where: { osm_type, osm_id } });
            return 'updated';
        });
        return 'updated';
    }

    if (historical.length) {
        if (historical.length !== 1 || historical[0].catalog_scope !== 'verified') return review('multiple_or_unverified_identity', historical);
        if (!dryRun) {
            const linked = await db.locations.updateMany({ where: { id: historical[0].id, osm_id: null }, data: geoData });
            if (!linked.count) return review('identity_conflict', historical);
            await db.osm_place_reviews.deleteMany({ where: { osm_type, osm_id } });
        }
        return 'linked';
    }

    const nearby = await db.locations.findMany({
        where: { catalog_scope: 'verified', latitude: { gte: latitude - 0.001, lte: latitude + 0.001 },
            longitude: { gte: longitude - 0.001, lte: longitude + 0.001 } },
        select: { id: true, name: true, address: true, category: true, city: true, province: true, district: true }, take: 500
    });
    const candidates = nearby.filter(row => normalized(row.name) === normalized(name)
        || (address && normalized(row.address) === normalized(address) && row.category === category));
    if (candidates.length) return review('possible_duplicate', candidates);

    if (!dryRun) await db.$transaction(async tx => {
        await tx.$executeRaw`
            INSERT INTO locations (external_id, source, name, address, district, city, province, region, country, country_code, category,
                description, latitude, longitude, geo_point, tags, raw_json, osm_type, osm_id, osm_tags, osm_version, osm_status, osm_synced_at)
            VALUES (${external_id}, 'osm', ${name}, ${address}, ${district}, ${city}, ${province}, ${region}, 'Vietnam', 'vn',
                ${category}, ${description}, ${latitude}, ${longitude}, ST_SRID(POINT(${longitude}, ${latitude}), 4326),
                CAST(${JSON.stringify(tags)} AS JSON), CAST(${JSON.stringify(rawJson)} AS JSON), ${osm_type}, ${osm_id}, CAST(${JSON.stringify(osm_tags)} AS JSON),
                ${place.osm_version}, 'active', CURRENT_TIMESTAMP)
            ON DUPLICATE KEY UPDATE id = id`;
        await tx.osm_place_reviews.deleteMany({ where: { osm_type, osm_id } });
    });
    return 'inserted';
}
