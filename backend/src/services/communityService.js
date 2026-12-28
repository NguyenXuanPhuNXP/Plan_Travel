import prisma from '../config/db.js';
import { Prisma } from '@prisma/client';
import { saveCommunityPhotos, removeCommunityPhotos } from './communityPhotos.js';
import { createNotification } from './notificationService.js';
import { createItinerary } from './itineraryService.js';
import { publicPlan, dayOfPlan } from './itineraryPreview.js';
import { awardActivityXp } from './profileXpService.js';

const authorSelect = { id: true, full_name: true, avatar_url: true };
const postInclude = viewerId => ({
  author: { select: authorSelect },
  _count: { select: { comments: { where: { deleted_at: null } }, ratings: true, copies: true, likes: true } },
  ...(viewerId ? { likes: { where: { user_id: idValue(viewerId) }, select: { user_id: true } } } : {}),
});
const authorDTO = author => ({ id: String(author.id), name: author.full_name, avatarUrl: author.avatar_url });
const commentInclude = viewerId => ({
  author: { select: authorSelect },
  _count: { select: { likes: true } },
  ...(viewerId ? {
    likes: { where: { user_id: idValue(viewerId) }, select: { user_id: true } },
    reports: { where: { user_id: idValue(viewerId) }, select: { user_id: true } },
  } : {}),
});
const deletedCommentDTO = id => ({ id: String(id), deleted: true, content: '', author: { id: null, name: 'Bình luận đã bị xóa', avatarUrl: null } });
const commentDTO = comment => comment.deleted_at ? deletedCommentDTO(comment.id) : ({
  id: String(comment.id), content: comment.content, photos: comment.photos || [],
  createdAt: comment.created_at, editedAt: comment.edited_at, author: authorDTO(comment.author),
  likeCount: comment._count.likes, liked: Boolean(comment.likes?.length), reported: Boolean(comment.reports?.length),
});
const fail = (status, message) => { throw { status, message }; };
const idValue = value => {
  if (!/^[1-9]\d{0,18}$/.test(String(value)) || BigInt(value) > 9223372036854775807n) fail(400, 'Mã không hợp lệ.');
  return BigInt(value);
};
const text = (value, name, max) => {
  if (typeof value !== 'string' || !value.trim() || value.trim().length > max) fail(400, `${name} phải có từ 1 đến ${max} ký tự.`);
  return value.trim();
};

function postContent(input) {
  if (!input || typeof input !== 'object' || Array.isArray(input)) fail(400, 'Dữ liệu bài viết không hợp lệ.');
  if (input.content === undefined) return '';
  if (typeof input.content !== 'string' || input.content.trim().length > 10000) fail(400, 'Nội dung phải là văn bản tối đa 10000 ký tự.');
  return input.content.trim();
}

function postInput(input) {
  const content = postContent(input);
  const title = text(input.title, 'Tiêu đề', 200);
  const destination = text(input.destination, 'Điểm đến', 200);
  const day = String(input.traveledOn || '');
  const date = new Date(`${day}T00:00:00Z`);
  const today = new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Ho_Chi_Minh' }).format(new Date());
  if (!/^\d{4}-\d{2}-\d{2}$/.test(day) || !Number.isFinite(date.getTime()) || date.toISOString().slice(0, 10) !== day || day < '1000-01-01' || day > today) fail(400, 'Ngày trải nghiệm phải hợp lệ và không ở tương lai.');
  let coverImage = null;
  if (input.coverImage) {
    coverImage = text(input.coverImage, 'Đường dẫn ảnh', 500);
    let url;
    try { url = new URL(coverImage); } catch { fail(400, 'Đường dẫn ảnh không hợp lệ.'); }
    if (!['https:', 'http:'].includes(url.protocol) || url.username || url.password) fail(400, 'Ảnh phải là một đường dẫn HTTP hoặc HTTPS.');
  }
  return { title, destination, content, traveled_on: date, cover_image: coverImage };
}

async function requirePost(id) {
  const post = await prisma.trip_posts.findUnique({ where: { id: idValue(id) } });
  if (!post) fail(404, 'Bài viết không còn tồn tại.');
  return post;
}

async function lockPost(db, postId) {
  const [post] = await db.$queryRaw`SELECT id, user_id, title FROM trip_posts WHERE id = ${idValue(postId)} FOR UPDATE`;
  if (!post) fail(404, 'Bài viết không còn tồn tại.');
  return post;
}

async function requireComment(db, postId, commentId) {
  const comment = await db.trip_post_comments.findFirst({ where: { id: idValue(commentId), post_id: postId, deleted_at: null } });
  if (!comment) fail(404, 'Không tìm thấy bình luận.');
  return comment;
}

const countComments = (db, postId) => db.trip_post_comments.count({ where: { post_id: postId, deleted_at: null } });

async function serializePosts(posts, viewerId) {
  const ids = posts.map(post => post.id);
  const [averages, mine] = await Promise.all([
    prisma.trip_post_ratings.groupBy({ by: ['post_id'], where: { post_id: { in: ids } }, _avg: { rating: true } }),
    viewerId ? prisma.trip_post_ratings.findMany({ where: { post_id: { in: ids }, user_id: idValue(viewerId) } }) : [],
  ]);
  const averageById = new Map(averages.map(row => [String(row.post_id), row._avg.rating]));
  const mineById = new Map(mine.map(row => [String(row.post_id), row.rating]));
  return posts.map(post => ({
    id: String(post.id), kind: post.kind, title: post.title, destination: post.destination, content: post.content,
    traveledOn: post.traveled_on?.toISOString().slice(0, 10) ?? null, coverImage: post.cover_image,
    likeCount: post._count.likes, liked: Boolean(post.likes?.length),
    photos: post.photos || [],
    plan: post.itinerary_snapshot && !Array.isArray(post.itinerary_snapshot) ? post.itinerary_snapshot : null,
    itinerary: Array.isArray(post.itinerary_snapshot) ? post.itinerary_snapshot : post.itinerary_snapshot?.items || [],
    author: authorDTO(post.author),
    createdAt: post.created_at, updatedAt: post.updated_at,
    commentCount: post._count.comments, ratingCount: post._count.ratings, copyCount: post._count.copies,
    averageRating: averageById.get(String(post.id)) || null, myRating: mineById.get(String(post.id)) || null,
  }));
}

export async function listPosts(viewerId, before, filters = {}) {
  // Keep the existing feed contract for clients that expect trip stories only.
  const kind = filters.kind ?? 'trip';
  if (!['all', 'trip', 'status', 'discussion', 'plans'].includes(kind)) fail(400, 'Loại bài viết không hợp lệ.');
  const and = [];
  if (kind === 'discussion') and.push({ kind: 'status', itinerary_snapshot: { equals: Prisma.AnyNull } });
  else if (kind === 'plans') and.push({ OR: [{ kind: 'trip' }, { kind: 'status', itinerary_snapshot: { not: Prisma.AnyNull } }] });
  else if (kind !== 'all') and.push({ kind });
  const numeric = (key, max, integer = false) => {
    const value = filters[key];
    if (value === undefined || value === '') return null;
    if (typeof value !== 'string' || !/^\d+(\.\d+)?$/.test(value)) fail(400, 'Bộ lọc không hợp lệ.');
    const number = Number(value);
    if (!Number.isFinite(number) || number < 0 || number > max || (integer && !Number.isInteger(number))) fail(400, 'Bộ lọc không hợp lệ.');
    return number;
  };
  if (filters.destination) and.push({ destination: { contains: text(filters.destination, 'Điểm đến', 200) } });
  const days = numeric('days', 365, true);
  if (days !== null) {
    if (days < 1) fail(400, 'Số ngày phải từ 1 đến 365.');
    and.push({ itinerary_snapshot: { path: '$.totalDays', equals: days } });
  }
  const budget = numeric('maxBudget', 999999999999);
  if (budget !== null) and.push({ itinerary_snapshot: { path: '$.budget', gte: 0, lte: budget } });
  if (filters.companions) {
    if (filters.companions === 'solo') and.push({ itinerary_snapshot: { path: '$.travelerCount', equals: 1 } });
    else if (filters.companions === 'group') and.push({ itinerary_snapshot: { path: '$.travelerCount', gt: 1 } });
    else fail(400, 'Người đồng hành không hợp lệ.');
  }
  if (filters.transportMode) {
    if (typeof filters.transportMode !== 'string' || !/^(flight|coach|train|motorbike|car|other)$/.test(filters.transportMode)) fail(400, 'Phương tiện không hợp lệ.');
    and.push({ itinerary_snapshot: { path: '$.transportMode', equals: filters.transportMode } });
  }
  if (filters.preference) {
    if (typeof filters.preference !== 'string' || !/^(beach|mountain|food|culture|nature|shopping|nightlife|adventure|relax|photography)$/.test(filters.preference)) fail(400, 'Sở thích không hợp lệ.');
    and.push({ itinerary_snapshot: { path: '$.preferences', array_contains: [filters.preference] } });
  }
  const stars = numeric('minRating', 5);
  if (stars !== null && stars > 0) {
    const rated = await prisma.trip_post_ratings.groupBy({ by: ['post_id'], _avg: { rating: true }, having: { rating: { _avg: { gte: stars } } } });
    and.push({ id: { in: rated.map(row => row.post_id) } });
  }
  if (before) and.push({ id: { lt: idValue(before) } });
  const posts = await prisma.trip_posts.findMany({ where: and.length ? { AND: and } : {}, include: postInclude(viewerId), orderBy: { id: 'desc' }, take: 21 });
  return { posts: await serializePosts(posts.slice(0, 20), viewerId), nextCursor: posts.length > 20 ? String(posts[19].id) : null };
}

export async function listPopularPosts() {
  // trip_posts is the public feed. Rank all published posts before selecting card fields.
  const posts = await prisma.$queryRaw`
    SELECT id, title, destination, excerpt, cover_image, likes, comments, ratings, copies
    FROM (
      SELECT p.id, p.title, p.destination, LEFT(p.content, 180) AS excerpt, p.cover_image, p.created_at,
        (SELECT COUNT(*) FROM trip_post_likes WHERE post_id = p.id) AS likes,
        (SELECT COUNT(*) FROM trip_post_comments WHERE post_id = p.id AND deleted_at IS NULL) AS comments,
        (SELECT COUNT(*) FROM trip_post_ratings WHERE post_id = p.id) AS ratings,
        (SELECT COUNT(*) FROM trip_post_copies WHERE post_id = p.id) AS copies
      FROM trip_posts p
    ) AS ranked_posts
    WHERE likes + comments + ratings + copies > 0
    ORDER BY likes + comments + ratings + copies DESC, created_at DESC, id DESC
    LIMIT 8
  `;
  return { posts: posts.map(post => ({
    id: String(post.id),
    title: post.title,
    destination: post.destination,
    excerpt: post.excerpt,
    coverImage: post.cover_image,
    likeCount: Number(post.likes),
    commentCount: Number(post.comments),
    ratingCount: Number(post.ratings),
    copyCount: Number(post.copies),
  })) };
}

export async function getPost(id, viewerId, beforeComment) {
  const post = await prisma.trip_posts.findUnique({ where: { id: idValue(id) }, include: { ...postInclude(viewerId), ratings: { include: { author: { select: authorSelect } }, orderBy: { id: 'desc' } } } });
  if (!post) fail(404, 'Bài viết không còn tồn tại.');
  const include = commentInclude(viewerId);
  const comments = await prisma.trip_post_comments.findMany({
    where: { post_id: post.id, parent_id: null, OR: [{ deleted_at: null }, { replies: { some: {} } }], ...(beforeComment ? { id: { lt: idValue(beforeComment) } } : {}) },
    include: { ...include, replies: { include, orderBy: { id: 'asc' } } }, orderBy: { id: 'desc' }, take: 31,
  });
  return { ...(await serializePosts([post], viewerId))[0],
    ratings: post.ratings.map(item => ({ author: authorDTO(item.author), rating: item.rating })),
    comments: comments.slice(0, 30).map(comment => ({ ...commentDTO(comment), replies: comment.replies.map(commentDTO) })),
    nextCommentCursor: comments.length > 30 ? String(comments[29].id) : null,
  };
}

async function insertPost(data) {
  return prisma.$transaction(async tx => {
    const post = await tx.trip_posts.create({ data });
    await awardActivityXp(tx, post.user_id, 'post', post.id);
    return post;
  });
}

export async function createPost(userId, input) {
  if (input?.kind === 'status') return saveStatus(userId, input);
  if (input?.kind !== undefined && input.kind !== 'trip') fail(400, 'Loại bài viết không hợp lệ.');
  const data = postInput(input);
  if (Object.hasOwn(input, 'includeItinerary')) fail(409, 'Cách chia sẻ đã được cập nhật. Hãy tải lại trang để xem kế hoạch sẽ công khai trước khi đăng.');
  const trip = await ownTrip(input.itineraryId, userId);
  const { photos, created } = await saveCommunityPhotos(input.photos ?? []);
  let post;
  try { post = await insertPost({ ...data, destination: trip.destination || data.destination, cover_image: photos[0] || data.cover_image, photos, user_id: idValue(userId), itinerary_id: trip.id, itinerary_snapshot: publicPlan(trip) }); }
  catch (error) { await removeCommunityPhotos(created); throw error; }
  return getPost(post.id, userId);
}

async function ownTrip(id, userId) {
  if (!id) fail(400, 'Hãy chọn một kế hoạch đã tạo để chia sẻ.');
  const trip = await prisma.itineraries.findUnique({ where: { id: idValue(id) }, include: { itinerary_items: { orderBy: { sort_order: 'asc' }, include: { locations: true, businesses: true } } } });
  if (!trip || trip.user_id !== idValue(userId)) fail(403, 'Bạn chỉ được chia sẻ kế hoạch của mình.');
  return trip;
}

async function saveStatus(userId, input, post) {
  const content = postContent(input);
  const trip = input.itineraryId != null ? await ownTrip(input.itineraryId, userId) : null;
  // Omitting itineraryId preserves the published snapshot. Null removes it.
  const plan = trip ? publicPlan(trip) : input.itineraryId === undefined ? post?.itinerary_snapshot : null;
  const { photos, created } = await saveCommunityPhotos(input.photos ?? post?.photos ?? [], post?.photos || []);
  let saved;
  try {
    if (!content && !plan && !photos.length) fail(400, 'Hãy nhập nội dung, thêm ảnh hoặc đính kèm một kế hoạch.');
    const data = {
      kind: 'status', title: plan?.name || 'Thảo luận du lịch', destination: plan?.destination || '',
      content, photos, cover_image: photos[0] || null, traveled_on: null,
      ...(input.itineraryId !== undefined ? { itinerary_id: trip?.id ?? null, itinerary_snapshot: plan ?? Prisma.DbNull } : {}),
    };
    if (post) {
      const updated = await prisma.trip_posts.updateMany({
        where: { id: post.id, version: post.version },
        data: { ...data, version: { increment: 1 } },
      });
      if (!updated.count) fail(409, 'Bài viết đã thay đổi. Hãy mở lại bài viết trước khi lưu.');
      saved = post;
    } else {
      saved = await insertPost({ ...data, user_id: idValue(userId) });
    }
  } catch (error) {
    await removeCommunityPhotos(created);
    throw error;
  }
  await removeCommunityPhotos((post?.photos || []).filter(photo => !photos.includes(photo)));
  return getPost(saved.id, userId);
}

export async function copyPostPlan(postId, userId) {
  const post = await requirePost(postId);
  const plan = post.itinerary_snapshot;
  if (!plan || Array.isArray(plan) || !Array.isArray(plan.items)) fail(400, 'Bài viết này chưa có kế hoạch để sao chép.');
  const items = plan.items.map(item => ({
    customName: item.name, day: item.day || dayOfPlan(item.startTime, plan.startDate),
    startTime: item.startTime, endTime: item.endTime, durationMinutes: item.durationMinutes, travelMinutes: item.travelMinutes,
    ...(item.latitude != null && item.longitude != null ? { manualLocation: { name: item.name, address: item.address, latitude: item.latitude, longitude: item.longitude } } : {}),
  }));
  return createItinerary(userId, {
    name: `${plan.name || post.title} (bản sao)`.slice(0, 200), destination: plan.destination || post.destination,
    startDate: plan.startDate, endDate: plan.endDate,
    totalDays: Math.max(plan.totalDays || 1, ...items.map(item => item.day)),
    travelerCount: plan.travelerCount || 1, transportMode: plan.transportMode, budget: plan.budget,
    preferences: plan.preferences || [], status: 'draft', visibility: 'private', items,
  }, { planningSource: 'community', afterCreate: async tx => {
    await lockPost(tx, post.id);
    await tx.trip_post_copies.createMany({ data: [{ post_id: post.id, user_id: idValue(userId) }], skipDuplicates: true });
  } });
}

export async function updatePost(id, userId, input) {
  const post = await requirePost(id);
  if (post.user_id !== idValue(userId)) fail(403, 'Chỉ tác giả được chỉnh sửa bài viết.');
  if (input?.kind !== undefined && input.kind !== post.kind) fail(400, 'Không thể đổi loại bài viết.');
  if (post.kind === 'status') return saveStatus(userId, input, post);
  const data = postInput(input);
  const trip = input.itineraryId ? await ownTrip(input.itineraryId, userId) : null;
  if (!trip && (!post.itinerary_snapshot || Array.isArray(post.itinerary_snapshot))) fail(400, 'Hãy chọn một kế hoạch đã tạo để đính kèm bài viết.');
  const { photos, created } = await saveCommunityPhotos(input.photos ?? post.photos ?? [], post.photos || []);
  try {
    const updated = await prisma.trip_posts.updateMany({ where: { id: post.id, photos: { equals: post.photos ?? Prisma.DbNull } }, data: { ...data, photos, cover_image: photos[0] || data.cover_image,
      ...(trip ? { itinerary_id: trip.id, destination: trip.destination || data.destination, itinerary_snapshot: publicPlan(trip) } : {}) } });
    if (!updated.count) fail(409, 'Ảnh của bài viết đã thay đổi ở phiên khác. Hãy mở lại bài viết trước khi lưu.');
  }
  catch (error) { await removeCommunityPhotos(created); throw error; }
  await removeCommunityPhotos((post.photos || []).filter(photo => !photos.includes(photo)));
  return getPost(post.id, userId);
}

export async function deletePost(id, userId) {
  const photos = await prisma.$transaction(async tx => {
    const post = await lockPost(tx, id);
    if (post.user_id !== idValue(userId)) fail(403, 'Chỉ tác giả được xóa bài viết.');
    const comments = await tx.trip_post_comments.findMany({ where: { post_id: post.id }, select: { photos: true } });
    const deleted = await tx.trip_posts.delete({ where: { id: post.id } });
    return [...(deleted.photos || []), ...comments.flatMap(comment => comment.photos || [])];
  });
  await removeCommunityPhotos(photos);
}

function commentContent(input, photos) {
  if (input?.content != null && typeof input.content !== 'string') fail(400, 'Nội dung bình luận phải là văn bản.');
  const content = input?.content?.trim() || '';
  if (content.length > 2000 || (!content && !photos?.length)) fail(400, 'Hãy nhập bình luận tối đa 2000 ký tự hoặc đính kèm ảnh.');
  return content;
}

export async function addComment(id, userId, input) {
  const content = commentContent(input, input?.photos);
  const { photos, created } = await saveCommunityPhotos(input?.photos ?? []);
  let saved;
  try {
    saved = await prisma.$transaction(async tx => {
      const post = await lockPost(tx, id);
      const parent = input?.parentId == null ? null : await requireComment(tx, post.id, input.parentId);
      const comment = await tx.trip_post_comments.create({
        data: { post_id: post.id, user_id: idValue(userId), content, photos, parent_id: parent?.parent_id ?? parent?.id ?? null },
        include: commentInclude(userId),
      });
      await awardActivityXp(tx, comment.user_id, 'comment', comment.id);
      return { post, parent, comment };
    });
  } catch (error) { await removeCommunityPhotos(created); throw error; }
  const { post, parent, comment } = saved;
  const preview = content || 'Đã đính kèm ảnh.';
  const notifications = [];
  if (parent && parent.user_id !== comment.user_id) notifications.push(createNotification({
    userId: parent.user_id, type: 'community_reply', title: 'Phản hồi mới cho bình luận của bạn',
    message: `${comment.author.full_name} đã trả lời bình luận của bạn trong bài viết "${post.title}": ${preview}`,
  }));
  if (post.user_id !== comment.user_id && post.user_id !== parent?.user_id) notifications.push(createNotification({
    userId: post.user_id, type: 'community_comment', title: 'Bình luận mới trên bài viết của bạn',
    message: `${comment.author.full_name} đã bình luận bài viết "${post.title}": ${preview}`,
  }));
  for (const notification of await Promise.allSettled(notifications)) {
    if (notification.status === 'rejected') console.warn('Chưa gửi được thông báo bình luận:', notification.reason?.message);
  }
  const result = await getPost(post.id, userId);
  return { ...result, comment: commentDTO(comment), ...(parent ? { reply: commentDTO(comment) } : {}) };
}

export async function deleteComment(postId, commentId, userId) {
  const { photos, result } = await prisma.$transaction(async tx => {
    const post = await lockPost(tx, postId);
    const comment = await requireComment(tx, post.id, commentId);
    const viewer = idValue(userId);
    if (comment.user_id !== viewer && post.user_id !== viewer) fail(403, 'Bạn không có quyền xóa bình luận này.');
    const hasReplies = !comment.parent_id && await tx.trip_post_comments.count({ where: { parent_id: comment.id } });
    const where = { id: comment.id };
    if (hasReplies) {
      await tx.trip_post_comments.update({ where, data: { deleted_at: new Date(), content: '', photos: Prisma.DbNull } });
      await tx.trip_comment_likes.deleteMany({ where: { comment_id: comment.id } });
    } else {
      await tx.trip_post_comments.delete({ where });
    }
    return { photos: comment.photos || [], result: {
      commentCount: await countComments(tx, post.id),
      comment: hasReplies ? deletedCommentDTO(comment.id) : null,
    } };
  });
  await removeCommunityPhotos(photos);
  return result;
}

export async function editComment(postId, commentId, userId, input) {
  let created = [];
  let oldPhotos;
  let saved;
  try {
    saved = await prisma.$transaction(async tx => {
      const post = await lockPost(tx, postId);
      const comment = await requireComment(tx, post.id, commentId);
      if (comment.user_id !== idValue(userId)) fail(403, 'Chỉ người viết được sửa bình luận này.');
      oldPhotos = comment.photos || [];
      const content = commentContent(input, input?.photos ?? oldPhotos);
      const photos = await saveCommunityPhotos(input?.photos ?? oldPhotos, oldPhotos);
      created = photos.created;
      return tx.trip_post_comments.update({ where: { id: comment.id }, data: { content, photos: photos.photos, edited_at: new Date() }, include: commentInclude(userId) });
    });
  } catch (error) { await removeCommunityPhotos(created); throw error; }
  await removeCommunityPhotos(oldPhotos.filter(photo => !saved.photos.includes(photo)));
  return commentDTO(saved);
}

export async function setCommentLike(postId, commentId, userId, liked) {
  return prisma.$transaction(async tx => {
    const post = await lockPost(tx, postId);
    const comment = await requireComment(tx, post.id, commentId);
    const data = { comment_id: comment.id, user_id: idValue(userId) };
    if (liked) {
      const { count } = await tx.trip_comment_likes.createMany({ data: [data], skipDuplicates: true });
      if (count && comment.user_id !== data.user_id) {
        await awardActivityXp(tx, comment.user_id, 'comment_like', `${comment.id}:${data.user_id}`);
      }
    } else await tx.trip_comment_likes.deleteMany({ where: data });
    return { liked, likeCount: await tx.trip_comment_likes.count({ where: { comment_id: comment.id } }) };
  });
}

export async function setPostLike(postId, userId, liked) {
  return prisma.$transaction(async tx => {
    const post = await lockPost(tx, postId);
    const data = { post_id: post.id, user_id: idValue(userId) };
    if (liked) {
      const { count } = await tx.trip_post_likes.createMany({ data: [data], skipDuplicates: true });
      if (count && post.user_id !== data.user_id) {
        await awardActivityXp(tx, post.user_id, 'post_like', `${post.id}:${data.user_id}`);
      }
    } else await tx.trip_post_likes.deleteMany({ where: data });
    return { liked, likeCount: await tx.trip_post_likes.count({ where: { post_id: post.id } }) };
  });
}

export async function reportComment(postId, commentId, userId, input) {
  const reason = text(input?.reason, 'Lý do báo cáo', 500);
  await prisma.$transaction(async tx => {
    const post = await lockPost(tx, postId);
    const comment = await requireComment(tx, post.id, commentId);
    const viewer = idValue(userId);
    if (comment.user_id === viewer) fail(403, 'Bạn không thể báo cáo bình luận của mình.');
    const report = await tx.trip_comment_reports.createMany({ data: [{ comment_id: comment.id, user_id: viewer, reason }], skipDuplicates: true });
    if (!report.count) return;
    const admins = await tx.users.findMany({ where: { role: 'admin', is_active: true }, select: { id: true } });
    if (admins.length) await tx.user_notifications.createMany({ data: admins.map(admin => ({
      user_id: admin.id, type: 'community_comment_report', title: 'Báo cáo bình luận cộng đồng',
      message: `Bài viết #${post.id} "${post.title}", bình luận #${comment.id}. Lý do: ${reason}\nNội dung: ${comment.content || '(ảnh đính kèm)'}`,
    })) });
  });
}

export async function ratePost(id, userId, value) {
  if (!Number.isInteger(value) || value < 1 || value > 5) fail(400, 'Đánh giá phải là số nguyên từ 1 đến 5 sao.');
  const post = await requirePost(id);
  if (post.kind !== 'trip') fail(400, 'Chỉ có thể đánh giá bài chia sẻ trải nghiệm.');
  if (post.user_id === idValue(userId)) fail(403, 'Bạn không thể tự đánh giá bài viết của mình.');
  const where = { post_id_user_id: { post_id: post.id, user_id: idValue(userId) } };
  const previous = await prisma.trip_post_ratings.findUnique({ where });
  const rating = await prisma.trip_post_ratings.upsert({ where, create: { post_id: post.id, user_id: idValue(userId), rating: value }, update: { rating: value }, include: { author: { select: authorSelect } } });
  if (previous?.rating !== value) await createNotification({
    userId: post.user_id, type: 'community_rating', title: 'Đánh giá mới trên bài viết của bạn',
    message: `${rating.author.full_name} đã đánh giá ${value}/5 sao cho bài viết "${post.title}".`,
  });
  return getPost(post.id, userId);
}

export async function removeRating(id, userId) {
  await prisma.trip_post_ratings.deleteMany({ where: { post_id: idValue(id), user_id: idValue(userId) } });
  return getPost(id, userId);
}
