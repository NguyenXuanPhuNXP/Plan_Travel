import prisma from '../config/db.js';
import { publicPlan } from './itineraryPreview.js';
import { createItinerary } from './itineraryService.js';
import { getFriendRequestStatus } from './friendService.js';
import { getActivityXp, rankForXp } from './profileXpService.js';

const fail = (status, message) => { throw { status, message }; };
const profileSelect = { id: true, full_name: true, avatar_url: true, role: true };

function idOf(value) {
  if (!/^[1-9]\d{0,18}$/.test(String(value)) || BigInt(value) > 9223372036854775807n) fail(404, 'Không tìm thấy hồ sơ hoặc lịch trình.');
  return BigInt(value);
}

function visibilityOf(value) {
  if (!['public', 'private', 'friend'].includes(value)) fail(400, 'Chế độ hiển thị hồ sơ không hợp lệ.');
  return value;
}

async function profilePlanFilter(owner, viewer) {
  const ownerId = idOf(owner);
  const where = { user_id: ownerId, users: { is_active: true } };
  const viewerId = viewer == null ? null : idOf(viewer);
  if (viewerId && await prisma.users.count({ where: { id: viewerId, is_active: true } })) {
    if (ownerId === viewerId) return where;
    return { ...where, OR: [
      { profile_visibility: 'public' },
      { profile_visibility: 'friend', users: { OR: [
        { user_friends_user: { some: { friend_id: viewerId, status: 'accepted' } } },
        { user_friends_friend: { some: { user_id: viewerId, status: 'accepted' } } },
      ] } },
    ] };
  }
  return { ...where, profile_visibility: 'public' };
}

export function createManualItinerary(userId, input) {
  if (!input || typeof input !== 'object' || Array.isArray(input)) fail(400, 'Dữ liệu kế hoạch không hợp lệ.');
  return createItinerary(userId, { ...input, visibility: 'private' }, {
    profileVisibility: visibilityOf(input.profileVisibility === undefined ? 'private' : input.profileVisibility),
    planningSource: 'manual',
  });
}

export async function getProfileItineraries(profileId, viewer) {
  const id = idOf(profileId);
  const profile = await prisma.users.findFirst({ where: { id, is_active: true }, select: profileSelect });
  if (!profile) fail(404, 'Không tìm thấy hồ sơ.');
  const [plans, achievements, requestStatus, activityXp] = await Promise.all([
    profilePlanFilter(id, viewer).then(where => prisma.itineraries.findMany({
      where,
      select: { id: true, name: true, destination: true, trip_date: true, start_time: true, end_time: true, total_days: true, profile_visibility: true, _count: { select: { itinerary_items: true } } },
      orderBy: { id: 'desc' },
    })),
    prisma.user_achievements.findMany({ where: { user_id: id }, select: { code: true, xp: true } }),
    getFriendRequestStatus(viewer, id),
    getActivityXp(prisma, id),
  ]);
  return {
    profile: { id: String(profile.id), name: profile.full_name, avatarUrl: profile.avatar_url, isBusiness: profile.role === 'business',
      rank: rankForXp(activityXp + achievements.reduce((total, award) => total + award.xp, 0)) },
    achievementCodes: achievements.map(award => award.code),
    requestStatus,
    plans: plans.map(plan => ({
      id: String(plan.id), name: plan.name, destination: plan.destination,
      startDate: plan.start_time || plan.trip_date, endDate: plan.end_time,
      totalDays: plan.total_days, profileVisibility: plan.profile_visibility, stopCount: plan._count.itinerary_items,
    })),
  };
}

export async function getProfileItinerary(profileId, itineraryId, viewer) {
  const plan = await prisma.itineraries.findFirst({
    where: { ...await profilePlanFilter(profileId, viewer), id: idOf(itineraryId) },
    include: { itinerary_items: { orderBy: { sort_order: 'asc' }, include: { locations: true, businesses: true } } },
  });
  if (!plan) fail(404, 'Lịch trình không khả dụng trên hồ sơ này.');
  return publicPlan(plan);
}

export async function updateProfileVisibility(itineraryId, userId, value) {
  const profileVisibility = visibilityOf(value);
  const updated = await prisma.itineraries.updateMany({
    where: { id: idOf(itineraryId), user_id: idOf(userId), profile_visibility: { not: null } },
    data: { profile_visibility: profileVisibility },
  });
  if (!updated.count) fail(404, 'Không tìm thấy kế hoạch thủ công thuộc tài khoản của bạn.');
  return { profileVisibility };
}
