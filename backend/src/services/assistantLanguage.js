const INTENTS = ['search_place', 'weather', 'create_itinerary', 'add_place', 'regenerate_plan', 'clarification', 'out_of_scope'];

export const assistantAnalysisSchema = {
    type: 'OBJECT',
    properties: {
        intent: { type: 'STRING', enum: INTENTS },
        destination: { type: 'STRING', nullable: true },
        location: { type: 'STRING', nullable: true },
        city: { type: 'STRING', nullable: true },
        province: { type: 'STRING', nullable: true },
        date: { type: 'STRING', nullable: true },
        dateRange: { type: 'OBJECT', nullable: true, properties: { start: { type: 'STRING' }, end: { type: 'STRING' } }, required: ['start', 'end'] },
        time: { type: 'STRING', nullable: true },
        durationDays: { type: 'INTEGER', nullable: true },
        travelerCount: { type: 'INTEGER', nullable: true },
        budget: { type: 'NUMBER', nullable: true },
        preferences: { type: 'ARRAY', items: { type: 'STRING' } },
        description: { type: 'STRING', nullable: true },
        departure: { type: 'STRING', nullable: true },
        category: { type: 'STRING', nullable: true },
        landmark: { type: 'STRING', nullable: true },
        spatialRelation: { type: 'STRING', nullable: true, enum: ['near', 'inside'] },
        confidence: { type: 'NUMBER' },
        needsClarification: { type: 'BOOLEAN' },
        clarifyingQuestion: { type: 'STRING', nullable: true }
    },
    required: ['intent', 'destination', 'location', 'city', 'province', 'date', 'dateRange', 'time', 'durationDays', 'travelerCount', 'budget', 'preferences', 'description', 'departure', 'category', 'landmark', 'spatialRelation', 'confidence', 'needsClarification', 'clarifyingQuestion']
};

export const assistantAnalysisPrompt = `You are the semantic language parser for PlanTravel, a Vietnamese travel assistant. Understand the latest user message in conversation context, including casual Vietnamese, missing diacritics, abbreviations, and minor spelling errors. Do not infer facts absent from the conversation. Return only one JSON object that exactly follows the provided response schema. Choose intent by meaning: search_place, weather, create_itinerary, add_place, regenerate_plan, clarification, or out_of_scope. Extract only clearly expressed values. Resolve relative dates using current Vietnam date ${new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Ho_Chi_Minh' }).format(new Date())}. Use ISO dates. Use dateRange only for a range. Convert explicit time to HH:mm. Convert stated budgets to VND numeric amount. If location/destination is ambiguous or essential information is missing, set needsClarification=true and give one concise Vietnamese clarifyingQuestion. Confidence is 0..1. A follow-up such as “ở đó”, “ngày mai”, or “thêm chỗ ăn uống” may use conversation context, but do not invent an absent location. For add_place, extract the requested place and leave saving/confirmation to the application UI. For search_place near a landmark, set spatialRelation=near and landmark. For changing an existing itinerary, use regenerate_plan. Never include private trip data unless explicitly present in authorized conversation context.`;

const textOrNull = value => typeof value === 'string' && value.trim() ? value.trim().replace(/\s+/g, ' ').slice(0, 240) : null;
const stringList = value => Array.isArray(value) ? value.filter(item => typeof item === 'string').map(item => item.trim().replace(/\s+/g, ' ').slice(0, 120)).filter(Boolean).slice(0, 8) : null;
const validDate = value => {
    if (typeof value !== 'string' || !/^20\d{2}-\d{2}-\d{2}$/.test(value)) return false;
    const [year, month, day] = value.split('-').map(Number);
    const date = new Date(Date.UTC(year, month - 1, day));
    return date.getUTCFullYear() === year && date.getUTCMonth() === month - 1 && date.getUTCDate() === day;
};

function matchesSchema(schema, value) {
    if (value === null) return schema.nullable === true;
    if (schema.enum && !schema.enum.includes(value)) return false;
    if (schema.type === 'STRING') return typeof value === 'string';
    if (schema.type === 'NUMBER') return typeof value === 'number' && Number.isFinite(value);
    if (schema.type === 'INTEGER') return Number.isInteger(value);
    if (schema.type === 'BOOLEAN') return typeof value === 'boolean';
    if (schema.type === 'ARRAY') return Array.isArray(value) && value.every(item => matchesSchema(schema.items, item));
    if (schema.type === 'OBJECT') {
        return Boolean(value && typeof value === 'object' && !Array.isArray(value)
            && schema.required.every(key => Object.prototype.hasOwnProperty.call(value, key))
            && Object.keys(value).every(key => Object.prototype.hasOwnProperty.call(schema.properties, key))
            && Object.entries(value).every(([key, item]) => matchesSchema(schema.properties[key], item)));
    }
    return false;
}

export function parseAssistantAnalysis(output) {
    let value;
    try { value = JSON.parse(String(output || '').trim().replace(/^```(?:json)?\s*|\s*```$/g, '')); }
    catch { return null; }
    if (!matchesSchema(assistantAnalysisSchema, value) || !INTENTS.includes(value.intent)) return null;
    const required = assistantAnalysisSchema.required;
    if (required.some(key => !Object.prototype.hasOwnProperty.call(value, key)) || Object.keys(value).some(key => !required.includes(key))) return null;
    if (typeof value.confidence !== 'number' || value.confidence < 0 || value.confidence > 1 || typeof value.needsClarification !== 'boolean') return null;
    if (!Array.isArray(value.preferences) || value.preferences.some(item => typeof item !== 'string')) return null;
    if (value.date != null && !validDate(value.date)) return null;
    if (value.dateRange != null && (!value.dateRange || !validDate(value.dateRange.start) || !validDate(value.dateRange.end) || value.dateRange.end < value.dateRange.start)) return null;
    if (value.durationDays != null && (!Number.isInteger(value.durationDays) || value.durationDays < 1 || value.durationDays > 365)) return null;
    if (value.travelerCount != null && (!Number.isInteger(value.travelerCount) || value.travelerCount < 1 || value.travelerCount > 100)) return null;
    if (value.budget != null && (typeof value.budget !== 'number' || !Number.isFinite(value.budget) || value.budget < 0 || value.budget > 1e12)) return null;
    if (value.time != null && (typeof value.time !== 'string' || !/^([01]\d|2[0-3]):[0-5]\d$/.test(value.time))) return null;
    if (value.spatialRelation != null && !['near', 'inside', 'null'].includes(value.spatialRelation)) return null;
    const clarification = textOrNull(value.clarifyingQuestion);
    const intent = value.intent;
    const topic = intent === 'weather' ? 'weather' : ['search_place', 'add_place'].includes(intent) ? 'place' : ['create_itinerary', 'regenerate_plan'].includes(intent) ? 'plan' : intent;
    const destination = textOrNull(value.destination);
    const location = textOrNull(value.location);
    const city = textOrNull(value.city);
    const province = textOrNull(value.province);
    const departure = textOrNull(value.departure);
    const date = value.date || null;
    const dateRange = value.dateRange ? { start: value.dateRange.start, end: value.dateRange.end } : null;
    const hour = value.time ? Number(value.time.slice(0, 2)) : null;
    const preferences = stringList(value.preferences);
    const description = textOrNull(value.description);
    const category = textOrNull(value.category);
    const landmarkQuery = textOrNull(value.landmark);
    const fields = topic === 'weather'
        ? { place: location || destination || city || province, date, dateRange, hour, missing: [] }
        : topic === 'place'
            ? { area: location || city || province || destination, city, province, landmarkQuery, spatialRelation: value.spatialRelation === 'null' ? null : value.spatialRelation, category, purpose: description, criteria: preferences || [], requiredCriteria: [], budgets: [], rating: null, preferHighRating: false, missing: [] }
            : { destination: destination || location || city || province, departure, startDate: date, totalDays: value.durationDays, travelerCount: value.travelerCount, budget: value.budget, budgetPerPerson: null, interests: preferences || [], selectedPlaces: [], missing: [] };
    return {
        ...value,
        destination, location, city, province, date, dateRange,
        time: value.time || null, durationDays: value.durationDays ?? null,
        travelerCount: value.travelerCount ?? null, budget: value.budget ?? null,
        preferences: preferences || [], description, departure, category,
        landmark: landmarkQuery, spatialRelation: value.spatialRelation === 'null' ? null : value.spatialRelation,
        clarifyingQuestion: clarification, topic, fields, semanticIntent: intent,
        place: fields.place || fields.area || fields.destination || null,
        hour, missing: [], intent: intent === 'search_place' || intent === 'add_place' ? 'place' : intent === 'create_itinerary' || intent === 'regenerate_plan' ? 'plan' : intent
    };
}

export function friendlyAnalysisFailure(retryable = true) {
    return {
        intent: 'clarification', topic: 'clarification', fields: {}, place: null, date: null, hour: null,
        needsClarification: true,
        clarification: retryable
            ? 'Mình chưa phân tích được yêu cầu lúc này. Bạn thử diễn đạt lại ngắn gọn hơn nhé.'
            : 'Trợ lý AI hiện chưa khả dụng. Bạn thử lại sau ít phút nhé.',
        analysisError: true, analysisRetryable: retryable
    };
}

export const assistantIntentValues = INTENTS;
