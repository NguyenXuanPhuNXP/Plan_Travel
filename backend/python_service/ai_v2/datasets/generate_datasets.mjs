import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';
import { fileURLToPath } from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url));
const root = path.resolve(here, '..');
const repo = path.resolve(root, '..', '..', '..');

function readArray(file, variable) {
  const source = fs.readFileSync(file, 'utf8');
  const start = source.indexOf(`const ${variable} = [`);
  if (start < 0) throw new Error(`Could not find ${variable} in ${file}`);
  const contentStart = source.indexOf('[', start);
  const end = source.indexOf('];', contentStart);
  if (end < 0) throw new Error(`Could not find end of ${variable}`);
  return vm.runInNewContext(`(${source.slice(contentStart, end + 1)})`, Object.create(null));
}

const demo = readArray(path.join(repo, 'backend/src/scripts/seedDemo.js'), 'places').map(([slug, name, latitude, longitude]) => ({
  id: `demo_${slug}`, stableId: `demo_${slug}`, name, region: 'Hà Nội', city: 'Hà Nội', province: 'Hà Nội',
  category: 'tourism', subcategory: null, description: null, tags: [], estimatedCost: 50000,
  latitude, longitude, openingHours: null, imageUrl: null, origin: 'seedDemo.js'
}));
const explore = readArray(path.join(repo, 'backend/src/scripts/seedExploreSamples.js'), 'exploreSamples').map(row => ({
  id: `explore_sample_${row.slug}`, stableId: `explore_sample_${row.slug}`, name: row.name,
  region: row.region, city: row.region, province: row.province, category: 'tourism', subcategory: 'destination',
  description: row.description, tags: row.tags || [], estimatedCost: row.estimatedCost,
  latitude: row.latitude, longitude: row.longitude, openingHours: null, imageUrl: row.imageUrl, origin: 'seedExploreSamples.js'
}));
const seedLocations = [...demo, ...explore];
const dbExportFile = path.join(root, 'datasets', 'locations_db.json');
const databaseLocations = fs.existsSync(dbExportFile) ? JSON.parse(fs.readFileSync(dbExportFile, 'utf8')) : [];
function balancedSample(rows, limit = 64) {
  const groups = new Map();
  for (const row of rows.slice().sort((a,b)=>a.id.localeCompare(b.id))) {
    const key = row.region || row.city || row.province || 'unknown';
    if (!groups.has(key)) groups.set(key, []);
    groups.get(key).push(row);
  }
  const output = [];
  while (output.length < limit) {
    let added = false;
    for (const group of groups.values()) if (group.length && output.length < limit) { output.push(group.shift()); added = true; }
    if (!added) break;
  }
  return output.sort((a,b)=>a.id.localeCompare(b.id));
}
const locations = balancedSample(databaseLocations.length ? databaseLocations : seedLocations);
const rankLocations = databaseLocations.length ? databaseLocations : seedLocations;
const trainEnd = Math.max(1, Math.floor(locations.length * 0.625));
const validationEnd = Math.max(trainEnd + 1, Math.floor(locations.length * 0.8125));
const SYSTEM_PLANNER = 'Bạn là bộ lập lịch PlanTravel. Chọn địa điểm chỉ từ candidateLocations. Đọc task, yêu cầu, sở thích, ngân sách, focusId, selectedIds, keepIds, dropIds, similarIds và currentPlan. Trả đúng một JSON ngắn theo schema {days:[{locationIds:[string]}]}. Mảng days phải có đúng số ngày yêu cầu; mỗi locationIds có tối đa maxStopsPerDay. Chỉ chép ID có trong candidateLocations; không tạo tên hay ID. Không lặp ID. Đặt focusId và keepIds trước, giữ selectedIds nếu phù hợp; bỏ dropIds và chọn ứng viên thay thế phù hợp cho similarIds. Phân bổ các điểm phù hợp nhất vào những ngày, ưu tiên gần nhau nếu tọa độ có sẵn. Không thêm trường nào khác, không giải thích, không markdown.';
const SYSTEM_ASSISTANT = 'Bạn là trợ lý du lịch PlanTravel. Chỉ dùng evidence và context trong input. Trả JSON thuần {inScope,intent,needsClarification,answer,sources:[{stableId,fields}],placeIds,missing}. Mỗi stableId trong sources và mỗi ID trong placeIds phải chép chính xác từ evidence; tuyệt đối không tạo, sửa hoặc thêm ID. Chỉ liệt kê nguồn thực sự có trong evidence. Không bịa giá, thời tiết, giờ mở cửa, tọa độ, tên địa điểm hoặc tuyến. Nếu evidence thiếu, nói rõ và hỏi ngắn gọn.';
const SYSTEM_ASSISTANT_TRIAGE = 'Phân tích câu hỏi mới nhất trước khi tra cứu. Trả JSON thuần {inScope, intent, place, date, hour, category, purpose, durationDays, missing}. intent thuộc weather, place, plan, system_help, out_of_scope, clarification. Chỉ trong phạm vi du lịch và cách dùng PlanTravel. Nhận diện ngữ nghĩa tiếng Việt tự nhiên, biến thể không dấu, lỗi gõ nhẹ và câu hỏi nối tiếp. Câu hỏi về mưa, nắng, nhiệt độ hoặc dự báo ở một nơi là weather và nằm trong phạm vi du lịch. Giải quyết ngày tương đối dựa trên trường today trong input. Câu mới rõ ràng được ưu tiên hơn context. Thiếu địa điểm/ngày cần thiết thì nêu missing; không tự tra cứu, bịa hoặc điền giả.';
const normalized = s => String(s || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();
const placeNames = locations.map(x => x.name);

function planRow(region, candidates, days, selected, focus, preference, limit, caseNo, revision = null) {
  const allowed = new Map(candidates.map(x => [x.id, x]));
  const excluded = new Set([...(revision?.dropIds || []), ...(revision?.similarIds || [])]);
  const ordered = [...(focus && allowed.has(focus) && !excluded.has(focus) ? [focus] : []),
    ...(revision?.keepIds || []).filter(id => allowed.has(id) && !excluded.has(id)),
    ...selected.filter(id => allowed.has(id) && id !== focus && !excluded.has(id)),
    ...candidates.map(x => x.id).filter(id => !selected.includes(id) && id !== focus && !excluded.has(id))];
  const stops = [...new Set(ordered)].slice(0, Math.min(ordered.length, days * limit));
  const dayBuckets = Array.from({ length: days }, () => []);
  stops.forEach((id, index) => dayBuckets[Math.floor(index / limit) % days].push(id));
  const outputDays = dayBuckets.map(ids => ({ locationIds: ids }));
  const selectedIds = selected.filter(id => !excluded.has(id));
  const input = { task: revision ? 'revision' : 'plan', region, days, departureTime: '08:00', travelerCount: 2, budget: null,
    preferences: [preference], maxStopsPerDay: limit, selectedIds, focusId: focus,
    ...(revision ? { currentPlan: { region: revision.currentPlan.region, days: revision.currentPlan.days.map((day, index) => ({ dayNumber: index + 1,
      items: day.locationIds.map(locationId => ({ locationId, locationName: allowed.get(locationId)?.name || null })) })) },
      keepIds: revision.keepIds, dropIds: revision.dropIds, similarIds: revision.similarIds, instruction: revision.instruction } : {}),
    candidateLocations: candidates.map(x => ({ id: x.id, name: x.name, category: x.category, subcategory: x.subcategory,
      description: x.description ? String(x.description).slice(0, 120) : null, tags: (x.tags || []).slice(0, 4), estimatedCost: x.estimatedCost, latitude: x.latitude, longitude: x.longitude,
      openingHours: x.openingHours })) };
  const output = { days: outputDays };
  return { messages: [{ role: 'system', content: SYSTEM_PLANNER }, { role: 'user', content: JSON.stringify(input) }, { role: 'assistant', content: JSON.stringify(output) }],
    metadata: { source: candidates.map(x => x.origin), stableIds: [...allowed.keys()], caseId: caseNo, syntheticPrompt: true, verifiedFacts: false } };
}

function assistantRow(location, preference, caseNo) {
  const question = preference === 'out_of_scope' ? 'Giải phương trình bậc hai giúp tôi.'
    : preference === 'weather' ? `Thời tiết ở ${location.name} thế nào?`
      : preference === 'clarify' ? 'Cuối tuần có phù hợp đi du lịch không?'
        : preference === 'system_help' ? 'Làm thế nào để thêm một địa điểm vào lịch trình PlanTravel?'
          : preference === 'context_override' ? `Không đi ${locations[0].name} nữa, hãy tư vấn ${location.name}.`
        : `Giới thiệu ${location.name} cho người thích ${preference}.`;
  const outOfScope = preference === 'out_of_scope';
  const weather = preference === 'weather';
  const clarify = preference === 'clarify';
  const help = preference === 'system_help';
  const answer = outOfScope ? 'Mình chỉ hỗ trợ du lịch và cách sử dụng PlanTravel.'
    : weather ? `Mình chưa có dữ liệu dự báo đã xác minh cho ${location.name}. Bạn cho biết ngày và giờ cụ thể để mình kiểm tra nguồn thời tiết?`
      : clarify ? 'Bạn muốn đi ở tỉnh/thành nào và vào ngày nào? Mình cần khu vực và thời gian để tra cứu phù hợp.'
        : help ? 'Mở kế hoạch trong PlanTravel, chọn ngày cần chỉnh, tìm địa điểm rồi bấm Thêm. Bản nháp chỉ đổi sau khi bạn xác nhận thao tác.'
        : `${location.description || location.name} Đây là mô tả trong dữ liệu PlanTravel; thông tin giờ mở cửa, chi phí và hoạt động hiện tại chưa được xác minh.`;
  const result = { inScope: !outOfScope, intent: outOfScope ? 'out_of_scope' : weather ? 'weather' : clarify ? 'clarification' : help ? 'system_help' : 'place',
    needsClarification: weather || clarify, answer, sources: !outOfScope && !weather && !clarify && !help ? [{ stableId: location.id, fields: ['name', 'description', 'tags'] }] : [],
    placeIds: !outOfScope && !weather && !clarify && !help ? [location.id] : [], missing: weather ? ['date', 'weather_source'] : clarify ? ['region', 'date'] : !help && !outOfScope ? ['openingHours', 'verifiedCost'] : [] };
  const user = { task: 'assistant', question, context: preference === 'context_override' ? { place: locations[0].name, history: [{ role: 'user', text: `Tư vấn ${locations[0].name}` }] } : {}, limitedHistory: [], latestMessageOverridesHistory: true,
    evidence: !outOfScope && !weather && !clarify && !help ? [{ stableId: location.id, name: location.name, region: location.region,
      description: location.description, tags: location.tags, estimatedCost: location.estimatedCost, openingHours: null }] : [] };
  return { messages: [{ role: 'system', content: SYSTEM_ASSISTANT }, { role: 'user', content: JSON.stringify(user) }, { role: 'assistant', content: JSON.stringify(result) }],
    metadata: { source: location?.origin || null, stableIds: location ? [location.id] : [], caseId: caseNo, syntheticPrompt: true, verifiedFacts: false } };
}

function assistantTriageRow(kind, location, caseNo, variant) {
  const today = new Date(Date.UTC(2026, 0, 1 + (caseNo % 300))).toISOString().slice(0, 10);
  const next = new Date(`${today}T00:00:00Z`); next.setUTCDate(next.getUTCDate() + 1);
  const nextDay = next.toISOString().slice(0, 10);
  const name = location.name;
  const asks = {
    weather: [`Ngày mai ${name} có mưa không?`, `Xem giúp mình thời tiết ở ${name} vào ngày mai.`, `Mai đi ${name} trời có nắng không?`, `Ở ${name} ngày mai nhiệt độ thế nào?`, `ngay mai ${name} co mua ko`],
    weatherMissingPlace: ['Ngày mai thời tiết thế nào?', 'Mai có mưa không?', 'Cho mình hỏi ngày mai trời ra sao?', 'Thời tiết mai thế nào vậy?'],
    weatherMissingDate: [`Thời tiết ở ${name} thế nào?`, `Ở ${name} có mưa không?`, `Kiểm tra dự báo ${name} giúp mình.`, `Nhiệt độ tại ${name} ra sao?`],
    outOfScope: ['Giải phương trình bậc hai giúp tôi.', 'Viết email xin nghỉ phép.', 'Ai thắng trận bóng tối qua?', 'Cách sửa lỗi máy in là gì?', 'Tạo một bài thơ về mùa xuân.'],
    place: [`Tìm địa điểm phù hợp sở thích ${prefs[variant % prefs.length]} ở ${name}.`, `Có gì đáng tham quan tại ${name}?`, `Gợi ý điểm đến ${name} cho người thích ${prefs[variant % prefs.length]}.`],
    plan: [`Lên lịch đi ${name} trong ${1 + variant % 5} ngày.`, `Tạo kế hoạch du lịch ${name} cho ${1 + variant % 4} người trong ${1 + variant % 4} ngày.`],
    help: ['Làm thế nào để thêm một địa điểm vào kế hoạch PlanTravel?', 'Cách lưu bản nháp lịch trình trong PlanTravel?', 'Tôi chỉnh ngày đi trong PlanTravel ở đâu?'],
    followUp: ['Ở đó ngày mai có mưa không?', 'Còn ngày mai thì sao?', 'Cho mình xem dự báo ở đó nhé.']
  };
  const keys = ['weather', 'weatherMissingPlace', 'weatherMissingDate', 'outOfScope', 'place', 'plan', 'help', 'followUp'];
  const selected = kind || keys[variant % keys.length];
  const question = asks[selected][Math.floor(variant / keys.length) % asks[selected].length];
  const weather = selected.startsWith('weather');
  const noPlace = selected === 'weatherMissingPlace' || selected === 'outOfScope';
  const outOfScope = selected === 'outOfScope';
  const contextual = selected === 'followUp';
  const place = noPlace || selected === 'help' ? null : name;
  const date = selected === 'weather' || contextual ? nextDay : selected === 'weatherMissingPlace' ? nextDay : null;
  const intent = outOfScope ? 'out_of_scope' : weather || contextual ? 'weather' : selected === 'place' ? 'place' : selected === 'plan' ? 'plan' : 'system_help';
  const durationMatch = selected === 'plan' ? question.match(/(\d+)\s*ngày/i) : null;
  const output = { inScope: !outOfScope, intent, place, date, hour: null, category: null, purpose: null,
    durationDays: durationMatch ? Number(durationMatch[1]) : null,
    missing: outOfScope ? [] : selected === 'weatherMissingPlace' ? ['place'] : selected === 'weatherMissingDate' ? ['date'] : [] };
  const context = contextual ? { place: name, date: null, history: [{ role: 'assistant', text: `Bạn từng hỏi về ${name}.` }] } : {};
  const user = { task: 'assistant_triage', question, context, today, limitedHistory: [], latestMessageOverridesHistory: true, evidence: [] };
  return { messages: [{ role: 'system', content: SYSTEM_ASSISTANT_TRIAGE }, { role: 'user', content: JSON.stringify(user) }, { role: 'assistant', content: JSON.stringify(output) }],
    metadata: { source: location?.origin || 'synthetic_semantics', stableIds: location ? [location.id] : [], caseId: caseNo, syntheticPrompt: true, verifiedFacts: false } };
}

function rankerExample(location, candidates, caseNo) {
  const interests = { nature: 'thiên nhiên', adventure: 'mạo hiểm', relax: 'nghỉ dưỡng', culture: 'văn hóa', food: 'ẩm thực', shopping: 'mua sắm', nightlife: 'buổi tối', photography: 'chụp ảnh', beach: 'biển', mountain: 'núi' };
  const tags = (location.tags || []).map(tag => interests[String(tag).toLowerCase()] || String(tag));
  const needs = [...new Set([...tags, location.category, location.subcategory].filter(Boolean))];
  const need = needs.length ? needs[caseNo % needs.length] : 'tham quan';
  const forms = [
    `Tìm địa điểm ở ${location.region || location.city || ''} phù hợp ${need}`,
    `Gợi ý ${need} tại ${location.region || location.city || ''}`,
    `Nơi nào ở ${location.region || location.city || ''} có ${need}?`,
    `${location.name} ${need} ${location.region || location.city || ''}`,
    `Tôi muốn ${need}, tìm giúp quanh ${location.region || location.city || ''}`,
    `Địa điểm ${location.category || 'tham quan'} cho người thích ${need} ở ${location.region || location.city || ''}`
  ];
  const baseQuery = forms[caseNo % forms.length].replace(/\s+/g, ' ').trim();
  const estimatedCost = Number(location.estimatedCost);
  const budget = Number.isFinite(estimatedCost) && estimatedCost > 0 && caseNo % 4 === 0
    ? Math.ceil(estimatedCost * (caseNo % 2 ? 1.05 : 1.25)) : null;
  const query = budget == null ? baseQuery : `${baseQuery}; ngân sách tối đa ${budget} VND`;
  const text = [location.name, location.region, location.city, location.province, location.category, location.subcategory,
    location.description, ...(location.tags || []), estimatedCost > 0 ? `chi phí tham khảo ${estimatedCost} VND` : null].filter(Boolean).join('. ');
  const alternatives = candidates.filter(row => row.id !== location.id);
  const negative = alternatives.length ? alternatives.slice(caseNo % alternatives.length).concat(alternatives.slice(0, caseNo % alternatives.length)).slice(0, 32) : [];
  return { query, positive: { id: location.id, text }, candidates: negative.map(row => ({ id: row.id,
    text: [row.name, row.region, row.city, row.province, row.category, row.subcategory, row.description, ...(row.tags || []), Number(row.estimatedCost) > 0 ? `chi phí tham khảo ${row.estimatedCost} VND` : null].filter(Boolean).join('. ') })),
    metadata: { stableId: location.id, source: location.origin || 'database', needs: [need], maxBudget: budget, syntheticPrompt: true, verifiedFacts: false, caseId: caseNo } };
}

function datasetSplit(id) {
  const index = locations.findIndex(location => location.id === id);
  return index < trainEnd ? 'train' : index < validationEnd ? 'validation' : 'test';
}
const planData = { train: [], validation: [], test: [] };
const assistantData = { train: [], validation: [], test: [] };
const rankData = { train: [], validation: [], test: [] };
let caseNo = 0;
const prefs = ['văn hóa', 'thiên nhiên', 'chụp ảnh', 'đi bộ nhẹ', 'gia đình', 'tiết kiệm', 'nghỉ dưỡng', 'ẩm thực'];
const expandedPrefs = [...prefs, 'ngắm cảnh', 'bảo tàng', 'kiến trúc', 'địa chất', 'đường phố', 'yên tĩnh', 'hoạt động ngoài trời', 'trải nghiệm địa phương', 'phù hợp trẻ em', 'đi cùng người lớn tuổi', 'ít đi bộ', 'chụp phong cảnh', 'lịch trình thư thả', 'khám phá lịch sử', 'đi trong ngày', 'không gian xanh'];
for (const location of locations) {
  const split = datasetSplit(location.id);
  for (const pref of prefs) {
    caseNo++;
    assistantData[split].push(assistantRow(location, pref, caseNo));
  }
}
const planGroups = new Map();
for (const location of locations) {
  const key = location.region || location.city || location.province || 'Khu vực chưa xác định';
  if (!planGroups.has(key)) planGroups.set(key, []);
  planGroups.get(key).push(location);
}
for (const [region, group] of planGroups) {
  for (const split of ['train', 'validation', 'test']) {
    const candidates = group.filter(location => datasetSplit(location.id) === split).slice(0, 4);
    if (!candidates.length) continue;
    const days = candidates.length >= 4 ? 2 : 1;
    const limit = Math.min(4, candidates.length);
    const selected = candidates.map(location => location.id);
    for (const focusLocation of candidates) for (const pref of candidates.length > 1 ? prefs : prefs.slice(0, 3)) {
      caseNo++;
      planData[split].push(planRow(region, candidates, days, selected, focusLocation.id, pref, limit, caseNo));
      if (planData[split].length >= 600) break;
    }
    if (candidates.length > 1) {
      const baseline = JSON.parse(planRow(region, candidates, days, selected, candidates[0].id, prefs[0], limit, caseNo).messages[2].content);
      const revision = { currentPlan: baseline, keepIds: [candidates[0].id], dropIds: [candidates[1].id],
        similarIds: candidates.length > 2 ? [candidates[2].id] : [], instruction: `Giữ ${candidates[0].name}, bỏ ${candidates[1].name}, tìm địa điểm tương tự trong ứng viên.` };
      caseNo++;
      planData[split].push(planRow(region, candidates, days, selected, candidates[0].id, 'ưu tiên giữ và thay thế điểm phù hợp', limit, caseNo, revision));
    } else {
      const only = candidates[0];
      const baseline = JSON.parse(planRow(region, candidates, 1, [only.id], only.id, prefs[0], 1, caseNo).messages[2].content);
      const revision = { currentPlan: baseline, keepIds: [only.id], dropIds: [], similarIds: [], instruction: `Giữ ${only.name} trong bản nháp mới.` };
      caseNo++;
      planData[split].push(planRow(region, candidates, 1, [only.id], only.id, 'giữ địa điểm đã chọn', 1, caseNo, revision));
    }
  }
}
for (const split of ['train', 'validation', 'test']) {
  const representative = locations.find(location => datasetSplit(location.id) === split);
  if (!representative) continue;
  for (const pref of ['out_of_scope', 'weather', 'clarify', 'system_help', 'context_override']) {
    caseNo++;
    assistantData[split].push(assistantRow(representative, pref, caseNo));
  }
}

const splitTargets = { train: 7700, validation: 1650, test: 1650 };
const regionPools = new Map();
for (const row of locations) {
  const key = `${datasetSplit(row.id)}|${row.region || row.city || row.province || 'unknown'}`;
  if (!regionPools.has(key)) regionPools.set(key, []);
  regionPools.get(key).push(row);
}
for (const split of ['train', 'validation', 'test']) {
  const pools = [...regionPools.entries()].filter(([key]) => key.startsWith(`${split}|`)).map(([, rows]) => rows);
  if (!pools.length) throw new Error(`No planner seed locations in ${split}`);
  let ordinal = 0;
  while (planData[split].length < splitTargets[split]) {
    const pool = pools[ordinal % pools.length];
    const candidateCount = Math.min(pool.length, 4);
    const candidates = Array.from({ length: candidateCount }, (_, i) => pool[(ordinal + i) % pool.length]);
    const selected = candidates.filter((_, i) => (i + ordinal) % 3 !== 0).map(row => row.id);
    if (!selected.length) selected.push(candidates[0].id);
    const focus = candidates[ordinal % candidates.length].id;
    const days = 1 + (ordinal % 5);
    const limit = Math.min(candidates.length, 1 + (Math.floor(ordinal / 3) % 4));
    const pref = expandedPrefs[ordinal % expandedPrefs.length];
    const region = candidates[0].region || candidates[0].city || candidates[0].province || 'Khu vực chưa xác định';
    let revision = null;
    if (ordinal % 5 === 0 && candidates.length > 1) {
      const baseline = JSON.parse(planRow(region, candidates, days, selected, focus, pref, limit, caseNo).messages[2].content);
      revision = { currentPlan: baseline, keepIds: [focus], dropIds: [candidates[1].id],
        similarIds: candidates.length > 2 ? [candidates[2].id] : [], instruction: `Giữ ${candidates[0].name}, bỏ ${candidates[1].name}, và tạo lịch nháp mới.` };
    }
    caseNo++;
    planData[split].push(planRow(region, candidates, days, selected, focus, pref, limit, caseNo, revision));
    ordinal++;
  }
  const splitLocations = locations.filter(row => datasetSplit(row.id) === split);
  if (!splitLocations.length) throw new Error(`No assistant seed locations in ${split}`);
  let assistantOrdinal = 0;
  const kinds = ['weather', 'weatherMissingPlace', 'weatherMissingDate', 'outOfScope', 'place', 'plan', 'help', 'followUp'];
  while (assistantData[split].length < splitTargets[split]) {
    const location = splitLocations[assistantOrdinal % splitLocations.length];
    if (assistantOrdinal % 2 === 0) {
      const kind = kinds[Math.floor(assistantOrdinal / 2) % kinds.length];
      assistantData[split].push(assistantTriageRow(kind, location, ++caseNo, assistantOrdinal));
    } else {
      const answerKinds = ['out_of_scope', 'weather', 'clarify', 'system_help', 'context_override', ...expandedPrefs];
      const preference = answerKinds[Math.floor(assistantOrdinal / 2) % answerKinds.length];
      const row = assistantRow(location, preference, ++caseNo);
      const user = JSON.parse(row.messages[1].content);
      const prefix = ['Giúp mình với: ', 'Mình đang lên kế hoạch và muốn hỏi: ', 'Cho mình hỏi nhé, ', 'Tư vấn giúp mình: '][assistantOrdinal % 4];
      user.question = prefix + user.question;
      row.messages[1].content = JSON.stringify(user);
      assistantData[split].push(row);
    }
    assistantOrdinal++;
  }
}

function rankerSplit(location) {
  let hash = 2166136261;
  for (const char of location.id) { hash ^= char.codePointAt(0); hash = Math.imul(hash, 16777619); }
  const bucket = (hash >>> 0) % 100;
  return bucket < 70 ? 'train' : bucket < 85 ? 'validation' : 'test';
}
const rankerPools = Object.fromEntries(['train', 'validation', 'test'].map(split => [split, rankLocations.filter(row => rankerSplit(row) === split)]));
for (const split of ['train', 'validation', 'test']) {
  const pool = rankerPools[split];
  if (!pool.length) throw new Error(`No location records assigned to ranker ${split}`);
  let ordinal = 0;
  while (rankData[split].length < splitTargets[split]) {
    rankData[split].push(rankerExample(pool[ordinal % pool.length], pool, ordinal));
    ordinal++;
  }
}

function checkRows(rows, name) {
  for (const row of rows) {
    const user = JSON.parse(row.messages[1].content);
    const output = JSON.parse(row.messages[2].content);
    const allowed = new Set((user.candidateLocations || user.evidence || []).map(x => x.id || x.stableId));
    const ids = name === 'planner' ? output.days.flatMap(d => d.locationIds) : (output.placeIds || []);
    if (ids.some(id => !allowed.has(id))) throw new Error(`${name} generated an ID absent from its input`);
    if (name === 'planner' && output.days.some(day => day.locationIds.length > user.maxStopsPerDay)) throw new Error('daily stop limit exceeded');
  }
}
for (const name of ['planner', 'assistant']) {
  const sets = name === 'planner' ? planData : assistantData;
  for (const [split, rows] of Object.entries(sets)) {
    for (const row of rows) checkRows([row], name);
    const out = path.join(root, 'datasets', `${name}_${split}.jsonl`);
    fs.writeFileSync(out, rows.map(row => JSON.stringify(row)).join('\n') + (rows.length ? '\n' : ''), 'utf8');
  }
}
for (const [split, rows] of Object.entries(rankData)) fs.writeFileSync(path.join(root, 'datasets', `ranker_${split}.jsonl`), rows.map(x => JSON.stringify(x)).join('\n') + (rows.length ? '\n' : ''), 'utf8');
const planAssistantIds = new Set(locations.map(row => row.id));
const sourceRows = rankLocations.map(row => ({ ...row,
  planAssistantSplit: planAssistantIds.has(row.id) ? datasetSplit(row.id) : null,
  rankerSplit: rankerSplit(row) }));
fs.writeFileSync(path.join(root, 'datasets', 'source_locations.json'), JSON.stringify(sourceRows, null, 2) + '\n', 'utf8');
fs.writeFileSync(path.join(root, 'datasets', 'DATASET_CARD.md'), `# PlanTravel AI v2 datasets\n\n## Source\n\nThe generator uses ${rankLocations.length} exported real location rows for ranker pairs when a DB export exists. Planner and assistant prompts use a balanced sample of ${locations.length} project locations to keep each context compact. Stable IDs come from external_id or db_<numeric-id>.\n\n## Splits and provenance\n\nEach task has 11,000 examples: train ${splitTargets.train}, validation ${splitTargets.validation}, test ${splitTargets.test}. Location IDs are isolated by split; ranker records use deterministic ID hashing over the full DB export. Synthetic prompts and labels are derived from actual project location records. Generated answers are not user itineraries or verified travel advice. Need terms for ranker derive from location tags/category/description, while missing fields remain unknown.\n\n## Known unknowns\n\nLocation records may not provide complete opening hours, verified route times, forecast data, or broad food/accommodation coverage. Those outputs remain null or say they need verification. Image bytes are not in the training dataset; image search requires a separate CLIP index with at least 25 distinct location IDs.\n`, 'utf8');
console.log(JSON.stringify({locations: locations.length, rankLocations: rankLocations.length, planner: Object.fromEntries(Object.entries(planData).map(([k,v])=>[k,v.length])), assistant: Object.fromEntries(Object.entries(assistantData).map(([k,v])=>[k,v.length])), ranker: Object.fromEntries(Object.entries(rankData).map(([k,v])=>[k,v.length]))}, null, 2));
