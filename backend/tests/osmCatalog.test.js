import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { spawnSync } from 'node:child_process';
import axios from 'axios';
import express from 'express';
import db from '../src/config/db.js';
import locationRoutes from '../src/routes/locations.js';
import suggestionRoutes from '../src/routes/suggestions.js';
import itineraryRoutes from '../src/routes/itineraries.js';
import businessRoutes from '../src/routes/business.js';
import { createAuthResponse } from '../src/services/authService.js';
import { errorHandler } from '../src/middleware/errorMiddleware.js';
import { findPublicLocations, vietnamScope } from '../src/services/placeCatalog.js';
import { loadHistoricalOsmIdentities, normalizeOsmPlace, syncOsmPlace } from '../src/services/osmCatalogImport.js';

test('Vietnam scope uses polygon, including islands, rather than a rectangular country label', () => {
    assert.equal(vietnamScope(21.028, 105.852), 'verified');
    assert.equal(vietnamScope(10.22, 103.96), 'verified');
    assert.equal(vietnamScope(11.56, 104.92), 'outside');
    assert.equal(vietnamScope(48.85, 2.35), 'outside');
    assert.equal(vietnamScope(null, null), 'unknown');
    assert.equal(vietnamScope(0, 0), 'unknown');
});

test('OSM node, way and relation keep distinct identities and accept interior geometry', () => {
    const tags = { name: 'Sample Park', leisure: 'park' };
    const coordinates = [[108.20, 16.06], [108.24, 16.06], [108.24, 16.08], [108.20, 16.08], [108.20,16.06]];
    const way = normalizeOsmPlace({ type: 'Feature', properties: { '@type': 'way', '@id': 9, ...tags }, geometry: { type: 'Polygon', coordinates: [coordinates] } });
    const relation = normalizeOsmPlace({ type: 'Feature', properties: { '@type': 'relation', '@id': 9, ...tags }, geometry: { type: 'MultiPolygon', coordinates: [[coordinates]] } });
    const node = normalizeOsmPlace({ type: 'node', id: 9, lat: 16.07, lon: 108.22, tags });
    assert.deepEqual([way.osm_type, relation.osm_type, node.osm_type], ['way', 'relation', 'node']);
    assert.ok([way, relation, node].every(place => place.osm_id === 9n && place.scope === 'verified' && place.category === 'leisure.park'));
    assert.equal(normalizeOsmPlace({ type: 'node', id: 9, tags }).scope, 'unknown');
});

const isolated = new URL(process.env.DATABASE_URL).pathname.startsWith('/plantravel_mobile_test_')
    && process.env.MOBILE_TEST_DATABASE_URL === process.env.DATABASE_URL;
test('catalog migration and authenticated searches, revision and itinerary saves use one verified catalog', { skip: !isolated }, async t => {
    t.after(() => db.$disconnect());
    const systemPlace = async (external, name, lat, lon, raw = {}) => {
        await db.$executeRaw`INSERT INTO locations (external_id, source, name, region, country, category, latitude, longitude, geo_point, raw_json)
        VALUES (${external}, ${raw.properties ? 'geoapify' : 'manual'}, ${name}, 'Đà Nẵng', 'Vietnam', 'catering.cafe',
          ${lat}, ${lon}, ST_SRID(POINT(${lon}, ${lat}), 4326), CAST(${JSON.stringify(raw)} AS JSON))`;
        return db.locations.findUnique({ where: { external_id: external } });
    };
    const node = (id, name, lat = 16.065, lon = 108.225, version = 1) =>
        normalizeOsmPlace({ type: 'node', id, lat, lon, version, tags: { name, amenity: 'cafe', 'addr:city': 'Đà Nẵng' } });

    const system = await systemPlace('catalog_system', 'Cafe hệ thống', 16.063, 108.224);
    const outside = await systemPlace('catalog_outside', 'Cafe ngoài địa giới', 16.063, 106);
    const unknown = await systemPlace('catalog_unknown', 'Cafe thiếu tọa độ', 0, 0);
    const shared = await systemPlace('catalog_shared', 'Cafe đã xác minh', 16.067, 108.225, { properties: {
        datasource: { sourcename: 'openstreetmap', raw: { osm_type: 'n', osm_id: 103 } }
    } });
    await db.locations.update({ where: { id: shared.id }, data: { estimated_cost: 40000, rating: 4.5, image_url: 'https://example.test/verified.png' } });
    assert.deepEqual([system, outside, unknown].map(row => row.catalog_scope), ['verified', 'outside', 'unknown']);
    const map = await loadHistoricalOsmIdentities(db);
    assert.equal(await syncOsmPlace(db, node(103, 'Tên OSM khác'), { historical: map.get('node/103') }), 'linked');
    const linked = await db.locations.findUnique({ where: { osm_type_osm_id: { osm_type: 'node', osm_id: 103n } } });
    assert.equal(linked.id, shared.id);
    assert.equal(linked.name, shared.name);
    assert.equal(linked.estimated_cost, 40000);
    assert.equal(linked.image_url, 'https://example.test/verified.png');
    const category = await db.categories.create({ data: { name: 'OSM catalog fixture' } });
    await db.$executeRaw`INSERT INTO businesses (category_id, location_id, name, latitude, longitude, geo_point, price_min, price_max, price_unit, opening_hours)
        VALUES (${category.id}, ${linked.id}, 'Cafe Business', 16.067, 108.225, ST_SRID(POINT(108.225, 16.067), 4326), 25000, 50000, 'VND/person', '08:00-18:00')`;
    assert.equal(await syncOsmPlace(db, node(103, 'Tên OSM mới hơn', 16.060, 108.222, 2)), 'updated');
    const borderIn = await systemPlace('catalog_border_in', 'Cafe trong biên giới', 16.6, 106.610);
    const borderOut = await systemPlace('catalog_border_out', 'Cafe bên kia biên giới', 16.6, 106.604);
    assert.deepEqual([borderIn.catalog_scope, borderOut.catalog_scope], ['verified', 'outside']);
    assert.equal(await syncOsmPlace(db, node(104, system.name, 16.063, 108.224)), 'review');
    assert.equal(await db.osm_place_reviews.count({ where: { osm_id: 104n } }), 1);
    assert.equal(await syncOsmPlace(db, node(105, system.name, 16.09, 108.24)), 'inserted');
    const osm = node(106, 'Cafe OSM');
    assert.equal(await syncOsmPlace(db, osm, { dryRun: true }), 'inserted');
    assert.equal(await db.locations.count({ where: { osm_id: 106n } }), 0);
    assert.equal(await syncOsmPlace(db, osm), 'inserted');
    assert.equal(await syncOsmPlace(db, osm), 'unchanged');
    const imported = await db.locations.findUnique({ where: { osm_type_osm_id: { osm_type: 'node', osm_id: 106n } } });
    const version2 = node(106, 'Cafe OSM mới', 16.0651, 108.225, 2);
    assert.equal(await syncOsmPlace(db, version2), 'updated');
    assert.equal(await syncOsmPlace(db, osm), 'unchanged');
    const polygon = [[108.22,16.06],[108.23,16.06],[108.23,16.07],[108.22,16.07],[108.22,16.06]];
    for (const [type, geometry] of [['way', { type: 'Polygon', coordinates: [polygon] }], ['relation', { type: 'MultiPolygon', coordinates: [[polygon]] }]]) {
        const place = normalizeOsmPlace({ type: 'Feature', properties: { '@type': type, '@id': 106, name: `Cafe ${type}`, amenity: 'cafe' }, geometry });
        assert.equal(await syncOsmPlace(db, place), 'inserted');
        assert.equal(await syncOsmPlace(db, place), 'unchanged');
    }

    const user = await db.users.create({ data: { full_name: 'OSM tester', email: 'osm-catalog@example.test', role: 'user', is_active: true } });
    const { token } = await createAuthResponse(user);
    process.env.GEMINI_API_KEY = 'osm-test-mock';
    t.mock.method(axios, 'post', async (url, body) => {
        if (url.endsWith('/ai/rank-locations')) return { data: { rankings: [] } };
        if (url.endsWith('/ai/hybrid-search')) return { data: { results: [{ id: String(outside.id) }, { id: String(imported.id) }] } };
        if (url.endsWith('/ai/organize-plan')) return { data: { days: [{ dayNumber: 1, items: [
            { locationId: String(imported.id), locationName: version2.name },
            { locationId: String(outside.id), locationName: outside.name }
        ] }] } };
        return { data: { candidates: [{ content: { parts: [{ text: JSON.stringify({
            topic: 'place', fields: { category: 'cafe', area: body.contents[0].parts[0].text.includes('biên giới') ? null : 'Đà Nẵng' }
        }) }] } }] } };
    });
    const app = express();
    app.use(express.json());
    app.use('/locations', locationRoutes);
    app.use('/suggestions', suggestionRoutes);
    app.use('/itineraries', itineraryRoutes);
    app.use('/business', businessRoutes);
    app.use(errorHandler);
    const server = app.listen(0, '127.0.0.1');
    await new Promise(resolve => server.once('listening', resolve));
    t.after(() => new Promise(resolve => server.close(resolve)));
    async function request(path, body, method = 'POST') {
        const response = await fetch(`http://127.0.0.1:${server.address().port}${path}`, {
            headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
            ...(body === undefined ? {} : { method, body: JSON.stringify(body) })
        });
        return { status: response.status, result: await response.json() };
    }

    const bounds = new URLSearchParams({ bounds: '105,15,109,17', type: 'cafes' });
    const mapRows = await request(`/locations/map?${bounds}`);
    assert.equal(mapRows.status, 200);
    assert.ok(mapRows.result.some(row => row.id === String(imported.id) && row.source === 'osm'));
    assert.ok(mapRows.result.some(row => row.id === String(system.id) && row.source === 'plantravel'));
    assert.ok(!mapRows.result.some(row => row.id === String(outside.id)));
    const borderMap = await request('/locations/map?bounds=106.60,16.59,106.63,16.61&type=cafes');
    assert.deepEqual(borderMap.result.map(row => row.id), [String(borderIn.id)]);
    const nearby = await request('/suggestions/places', { query: 'Tìm cafe quanh điểm trước sát biên giới', dayItems: [{ latitude: 16.6, longitude: 106.609 }] });
    assert.deepEqual(nearby.result.suggestions.map(row => row.id), [String(borderIn.id)]);
    const list = await request('/locations?region=Cafe');
    assert.ok(list.result.some(row => row.id === String(shared.id) && row.source === 'linked'));
    assert.ok(!list.result.some(row => [String(outside.id), String(unknown.id)].includes(row.id)));
    const semantic = await request('/locations/semantic?query=Cafe');
    assert.deepEqual(semantic.result.map(row => [row.id, row.source]), [[String(imported.id), 'osm']]);
    const suggestions = await request('/suggestions/places', { query: 'Tìm quán cà phê tại Đà Nẵng' });
    const choice = suggestions.result.suggestions.find(row => row.id === String(imported.id));
    assert.equal(choice.name, version2.name);
    assert.equal(choice.price, null);
    assert.equal(choice.openingHours, null);
    assert.equal(choice.attribution, '© OpenStreetMap contributors');
    const businessResult = (await request('/business')).result.find(row => row.locationId === String(linked.id));
    assert.equal(businessResult.priceMax, 50000);
    assert.equal(businessResult.openingHours, '08:00-18:00');
    assert.equal(businessResult.source, 'linked');
    assert.equal(suggestions.result.suggestions.find(row => row.id === String(linked.id)).openingHours, '08:00-18:00');
    const planned = await request('/suggestions/auto-plan', { region: 'Đà Nẵng', days: 1, selectedLocationIds: [choice.id] });
    assert.equal(planned.status, 200);
    assert.deepEqual(planned.result.days.flatMap(day => day.items.map(item => item.locationId)), [choice.id]);
    assert.equal((await request('/suggestions/auto-plan', { region: 'Đà Nẵng', days: 1, selectedLocationIds: [String(outside.id)] })).status, 400);
    const revision = await request('/suggestions/revise-trip', { region: 'Đà Nẵng', addedLocationIds: [choice.id], plan: {
        days: [{ dayNumber: 1, items: [] }]
    } });
    assert.equal(revision.status, 200);
    assert.ok(revision.result.newPlan.days[0].items.some(item => item.locationId === choice.id));

    const newPlan = { name: 'OSM trip', destination: 'Đà Nẵng', totalDays: 1, items: [{ locationId: choice.id, day: 1 }, { locationId: String(system.id), day: 1 }] };
    const { status, result: saved } = await request('/itineraries/manual', newPlan);
    assert.equal(status, 201, JSON.stringify(saved));
    assert.equal((await request('/itineraries/manual', { ...newPlan, items: [{ locationId: String(outside.id), day: 1 }] })).status, 400);
    assert.equal(await syncOsmPlace(db, { osm_type: 'node', osm_id: 106n, osm_version: 3, retired: true }), 'retired');
    const reopened = await request(`/itineraries/${saved.id}`);
    assert.equal(reopened.result.items.find(item => item.locationId === choice.id).location.id, choice.id);
    assert.ok(!(await findPublicLocations()).some(row => row.id === imported.id));
    assert.equal((await request(`/locations/${choice.id}`)).result.osmStatus, 'retired');
    const count = await db.locations.count();
    const failedImport = spawnSync(process.execPath, [
        'src/scripts/importOsmPlaces.js', '--overpass', 'https://127.0.0.1:9/', '--bbox', '16.06,108.22,16.07,108.23', '--apply'
    ], { env: { ...process.env, OSM_IMPORT_USER_AGENT: 'PlanTravel isolated catalog test' }, timeout: 8000 });
    assert.equal(failedImport.status, 1);
    assert.equal(await db.locations.count(), count);
    assert.equal((await request('/locations?region=Cafe')).status, 200);
});

test('small real OSM sample imports on a disposable database', { skip: !isolated || !process.env.OSM_TEST_SAMPLE }, async t => {
    t.after(() => db.$disconnect());
    const payload = JSON.parse(await readFile(process.env.OSM_TEST_SAMPLE, 'utf8'));
    const summary = {};
    for (const object of payload.elements) {
        const place = normalizeOsmPlace(object);
        const result = await syncOsmPlace(db, place);
        summary[result] = (summary[result] || 0) + 1;
        if (result === 'inserted') assert.equal(await syncOsmPlace(db, place), 'unchanged');
    }
    assert.ok(summary.inserted > 0);
    console.log('OSM live sample:', JSON.stringify(summary));
});
