const normalize = value => String(value || '')
    .normalize('NFD').replace(/[\u0300-\u036f]/g, '')
    .toLowerCase().replace(/đ/g, 'd').trim();

const STOP_WORDS = new Set(['cho', 'toi', 'muon', 'tim', 'can', 'mot', 'dia', 'diem', 'gan', 'o', 'va', 'co', 'the', 'phu', 'hop']);
const CATEGORY_ALIASES = {
    cafe: ['ca phe', 'cafe', 'coffee', 'quan ca phe'],
    restaurant: ['nha hang', 'quan an', 'an uong', 'am thuc', 'restaurant', 'food', 'fast food'],
    beach: ['bien', 'bai bien', 'beach'],
    nature: ['thien nhien', 'cong vien', 'park', 'vuon', 'ho', 'thac'],
    museum: ['bao tang', 'museum'],
    accommodation: ['khach san', 'luu tru', 'hotel', 'resort', 'homestay']
};

const categoryFor = category => {
    const value = normalize(category);
    return Object.entries(CATEGORY_ALIASES).find(([, aliases]) => aliases.some(alias => value.includes(alias)))?.[0] || null;
};

export function matchesPlaceCategory(candidate, requested) {
    const fields = [candidate.category, candidate.subcategory, candidate.name, candidate.tags].map(normalize);
    const wanted = normalize(requested);
    const alias = categoryFor(wanted);
    const terms = alias ? CATEGORY_ALIASES[alias] : [wanted];
    return fields.some(field => {
        const words = field.replace(/[^a-z0-9]+/g, ' ');
        return terms.some(term => ` ${words} `.includes(` ${term} `));
    });
}

export function parsePlaceIntent(query) {
    const normalized = normalize(query);
    const categories = Object.entries(CATEGORY_ALIASES)
        .filter(([, aliases]) => aliases.some(alias => normalized.includes(alias)))
        .map(([category]) => category);
    const terms = [...new Set(normalized.split(/[^a-z0-9]+/).filter(term => term.length >= 3 && !STOP_WORDS.has(term)))];
    return { normalized, categories, terms };
}

function candidateText(candidate) {
    const tags = Array.isArray(candidate.tags) ? candidate.tags.join(' ') : candidate.tags || '';
    return normalize([
        candidate.name, candidate.address, candidate.region, candidate.city, candidate.province,
        candidate.category, candidate.subcategory, tags
    ].join(' '));
}

export function scorePlaceCandidate(candidate, intent) {
    const text = candidateText(candidate);
    const category = categoryFor(`${candidate.category || ''} ${candidate.subcategory || ''} ${candidate.tags || ''}`);
    const categoryMatches = intent.categories.filter(item => item === category).length;
    const termMatches = intent.terms.filter(term => text.includes(term)).length;
    // Keep relevance independent from optional Rank/rating so missing metadata cannot hide a match.
    return categoryMatches * 8 + termMatches * 2;
}

export function rankPlaceCandidates(candidates, query) {
    const intent = parsePlaceIntent(query);
    return candidates
        .map(candidate => ({ ...candidate, relevanceScore: scorePlaceCandidate(candidate, intent) }))
        .filter(candidate => !query.trim() || candidate.relevanceScore > 0)
        .sort((a, b) => b.relevanceScore - a.relevanceScore
            || ((a.distanceKm ?? Number.POSITIVE_INFINITY) - (b.distanceKm ?? Number.POSITIVE_INFINITY))
            || ((a.rank ?? Number.MAX_SAFE_INTEGER) - (b.rank ?? Number.MAX_SAFE_INTEGER))
            || ((b.rating ?? 0) - (a.rating ?? 0))
            || String(a.id).localeCompare(String(b.id)));
}
