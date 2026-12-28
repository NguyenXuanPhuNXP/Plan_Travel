import { readFileSync } from 'node:fs';
import prisma from '../config/db.js';

export const VIETNAM_ONLY = 'PlanTravel hiện chỉ hỗ trợ tìm địa điểm trong Việt Nam.';
export const OSM_ATTRIBUTION = '© OpenStreetMap contributors';
export const OSM_COPYRIGHT = 'https://www.openstreetmap.org/copyright';

const boundary = JSON.parse(readFileSync(new URL('../data/vietnam-adm0.geojson', import.meta.url)));
const polygons = boundary.features.flatMap(({ geometry }) => geometry.coordinates).map(rings => {
    const longitude = rings[0].map(point => point[0]);
    const latitude = rings[0].map(point => point[1]);
    return { rings, west: Math.min(...longitude), east: Math.max(...longitude), south: Math.min(...latitude), north: Math.max(...latitude) };
});

function ringContains(ring, x, y) {
    let inside = false;
    for (let i = 0, j = ring.length - 2; i < ring.length - 1; j = i++) {
        const [ax, ay] = ring[j];
        const [bx, by] = ring[i];
        const cross = (bx - ax) * (y - ay) - (by - ay) * (x - ax);
        if (Math.abs(cross) < 1e-12 && x >= Math.min(ax, bx) && x <= Math.max(ax, bx)
            && y >= Math.min(ay, by) && y <= Math.max(ay, by)) return 2;
        if ((ay > y) !== (by > y) && x < ax + (y - ay) * (bx - ax) / (by - ay)) inside = !inside;
    }
    return inside ? 1 : 0;
}

export function vietnamScope(latitude, longitude) {
    if ([latitude, longitude].some(value => value == null || !String(value).trim())) return 'unknown';
    const y = Number(latitude);
    const x = Number(longitude);
    if (!Number.isFinite(x) || !Number.isFinite(y) || (x === 0 && y === 0)) return 'unknown';
    return polygons.some(({ rings, west, east, south, north }) =>
        x >= west && x <= east && y >= south && y <= north && ringContains(rings[0], x, y)
        && !rings.slice(1).some(ring => ringContains(ring, x, y) === 1)
    ) ? 'verified' : 'outside';
}

export function assertVietnamPoint(latitude, longitude) {
    if (vietnamScope(latitude, longitude) !== 'verified') throw { status: 400, code: 'PLACE_OUTSIDE_VIETNAM', message: VIETNAM_ONLY };
}

export const publicLocationWhere = {
    catalog_scope: 'verified',
    AND: [
        { OR: [{ NOT: { source: 'osm', osm_status: 'retired' } }, { business_profile: { is: { is_active: true } } }] },
        { OR: [{ business_profile: { is: null } }, { business_profile: { is: { is_active: true } } }] }
    ]
};

export function findPublicLocations(query = {}, db = prisma) {
    const { AND: filters = [], ...where } = query.where || {};
    return db.locations.findMany({ ...query, where: { ...where, AND: [publicLocationWhere, ...filters] } });
}

export async function findPublicLocationsInBatches(query, batchSize = 500) {
    const rows = [];
    let after = 0n;
    for (;;) {
        const batch = await findPublicLocations({
            ...query, where: { AND: [query.where, { id: { gt: after } }] }, orderBy: { id: 'asc' }, take: batchSize
        });
        rows.push(...batch);
        if (batch.length < batchSize) return rows;
        after = batch.at(-1).id;
    }
}

export async function assertCatalogIds(db, ids) {
    const unique = [...new Set(ids.filter(Boolean).map(String))].map(BigInt);
    if (!unique.length) return;
    const rows = await findPublicLocations({ where: { id: { in: unique } }, select: { id: true } }, db);
    if (rows.length !== unique.length) throw { status: 400, code: 'PLACE_NOT_AVAILABLE',
        message: `Có điểm ghé chưa được xác minh hoặc không còn khả dụng. ${VIETNAM_ONLY}` };
}

export function nearbyBounds({ latitude, longitude }, radiusKm) {
    const latDelta = radiusKm / 110;
    const cos = Math.cos((Math.abs(latitude) + latDelta) * Math.PI / 180);
    const lngDelta = cos > 0 ? radiusKm / (110 * cos) : 180;
    return {
        latitude: { gte: latitude - latDelta, lte: latitude + latDelta },
        longitude: { gte: longitude - lngDelta, lte: longitude + lngDelta }
    };
}

export const regionalWhere = region => ({
    OR: ['city', 'province', 'region', 'district'].map(field => ({ [field]: { contains: region } }))
});

export function locationProvenance(row) {
    const raw = row.raw_json?.properties?.datasource;
    const hasOsm = row.osm_id != null || raw?.sourcename === 'openstreetmap';
    return {
        source: row.source === 'osm' ? 'osm' : hasOsm ? 'linked' : 'plantravel',
        osmType: row.osm_type || null,
        osmId: row.osm_id?.toString() || null,
        osmStatus: row.osm_status || null,
        ...(hasOsm ? { attribution: OSM_ATTRIBUTION, attributionUrl: OSM_COPYRIGHT } : {})
    };
}

export function locationOpeningHours(row) {
    return row.business_profile?.opening_hours || row.verified_business_opening_hours
        || row.raw_json?.adminDisplay?.openingHours || row.raw_json?.properties?.opening_hours
        || row.raw_json?.properties?.datasource?.raw?.opening_hours || row.osm_tags?.opening_hours || null;
}
