import { createReadStream } from 'node:fs';
import { readFile } from 'node:fs/promises';
import { createInterface } from 'node:readline';
import { parseArgs } from 'node:util';
import prisma from '../config/db.js';
import { assertVietnamPoint, findPublicLocations } from '../services/placeCatalog.js';
import { loadHistoricalOsmIdentities, normalizeOsmPlace, syncOsmPlace } from '../services/osmCatalogImport.js';
import { generateLocationEmbedding, refreshSearchCache } from '../services/embeddingService.js';

const { values } = parseArgs({ options: {
    file: { type: 'string' }, format: { type: 'string', default: 'geojsonseq' }, bbox: { type: 'string' },
    region: { type: 'string' }, overpass: { type: 'string' }, 'dry-run': { type: 'boolean' },
    apply: { type: 'boolean' }, embed: { type: 'boolean' }
} });

async function* objects() {
    if (values.file) {
        if (values.format === 'overpass') {
            const payload = JSON.parse(await readFile(values.file, 'utf8'));
            if (payload.remark || !Array.isArray(payload.elements)) throw new Error('Incomplete Overpass export.');
            yield* payload.elements;
        } else if (values.format === 'geojsonseq') {
            const lines = createInterface({ input: createReadStream(values.file), crlfDelay: Infinity });
            for await (const line of lines) {
                const text = line.replace(/^\x1e/, '').trim();
                if (text) yield JSON.parse(text);
            }
        } else throw new Error('Use geojsonseq or overpass.');
        return;
    }
    const endpoint = new URL(values.overpass);
    if (endpoint.protocol !== 'https:' || endpoint.username || endpoint.password) throw new Error('Use an HTTPS Overpass endpoint.');
    if (!process.env.OSM_IMPORT_USER_AGENT) throw new Error('Set OSM_IMPORT_USER_AGENT with a contact address.');
    const query = `[out:json][timeout:12][maxsize:16777216];(nwr["name"]["amenity"](${bounds.join(',')});nwr["name"]["tourism"](${bounds.join(',')});nwr["name"]["historic"](${bounds.join(',')});nwr["name"]["leisure"](${bounds.join(',')});nwr["name"]["natural"](${bounds.join(',')});nwr["name"]["shop"="mall"](${bounds.join(',')}););out meta center 500;`;
    const response = await fetch(endpoint, {
        method: 'POST', body: new URLSearchParams({ data: query }),
        headers: { 'User-Agent': process.env.OSM_IMPORT_USER_AGENT }, signal: AbortSignal.timeout(20000)
    });
    if (!response.ok) throw new Error(`Overpass HTTP ${response.status}; catalog unchanged.`);
    const payload = await response.json();
    if (payload.remark || !Array.isArray(payload.elements)) throw new Error('Incomplete Overpass response; catalog unchanged.');
    yield* payload.elements;
}

const bounds = values.bbox?.split(',').map(Number);
async function run() {
    if (Boolean(values.file) === Boolean(values.overpass) || (values.apply && values['dry-run'])) {
        throw new Error('Choose one of --file or --overpass, and either --dry-run (default) or --apply.');
    }
    if (values.overpass || values.region || bounds) {
        const [south, west, north, east] = bounds || [];
        if (bounds?.length !== 4 || !bounds.every(Number.isFinite) || !(north > south && east > west)
            || north - south > 0.075 || east - west > 0.075) throw new Error('Supply a small --bbox south,west,north,east (max 0.075 degrees per side).');
        assertVietnamPoint((north + south) / 2, (east + west) / 2);
        if (values.region) {
            const matches = await findPublicLocations({ where: {
                region: values.region, latitude: { gte: south, lte: north }, longitude: { gte: west, lte: east }
            }, select: { id: true }, take: 1 });
            if (!matches.length) throw new Error('The supplied region is not recorded inside this box in the verified catalog.');
        }
    }
    const historical = await loadHistoricalOsmIdentities(prisma);
    const summary = { read: 0, inserted: 0, linked: 0, updated: 0, unchanged: 0, retired: 0, outside: 0, review: 0, skipped: 0 };
    for await (const object of objects()) {
        summary.read += 1;
        const place = normalizeOsmPlace(object);
        if (values.region && place?.scope === 'verified' && !place.region) {
            const [south, west, north, east] = bounds;
            if (place.latitude >= south && place.latitude <= north && place.longitude >= west && place.longitude <= east) {
                place.region = values.region;
            }
        }
        const matches = historical.get(`${place?.osm_type}/${place?.osm_id}`) || [];
        const result = await syncOsmPlace(prisma, place, { historical: matches, dryRun: !values.apply });
        summary[result] += 1;
        if (values.apply && values.embed && ['inserted', 'updated'].includes(result)) {
            const row = await prisma.locations.findUnique({ where: { osm_type_osm_id: { osm_type: place.osm_type, osm_id: place.osm_id } } });
            if (row?.catalog_scope === 'verified' && row.embedding == null) {
                const embedding = await generateLocationEmbedding(row);
                if (embedding) await prisma.locations.update({ where: { id: row.id }, data: { embedding } });
            }
        }
        if (summary.read % 1000 === 0) console.log(JSON.stringify({ mode: values.apply ? 'apply' : 'dry-run', ...summary }));
    }
    if (values.apply && (summary.inserted || summary.updated || summary.retired || summary.linked)) await refreshSearchCache();
    console.log(JSON.stringify({ mode: values.apply ? 'apply' : 'dry-run', ...summary }));
}

try { await run(); }
catch (error) { console.error(error.code || error.message); process.exitCode = 1; }
finally { await prisma.$disconnect(); }
