import prisma from '../config/db.js';
import {
    analyzeManualPlaceQuery, areaParentMatches, candidateHasAlias, distanceKm, OUT_OF_SCOPE,
    nearbyPlaceRadiusKm, normalizedSearchText, publicCountryFilter
} from './assistantService.js';
import { matchesPlaceCategory } from './placeSuggestionService.js';

const publicPlaces = {
    AND: [publicCountryFilter, { OR: [
        { business_profile: { is: null } },
        { business_profile: { is: { is_active: true } } }
    ] }]
};
const areaFields = ['district', 'city', 'province', 'region'];
const parentFields = ['city', 'province', 'region'];
const containsAny = (fields, text) => ({ OR: fields.map(field => ({ [field]: { contains: text } })) });
const select = {
    id: true, name: true, address: true, district: true, city: true, province: true, region: true,
    category: true, subcategory: true, description: true, tags: true, latitude: true, longitude: true,
    image_url: true, suggested_duration: true, rating: true,
    business_profile: { select: { price_min: true, price_max: true, price_unit: true, detail: true } }
};

function coordinates(item) {
    const lat = item?.latitude ?? item?.lat ?? item?.location?.latitude;
    const lng = item?.longitude ?? item?.lng ?? item?.location?.longitude;
    if ([lat, lng].some(value => value == null || String(value).trim() === '')) return null;
    const latitude = Number(lat);
    const longitude = Number(lng);
    return Math.abs(latitude) <= 90 && Math.abs(longitude) <= 180 ? { latitude, longitude } : null;
}

function sameArea(a, b) {
    return normalizedSearchText(a) === normalizedSearchText(b);
}

function inArea(row, area) {
    return areaFields.some(field => row[field] && sameArea(row[field], area))
        || row.address?.split(',').some(part => sameArea(part, area));
}

function matchesParents(row, parents) {
    return parents.every(parent => parentFields.some(field => areaParentMatches(parent, row[field]))
        || row.address?.split(',').some(part => sameArea(parent, part)));
}

function bounds({ latitude, longitude }, radius) {
    const latDelta = radius / 110;
    const cos = Math.cos((Math.abs(latitude) + latDelta) * Math.PI / 180);
    const lngDelta = cos > 0 ? radius / (110 * cos) : 180;
    const where = { latitude: { gte: latitude - latDelta, lte: latitude + latDelta } };
    if (longitude - lngDelta >= -180 && longitude + lngDelta <= 180) {
        where.longitude = { gte: longitude - lngDelta, lte: longitude + lngDelta };
    }
    return where;
}

function ask(message, options = []) {
    return { status: 'clarification', message, options, suggestions: [] };
}

function matchesPhrase(text, phrase) {
    const normalized = normalizedSearchText(phrase);
    return Boolean(normalized && ` ${text} `.includes(` ${normalized} `));
}

const purposeTerms = {
    'check in': ['chụp ảnh', 'góc ảnh', 'sống ảo', 'photo spot', 'view đẹp', 'tourism attraction', 'tourism sights', 'điểm tham quan'],
    'nghỉ ngơi': ['nghỉ', 'thư giãn', 'yên tĩnh', 'relax', 'quiet'],
    'yên tĩnh': ['quiet', 'tĩnh lặng', 'không gian tĩnh']
};

function evidenceMatches(text, phrase) {
    const alternatives = Object.entries(purposeTerms)
        .filter(([key]) => matchesPhrase(normalizedSearchText(phrase), key)
            || matchesPhrase(normalizedSearchText(key), phrase))
        .flatMap(([, values]) => values);
    return [phrase, ...alternatives].some(term => matchesPhrase(text, term));
}

function actualPrice(profile) {
    const [currency, unit] = (profile?.price_unit || '').split('/');
    if (!currency || !unit || (profile.price_min == null && profile.price_max == null)) return null;
    return { currency, unit, min: profile.price_min, max: profile.price_max };
}

function passes(value, { amount, operator }) {
    return Number.isFinite(value) && {
        lt: value < amount, lte: value <= amount, gt: value > amount, gte: value >= amount, eq: value === amount
    }[operator];
}

function budgetEvidence(price, threshold) {
    if (!price || price.currency !== threshold.currency || price.unit !== threshold.unit) return null;
    if (threshold.operator === 'eq') return price.min === price.max ? price.min : null;
    return ['lt', 'lte'].includes(threshold.operator) ? price.max : price.min;
}

function evaluate(row, intent, distance) {
    const tags = Array.isArray(row.tags) ? row.tags.join(' ') : row.tags;
    const text = normalizedSearchText([row.name, row.category, row.subcategory, row.description, row.business_profile?.detail, tags].join(' '));
    if (intent.category && !matchesPlaceCategory(row, intent.category)) return {};
    if (intent.placeName && !matchesPhrase(normalizedSearchText(row.name), intent.placeName)) return {};
    if (intent.requiredCriteria.some(term => !evidenceMatches(text, term))) return {};

    const price = actualPrice(row.business_profile);
    const rating = row.rating == null ? null : Number(row.rating);
    const constraints = [
        ...intent.budgets.map(threshold => ({ value: budgetEvidence(price, threshold), threshold, field: 'price' })),
        ...(intent.rating ? [{ value: rating, threshold: intent.rating, field: 'rating' }] : [])
    ];
    const failed = constraints.filter(({ value, threshold }) => threshold.required && !passes(value, threshold));
    if (failed.length) return { missing: failed.filter(({ value }) => value == null).map(({ field }) => field) };

    const matches = [...new Set([intent.purpose, ...intent.criteria, ...intent.requiredCriteria].filter(Boolean))]
        .filter(phrase => evidenceMatches(text, phrase));
    if (intent.purpose && !intent.category && !intent.placeName && !matches.length) return {};
    const score = matches.length + constraints.filter(({ value, threshold }) => !threshold.required && passes(value, threshold)).length;
    const reason = matches.length ? `Phù hợp mô tả: ${matches.slice(0, 2).join(', ')}.` : null;
    return { score, suggestion: {
        id: String(row.id), name: row.name, address: row.address, city: row.city, province: row.province,
        region: row.region, category: row.category, subcategory: row.subcategory, tags: row.tags || [],
        ...coordinates(row), imageUrl: row.image_url, suggestedDuration: row.suggested_duration,
        distanceKm: distance, rating, price, reason
    } };
}

export async function searchManualPlaces({ query, dayItems = [], previousDayItems = [], expandScope = false }) {
    const { topic, fields: intent } = await analyzeManualPlaceQuery(query);
    if (topic === 'out_of_scope') return ask(OUT_OF_SCOPE);
    if (topic !== 'place') return ask('Bạn muốn tìm loại địa điểm nào cho chuyến đi?');

    const parents = [intent.city, intent.province].filter(Boolean);
    const area = intent.area || parents[0];
    const previous = dayItems.at(-1) || previousDayItems.at(-1);
    let anchor = null;
    let anchorId = null;
    let scopeLabel = area;
    if (intent.spatialRelation === 'near' || (intent.spatialRelation == null && intent.landmarkQuery)) {
        const landmark = intent.landmarkQuery;
        if (!landmark) return ask('Bạn muốn tìm gần mốc nào? Hãy bổ sung tên mốc vào mô tả.');
        const candidates = (await prisma.locations.findMany({
            where: { AND: [publicPlaces, containsAny(['name', 'address'], landmark)] },
            select: { id: true, name: true, address: true, district: true, city: true, province: true,
                region: true, latitude: true, longitude: true, raw_json: true }
        })).filter(row => (sameArea(row.name, landmark) || candidateHasAlias(row, landmark))
            && matchesParents(row, parents) && (!intent.area || inArea(row, intent.area))
            && (!intent.landmarkAddress || matchesPhrase(normalizedSearchText(row.address), intent.landmarkAddress)));
        if (candidates.length > 1) return ask('Có nhiều mốc cùng tên. Bạn muốn tìm gần mốc nào? Hãy bổ sung địa chỉ hoặc khu vực vào mô tả.',
            candidates.slice(0, 5).map(row => row.address || [row.name, row.district, row.city, row.province].filter(Boolean).join(', ')));
        if (!candidates.length) return ask(`Chưa tìm thấy mốc “${landmark}”. Bạn có thể bổ sung địa chỉ hoặc chọn một khu vực?`);
        anchor = coordinates(candidates[0]);
        anchorId = String(candidates[0].id);
        scopeLabel = candidates[0].name;
        if (!anchor) return ask(`Mốc “${landmark}” thiếu tọa độ. Bạn muốn tìm ở khu vực nào?`);
    } else if (!area) {
        anchor = coordinates(previous);
        scopeLabel = 'điểm trước đó';
        if (!anchor) return ask('Bạn muốn tìm ở khu vực nào? Hãy bổ sung khu vực hoặc mốc vào mô tả.');
    }

    const radius = nearbyPlaceRadiusKm() * (expandScope ? 2 : 1);
    const areaParents = parents.filter(parent => !sameArea(parent, area));
    const lookupArea = async (label, qualifiers) => (await prisma.locations.findMany({
        where: { AND: [publicPlaces, containsAny([...areaFields, 'address'], label)] }, select
    })).filter(row => inArea(row, label) && matchesParents(row, qualifiers));

    let rows = anchor
        ? await prisma.locations.findMany({ where: { AND: [publicPlaces, bounds(anchor, radius)] }, select })
        : await lookupArea(area, areaParents);

    const broaderArea = !anchor && (areaParents[0] || ['city', 'province'].map(field => {
        const labels = rows.map(row => row[field]).filter(label => label && !sameArea(label, area));
        return labels.length && labels.every(label => sameArea(label, labels[0])) ? labels[0] : null;
    }).find(Boolean));
    if (expandScope && broaderArea) {
        rows = await lookupArea(broaderArea, areaParents.slice(1));
        scopeLabel = broaderArea;
    }

    const existing = new Set(dayItems.map(item => String(item?.locationId ?? item?.location?.id ?? item?.id)));
    const ranked = [];
    const missing = new Set();
    for (const row of rows) {
        if (existing.has(String(row.id)) || String(row.id) === anchorId) continue;
        const distance = anchor ? distanceKm(anchor.latitude, anchor.longitude, row.latitude, row.longitude) : null;
        if (anchor && (distance == null || distance > radius)) continue;
        const result = evaluate(row, intent, distance);
        if (result.suggestion) ranked.push(result);
        for (const field of result.missing || []) missing.add(field);
    }

    const ratingValue = item => item.suggestion.rating ?? -1;
    const suggestions = ranked.sort((a, b) => b.score - a.score
        || (intent.preferHighRating ? ratingValue(b) - ratingValue(a) : 0)
        || (a.suggestion.distanceKm ?? 0) - (b.suggestion.distanceKm ?? 0)
        || ratingValue(b) - ratingValue(a)
        || a.suggestion.id.localeCompare(b.suggestion.id)).slice(0, 20).map(item => item.suggestion);
    const unverified = [missing.has('price') && 'giá', missing.has('rating') && 'điểm đánh giá'].filter(Boolean);
    const notice = unverified.length ? ` Một số địa điểm có ${unverified.join(' hoặc ')} chưa xác minh được theo ngưỡng yêu cầu.` : '';
    const scope = anchor ? `trong bán kính ${radius} km quanh ${scopeLabel}` : `ở ${scopeLabel}`;
    const expansionLabel = !expandScope && (anchor ? `Mở rộng đến ${radius * 2} km` : broaderArea ? `Mở rộng ra ${broaderArea}` : null);
    return {
        status: suggestions.length ? 'results' : 'empty', anchor, suggestions,
        expansionLabel: suggestions.length ? null : expansionLabel || null,
        message: suggestions.length ? `Kết quả ${scope}.${notice}`
            : `Không có địa điểm phù hợp ${scope}.${notice}${expansionLabel ? '' : ' Bạn có thể đổi khu vực trong mô tả để tìm rộng hơn.'}`
    };
}
