import prisma from '../config/db.js';
import { Prisma } from '@prisma/client';

const DEFAULT_WEIGHTS = { views: 0.2, saves: 0.25, adds: 0.3, rating: 0.25 };
const signalNames = ['views', 'saves', 'adds'];
export const EXPLORE_PUBLIC_SOURCES = ['explore_sample', 'geoapify', 'admin_manual', 'osm'];

export async function recordSignal({ locationId, signal, subjectKey, tripKey = null }) {
    if (!(signalNames.includes(signal) || signal === 'searches') || !/^\d+$/.test(String(locationId)) || !subjectKey) return;
    await prisma.$executeRaw`
        INSERT IGNORE INTO location_rank_signals (location_id, signal_type, subject_key, trip_key, observed_at)
        VALUES (${BigInt(locationId)}, ${signal}, ${String(subjectKey).slice(0, 190)}, ${tripKey ? String(tripKey).slice(0, 190) : null}, NOW())
    `;
}

export function getTrendingLocations(db = prisma) {
    // Old signals can have a NULL trip key, which MySQL does not deduplicate in a unique index.
    return db.$queryRaw`
        WITH signals AS (
            SELECT DISTINCT location_id, signal_type, subject_key, COALESCE(trip_key, '') AS trip_key,
                observed_at >= DATE_SUB(NOW(), INTERVAL 7 DAY) AS recent
            FROM location_rank_signals
            WHERE observed_at BETWEEN DATE_SUB(NOW(), INTERVAL 14 DAY) AND NOW()
                AND signal_type IN ('views', 'searches', 'saves', 'adds')
        ),
        activity AS (
            SELECT s.location_id,
                COALESCE(NULLIF(TRIM(l.region), ''), NULLIF(TRIM(l.city), ''), NULLIF(TRIM(l.province), ''), l.name) AS destination,
                SUM(s.recent) AS recent_count,
                SUM(1 - s.recent) AS prior_count
            FROM signals s
            JOIN public_vietnam_locations l ON s.location_id = l.id
            WHERE l.source IN (${Prisma.join(EXPLORE_PUBLIC_SOURCES)})
            GROUP BY s.location_id, destination
        ),
        total AS (
            SELECT destination, SUM(recent_count) AS recent_count, SUM(prior_count) AS prior_count
            FROM activity
            GROUP BY destination
            HAVING SUM(recent_count) >= 3
                AND SUM(recent_count) - SUM(prior_count) >= 2
                AND SUM(recent_count) >= SUM(prior_count) * 1.25
            ORDER BY SUM(recent_count) - SUM(prior_count) DESC, SUM(recent_count) DESC, destination
            LIMIT 12
        ),
        representatives AS (
            SELECT a.location_id, a.destination, t.recent_count, t.prior_count,
                ROW_NUMBER() OVER (
                    PARTITION BY a.destination ORDER BY a.recent_count DESC, a.location_id ASC
                ) AS position_in_destination
            FROM activity a
            JOIN total t ON a.destination = t.destination
        )
        SELECT l.*, r.destination, r.recent_count, r.prior_count
        FROM representatives r
        JOIN public_vietnam_locations l ON r.location_id = l.id
        WHERE r.position_in_destination = 1
        ORDER BY r.recent_count - r.prior_count DESC, r.recent_count DESC, r.destination
    `;
}

export async function removeSignal({ locationId, signal, subjectKey }) {
    if (!signalNames.includes(signal) || !/^\d+$/.test(String(locationId)) || !subjectKey) return;
    await prisma.$executeRaw`DELETE FROM location_rank_signals WHERE location_id = ${BigInt(locationId)} AND signal_type = ${signal} AND subject_key = ${String(subjectKey).slice(0, 190)}`;
}

export async function recomputeRanks({ manual = true } = {}) {
    const lock = await prisma.$queryRaw`SELECT GET_LOCK('plantravel-location-rank', 1) AS acquired`;
    if (!Number(lock?.[0]?.acquired)) throw { status: 409, code: 'RANK_JOB_RUNNING', message: 'Job Rank đang được thực hiện.' };
    try {
        await prisma.$executeRaw`UPDATE location_rank_job SET status = 'running', started_at = NOW(), error_message = NULL WHERE id = 1`;
        const weights = DEFAULT_WEIGHTS;
        const rows = await prisma.$queryRaw`
            SELECT l.id, COALESCE(l.region, l.city, l.province, 'unknown') AS destination_key,
              l.rating,
              COALESCE(v.views, 0) AS views, COALESCE(s.saves, 0) AS saves, COALESCE(a.adds, 0) AS adds
            FROM locations l
            LEFT JOIN (SELECT location_id, COUNT(*) views FROM location_rank_signals WHERE signal_type = 'views' AND observed_at >= DATE_SUB(NOW(), INTERVAL 15 DAY) GROUP BY location_id) v ON v.location_id = l.id
            LEFT JOIN (SELECT location_id, COUNT(*) saves FROM location_rank_signals WHERE signal_type = 'saves' AND observed_at >= DATE_SUB(NOW(), INTERVAL 15 DAY) GROUP BY location_id) s ON s.location_id = l.id
            LEFT JOIN (SELECT location_id, COUNT(*) adds FROM location_rank_signals WHERE signal_type = 'adds' AND observed_at >= DATE_SUB(NOW(), INTERVAL 15 DAY) GROUP BY location_id) a ON a.location_id = l.id
        `;
        const maxByDestination = new Map();
        for (const row of rows) {
            const key = String(row.destination_key || 'unknown');
            const current = maxByDestination.get(key) || { views: 0, saves: 0, adds: 0 };
            for (const signal of signalNames) current[signal] = Math.max(current[signal], Number(row[signal] || 0));
            maxByDestination.set(key, current);
        }
        const scored = rows.map(row => {
            const max = maxByDestination.get(String(row.destination_key || 'unknown'));
            const score = weights.views * (max.views ? Number(row.views) / max.views : 0)
                + weights.saves * (max.saves ? Number(row.saves) / max.saves : 0)
                + weights.adds * (max.adds ? Number(row.adds) / max.adds : 0)
                + weights.rating * (row.rating == null ? 0 : Math.max(0, Math.min(5, Number(row.rating))) / 5);
            return { ...row, score };
        }).sort((a, b) => String(a.destination_key).localeCompare(String(b.destination_key)) || b.score - a.score || String(a.id).localeCompare(String(b.id)));
        let lastDestination = null; let rank = 0;
        await prisma.$transaction(async tx => {
            for (const row of scored) {
                if (row.destination_key !== lastDestination) { lastDestination = row.destination_key; rank = 0; }
                rank += 1;
                await tx.$executeRaw`
                    INSERT INTO location_ranks (location_id, destination_key, rank_position, score, calculated_at)
                    VALUES (${row.id}, ${String(row.destination_key)}, ${rank}, ${row.score}, NOW())
                    ON DUPLICATE KEY UPDATE destination_key = VALUES(destination_key), rank_position = VALUES(rank_position), score = VALUES(score), calculated_at = VALUES(calculated_at)
                `;
            }
            if (manual) await tx.$executeRaw`UPDATE location_rank_job SET status = 'succeeded', finished_at = NOW() WHERE id = 1`;
            else await tx.$executeRaw`UPDATE location_rank_job SET status = 'succeeded', finished_at = NOW(), last_success_at = NOW() WHERE id = 1`;
        });
        return { count: scored.length, weights, calculatedAt: new Date().toISOString() };
    } catch (error) {
        await prisma.$executeRaw`UPDATE location_rank_job SET status = 'failed', finished_at = NOW(), error_message = ${String(error.message || error).slice(0, 500)} WHERE id = 1`.catch(() => {});
        throw error;
    } finally { await prisma.$queryRaw`SELECT RELEASE_LOCK('plantravel-location-rank')`; }
}

export async function recomputeIfDue() {
    const status = await getRankStatus();
    const due = !status.last_success_at || (Date.now() - new Date(status.last_success_at).getTime()) >= 15 * 24 * 60 * 60 * 1000;
    if (due && status.status !== 'running') return recomputeRanks({ manual: false });
    return null;
}

export async function getRankStatus() {
    const rows = await prisma.$queryRaw`SELECT status, started_at, finished_at, last_success_at, error_message FROM location_rank_job WHERE id = 1`;
    return rows[0] || { status: 'pending' };
}

