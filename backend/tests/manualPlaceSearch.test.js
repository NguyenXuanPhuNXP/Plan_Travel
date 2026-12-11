import test from 'node:test';
import assert from 'node:assert/strict';
import axios from 'axios';
import prisma from '../src/config/db.js';
import { getManualPlaceSuggestions } from '../src/controllers/suggestionController.js';

const oldStop = { locationId: '9', latitude: 10.778, longitude: 106.695 };
const local = { latitude: 10.779, longitude: 106.696, city: 'Hồ Chí Minh', district: 'Quận 1' };
const dalat = { latitude: 11.94, longitude: 108.44, city: 'Đà Lạt', province: 'Lâm Đồng', category: 'catering.restaurant' };
const price = (max, unit = 'person') => ({ price_min: 80000, price_max: max, price_unit: `VND/${unit}` });

function row(id, name, properties) {
    return { id: BigInt(id), name, country: 'Vietnam', rating: null, business_profile: null, ...properties };
}

function matchesWhere(row, where) {
    return Object.entries(where).every(([field, condition]) => {
        if (field === 'AND') return condition.every(child => matchesWhere(row, child));
        if (field === 'OR') return condition.some(child => matchesWhere(row, child));
        if (condition === null || typeof condition !== 'object') return (row[field] ?? null) === condition;
        if ('is' in condition) return condition.is === null ? !row[field]
            : Boolean(row[field] && matchesWhere(row[field], condition.is));
        if ('contains' in condition) return row[field]?.toLowerCase().includes(condition.contains.toLowerCase());
        return row[field] != null && row[field] >= condition.gte && row[field] <= condition.lte;
    });
}

function fixture(t, rows, analyze) {
    const restoreKey = process.env.GEMINI_API_KEY;
    const restoreRadius = process.env.ASSISTANT_NEARBY_RADIUS_KM;
    process.env.GEMINI_API_KEY = 'mock-test-key';
    process.env.ASSISTANT_NEARBY_RADIUS_KM = '5';
    t.after(() => {
        if (restoreKey == null) delete process.env.GEMINI_API_KEY;
        else process.env.GEMINI_API_KEY = restoreKey;
        if (restoreRadius == null) delete process.env.ASSISTANT_NEARBY_RADIUS_KM;
        else process.env.ASSISTANT_NEARBY_RADIUS_KM = restoreRadius;
    });
    const originalFind = prisma.locations.findMany;
    const find = t.mock.fn(async ({ where }) => rows.filter(row => matchesWhere(row, where)));
    prisma.locations.findMany = find;
    t.after(() => { prisma.locations.findMany = originalFind; });
    const gemini = t.mock.method(axios, 'post', async (_url, { contents, systemInstruction }) => {
        assert.equal(contents.length, 1);
        assert.match(systemInstruction.parts[0].text, /requiredCriteria.*budgets.*preferHighRating/);
        const fields = analyze(contents[0].parts[0].text);
        return { data: { candidates: [{ content: { parts: [{ text: JSON.stringify({ topic: 'place', fields }) }] } }] } };
    });
    return {
        find, gemini,
        async request(query, input) {
            let response;
            await getManualPlaceSuggestions({ body: { query, ...input } }, { json: value => { response = value; } });
            return response;
        }
    };
}

test('specified area beats the previous stop and strict VND/person cap precedes rating preference', async t => {
    const query = 'Tìm quán ăn ở Đà Lạt dưới 150.000 đồng/người, ưu tiên quán được đánh giá cao';
    const alternate = 'Ăn trưa tại Đà Lạt, mỗi người tối đa 150 nghìn, từ 4 sao trở lên';
    const { request } = fixture(t, [
        row(1, 'Giá vừa phải', { ...dalat, rating: 4.8, business_profile: { ...price(149999), is_active: true } }),
        row(2, 'Chưa có đánh giá', { ...dalat, business_profile: { ...price(149000), is_active: true } }),
        row(3, 'Đúng mức trần', { ...dalat, rating: 4.6, business_profile: { ...price(150000), is_active: true } }),
        row(4, 'Giá ước tính', { ...dalat, rating: 5, estimated_cost: 90000 }),
        row(5, 'Giá tổng', { ...dalat, rating: 5, business_profile: { ...price(100000, 'total'), is_active: true } }),
        row(6, 'Ở thành phố khác', { ...dalat, ...local, rating: 5, business_profile: { ...price(90000), is_active: true } }),
        row(7, 'Giá vừa phải khác', { ...dalat, rating: 4.1, business_profile: { ...price(100000), is_active: true } }),
        row(8, 'Đã ẩn', { ...dalat, rating: 5, business_profile: { ...price(90000), is_active: false } })
    ], text => ({
        area: 'Đà Lạt', category: 'restaurant',
        budgets: [{ amount: 150000, unit: 'person', currency: 'VND', operator: text === alternate ? 'lte' : 'lt', required: true }],
        preferHighRating: true, rating: text === alternate ? { operator: 'gte', amount: 4, required: true } : null
    }));
    const results = await request(query, { dayItems: [oldStop], destination: 'Hồ Chí Minh' });
    assert.deepEqual(results.suggestions.map(item => item.id), ['1', '7', '2']);
    assert.equal(results.suggestions[0].price.unit, 'person');
    assert.equal(results.suggestions.at(-1).rating, null);
    assert.match(results.message, /giá chưa xác minh/);
    const inclusive = await request(alternate, { dayItems: [oldStop] });
    assert.deepEqual(inclusive.suggestions.map(item => item.id), ['1', '3', '7']);
    assert.match(inclusive.message, /điểm đánh giá chưa xác minh/);
});

test('quiet cafe search uses the previous stop and asks when it is absent or lacks coordinates', async t => {
    const query = 'Tìm quán cà phê yên tĩnh để nghỉ, ưu tiên chỗ được đánh giá cao';
    const alternate = 'Kiếm tiệm coffee thật tĩnh để thư giãn';
    const { request, find } = fixture(t, [
        row(1, 'Gần nhất', { ...local, category: 'catering.cafe', rating: 5 }),
        row(2, 'Quán vườn', { ...local, latitude: 10.79, category: 'cafe', description: 'Yên tĩnh, có chỗ nghỉ ngơi.', rating: 4.6 }),
        row(3, 'Tiệm nhỏ', { ...local, category: 'cafe', tags: ['quiet'], rating: 4.2 }),
        row(4, 'Quán xa', { ...local, latitude: 10.84, category: 'cafe', tags: ['quiet'], rating: 5 }),
        row(5, 'Nhà hàng', { ...local, category: 'restaurant', tags: ['quiet'], rating: 5 })
    ], () => ({ category: 'cafe', purpose: 'nghỉ ngơi', criteria: ['yên tĩnh'], preferHighRating: true }));
    for (const input of [{}, { dayItems: [oldStop, { latitude: null, longitude: null }] }]) {
        const result = await request(query, input);
        assert.equal(result.status, 'clarification');
        assert.match(result.message, /khu vực nào/);
    }
    assert.equal(find.mock.callCount(), 0);
    for (const description of [query, alternate]) {
        const result = await request(description, { previousDayItems: [oldStop] });
        assert.deepEqual(result.suggestions.map(item => item.id), ['2', '3', '1']);
        assert.match(result.suggestions[0].reason, /yên tĩnh/);
        assert.equal(result.suggestions[0].price, null);
    }
});

test('landmark coordinates come from MySQL query, with clarification for duplicates and opt-in radius expansion', async t => {
    const landmark = 'Dinh Độc Lập';
    const query = 'Tìm chỗ check-in gần Dinh Độc Lập';
    const rows = [
        row(10, landmark, { ...local, address: 'Quận 1, Hồ Chí Minh' }),
        row(11, 'Vườn ảnh', { ...local, latitude: 10.839, category: 'tourism.attraction' }),
        row(12, 'Quán ăn', { ...local, category: 'restaurant' })
    ];
    const { request, find } = fixture(t, rows, text => ({
        landmarkQuery: landmark, spatialRelation: 'near', purpose: 'check-in',
        landmarkAddress: text.includes('Quận 1') ? 'Quận 1' : null
    }));
    const first = await request(query, { dayItems: [{ ...oldStop, latitude: 11.94, longitude: 108.44 }] });
    assert.equal(first.status, 'empty');
    assert.match(first.expansionLabel, /10 km/);
    const expanded = await request(query, { expandScope: true });
    assert.deepEqual(expanded.suggestions.map(item => item.id), ['11']);
    rows.push(row(13, landmark, { ...dalat, address: 'Đà Lạt, Lâm Đồng' }));
    find.mock.resetCalls();
    const ambiguous = await request(query);
    assert.equal(ambiguous.status, 'clarification');
    assert.equal(ambiguous.options.length, 2);
    assert.equal(find.mock.callCount(), 1);
    const clarified = await request(`${query}, địa chỉ ở Quận 1`, { expandScope: true });
    assert.deepEqual(clarified.suggestions.map(item => item.id), ['11']);
});

test('inside a district uses the boundary label and can expand to its city without relaxing required criteria', async t => {
    const { request } = fixture(t, [
        row(1, 'Điểm ở Quận 1', { ...local, category: 'museum' }),
        row(2, 'Điểm ở Quận 10', { ...local, district: 'Quận 10', category: 'museum', tags: ['có máy lạnh'] })
    ], () => ({ area: 'Quận 1', spatialRelation: 'inside', category: 'museum', requiredCriteria: ['có máy lạnh'] }));
    const result = await request('Bảo tàng ở Quận 1, bắt buộc có máy lạnh');
    assert.equal(result.status, 'empty');
    assert.match(result.expansionLabel, /Hồ Chí Minh/);
    const expanded = await request('Bảo tàng ở Quận 1, bắt buộc có máy lạnh', { expandScope: true });
    assert.deepEqual(expanded.suggestions.map(item => item.id), ['2']);
});

test('Gemini failure returns a retryable response before searching the database', async t => {
    const { request, find, gemini } = fixture(t, [], () => ({}));
    gemini.mock.mockImplementation(async () => { throw { response: { status: 403 } }; });
    await assert.rejects(request('Tìm quán ăn'), { status: 503, message: /thử lại/ });
    assert.equal(find.mock.callCount(), 0);
});
