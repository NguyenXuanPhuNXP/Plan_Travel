import axios from 'axios';
import { Prisma } from '@prisma/client';
import prisma from '../config/db.js';

const AI_V2_URL = process.env.AI_V2_URL || 'http://127.0.0.1:8002';
const publicCountryFilter = { OR: [{ country: 'Vietnam' }, { country: null }] };
const norm = value => String(value || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().trim();
const stableId = row => String(row.external_id || `db_${row.id}`);
function isMealLocation(row) {
  const type = norm([row?.category, row?.subcategory].join(' '));
  return /restaurant|fast.?food|food.?court|catering|food/.test(type) && !/cafe|coffee|bar\b|pub\b/.test(type);
}

function isRestLocation(row) {
  const type = norm([row?.category, row?.subcategory].join(' '));
  return /(?:^|[. ,])(?:park|garden|spa|wellness|cafe|coffee)(?:$|[. ,])/.test(type);
}

function mergeRankedRows(...groups) {
  const merged = new Map();
  for (const row of groups.flat()) {
    const id = String(row.id);
    const previous = merged.get(id);
    if (!previous || Number(row.aiScore) > Number(previous.aiScore)) merged.set(id, row);
  }
  return [...merged.values()].sort((a, b) => Number(b.aiScore) - Number(a.aiScore));
}

function applyScheduleWindow(item, role) {
  const windows = {
    lunch: { notBeforeTime: '11:30', latestStartTime: '13:00', scheduleSlot: 'lunch', durationMinutes: 60, label: 'Ăn trưa' },
    dinner: { notBeforeTime: '17:30', latestStartTime: '19:30', scheduleSlot: 'dinner', durationMinutes: 60, label: 'Ăn tối' },
    rest: { notBeforeTime: '14:00', latestStartTime: '15:30', scheduleSlot: 'rest', durationMinutes: 60, label: 'Nghỉ ngơi' }
  };
  const window = windows[role];
  if (!window) return item;
  const note = String(item.note || '').trim();
  const hasGenericScheduleNote = /khung giờ tham khảo|giờ mở cửa.*xác minh|thời lượng thực tế.*xác minh/i.test(note);
  return { ...item, ...window, note: !note || hasGenericScheduleNote
    ? `${window.label} tại ${item.locationName || item.location?.name || 'địa điểm này'}; khung giờ đề xuất, cần xác minh giờ mở cửa.`
    : note };
}

export function completePlanDailyRhythm(plan, rankedRows, { maxStopsPerDay = 8, protectedIds = [] } = {}) {
  const dailyLimit = Math.max(1, Math.min(20, Number(maxStopsPerDay) || 8));
  const protectedSet = new Set(protectedIds.map(String));
  const days = (plan?.days || []).map(day => ({ ...day, items: [...(day.items || [])] }));
  const usedIds = new Set(days.flatMap(day => day.items.map(item => String(item.locationId || item.location?.id || ''))));
  const ranked = [...rankedRows];
  const mealRows = ranked.filter(isMealLocation);
  const restRows = ranked.filter(row => isRestLocation(row) && !isAccommodationLocation(row));
  const attractionRows = ranked.filter(row => !isAccommodationLocation(row) && !isMealLocation(row) && !isRestLocation(row));
  const missing = new Set();

  const pick = (rows) => rows.find(row => !usedIds.has(String(row.id)) && row.latitude != null && row.longitude != null)
    || rows.find(row => !usedIds.has(String(row.id))) || null;
  const add = (day, row, role = null) => {
    if (!row || day.items.filter(item => !isAccommodationLocation(item)).length >= dailyLimit) return false;
    usedIds.add(String(row.id));
    let item = { locationId: row.id, locationName: row.name, location: row,
      note: null, travelMinutesToNext: null };
    if (role) item = applyScheduleWindow(item, role);
    day.items.push(item);
    return true;
  };

  for (const day of days) {
    const dayMissing = new Set();
    let mealsKept = 0, restsKept = 0;
    day.items = day.items.filter(item => {
      const row = item.location || item;
      const surplus = isMealLocation(row) ? ++mealsKept > 2 : isRestLocation(row) && ++restsKept > 1;
      if (!surplus || protectedSet.has(String(item.locationId))) return true;
      usedIds.delete(String(item.locationId));
      return false;
    });
    const activityCount = () => day.items.filter(item => !isAccommodationLocation(item)).length;
    const existingMealCount = day.items.filter(item => isMealLocation(item.location || item)).length;
    const existingRestCount = day.items.filter(item => isRestLocation(item.location || item) && !isMealLocation(item.location || item)).length;
    const target = Math.min(dailyLimit, 6);
    const mealSlotCount = dailyLimit >= 2 ? 2 : 1;
    const restSlotCount = dailyLimit >= 5 ? 1 : 0;
    const missingRoleCount = Math.max(0, mealSlotCount - Math.min(mealSlotCount, existingMealCount))
      + Math.max(0, restSlotCount - Math.min(restSlotCount, existingRestCount));
    const protectedCount = day.items.filter(item => protectedSet.has(String(item.locationId || item.location?.id || ''))).length;
    const existingCapacity = Math.max(protectedCount, target - missingRoleCount);
    while (activityCount() > existingCapacity) {
      let removeIndex = -1;
      for (let index = day.items.length - 1; index >= 0; index -= 1) {
        const item = day.items[index];
        const id = String(item.locationId || item.location?.id || '');
        if (protectedSet.has(id) || isAccommodationLocation(item) || isMealLocation(item.location || item) || isRestLocation(item.location || item)) continue;
        removeIndex = index;
        break;
      }
      if (removeIndex < 0) break;
      usedIds.delete(String(day.items[removeIndex].locationId || day.items[removeIndex].location?.id || ''));
      day.items.splice(removeIndex, 1);
    }
    const existingMeals = day.items.filter(item => isMealLocation(item.location || item)).slice(0, 2);
    for (const [index, role] of ['lunch', 'dinner'].entries()) {
      const item = existingMeals[index];
      if (!item) continue;
      const itemIndex = day.items.indexOf(item);
      day.items[itemIndex] = applyScheduleWindow(item, role);
    }
    const requiredMealSlots = dailyLimit >= 2 ? ['lunch', 'dinner'] : ['lunch'];
    const rolesPresent = new Set(day.items.map(item => item.scheduleSlot).filter(Boolean));
    for (const role of requiredMealSlots) {
      if (rolesPresent.has(role)) continue;
      if (activityCount() >= dailyLimit || !add(day, pick(mealRows), role)) { missing.add('meal'); dayMissing.add('meal'); }
    }

    const existingRest = day.items.find(item => isRestLocation(item.location || item) && !isMealLocation(item.location || item));
    if (dailyLimit >= 5 && !existingRest && !rolesPresent.has('rest')) {
      if (activityCount() >= dailyLimit || !add(day, pick(restRows), 'rest')) { missing.add('rest'); dayMissing.add('rest'); }
    } else if (existingRest && !existingRest.scheduleSlot) {
      Object.assign(existingRest, applyScheduleWindow(existingRest, 'rest'));
    }

    const targetAttractions = Math.max(0, target - requiredMealSlots.length - (dailyLimit >= 5 ? 1 : 0));
    const currentAttractions = () => day.items.filter(item => !isAccommodationLocation(item) && !isMealLocation(item.location || item) && !isRestLocation(item.location || item)).length;
    while (activityCount() < target && currentAttractions() < targetAttractions) {
      const candidate = pick(attractionRows);
      if (!add(day, candidate)) break;
    }
    day.rhythmWarnings = [...dayMissing].map(kind => kind === 'meal'
      ? 'Chưa có đủ quán ăn phù hợp trong dữ liệu để xếp đủ bữa trưa và tối.'
      : 'Chưa tìm thấy địa điểm nghỉ ngơi phù hợp trong dữ liệu cho khung 14:00–16:30.');
  }

  const lodging = ranked.filter(row => isAccommodationLocation(row) && row.autoPlanEligible !== false && row.lodgingEvidence !== false && row.latitude != null && row.longitude != null);
  const distance = (a,b) => {
    if (a?.latitude == null || a?.longitude == null || b?.latitude == null || b?.longitude == null) return Infinity;
    const rad = x => Number(x)*Math.PI/180;
    const lat1=rad(a.latitude),lat2=rad(b.latitude);
    const h=Math.sin((lat2-lat1)/2)**2+Math.cos(lat1)*Math.cos(lat2)*Math.sin(rad(Number(b.longitude)-Number(a.longitude))/2)**2;
    return 12742*Math.asin(Math.min(1,Math.sqrt(h)));
  };
  for(let index=0;index<days.length-1;index++){
    const day=days[index];
    if(day.items.some(isAccommodationLocation))continue;
    const anchors=day.items.filter(item=>!isAccommodationLocation(item)).map(item=>item.location||item);
    const next=days[index+1].items.find(item=>!isAccommodationLocation(item))?.location;
    const options=lodging.map(row=>({row,km:anchors.reduce((sum,a)=>sum+distance(a,row),0)/Math.max(1,anchors.length)}))
      .filter(x=>Number.isFinite(x.km)&&x.km<=25)
      .sort((a,b)=>(a.km+Math.min(distance(a.row,next),25)*0.25)-(b.km+Math.min(distance(b.row,next),25)*0.25)||Number(b.row.aiScore)-Number(a.row.aiScore));
    const stay=options[0]?.row;
    if(!stay){day.rhythmWarnings.push('Chưa có nơi lưu trú phù hợp gần tuyến; cần chọn nơi nghỉ qua đêm.');missing.add('accommodation');continue;}
    day.items.push({locationId:stay.id,locationName:stay.name,location:{...stay,estimatedCost:null},scheduleSlot:'overnight',label:'Nghỉ qua đêm',
      note:'Đề xuất nghỉ qua đêm; chưa xác minh phòng trống, giá phòng và giờ nhận phòng. Cần liên hệ trước khi đặt.',
      durationMinutes:480,accommodationNights:1,travelMinutesToNext:null});
  }
  return { ...plan, days, dailyRhythmMissing: [...missing] };
}

function isAccommodationLocation(item) {
  return /hotel|hostel|resort|homestay|guest.?house|accommodation|khach san|nha nghi|luu tru/.test(
    norm([item?.locationName, item?.location?.name, item?.location?.category, item?.category].join(' ')));
}

function serialize(row) {
  const tags = Array.isArray(row.tags) ? row.tags : (typeof row.tags === 'string' ? (() => { try { return JSON.parse(row.tags); } catch { return []; } })() : []);
  return { id: String(row.id), stableId: stableId(row), externalId: row.external_id || null, name: row.name,
    address: row.address, region: row.region, city: row.city, province: row.province, district: row.district,
    category: row.category, subcategory: row.subcategory, description: row.description, tags,
    autoPlanEligible: row.raw_json?.classificationReview?.autoPlanEligible !== false,
    lodgingEvidence: Boolean(row.raw_json?.classificationReview?.status === 'verified' || ['website','phone','contact:website','contact:phone'].some(key => row.raw_json?.properties?.datasource?.raw?.[key])),
    estimatedCost: row.estimated_cost == null || Number(row.estimated_cost) <= 0 ? null : Number(row.estimated_cost),
    latitude: row.latitude == null ? null : Number(row.latitude), longitude: row.longitude == null ? null : Number(row.longitude),
    openingHours: row.raw_json?.properties?.opening_hours || row.raw_json?.properties?.openingHours || row.raw_json?.opening_hours || row.raw_json?.openingHours || null,
    rating: row.rating == null ? null : Number(row.rating), imageUrl: row.image_url || null,
    suggestedDuration: row.suggested_duration || null, rank: row.rank == null ? null : Number(row.rank),
    reviewCount: row.review_count == null ? null : Number(row.review_count) };
}

async function queryLocations({ region = '', ids = [], query = '', limit = 300 } = {}) {
  const where = [publicCountryFilter];
  if (ids.length) where.push({ id: { in: [...new Set(ids.map(String))].filter(x => /^\d+$/.test(x)).map(BigInt) } });
  else if (region || query) {
    const terms = [...new Set([region, query].map(x => String(x || '').trim()).filter(Boolean))].slice(0, 4);
    for (const term of terms) where.push({ OR: [{ name: { contains: term } }, { address: { contains: term } }, { city: { contains: term } }, { district: { contains: term } }, { province: { contains: term } }, { region: { contains: term } }, { category: { contains: term } }, { subcategory: { contains: term } }] });
  }
  const rows = await prisma.locations.findMany({ where: { AND: where }, select: {
    id: true, external_id: true, name: true, address: true, country: true, province: true, city: true, district: true,
    region: true, category: true, subcategory: true, description: true, estimated_cost: true, suggested_duration: true,
    raw_json: true, latitude: true, longitude: true, image_url: true, rating: true, tags: true,
    updated_at: true
  }, orderBy: [{ updated_at: 'desc' }, { id: 'desc' }], take: Math.max(1, Math.min(Number(limit) || 300, 500)) });
  if (!rows.length) return [];
  const idsForRank = rows.map(x => x.id);
  const ranks = await prisma.$queryRaw`SELECT location_id, rank_position FROM location_ranks WHERE location_id IN (${Prisma.join(idsForRank)})`;
  const rankMap = new Map((ranks || []).map(row => [String(row.location_id), Number(row.rank_position)]));
  const reviewRows = await prisma.$queryRaw`SELECT location_id, AVG(rating) AS average_rating, COUNT(*) AS review_count FROM reviews WHERE is_hidden = 0 AND location_id IN (${Prisma.join(idsForRank)}) GROUP BY location_id`;
  const reviewMap = new Map((reviewRows || []).map(row => [String(row.location_id), { average: row.average_rating == null ? null : Number(row.average_rating), count: Number(row.review_count) }]));
  return rows.map(row => {
    const review = reviewMap.get(String(row.id));
    return serialize({ ...row, rank: rankMap.get(String(row.id)) ?? null, review_count: review?.count ?? null, rating: review?.average ?? row.rating });
  });
}

async function rankRows(query, rows, options = {}) {
  if (!rows.length) return [];
  const needs = Array.isArray(options.needs) ? options.needs.filter(value => typeof value === 'string').slice(0, 30) : [];
  const requestedBudget = options.budget == null || options.budget === '' ? null : Number(options.budget);
  const budget = requestedBudget != null && Number.isFinite(requestedBudget) && requestedBudget >= 0 ? requestedBudget : null;
  try {
    const { data } = await axios.post(`${AI_V2_URL}/places/rank`, { query, candidates: rows.map(row => ({ ...row, id: row.stableId })), limit: options.limit || 30, region: options.region || null, category: options.category || null, anchor: options.anchor || null, needs, maxBudget: budget }, { timeout: 25000 });
    const byStableId = new Map(rows.map(row => [row.stableId, row]));
    return (data.results || []).map(item => ({ ...byStableId.get(String(item.id)) , aiScore: item.score, aiReason: item.reason }))
      .filter(item => item.id).slice(0, options.limit || 30);
  } catch (error) {
    const queryText = norm(query);
    return rows.map(row => {
      const haystack = norm([row.name, row.category, row.subcategory, row.region, row.city, row.province, row.description, ...row.tags].join(' '));
      const terms = queryText.split(/\s+/).filter(word => word.length > 2);
      const lexical = terms.length ? terms.filter(term => haystack.includes(term)).length / terms.length : 0;
      const rank = row.rank ? 1 / (1 + row.rank / 20) : 0;
      const rating = row.rating ? Number(row.rating) / 5 : 0;
      const normalizedNeeds = needs.map(norm).filter(Boolean);
      const needFit = normalizedNeeds.length ? normalizedNeeds.filter(need => haystack.includes(need)).length / normalizedNeeds.length : null;
      const budgetFit = budget == null || row.estimatedCost == null ? null : Number(row.estimatedCost) <= budget ? 1 : budget / Math.max(1, Number(row.estimatedCost));
      const components = [[0.7, lexical], [0.1, rank], [0.05, rating], ...(needFit == null ? [] : [[0.1, needFit]]), ...(budgetFit == null ? [] : [[0.05, budgetFit]])];
      const aiScore = components.reduce((sum, [weight, value]) => sum + weight * value, 0) / components.reduce((sum, [weight]) => sum + weight, 0);
      return { ...row, aiScore, aiReason: normalizedNeeds.length || budget != null
        ? 'Xếp hạng dự phòng theo mức khớp nhu cầu, ngân sách có dữ liệu, từ khóa, Rank location và đánh giá.'
        : 'Xếp hạng dự phòng theo từ khóa, Rank location và đánh giá có sẵn.' };
    }).sort((a, b) => b.aiScore - a.aiScore).slice(0, options.limit || 30);
  }
}

function byStableId(rows) { return new Map(rows.flatMap(row => [[row.stableId, row], [row.id, row]])); }
const categoryKeys = row => [row?.category, row?.subcategory].map(norm).filter(Boolean);
const isAccessibleCandidate = row => row.autoPlanEligible !== false && norm(row.subcategory) !== 'destination' && !categoryKeys(row).some(type => type.replace(/[\s-]+/g, '_').includes('no_access'));
const REVISION_STOP_WORDS = new Set(['cho', 'cua', 'va', 'voi', 'tai', 'mot', 'cac', 'nhung', 'nay', 'do', 'di', 'muon', 'tim', 'thay', 'them', 'bo', 'giu', 'lai', 'tuong', 'tu', 'phu', 'hop', 'uu', 'tien', 'dia', 'diem', 'lich', 'trinh']);

function revisionNeedFit(row, needs) {
  const terms = [...new Set(needs.flatMap(value => norm(value).split(/[^\p{L}\p{N}]+/u)))]
    .filter(term => term.length > 2 && !REVISION_STOP_WORDS.has(term));
  if (!terms.length) return 0;
  const haystack = norm([row.name, row.category, row.subcategory, row.description, ...(row.tags || [])].join(' '));
  return terms.filter(term => haystack.includes(term)).length / terms.length;
}

function scoreRevisionCandidates(rows, { needs = [], similarRows = [], droppedRows = [], addedIds = [], currentIds = [], avoidCurrent = false } = {}) {
  const similarTypes = new Set(similarRows.flatMap(categoryKeys));
  const droppedTypes = new Set(droppedRows.flatMap(categoryKeys));
  const added = new Set(addedIds.map(String));
  const current = new Set(currentIds.map(String));
  return rows.map((row, index) => {
    const types = categoryKeys(row);
    const similarType = types.some(type => similarTypes.has(type));
    const droppedType = types.some(type => droppedTypes.has(type));
    const needFit = revisionNeedFit(row, needs);
    const adjustments = [];
    let score = Number(row.aiScore) || 0;
    if (added.has(String(row.id))) { score += 0.25; adjustments.push('Địa điểm mới được thêm vào bản xem trước.'); }
    if (similarType) {
      score += 0.12 + 0.12 * needFit;
      adjustments.push('Cùng loại với điểm được đánh dấu tương tự; cộng điểm theo mức khớp nhu cầu.');
    }
    if (droppedType) { score -= 0.16; adjustments.push('Giảm điểm vì cùng loại với điểm người dùng đã bỏ.'); }
    if (avoidCurrent && current.has(String(row.id)) && !added.has(String(row.id))) {
      score -= 0.16;
      adjustments.push('Giảm điểm để bản mới có thay đổi so với lịch hiện tại.');
    }
    return { ...row, aiScore: Math.max(0, Math.min(1, score)), aiReason: [row.aiReason, ...adjustments].filter(Boolean).join(' '), _revisionOrder: index };
  }).sort((a, b) => b.aiScore - a.aiScore || a._revisionOrder - b._revisionOrder)
    .map(({ _revisionOrder, ...row }) => row);
}

function prioritizeRevisionCandidates(rows, requiredIds, limit = 100, tailIds = []) {
  const required = new Set(requiredIds.map(String));
  const tail = new Set(tailIds.map(String));
  const present = new Set(rows.filter(row => required.has(String(row.stableId))).map(row => String(row.stableId)));
  if (present.size < required.size) throw { status: 422, code: 'REVISION_LOCATION_NOT_FOUND', message: 'Một địa điểm được giữ, tìm tương tự hoặc thêm mới không còn trong dữ liệu PlanTravel.' };
  const mustInclude = rows.filter(row => required.has(String(row.stableId)) && !tail.has(String(row.stableId)));
  const mustIncludeAtEnd = rows.filter(row => required.has(String(row.stableId)) && tail.has(String(row.stableId)));
  if (mustInclude.length + mustIncludeAtEnd.length > limit) throw { status: 422, code: 'REVISION_SELECTION_LIMIT', message: 'Có quá nhiều địa điểm được giữ hoặc thêm mới cho một bản xem trước.' };
  const selected = new Set([...mustInclude, ...mustIncludeAtEnd].map(row => String(row.stableId)));
  const other = rows.filter(row => !selected.has(String(row.stableId)));
  const room = limit - mustInclude.length - mustIncludeAtEnd.length;
  return [...mustInclude, ...other.slice(0, room), ...mustIncludeAtEnd];
}

function ensureRevisionDiffers(newPlan, currentPlan, ranked, keepIds = []) {
  const oldDays = (currentPlan?.days || []).map(day => (day.items || []).map(item => String(item.locationId || item.location?.id || '')));
  const nextDays = (newPlan?.days || []).map(day => (day.items || []).map(item => String(item.locationId || item.location?.id || '')));
  if (!oldDays.length) return newPlan;
  const oldIds = new Set(oldDays.flat());
  const usedIds = new Set(nextDays.flat());
  const kept = new Set(keepIds.map(String));
  const replaceableCount = [...oldIds].filter(id => !kept.has(id)).length;
  const targetFreshCount = Math.min(replaceableCount, Math.max(replaceableCount ? 1 : 0, Math.ceil(replaceableCount * 0.35)));
  let freshCount = [...usedIds].filter(id => !oldIds.has(id)).length;
  if (freshCount >= targetFreshCount) return newPlan;
  const days = newPlan.days.map(day => ({ ...day, items: [...(day.items || [])] }));
  const replacements = ranked.filter(row => !oldIds.has(String(row.id)) && !usedIds.has(String(row.id)));
  for (let dayIndex = days.length - 1; dayIndex >= 0 && freshCount < targetFreshCount; dayIndex--) {
    for (let itemIndex = days[dayIndex].items.length - 1; itemIndex >= 0 && freshCount < targetFreshCount; itemIndex--) {
      const itemId = String(days[dayIndex].items[itemIndex].locationId || days[dayIndex].items[itemIndex].location?.id || '');
      if (!oldIds.has(itemId) || kept.has(itemId)) continue;
      const replacement = replacements.shift();
      if (!replacement) return { ...newPlan, days };
      days[dayIndex].items[itemIndex] = { ...days[dayIndex].items[itemIndex], locationId: replacement.id,
        locationName: replacement.name, location: replacement };
      usedIds.delete(itemId);
      usedIds.add(String(replacement.id));
      freshCount++;
    }
  }
  return { ...newPlan, days };
}

function mapPlanToDatabase(plan, rows) {
  const locations = byStableId(rows);
  return { ...plan, days: plan.days.map(day => ({ ...day, items: day.items.map(item => {
    const location = locations.get(String(item.locationId));
    if (!location) throw { status: 502, code: 'AI_UNKNOWN_LOCATION', message: 'Model tham chiếu địa điểm ngoài dữ liệu đã gửi.' };
    return { ...item, locationId: location.id, locationName: location.name, location,
      durationMinutes: item.durationMinutes ?? null, travelMinutesToNext: item.travelMinutesToNext ?? null };
  }) })) };
}

function plannerStartLocation(value) {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return null;
  const latitude = Number(value.latitude ?? value.lat);
  const longitude = Number(value.longitude ?? value.lng);
  if (!Number.isFinite(latitude) || latitude < -90 || latitude > 90 || !Number.isFinite(longitude) || longitude < -180 || longitude > 180) return null;
  return { id: value.id == null ? null : String(value.id), name: String(value.name || value.address || 'Điểm khởi hành').slice(0, 200),
    address: String(value.address || value.name || '').slice(0, 300), latitude, longitude };
}

function selectPlannerCandidates(ranked, pinnedIds = [], limit = 36, days = 1) {
  const pinned = new Set(pinnedIds.map(String));
  const required = ranked.filter(row => pinned.has(String(row.stableId ?? row.id)) || pinned.has(String(row.id)));
  const count = Math.max(Math.max(1, Number(limit) || 36), required.length);
  const selected = new Set(required.map(row => String(row.id)));
  const meals = ranked.filter(isMealLocation).slice(0, Math.max(1, Number(days) || 1) * 2);
  const restPlaces = ranked.filter(isRestLocation).slice(0, Math.max(1, Number(days) || 1));
  const sights = ranked.filter(row => !isMealLocation(row) && !isRestLocation(row) && !isAccommodationLocation(row)).slice(0, Math.max(1, Number(days) || 1) * 5);
  const reserved = [...meals, ...restPlaces, ...sights].filter(row => !selected.has(String(row.id)) && selected.add(String(row.id)));
  const regular = ranked.filter(row => !selected.has(String(row.id)));
  return [...required, ...reserved, ...regular].slice(0, count);
}

async function rankPlannerCandidates(query, rows, options = {}) {
  const generalPromise = rankRows(query, rows, options);
  const mealRows = rows.filter(isMealLocation);
  const restRows = rows.filter(isRestLocation);
  const [general, meals, rest, stays] = await Promise.all([
    generalPromise,
    rankRows(`${query}; quán ăn nhà hàng bữa trưa bữa tối`, mealRows, { ...options, needs: [...(options.needs || []), 'ăn uống'] }),
    rankRows(`${query}; công viên quán cà phê nơi nghỉ ngơi thư giãn`, restRows, { ...options, needs: [...(options.needs || []), 'nghỉ ngơi'] }),
    rankRows(`${query}; nơi lưu trú nghỉ qua đêm`, rows.filter(isAccommodationLocation), { ...options, limit: 40 })
  ]);
  return mergeRankedRows(general, meals, rest, stays);
}

function compactPlannerCandidate(row) {
  return { id: row.stableId, name: row.name, region: row.region, city: row.city, province: row.province,
    category: row.category, subcategory: row.subcategory, description: String(row.description || '').slice(0, 240),
    tags: (Array.isArray(row.tags) ? row.tags : []).slice(0, 5), estimatedCost: row.estimatedCost,
    latitude: row.latitude, longitude: row.longitude, rating: row.rating, rank: row.rank, aiScore: row.aiScore };
}

export function parseAiV2PlanInput(body = {}) {
  const region = String(body.region || '').trim();
  const days = Number(body.days);
  const maxStopsPerDay = body.maxStopsPerDay == null || body.maxStopsPerDay === '' || body.maxStopsPerDay === 'auto'
    ? 8 : Number(body.maxStopsPerDay);
  const travelerCount = Number(body.travelerCount || 1);
  const budget = body.budget == null || body.budget === '' ? null : Number(body.budget);
  if (!region || region.length > 200 || !Number.isInteger(days) || days < 1 || days > 30 || !Number.isInteger(maxStopsPerDay) || maxStopsPerDay < 1 || maxStopsPerDay > 20 || !Number.isInteger(travelerCount) || travelerCount < 1 || travelerCount > 100 || (budget !== null && (!Number.isFinite(budget) || budget < 0 || budget > 1_000_000_000_000))) {
    throw { status: 400, code: 'INVALID_AI_V2_PLAN_INPUT', message: 'Thông tin tạo kế hoạch không hợp lệ.' };
  }
  return { region, days, maxStopsPerDay, travelerCount, budget };
}

export async function suggestPlanLocations(body = {}) {
  const { region } = parseAiV2PlanInput({ ...body, days: Number(body.days || 1) });
  const candidates = (await queryLocations({ region, limit: 300 })).filter(isAccessibleCandidate);
  if (!candidates.length) return { region, total: 0, suggestions: [], missingData: ['Không có địa điểm phù hợp trong dữ liệu hệ thống.'] };
  const query = [region, ...(body.preferences || []), body.budget != null ? `ngân sách ${body.budget} VND` : null].filter(Boolean).join('; ');
  const ranked = await rankRows(query, candidates, { region, needs: body.preferences || [], budget: body.budget, limit: Math.min(30, candidates.length) });
  const selected = (body.selectedLocationIds || []).map(String);
  const index = new Map(ranked.map((row, i) => [row.id, i]));
  ranked.sort((a, b) => (selected.indexOf(a.id) < 0 ? 999 : selected.indexOf(a.id)) - (selected.indexOf(b.id) < 0 ? 999 : selected.indexOf(b.id)) || index.get(a.id) - index.get(b.id));
  return { region, total: ranked.length, suggestions: ranked, missingData: ['Giờ mở cửa và tuyến chưa xác minh trong nguồn địa điểm.'] };
}

export async function generatePlanDraft(body = {}) {
  const checked = parseAiV2PlanInput(body);
  const selectedIds = [...new Set((body.selectedLocationIds || []).map(String))];
  const focusId = body.focusLocationId == null ? null : String(body.focusLocationId);
  if (selectedIds.some(id => !/^\d+$/.test(id)) || (focusId && !/^\d+$/.test(focusId))) throw { status: 400, code: 'INVALID_LOCATION_ID' };
  let candidates = await queryLocations({ region: checked.region, limit: 300 });
  const selectedRows = selectedIds.length || focusId ? await queryLocations({ ids: [...selectedIds, ...(focusId ? [focusId] : [])], limit: 120 }) : [];
  if (selectedRows.some(row => (selectedIds.includes(row.id) || row.id === focusId) && norm(row.subcategory) !== 'destination' && !isAccessibleCandidate(row))) {
    throw { status: 422, code: 'INACCESSIBLE_SELECTED_LOCATION', message: 'Địa điểm được chọn không có quyền tiếp cận công khai. Hãy bỏ chọn để lập lịch với địa điểm khác.' };
  }
  const merged = new Map([...candidates, ...selectedRows].map(row => [row.id, row]));
  candidates = [...merged.values()].filter(isAccessibleCandidate);
  if (!candidates.length) throw { status: 422, code: 'NO_VERIFIED_LOCATIONS', message: 'Không có địa điểm trong dữ liệu hệ thống để lập kế hoạch.' };
  const query = [checked.region, ...(body.preferences || []), body.budget != null && body.budget !== '' ? `ngân sách tối đa ${body.budget} VND` : null, body.transportMode ? `phương tiện ${body.transportMode}` : null].filter(Boolean).join('; ');
  const origin = plannerStartLocation(body.startLocation);
  const ranked = await rankPlannerCandidates(query, candidates, { region: checked.region, needs: body.preferences || [], budget: body.budget, limit: 100,
    anchor: origin ? { latitude: origin.latitude, longitude: origin.longitude } : null });
  const order = new Map(selectedIds.map((id, index) => [id, index]));
  const focusDbId = selectedRows.find(row => row.id === focusId && isAccessibleCandidate(row))?.id || null;
  ranked.sort((a, b) => Number(b.id === focusDbId) - Number(a.id === focusDbId)
    || (order.has(a.id) || order.has(b.id) ? (order.get(a.id) ?? 99999) - (order.get(b.id) ?? 99999) : b.aiScore - a.aiScore));
  const pinnedStableIds = selectedRows.filter(row => order.has(row.id) || row.id === focusDbId).map(row => row.stableId);
  const configuredPlannerLimit = Number(process.env.AI_V2_PLANNER_CANDIDATE_LIMIT || 36);
  const reservedCount = Math.min(100, pinnedStableIds.length + checked.days * 3);
  const plannerLimit = Math.min(100, Math.max(configuredPlannerLimit, reservedCount));
  const plannerRows = selectPlannerCandidates(ranked.filter(row => !isAccommodationLocation(row) || pinnedStableIds.includes(row.stableId)), pinnedStableIds, plannerLimit, checked.days);
  const request = { region: checked.region, days: checked.days, departureTime: body.departureTime || '08:00', startDate: body.startDate || null, endDate: body.endDate || null, transportMode: body.transportMode || 'other', startLocation: origin, travelerCount: checked.travelerCount,
    budget: checked.budget, preferences: Array.isArray(body.preferences) ? body.preferences : [],
    maxStopsPerDay: checked.maxStopsPerDay, selectedIds: selectedRows.filter(row => order.has(row.id) && isAccessibleCandidate(row)).sort((a,b)=>order.get(a.id)-order.get(b.id)).map(row => row.stableId),
    focusId: selectedRows.find(row => row.id === focusDbId)?.stableId || null,
    candidateLocations: plannerRows.filter(row => !isAccommodationLocation(row) || pinnedStableIds.includes(row.stableId)).map(compactPlannerCandidate) };
  let plan;
  try { plan = (await axios.post(`${AI_V2_URL}/planner/generate`, request, { timeout: 90000 })).data; }
  catch (error) {
    const status = error?.response?.status || 503;
    const detail = error?.response?.data?.detail;
    throw { status, code: detail?.code || 'AI_V2_PLANNER_UNAVAILABLE', message: detail?.message || 'Model lập kế hoạch local chưa sẵn sàng.' };
  }
  const mapped = completePlanDailyRhythm(mapPlanToDatabase(plan, ranked), ranked, {
    maxStopsPerDay: checked.maxStopsPerDay, protectedIds: [...selectedIds, ...(focusId ? [focusId] : [])]
  });
  const [{ schedulePlan }, { buildRouteEstimates }] = await Promise.all([
    import('./aiPlannerEngine.js'), import('./aiSuggestionService.js')
  ]);
  const scheduleOptions = { days: checked.days, travelerCount: checked.travelerCount, departureTime: body.departureTime || '08:00',
    startLocation: origin, maxStopsPerDay: checked.maxStopsPerDay, transportMode: body.transportMode || 'auto',
    routeEstimates: {}, budget: checked.budget, selectedLocationOrder: selectedIds, focusLocationId: focusId };
  const routeDraft = schedulePlan(mapped, scheduleOptions);
  const routeEstimates = await buildRouteEstimates(routeDraft, { startLocation: origin, transportMode: body.transportMode || 'auto' });
  const scheduled = schedulePlan(mapped, { ...scheduleOptions, routeEstimates });
  const rhythmWarnings = scheduled.dailyRhythmMissing?.length ? scheduled.dailyRhythmMissing.map(kind => kind === 'meal'
    ? 'Thiếu địa điểm ăn uống phù hợp trong dữ liệu hiện có; bữa ăn chưa được gán vào quán.'
    : 'Thiếu địa điểm nghỉ ngơi phù hợp trong dữ liệu hiện có; không tự tạo địa điểm thay thế.') : [];
  return { ...scheduled, startLocation: origin, focusLocationId: focusId, selectedLocationOrder: selectedIds,
    matchSummary: ranked.slice(0, 20).map(row => ({ locationId: row.id, score: row.aiScore, reason: row.aiReason })),
    missingData: [...new Set([...rhythmWarnings, 'Dữ liệu seed không bao phủ mọi dịch vụ ăn uống/lưu trú.', 'Giờ mở cửa, thời tiết ngày đi và thời gian di chuyển chưa được xác minh.'])] };
}

export async function revisePlanDraft(body = {}) {
  if (!body.plan || !Array.isArray(body.plan.days) || body.plan.days.length < 1 || body.plan.days.length > 30) throw { status: 400, code: 'INVALID_REVISION_PLAN' };
  if (body.itineraryId) {
    const id = String(body.itineraryId);
    if (!/^\d+$/.test(id)) throw { status: 400, code: 'INVALID_ITINERARY_ID' };
    const current = await prisma.itineraries.findUnique({ where: { id: BigInt(id) }, select: { updated_at: true, user_id: true, visibility: true } });
    if (!current || String(current.user_id) !== String(body.userId)) throw { status: 404, code: 'PLAN_NOT_FOUND' };
    if (!body.expectedUpdatedAt || new Date(body.expectedUpdatedAt).getTime() !== current.updated_at.getTime()) throw { status: 409, code: 'PLAN_VERSION_CONFLICT', message: 'Kế hoạch đã thay đổi. Tải lại rồi tạo bản xem trước mới.' };
  }
  const { region, maxStopsPerDay } = parseAiV2PlanInput({ ...body, days: body.plan.days.length });
  const currentItems = body.plan.days.flatMap(day => (day.items || []).map(item => ({ ...item, dayNumber: day.dayNumber })));
  const currentIds = currentItems.map(item => String(item.locationId || item.location?.id || '')).filter(id => /^\d+$/.test(id));
  const addedIds = [...new Set((Array.isArray(body.addedLocationIds) ? body.addedLocationIds : []).map(String))];
  if (addedIds.some(id => !/^\d+$/.test(id))) throw { status: 400, code: 'INVALID_LOCATION_ID', message: 'ID địa điểm mới không hợp lệ.' };
  const keptNumericIds = currentItems.filter(item => {
    const id = String(item.locationId || item.location?.id || '');
    return (body.states?.[id] || body.states?.[`location:${id}`] || 'normal') === 'keep';
  }).map(item => String(item.locationId || item.location?.id || ''));
  const requiredNumericIds = new Set([...keptNumericIds, ...addedIds]);
  if (requiredNumericIds.size > body.plan.days.length * maxStopsPerDay) {
    throw { status: 422, code: 'REVISION_SELECTION_OVER_CAPACITY', message: 'Số địa điểm được giữ và thêm mới vượt quá số điểm tối đa của lịch. Bỏ chọn một số điểm hoặc tăng số điểm mỗi ngày.' };
  }
  const rows = await queryLocations({ region, limit: 300 });
  const relatedIds = [...new Set([...currentIds, ...addedIds])];
  const priorRows = relatedIds.length ? await queryLocations({ ids: relatedIds, limit: 150 }) : [];
  const byId = new Map([...rows, ...priorRows].map(row => [row.id, row]));
  const all = [...byId.values()];
  const byNumeric = new Map(all.map(row => [row.id, row]));
  const keep = [], drop = [], similar = [];
  const stateById = new Map();
  for (const item of currentItems) {
    const id = String(item.locationId || item.location?.id || '');
    const state = body.states?.[id] || body.states?.[`location:${id}`] || 'normal';
    stateById.set(id, state);
    if (state === 'keep') keep.push(byNumeric.get(id)?.stableId || item.location?.externalId);
    if (state === 'drop') drop.push(byNumeric.get(id)?.stableId || item.location?.externalId);
    if (state === 'similar') similar.push(byNumeric.get(id)?.stableId || item.location?.externalId);
  }
  const candidates = all.filter(row => !drop.includes(row.stableId)
    && (isAccessibleCandidate(row) || keep.includes(row.stableId)));
  if (!candidates.length) throw { status: 422, code: 'NO_REVISION_CANDIDATES', message: 'Không còn địa điểm từ dữ liệu hệ thống phù hợp.' };
  const query = [region, body.description || '', ...(body.preferences || [])].filter(Boolean).join('; ');
  const similarRows = currentItems.map(item => byNumeric.get(String(item.locationId || item.location?.id || ''))).filter((row, index) => row && similar.includes(row.stableId));
  const droppedRows = currentItems.map(item => byNumeric.get(String(item.locationId || item.location?.id || ''))).filter((row, index) => row && drop.includes(row.stableId));
  const addedRows = addedIds.map(id => byNumeric.get(id)).filter(Boolean);
  if (addedRows.length !== addedIds.length) throw { status: 422, code: 'ADDED_LOCATION_NOT_FOUND', message: 'Một địa điểm mới không còn trong dữ liệu PlanTravel. Tải lại danh sách địa điểm rồi thử lại.' };
  if (addedRows.some(row => norm(row.subcategory) !== 'destination' && !isAccessibleCandidate(row))) throw { status: 422, code: 'INACCESSIBLE_SELECTED_LOCATION', message: 'Địa điểm thêm mới không có quyền tiếp cận công khai. Hãy chọn địa điểm khác.' };
  const keepRows = keep.map(id => byStableId(all).get(id)).filter(Boolean);
  const baseRanked = await rankPlannerCandidates(query, candidates, { region, needs: body.preferences || [], budget: body.budget, limit: 100 });
  const baseIds = new Set(baseRanked.map(row => row.stableId));
  const extraProtected = [...keepRows, ...similarRows, ...addedRows].filter(row => !baseIds.has(row.stableId))
    .map(row => ({ ...row, aiScore: 0, aiReason: 'Được giữ trong danh sách ứng viên theo trạng thái người dùng.' }));
  const hasMarkedState = [...stateById.values()].some(state => state !== 'normal');
  const hasRevisionRequest = Boolean(String(body.description || '').trim()) || addedIds.length > 0;
  const avoidCurrent = !hasMarkedState && !hasRevisionRequest;
  const scored = scoreRevisionCandidates([...baseRanked, ...extraProtected], { needs: [...(body.preferences || []), body.description || ''], similarRows, droppedRows,
    addedIds, currentIds, avoidCurrent });
  const requiredIds = [...keep, ...similar, ...addedRows.map(row => row.stableId)];
  const rankedWithMarked = prioritizeRevisionCandidates(scored, requiredIds, 100, similar);
  const ranked = rankedWithMarked.filter(row => !similar.includes(row.stableId));
  const req = { region, days: body.plan.days.length, departureTime: body.departureTime || '08:00', travelerCount: Number(body.travelerCount || 1),
    budget: body.budget ?? null, preferences: body.preferences || [], maxStopsPerDay,
    selectedIds: [...new Set([...keep.map(String), ...addedRows.map(row => row.stableId)])],
    focusId: body.focusLocationId && !drop.includes(byNumeric.get(String(body.focusLocationId))?.stableId)
      && !similar.includes(byNumeric.get(String(body.focusLocationId))?.stableId) ? byNumeric.get(String(body.focusLocationId))?.stableId || null : null,
    currentPlan: body.plan, keepIds: keep.filter(Boolean), dropIds: drop.filter(Boolean), similarIds: similar.filter(Boolean), instruction: String(body.description || '').slice(0, 2000),
    candidateLocations: rankedWithMarked.filter(row => !isAccommodationLocation(row) || requiredIds.includes(row.stableId)).map(row => ({ ...row, id: row.stableId })) };
  let next;
  try { next = (await axios.post(`${AI_V2_URL}/planner/revise`, req, { timeout: 90000 })).data; }
  catch (error) { const d = error?.response?.data?.detail; throw { status: error?.response?.status || 503, code: d?.code || 'AI_V2_REVISION_UNAVAILABLE', message: d?.message || 'Model lập lại kế hoạch local chưa sẵn sàng.' }; }
  let newPlan = mapPlanToDatabase(next, ranked);
  const forceDifferent = currentItems.length > keep.length;
  if (forceDifferent) newPlan = ensureRevisionDiffers(newPlan, body.plan, ranked, keep.map(id => byStableId(all).get(id)?.id).filter(Boolean));
  newPlan = completePlanDailyRhythm(newPlan, ranked, {
    maxStopsPerDay, protectedIds: [...keep.map(id => byStableId(all).get(id)?.id).filter(Boolean), ...addedIds]
  });
  const origin = plannerStartLocation(body.startLocation || body.plan.startLocation);
  const [{ schedulePlan }, { buildRouteEstimates }] = await Promise.all([
    import('./aiPlannerEngine.js'), import('./aiSuggestionService.js')
  ]);
  const scheduleOptions = { days: body.plan.days.length, travelerCount: Number(body.travelerCount || 1),
    departureTime: body.departureTime || '08:00', startLocation: origin, maxStopsPerDay,
    transportMode: body.transportMode || 'auto', budget: body.budget ?? null,
    selectedLocationOrder: [...keep.map(id => byStableId(all).get(id)?.id).filter(Boolean), ...addedIds],
    focusLocationId: body.focusLocationId || null };
  const routeDraft = schedulePlan(newPlan, scheduleOptions);
  const routeEstimates = await buildRouteEstimates(routeDraft, { startLocation: origin, transportMode: scheduleOptions.transportMode });
  newPlan = schedulePlan(newPlan, { ...scheduleOptions, routeEstimates });
  const oldIds = [...new Set(currentItems.map(item => String(item.locationId || item.location?.id || '')).filter(Boolean))];
  const newIds = [...new Set(newPlan.days.flatMap(day => day.items.map(item => String(item.locationId))))];
  const old = new Set(oldIds), fresh = new Set(newIds);
  const diff = { kept: newIds.filter(id => old.has(id)), added: newIds.filter(id => !old.has(id)), removed: oldIds.filter(id => !fresh.has(id)) };
  const rhythmWarnings = (newPlan.dailyRhythmMissing || []).map(kind => kind === 'meal'
    ? 'Thiếu địa điểm ăn uống phù hợp trong dữ liệu hiện có; bữa ăn chưa được gán vào quán.'
    : 'Thiếu địa điểm nghỉ ngơi phù hợp trong dữ liệu hiện có; không tự tạo địa điểm thay thế.');
  return { oldPlan: body.plan, newPlan: { ...newPlan, startLocation: origin,
    missingData: [...new Set([...(newPlan.missingData || []), ...rhythmWarnings])],
    revision: { description: String(body.description || ''), diff, expectedUpdatedAt: body.expectedUpdatedAt || null } }, diff, expectedUpdatedAt: body.expectedUpdatedAt || null };
}

export async function optimizePlanDraft(body = {}) {
  const plan = body.plan;
  const requestedDays = Number(body.days || plan?.days?.length);
  if (!plan || !Array.isArray(plan.days) || !Number.isInteger(requestedDays) || requestedDays < 1 || requestedDays > 30 || plan.days.length !== requestedDays) {
    throw { status: 400, code: 'INVALID_OPTIMIZATION_PLAN', message: 'Lịch trình cần có từ 1 đến 30 ngày hợp lệ.' };
  }
  const totalItems = plan.days.reduce((sum, day) => sum + (Array.isArray(day?.items) ? day.items.length : 0) + (Array.isArray(day?.unassignedItems) ? day.unassignedItems.length : 0), 0);
  if (plan.days.some(day => !Array.isArray(day?.items) || (day.unassignedItems != null && !Array.isArray(day.unassignedItems))) || totalItems < 1 || totalItems > 600) {
    throw { status: 400, code: 'INVALID_OPTIMIZATION_ITEMS', message: 'Lịch trình cần có từ 1 đến 600 điểm dừng hợp lệ.' };
  }
  const maxStopsPerDay = Number(body.maxStopsPerDay || plan.maxStopsPerDay || 8);
  if (!Number.isInteger(maxStopsPerDay) || maxStopsPerDay < 1 || maxStopsPerDay > 8) {
    throw { status: 400, code: 'INVALID_OPTIMIZATION_LIMIT', message: 'Giới hạn điểm hoạt động mỗi ngày của AI Planner phải từ 1 đến 8.' };
  }
  const validClock = value => value == null || value === '' || /^(?:[01]\d|2[0-3]):[0-5]\d$/.test(String(value));
  if (plan.days.some(day => [...day.items, ...(day.unassignedItems || [])].some(item => !item || typeof item !== 'object' || !validClock(item.startTime) || !validClock(item.endTime)))) {
    throw { status: 400, code: 'INVALID_OPTIMIZATION_TIME', message: 'Một hoặc nhiều điểm có giờ không hợp lệ (định dạng HH:mm).' };
  }
  const clockMinutes = value => value ? Number(value.slice(0, 2)) * 60 + Number(value.slice(3, 5)) : null;
  if (plan.days.some(day => [...day.items, ...(day.unassignedItems || [])].some(item => item.startTime && item.endTime && clockMinutes(item.startTime) >= clockMinutes(item.endTime)))) {
    throw { status: 400, code: 'INVALID_OPTIMIZATION_INTERVAL', message: 'Giờ kết thúc phải sau giờ bắt đầu trong cùng ngày.' };
  }
  const startLocation = plannerStartLocation(body.startLocation || plan.startLocation);
  const transportMode = String(body.transportMode || plan.transportMode || 'auto').slice(0, 40);
  const travelerCount = Number(body.travelerCount || plan.travelerCount || 1);
  if (!Number.isInteger(travelerCount) || travelerCount < 1 || travelerCount > 100) {
    throw { status: 400, code: 'INVALID_OPTIMIZATION_TRAVELERS', message: 'Số người đi cần từ 1 đến 100.' };
  }
  const budget = body.budget ?? plan.budget ?? null;
  if (budget != null && (!Number.isFinite(Number(budget)) || Number(budget) < 0 || Number(budget) > 1_000_000_000_000)) {
    throw { status: 400, code: 'INVALID_OPTIMIZATION_BUDGET', message: 'Ngân sách không hợp lệ.' };
  }
  const requestedDeparture = body.departureTime || plan.departureTime || '08:00';
  if (!validClock(requestedDeparture)) throw { status: 400, code: 'INVALID_OPTIMIZATION_DEPARTURE', message: 'Giờ khởi hành không hợp lệ (định dạng HH:mm).' };
  const departureTime = String(requestedDeparture);
  const originalDays = plan.days.map((day, dayIndex) => ({
    ...day,
    dayNumber: dayIndex + 1,
    items: [...day.items, ...(day.unassignedItems || [])].map((item, itemIndex) => ({
      ...item,
      _optimizerKey: `d${dayIndex + 1}-i${itemIndex + 1}`,
      _optimizerOriginalDay: dayIndex + 1,
      // Recompute generated meal windows when the existing meal warning says
      // its slot was missed. Other explicit time constraints remain intact.
      ...(!item.userTimeLocked ? { startTime: null, endTime: null } : {}),
      ...(!item.userTimeLocked && /khung giờ ăn\/nghỉ tham khảo đã bị vượt/i.test(String(item.scheduleConflict || ''))
        ? { notBeforeTime: null, latestStartTime: null } : {}),
      ...(item.userTimeLocked && item.startTime ? { notBeforeTime: item.startTime, latestStartTime: item.startTime } : {})
    })),
    unassignedItems: []
  }));
  const stableOriginal = originalDays.flatMap(day => day.items.map((item, itemIndex) => ({
    key: item._optimizerKey, day: item._optimizerOriginalDay, start: item.startTime || null, end: item.endTime || null,
    name: item.locationName || item.location?.name || item.customName || 'Điểm dừng', locked: Boolean(item.userTimeLocked), position: itemIndex + 1
  })));
  const scheduleOptions = {
    days: requestedDays,
    travelerCount,
    departureTime,
    startLocation,
    maxStopsPerDay,
    transportMode,
    budget,
    selectedLocationOrder: [],
    prioritizeRelevance: body.prioritizeRelevance !== false,
    costScope: plan.costScope || 'GROUP',
    costBreakdown: plan.costBreakdown || plan.costEstimates?.costBreakdown || []
  };
  const [{ schedulePlan }, { buildRouteEstimates }] = await Promise.all([
    import('./aiPlannerEngine.js'), import('./aiSuggestionService.js')
  ]);
  const basePlan = { ...plan, days: originalDays };
  const routeDraft = schedulePlan(basePlan, scheduleOptions);
  const routeEstimates = await buildRouteEstimates(routeDraft, { startLocation, transportMode });
  const scheduled = schedulePlan(basePlan, { ...scheduleOptions, routeEstimates });
  const originalByKey = new Map(stableOriginal.map(item => [item.key, item]));
  const schedulerKeys = new Set(scheduled.days.flatMap(day => [...(day.items || []), ...(day.unassignedItems || [])].map(item => item._optimizerKey).filter(Boolean)));
  const autoRemovedItems = [];
  const resultDays = scheduled.days.map(day => {
    const merged = [...(day.items || []), ...(day.unassignedItems || [])];
    const foundKeys = new Set(merged.map(item => item._optimizerKey));
    // The scheduler may return over-capacity stops separately. Keep them visible in the day editor.
    for (const original of originalDays.find(source => source.dayNumber === day.dayNumber)?.items || []) {
      if (!foundKeys.has(original._optimizerKey) && !schedulerKeys.has(original._optimizerKey)) merged.push({ ...original, scheduleConflict: original.scheduleConflict || `Chưa thể xếp trong giới hạn ${maxStopsPerDay} điểm/ngày; điểm được giữ lại.` });
    }
    const items = merged.map(item => {
      const source = originalByKey.get(item._optimizerKey);
      const { _optimizerKey, _optimizerOriginalDay, ...clean } = item;
      if (!source?.locked) return { ...clean, optimizationKey: _optimizerKey };
      const exactStart = source.start;
      const exactEnd = source.end;
      return { ...clean, optimizationKey: _optimizerKey, startTime: exactStart, endTime: exactEnd,
        scheduleConflict: clean.scheduleConflict || null };
    });
    const isFinalDay = Number(day.dayNumber) === requestedDays;
    const hardScheduleConflict = /21:30|ngoài giờ mở cửa|không đủ thời gian tham quan|không còn khung giờ ăn phù hợp|khung giờ ăn\/nghỉ.*bị vượt|vượt khung giờ|đạt giới hạn \d+ điểm hoạt động|chưa thể xếp trong giới hạn/i;
    const retainedItems = items.filter(item => {
      if (!isFinalDay || item.userTimeLocked || !hardScheduleConflict.test(String(item.scheduleConflict || ''))) return true;
      autoRemovedItems.push({
        key: item.optimizationKey,
        dayNumber: Number(day.dayNumber),
        locationId: item.locationId || item.location?.id || item.id || null,
        name: item.locationName || item.location?.name || item.customName || 'Điểm dừng',
        reason: item.scheduleConflict
      });
      return false;
    });
    return { ...day, items: retainedItems, unassignedItems: [] };
  });
  const finalPlan = { ...scheduled, days: resultDays, startLocation,
    missingData: [...new Set([...(scheduled.missingData || []), ...(!startLocation ? ['Chưa có vị trí khởi hành; điểm đầu tiên của ngày được dùng làm mốc tuyến.'] : [])])] };
  const overlapWarnings = [];
  finalPlan.days = finalPlan.days.map(day => {
    const items = [...day.items];
    for (let first = 0; first < items.length; first += 1) {
      const firstStart = clockMinutes(items[first].startTime);
      const firstEnd = clockMinutes(items[first].endTime);
      if (firstStart == null || firstEnd == null) continue;
      for (let second = first + 1; second < items.length; second += 1) {
        const secondStart = clockMinutes(items[second].startTime);
        const secondEnd = clockMinutes(items[second].endTime);
        if (secondStart == null || secondEnd == null || Math.max(firstStart, secondStart) >= Math.min(firstEnd, secondEnd)) continue;
        const firstName = items[first].locationName || items[first].location?.name || items[first].customName || 'Điểm dừng';
        const secondName = items[second].locationName || items[second].location?.name || items[second].customName || 'Điểm dừng';
        const reason = `Giờ bị chồng lấn với “${secondName}”; giữ nguyên giờ đã chọn nhưng cần bạn điều chỉnh.`;
        items[first] = { ...items[first], scheduleConflict: items[first].scheduleConflict ? `${items[first].scheduleConflict}; ${reason}` : reason };
        const otherReason = `Giờ bị chồng lấn với “${firstName}”; cần bạn điều chỉnh.`;
        items[second] = { ...items[second], scheduleConflict: items[second].scheduleConflict ? `${items[second].scheduleConflict}; ${otherReason}` : otherReason };
        overlapWarnings.push({ day: day.dayNumber, locationId: items[first].locationId || items[first].location?.id || null, location: firstName,
          reason: `Khung giờ chồng lấn với ${secondName}; không tự đổi giờ người dùng đã khóa.`, severity: 'high' });
      }
    }
    return { ...day, items };
  });
  const removedIds = new Set(autoRemovedItems.map(item => String(item.locationId || '')).filter(Boolean));
  const removedNames = new Set(autoRemovedItems.map(item => item.name));
  const removedFinalDays = new Set(autoRemovedItems.map(item => item.dayNumber));
  finalPlan.warnings = [...(finalPlan.warnings || []).filter(warning =>
    !(warning.locationId != null && removedIds.has(String(warning.locationId))) && !removedNames.has(warning.location) &&
    !(removedFinalDays.has(Number(warning.day)) && /vượt giới hạn \d+ điểm hoạt động\/ngày/i.test(String(warning.reason || '')))
  ), ...overlapWarnings];
  const finalItems = finalPlan.days.flatMap((day, dayIndex) => day.items.map((item, itemIndex) => ({
    key: item.optimizationKey || `d${dayIndex + 1}-i${itemIndex + 1}`, day: dayIndex + 1,
    start: item.startTime || null, end: item.endTime || null, position: itemIndex + 1,
    name: item.locationName || item.location?.name || item.customName || 'Điểm dừng', locked: Boolean(item.userTimeLocked)
  })));
  const beforeByKey = new Map(stableOriginal.map(item => [item.key, item]));
  const finalKeys = new Set(finalItems.map(item => item.key));
  const removedOriginals = stableOriginal.filter(item => !finalKeys.has(item.key));
  const changed = removedOriginals.length > 0 || finalItems.some(item => {
    const before = beforeByKey.get(item.key);
    return !before || before.day !== item.day || before.position !== item.position || before.start !== item.start || before.end !== item.end;
  });
  const changes = [...finalItems.flatMap(item => {
    const before = beforeByKey.get(item.key);
    if (!before || (before.day === item.day && before.position === item.position && before.start === item.start && before.end === item.end)) return [];
    return [{ name: item.name, fromDay: before.day, toDay: item.day, fromPosition: before.position, toPosition: item.position, fromStart: before.start, toStart: item.start,
      fromEnd: before.end, toEnd: item.end, userTimeLocked: item.locked }];
  }), ...removedOriginals.map(item => ({ name: item.name, fromDay: item.day, toDay: null, fromPosition: item.position,
    toPosition: null, fromStart: item.start, toStart: null, fromEnd: item.end, toEnd: null, removed: true,
    removalReason: autoRemovedItems.find(removed => removed.key === item.key)?.reason || 'Không thể xếp trong giới hạn ngày cuối.' }))];
  finalPlan.days = finalPlan.days.map(day => ({ ...day, items: day.items.map(({ optimizationKey, ...item }) => item) }));
  const conflicts = finalPlan.days.flatMap(day => day.items.filter(item => item.scheduleConflict).map(item => {
    const finalDayConflict = Number(day.dayNumber) === finalPlan.days.length;
    return {
      day: day.dayNumber, name: item.locationName || item.location?.name || item.customName || 'Điểm dừng',
      reason: item.scheduleConflict,
      suggestion: finalDayConflict
        ? 'Đây là ngày cuối: thử đổi thứ tự, rút ngắn thời lượng hoặc thay/bỏ điểm này sau khi xác nhận.'
        : 'Giữ điểm trong ngày đã chọn; thử đổi thứ tự hoặc rút ngắn thời lượng. Chỉ chuyển ngày/bỏ điểm khi bạn chủ động xác nhận.'
    };
  }));
  const itemWarnings = originalDays.flatMap(day => day.items.filter(item => item.scheduleConflict).map(item => ({
    day: day.dayNumber, locationId: item.locationId || item.location?.id || item.id || null,
    location: item.locationName || item.location?.name || item.customName || 'Điểm dừng', reason: item.scheduleConflict
  })));
  const warningSignature = warning => `${Number(warning.day || 0)}|${warning.locationId || warning.location || ''}|${String(warning.reason || '').trim().toLowerCase()}`;
  const sourceWarnings = [...new Map([...(Array.isArray(plan.warnings) ? plan.warnings : []), ...itemWarnings]
    .map(warning => [warningSignature(warning), warning])).values()];
  const remainingWarningSignatures = new Set((finalPlan.warnings || []).map(warningSignature));
  const resolvedWarningCount = sourceWarnings.filter(warning => !remainingWarningSignatures.has(warningSignature(warning))).length;
  const warningResolutions = sourceWarnings.map(warning => {
    const warningDay = Number(warning.day || 0);
    const warningLocationId = warning.locationId == null ? null : String(warning.locationId);
    const warningLocationName = String(warning.location || '').trim().toLowerCase();
    const matchesLocation = item => warningLocationId != null
      ? String(item.locationId || item.location?.id || item.id || '') === warningLocationId
      : warningLocationName && String(item.locationName || item.location?.name || item.customName || '').trim().toLowerCase() === warningLocationName;
    const removed = autoRemovedItems.find(item => item.dayNumber === warningDay && (
      (warningLocationId != null && String(item.locationId || '') === warningLocationId) || item.name.trim().toLowerCase() === warningLocationName
    ));
    if (removed) return { day: warningDay || null, location: removed.name, status: 'removed', reason: warning.reason,
      message: `Đã lược bỏ khỏi Ngày ${removed.dayNumber} vì không thể xếp lịch: ${removed.reason}` };
    const stillWarned = (finalPlan.warnings || []).some(item => Number(item.day || 0) === warningDay && (
      (warningLocationId != null && String(item.locationId || '') === warningLocationId) ||
      (warningLocationName && String(item.location || '').trim().toLowerCase() === warningLocationName) ||
      (warningLocationId == null && !warningLocationName && warningSignature(item) === warningSignature(warning))
    ));
    const itineraryItem = finalPlan.days.find(day => Number(day.dayNumber) === warningDay)?.items.find(matchesLocation);
    if (stillWarned) return { day: warningDay || null, location: warning.location || null, status: 'remaining', reason: warning.reason,
      message: `${warning.location ? `${warning.location}: ` : ''}${warning.reason}` };
    if (itineraryItem) {
      const startTime = itineraryItem.startTime ? ` lúc ${itineraryItem.startTime}` : '';
      return { day: warningDay || null, location: warning.location || null, status: 'rescheduled', reason: warning.reason,
        message: `Đã xếp lại ${warning.location || 'địa điểm'}${startTime}; cảnh báo cũ không còn phát sinh.` };
    }
    return { day: warningDay || null, location: warning.location || null, status: 'rechecked', reason: warning.reason,
      message: `Đã tính lại cảnh báo: ${warning.reason}` };
  });
  const warningSummary = {
    checked: sourceWarnings.length,
    noLongerReported: resolvedWarningCount,
    remaining: (finalPlan.warnings || []).length,
    resolutions: warningResolutions
  };
  return { plan: finalPlan, changed, changes, conflicts, warnings: finalPlan.warnings || [], warningSummary,
    removedCount: autoRemovedItems.length, requiresConfirmation: changed,
    routeEstimateCount: Object.keys(routeEstimates || {}).length };
}

async function analyzePlanAdjustmentInstruction(instruction, day, selectedItemIndex) {
  if (instruction.length > 500) throw { status: 400, code: 'ACTUAL_TIME_INSTRUCTION_TOO_LONG', message: 'Mô tả tình huống không được dài quá 500 ký tự.' };
  const items = day.items.slice(0, 30).map((item, index) => ({
    index, name: String(item.locationName || item.location?.name || item.customName || 'Địa điểm').slice(0, 200),
    startTime: item.startTime || null, durationMinutes: Number(item.durationMinutes) || null
  }));
  try {
    const { data } = await axios.post(`${AI_V2_URL}/assistant/plan-adjustment`, {
      instruction, selectedItemIndex, items
    }, { timeout: 25000 });
    const scenarioByIntent = { delay: 'later', early: 'earlier', actual_time: 'actual_time',
      prefer: 'prefer', deprioritize: 'deprioritize', unavailable: 'unavailable' };
    const scenario = scenarioByIntent[data?.intent];
    const itemIndex = Number(data?.itemIndex);
    if (!scenario || !Number.isInteger(itemIndex) || itemIndex < 0 || itemIndex >= items.length) {
      throw { status: 422, code: 'UNRECOGNIZED_ACTUAL_TIME_INSTRUCTION', message: 'Mình chưa hiểu tình huống hoặc chưa xác định được điểm. Thử “Trễ 30 phút”, “Ưu tiên điểm thứ 3” hoặc “Không thể đến điểm này”.' };
    }
    if (scenario === 'later' || scenario === 'earlier') {
      const minutes = Number(data.minutes);
      if (!Number.isInteger(minutes) || minutes < 1 || minutes > 720) {
        throw { status: 422, code: 'INVALID_PARSED_TIME_OFFSET', message: 'Hãy nêu số phút chênh lệch từ 1 đến 720.' };
      }
      return { scenario, itemIndex, minutes };
    }
    if (scenario === 'actual_time') {
      if (!/^(?:[01]\d|2[0-3]):[0-5]\d$/.test(String(data.actualTime || ''))) {
        throw { status: 422, code: 'INVALID_PARSED_ACTUAL_TIME', message: 'Hãy nêu giờ thực tế theo dạng HH:mm, ví dụ “đến lúc 14:30”.' };
      }
      return { scenario, itemIndex, actualTime: data.actualTime };
    }
    return { scenario, itemIndex };
  } catch (error) {
    if (error?.status) throw error;
    const detail = error?.response?.data?.detail;
    throw { status: error?.response?.status || 503, code: detail?.code || 'PLAN_ADJUSTMENT_ANALYSIS_UNAVAILABLE',
      message: detail?.message || 'Chưa thể phân tích câu mô tả bằng model trợ lý local. Lịch hiện tại vẫn được giữ.' };
  }
}

export async function adjustPlanForActualTime(body = {}) {
  const plan = body.plan;
  const adjustment = body.adjustment || {};
  const dayNumber = Number(adjustment.dayNumber);
  let itemIndex = Number(adjustment.itemIndex);
  let scenario = String(adjustment.scenario || '');
  let minutes = Number(adjustment.minutes);
  let actualTime = adjustment.actualTime;
  const instruction = String(adjustment.description || '').trim();
  if (!plan || !Array.isArray(plan.days) || plan.days.length < 1 || plan.days.length > 30 || plan.days.some(day => !Array.isArray(day.items))) {
    throw { status: 400, code: 'INVALID_ACTUAL_TIME_PLAN', message: 'Không đọc được lịch trình cần điều chỉnh.' };
  }
  const itemCount = plan.days.reduce((count, day) => count + day.items.length + (Array.isArray(day.unassignedItems) ? day.unassignedItems.length : 0), 0);
  if (itemCount < 1 || itemCount > 600 || plan.days.some(day => day.unassignedItems != null && !Array.isArray(day.unassignedItems))) {
    throw { status: 400, code: 'INVALID_ACTUAL_TIME_ITEMS', message: 'Lịch trình cần có từ 1 đến 600 địa điểm hợp lệ.' };
  }
  if (!Number.isInteger(dayNumber) || dayNumber < 1 || dayNumber > plan.days.length || !Number.isInteger(itemIndex) || itemIndex < 0 || itemIndex >= (plan.days[dayNumber - 1]?.items?.length || 0)) {
    throw { status: 400, code: 'INVALID_ACTUAL_TIME_ANCHOR', message: 'Hãy chọn ngày và địa điểm bắt đầu tính lại hợp lệ.' };
  }
  if (instruction) {
    const parsed = await analyzePlanAdjustmentInstruction(instruction, plan.days[dayNumber - 1], itemIndex);
    itemIndex = parsed.itemIndex;
    scenario = parsed.scenario;
    minutes = parsed.minutes ?? minutes;
    actualTime = parsed.actualTime ?? actualTime;
  }
  if (!['earlier', 'later', 'actual_time', 'unavailable'].includes(scenario)) {
    if (!['prefer', 'deprioritize'].includes(scenario)) throw { status: 400, code: 'INVALID_ACTUAL_TIME_SCENARIO', message: 'Tình huống điều chỉnh không hợp lệ.' };
  }
  const validClock = value => /^(?:[01]\d|2[0-3]):[0-5]\d$/.test(String(value || ''));
  const baseItem = plan.days[dayNumber - 1].items[itemIndex];
  if (scenario === 'prefer' || scenario === 'deprioritize') {
    const preferencePlan = { ...plan, days: plan.days.map((day, index) => index === dayNumber - 1 ? {
      ...day, items: day.items.map((item, itemPosition) => itemPosition === itemIndex
        ? { ...item, manualPreferenceRank: scenario === 'prefer' ? -100 : 100 } : item)
    } : day) };
    const result = await optimizePlanDraft({ ...body, plan: preferencePlan, days: plan.days.length, prioritizeRelevance: true,
      maxStopsPerDay: body.maxStopsPerDay || plan.maxStopsPerDay || 8,
      departureTime: body.departureTime || plan.departureTime || '08:00',
      startLocation: body.startLocation || plan.startLocation || null,
      transportMode: body.transportMode || plan.transportMode || 'auto' });
    const name = baseItem.locationName || baseItem.location?.name || baseItem.customName || 'điểm đã chọn';
    const reason = scenario === 'prefer' ? 'Đã ưu tiên điểm này khi sắp xếp lại lịch.' : 'Đã hạ mức ưu tiên để các điểm phù hợp hơn được xếp trước.';
    return { ...result, summary: scenario === 'prefer' ? `Ưu tiên ${name} và sắp xếp lại lịch ngày ${dayNumber}.` : `Hạ ưu tiên ${name} và sắp xếp lại lịch ngày ${dayNumber}.`,
      changes: (result.changes || []).map(change => ({ ...change, reason })),
      preference: { type: scenario, dayNumber, itemIndex, locationName: name } };
  }
  const baseTime = baseItem?.startTime || plan.departureTime || '08:00';
  if (scenario === 'actual_time' && !validClock(actualTime)) throw { status: 400, code: 'INVALID_ACTUAL_TIME_VALUE', message: 'Nhập giờ thực tế theo dạng HH:mm.' };
  if (scenario === 'earlier' || scenario === 'later') {
    if (!Number.isInteger(minutes) || minutes < 1 || minutes > 720) throw { status: 400, code: 'INVALID_ACTUAL_TIME_OFFSET', message: 'Chênh lệch giờ cần từ 1 đến 720 phút.' };
    const baseMinutes = Number(String(baseTime).slice(0, 2)) * 60 + Number(String(baseTime).slice(3, 5));
    const nextMinutes = baseMinutes + (scenario === 'later' ? minutes : -minutes);
    if (nextMinutes < 0 || nextMinutes >= 24 * 60) throw { status: 400, code: 'INVALID_ACTUAL_TIME_VALUE', message: 'Giờ thực tế phải nằm trong cùng ngày.' };
    actualTime = `${String(Math.floor(nextMinutes / 60)).padStart(2, '0')}:${String(nextMinutes % 60).padStart(2, '0')}`;
  }
  const allCurrentDayItems = [...plan.days[dayNumber - 1].items, ...(plan.days[dayNumber - 1].unassignedItems || [])];
  if (scenario === 'unavailable') actualTime = allCurrentDayItems[itemIndex]?.startTime || plan.departureTime || '08:00';
  if (!validClock(actualTime)) throw { status: 400, code: 'INVALID_ACTUAL_TIME_VALUE', message: 'Không xác định được giờ bắt đầu tính lại.' };
  const selected = allCurrentDayItems[itemIndex];
  const prefix = allCurrentDayItems.slice(0, itemIndex);
  const tail = allCurrentDayItems.slice(itemIndex + 1);
  // The selected anchor is the place where the traveler reports their real time. If no completed
  // stop precedes it, treat that place as the current position instead of inventing a route origin.
  const prefixOrigin = [...prefix].reverse().map(item => item.location || item).find(item => Number.isFinite(Number(item.latitude ?? item.lat)) && Number.isFinite(Number(item.longitude ?? item.lng)));
  const origin = prefixOrigin
    || (scenario !== 'unavailable' ? (selected.location || selected) : null)
    || (dayNumber === 1 ? plannerStartLocation(body.startLocation || plan.startLocation) : null);
  const anchorDuration = Math.max(15, Number(selected.durationMinutes)
    || (validClock(selected.startTime) && validClock(selected.endTime)
      ? Math.max(15, (Number(selected.endTime.slice(0, 2)) * 60 + Number(selected.endTime.slice(3, 5))
        - Number(selected.startTime.slice(0, 2)) * 60 - Number(selected.startTime.slice(3, 5)) + 1440) % 1440)
      : 60));
  const actualAnchor = scenario === 'unavailable' ? null : {
    ...selected,
    startTime: actualTime,
    endTime: `${String(Math.floor(((Number(actualTime.slice(0, 2)) * 60 + Number(actualTime.slice(3, 5)) + anchorDuration) % 1440) / 60)).padStart(2, '0')}:${String((Number(actualTime.slice(0, 2)) * 60 + Number(actualTime.slice(3, 5)) + anchorDuration) % 60).padStart(2, '0')}`,
    durationMinutes: anchorDuration,
    userTimeLocked: true,
    travelMinutesFromPrevious: 0,
    travelDistanceFromPreviousKm: 0,
    travelIsEstimated: false,
    scheduleConflict: null
  };
  const scheduledTail = tail.map((item, index) => ({
    ...item,
    _actualTimeKey: `d${dayNumber}-i${itemIndex + 1 + index}`,
    ...(!item.userTimeLocked ? { startTime: null, endTime: null, userTimeLocked: false } : {})
  }));
  let nextDay = { ...plan.days[dayNumber - 1], items: prefix, unassignedItems: [] };
  let routeEstimateCount = 0;
  if (scheduledTail.length) {
    const miniPlan = { ...plan, days: [{ dayNumber: 1, items: scheduledTail }], startLocation: actualAnchor ? (selected.location || selected) : origin };
    const anchorEndMinutes = Number(actualTime.slice(0, 2)) * 60 + Number(actualTime.slice(3, 5)) + (actualAnchor ? anchorDuration : 0);
    const departureAfterAnchor = `${String(Math.floor((anchorEndMinutes % 1440) / 60)).padStart(2, '0')}:${String(anchorEndMinutes % 60).padStart(2, '0')}`;
    const routeOrigin = actualAnchor ? (selected.location || selected) : origin;
    const options = { days: 1, travelerCount: Number(body.travelerCount) || plan.travelerCount || 1, departureTime: departureAfterAnchor,
      startLocation: routeOrigin, maxStopsPerDay: Math.min(8, Math.max(1, Number(body.maxStopsPerDay || plan.maxStopsPerDay || 8))),
      transportMode: body.transportMode || plan.transportMode || 'auto', budget: body.budget ?? plan.budget ?? null };
    const [{ schedulePlan }, { buildRouteEstimates }] = await Promise.all([import('./aiPlannerEngine.js'), import('./aiSuggestionService.js')]);
    const draft = schedulePlan(miniPlan, options);
    const estimates = await buildRouteEstimates(draft, { startLocation: routeOrigin, transportMode: options.transportMode });
    const scheduled = schedulePlan(miniPlan, { ...options, routeEstimates: estimates });
    routeEstimateCount = Object.keys(estimates || {}).length;
    const lockedByKey = new Map(scheduledTail.filter(item => item.userTimeLocked && item.startTime).map(item => [item._actualTimeKey, item]));
    const remaining = [...(scheduled.days[0]?.items || []), ...(scheduled.days[0]?.unassignedItems || [])].map(item => {
      const original = lockedByKey.get(item._actualTimeKey);
      const { _actualTimeKey, ...clean } = item;
      return original ? { ...clean, startTime: original.startTime, endTime: original.endTime, userTimeLocked: true } : clean;
    });
    nextDay = { ...nextDay, items: [...prefix, ...(actualAnchor ? [actualAnchor] : []), ...remaining] };
  } else if (actualAnchor) {
    nextDay = { ...nextDay, items: [...prefix, actualAnchor] };
  }
  const nextPlan = { ...plan, days: plan.days.map((day, index) => index === dayNumber - 1 ? nextDay : day) };
  const changes = nextDay.items.flatMap((item, position) => {
    const previous = allCurrentDayItems.find(candidate => String(candidate.locationId || candidate.location?.id || candidate.id || candidate.locationName) === String(item.locationId || item.location?.id || item.id || item.locationName));
    const beforeIndex = previous ? allCurrentDayItems.indexOf(previous) : -1;
    if (!previous || beforeIndex === position && previous.startTime === item.startTime && previous.endTime === item.endTime) return [];
    return [{ name: item.locationName || item.location?.name || item.customName || 'Điểm dừng', fromStart: previous.startTime || null,
      toStart: item.startTime || null, fromEnd: previous.endTime || null, toEnd: item.endTime || null,
      reordered: beforeIndex !== position, durationChanged: Number(previous.durationMinutes || 0) !== Number(item.durationMinutes || 0),
      reason: beforeIndex !== position ? 'Đổi thứ tự để phù hợp giờ thực tế và quãng đường.' : 'Dời giờ theo mốc thực tế, thời lượng và quãng đường.',
      travelMinutes: item.travelMinutesFromPrevious ?? item.travelMinutesToNext ?? null }];
  });
  const skipped = scenario === 'unavailable' ? [{ name: selected.locationName || selected.location?.name || selected.customName || 'Địa điểm',
    reason: String(adjustment.note || instruction || 'Bạn cho biết không thể đến địa điểm này.').slice(0, 300) }] : [];
  const unsourcedOpeningHours = [...(actualAnchor ? [selected] : []), ...tail].some(item => !String((item.location || item)?.openingHours || '').trim());
  return { plan: nextPlan, changed: changes.length > 0 || skipped.length > 0, changes, skipped, routeEstimateCount,
    summary: scenario === 'unavailable' ? `Đề xuất bỏ qua ${skipped[0]?.name} và xếp lại các điểm phía sau.` : `Tính lại lịch từ ${actualTime} cho ${tail.length + 1} điểm chưa diễn ra.`,
    missingData: [...(routeEstimateCount < Math.max(0, tail.length - 1) ? ['Một số thời gian di chuyển là ước tính do thiếu dữ liệu tuyến.'] : []),
      ...(unsourcedOpeningHours ? ['Một số địa điểm chưa có giờ mở cửa đáng tin cậy; hãy kiểm tra trực tiếp trước khi đi.'] : [])] };
}


export async function searchManualPlaces(body = {}) {
  const query = String(body.query || '').trim();
  if (!query || query.length > 500) throw { status: 400, code: 'INVALID_PLACE_QUERY', message: 'Mô tả địa điểm cần từ 1 đến 500 ký tự.' };
  const region = String(body.destination || '').trim();
  const candidates = await queryLocations({ region, limit: 300 });
  if (!candidates.length) return { suggestions: [], missingData: ['Không tìm thấy địa điểm trong dữ liệu hệ thống.'] };
  const anchor = body.anchor && Number.isFinite(Number(body.anchor.latitude)) && Number.isFinite(Number(body.anchor.longitude)) ? { latitude: Number(body.anchor.latitude), longitude: Number(body.anchor.longitude) } : null;
  const ranked = await rankRows(query, candidates, { region: region || null, needs: body.preferences || body.needs || [], budget: body.budget, limit: 20, anchor });
  const excluded = new Set([...(body.dayItems || []), ...(body.previousDayItems || [])].map(item => String(item.locationId || item.id || '')));
  return { suggestions: ranked.filter(row => !excluded.has(row.id)).map(row => ({ ...row, id: row.id, matchScore: row.aiScore, matchReason: row.aiReason })), missingData: ['Kết quả chỉ gồm bản ghi trong dữ liệu địa điểm PlanTravel.'] };
}

export async function searchManualPlacesByImage(body = {}) {
  const imageDataUrl = String(body.imageDataUrl || '');
  if (!/^data:image\/(?:png|jpe?g|webp);base64,[A-Za-z0-9+/=]+$/i.test(imageDataUrl) || imageDataUrl.length > 7_000_000) throw { status: 400, code: 'INVALID_IMAGE', message: 'Ảnh cần ở dạng PNG/JPEG/WebP và không vượt quá 5 MB.' };
  try {
    const { data } = await axios.post(`${AI_V2_URL}/places/search-image`, { ...body, region: body.region || body.destination || undefined, imageDataUrl }, { timeout: 30000 });
    const results = Array.isArray(data.results) ? data.results : [];
    const rows = await queryLocations({ ids: results.map(item => item.databaseId), limit: 100 });
    const byStable = new Map(rows.map(row => [row.stableId, row]));
    let ordered = results.map((item, index) => ({ item, imageRank: index + 1 }));
    const textQuery = String(body.query || '').trim();
    if (textQuery && rows.length) {
      const textRanked = await rankRows(textQuery, rows, { region: body.region || body.destination || null, needs: body.preferences || body.needs || [], budget: body.budget, limit: rows.length });
      const textPositions = new Map(textRanked.map((row, index) => [row.stableId, { rank: index + 1, row }]));
      ordered = ordered.map(entry => ({ ...entry, text: textPositions.get(String(entry.item.stableId)) }))
        .sort((a, b) => (1 / (60 + a.imageRank) + (a.text ? 1 / (60 + a.text.rank) : 0))
          - (1 / (60 + b.imageRank) + (b.text ? 1 / (60 + b.text.rank) : 0))).reverse();
    }
    return { ...data, suggestions: ordered.map(({ item, imageRank, text }) => {
      const location = byStable.get(String(item.stableId));
      return location ? { ...location, matchScore: item.score, textMatchScore: text?.row.aiScore ?? null,
        matchReason: text ? `${item.matchReason} Kết hợp thêm độ phù hợp văn bản.` : item.matchReason, imageRank } : null;
    }).filter(Boolean) };
  }
  catch (error) { const d = error?.response?.data?.detail; throw { status: error?.response?.status || 503, code: d?.code || 'IMAGE_SEARCH_UNAVAILABLE', message: d?.message || 'Chưa thể tìm bằng ảnh.' }; }
}

export const aiV2Internals = { serialize, stableId, mapPlanToDatabase, norm, scoreRevisionCandidates,
  prioritizeRevisionCandidates, ensureRevisionDiffers, plannerStartLocation, selectPlannerCandidates, compactPlannerCandidate, isAccessibleCandidate,
  completePlanDailyRhythm, isMealLocation, isRestLocation };
