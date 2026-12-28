import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import prisma from '../../../src/config/db.js';

const output = path.join(path.dirname(fileURLToPath(import.meta.url)), 'locations_db.json');
try {
  const rows = await prisma.locations.findMany({ where: { OR: [{ country: 'Vietnam' }, { country: null }] },
    select: { id: true, external_id: true, name: true, region: true, city: true, province: true, district: true,
      category: true, subcategory: true, description: true, tags: true, estimated_cost: true, latitude: true,
      longitude: true, suggested_duration: true, image_url: true, raw_json: true, rating: true },
    orderBy: [{ external_id: 'asc' }, { id: 'asc' }], take: 5000 });
  const locations = rows.map(row => ({ id: String(row.external_id || `db_${row.id}`), stableId: String(row.external_id || `db_${row.id}`),
    databaseId: String(row.id), name: row.name, region: row.region, city: row.city, province: row.province, district: row.district,
    category: row.category, subcategory: row.subcategory, description: row.description, tags: Array.isArray(row.tags) ? row.tags : [],
    estimatedCost: Number(row.estimated_cost) > 0 ? Number(row.estimated_cost) : null,
    latitude: row.latitude == null ? null : Number(row.latitude), longitude: row.longitude == null ? null : Number(row.longitude),
    suggestedDuration: row.suggested_duration, imageUrl: row.image_url, rating: row.rating == null ? null : Number(row.rating),
    raw: row.raw_json, origin: 'database' }));
  fs.writeFileSync(output, JSON.stringify(locations, null, 2) + '\n', 'utf8');
  console.log(JSON.stringify({ output, locations: locations.length, stableIdCount: new Set(locations.map(row => row.id)).size }));
} finally { await prisma.$disconnect(); }
