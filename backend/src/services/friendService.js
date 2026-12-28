import prisma from "../config/db.js";
import { createNotification } from './notificationService.js';
import { idOf } from './mobileInput.js';

const pairFilter = (userId, targetId) => ({
    OR: [{ user_id: userId, friend_id: targetId }, { user_id: targetId, friend_id: userId }],
});

function statusOf(relation, viewerId) {
    if (!relation) return null;
    if (relation.status === 'accepted') return 'accepted';
    return relation.user_id === viewerId ? 'sent' : 'received';
}

async function relationFor(db, viewerId, targetId) {
    const relations = await db.user_friends.findMany({
        where: pairFilter(viewerId, targetId),
        select: { user_id: true, status: true },
    });
    return relations.find(relation => relation.status === 'accepted') ?? relations[0];
}

export async function getFriendRequestStatus(viewerId, targetId) {
    if (viewerId == null || String(viewerId) === String(targetId)) return null;
    const viewer = idOf(viewerId);
    return statusOf(await relationFor(prisma, viewer, idOf(targetId)), viewer);
}

function serializeUser(user, isFriend = false, requestStatus = null) {
    return {
        id: user.id?.toString(),
        fullName: user.full_name,
        name: user.full_name,
        email: user.email,
        avatarUrl: user.avatar_url,
        avatar: user.avatar_url,
        isFriend,
        requestStatus
    };
}

export async function getFriends(userId) {
    let currentUserId = 0n;
    try {
        currentUserId = BigInt(userId);
    } catch {
        return [];
    }

    const friendRelations = await prisma.user_friends.findMany({
        where: {
            OR: [
                { user_id: currentUserId, status: "accepted" },
                { friend_id: currentUserId, status: "accepted" }
            ]
        },
        include: {
            user: true,
            friend: true
        }
    });

    return friendRelations.map(rel => {
        const isUserRequester = rel.user_id === currentUserId;
        const friendUser = isUserRequester ? rel.friend : rel.user;
        return serializeUser(friendUser, true, "accepted");
    });
}

export async function searchUsers(userId, query = "") {
    const search = String(query || "").trim();

    let currentUserId = 0n;
    try {
        currentUserId = BigInt(userId);
    } catch {
        currentUserId = 0n;
    }

    const where = {
        is_active: true,
        ...(currentUserId > 0n ? { NOT: { id: currentUserId } } : {})
    };

    if (search.length >= 1) {
        where.OR = [
            { email: { contains: search } },
            { full_name: { contains: search } }
        ];
    }

    const users = await prisma.users.findMany({
        where,
        select: {
            id: true,
            full_name: true,
            email: true,
            avatar_url: true
        },
        orderBy: { created_at: "desc" },
        take: 30
    });

    const relations = currentUserId > 0n ? await prisma.user_friends.findMany({
        where: {
            OR: [
                { user_id: currentUserId },
                { friend_id: currentUserId }
            ]
        }
    }) : [];

    return users.map(u => {
        const uIdStr = u.id?.toString();
        const rel = relations.find(r => r.user_id?.toString() === uIdStr || r.friend_id?.toString() === uIdStr);
        const status = statusOf(rel, currentUserId);
        return serializeUser(u, status === "accepted", status);
    });
}

export async function sendFriendRequest(userId, { email, userId: targetUserId } = {}) {
    const requesterId = idOf(userId);
    const target = targetUserId
        ? await prisma.users.findUnique({ where: { id: idOf(targetUserId) } })
        : await prisma.users.findUnique({ where: { email: String(email || "").trim().toLowerCase() } });

    if (!target || !target.is_active) {
        throw { status: 404, message: "Không tìm thấy người dùng này." };
    }

    if (target.id === requesterId) {
        throw { status: 400, message: "Không thể tự kết bạn với chính mình." };
    }

    const status = await prisma.$transaction(async tx => {
        // The two directions share the same lock order.
        await tx.$queryRaw`SELECT id FROM users WHERE id IN (${requesterId}, ${target.id}) ORDER BY id FOR UPDATE`;
        const current = statusOf(await relationFor(tx, requesterId, target.id), requesterId);
        if (current) return current;
        await tx.user_friends.create({ data: { user_id: requesterId, friend_id: target.id, status: 'pending' } });
        return null;
    }, { isolationLevel: 'ReadCommitted' });
    if (status === 'received') return acceptFriendRequest(userId, target.id);
    if (status === 'accepted') throw { status: 400, message: "Đã là bạn bè." };
    if (status === 'sent') throw { status: 400, message: "Đã gửi lời mời trước đó." };

    const requester = await prisma.users.findUnique({ where: { id: requesterId } });

    // Create notification
    await createNotification({ db: prisma, userId: target.id, type: "friend_request", title: "Lời mời kết bạn", message: `${requester?.full_name || "Một người dùng"} đã gửi cho bạn một lời mời kết bạn.` });

    return { message: "Đã gửi lời mời kết bạn.", requestStatus: 'sent' };
}

export async function acceptFriendRequest(userId, friendId) {
    const targetId = idOf(friendId);
    const receiverId = idOf(userId);
    const changed = await prisma.user_friends.updateMany({
        where: { user_id: targetId, friend_id: receiverId, status: "pending" },
        data: { status: "accepted" }
    });
    if (!changed.count) throw { status: 404, message: "Không tìm thấy lời mời." };

    const receiver = await prisma.users.findUnique({ where: { id: receiverId } });

    // Create notification
    await createNotification({ db: prisma, userId: targetId, type: "friend_accept", title: "Đã chấp nhận kết bạn", message: `${receiver?.full_name || "Bạn của bạn"} đã chấp nhận lời mời kết bạn của bạn.` });

    return getFriends(userId);
}

export async function cancelFriendRequest(userId, friendId) {
    const senderId = idOf(userId);
    const targetId = idOf(friendId);
    await prisma.user_friends.deleteMany({
        where: { user_id: senderId, friend_id: targetId, status: 'pending' },
    });
    return { requestStatus: await getFriendRequestStatus(senderId, targetId) };
}

export async function rejectFriendRequest(userId, friendId) {
    const targetId = BigInt(friendId);
    const receiverId = BigInt(userId);

    await prisma.user_friends.deleteMany({
        where: { user_id: targetId, friend_id: receiverId, status: "pending" }
    });

    return { message: "Đã từ chối." };
}

export async function removeFriend(userId, friendId) {
    const requesterId = BigInt(userId);
    const targetId = BigInt(friendId);

    await prisma.user_friends.deleteMany({
        where: {
            OR: [
                { user_id: requesterId, friend_id: targetId },
                { user_id: targetId, friend_id: requesterId }
            ]
        }
    });

    return getFriends(userId);
}

export async function getNotifications(userId) {
    let currentUserId = 0n;
    try {
        currentUserId = BigInt(userId);
    } catch {
        return { notifications: [], friendRequests: [] };
    }

    // Get db notifications
    const dbNotifs = await prisma.user_notifications.findMany({
        where: { user_id: currentUserId },
        orderBy: { created_at: "desc" },
        take: 30
    });

    // Also get pending friend requests to show in UI
    const pendingRequests = await prisma.user_friends.findMany({
        where: { friend_id: currentUserId, status: "pending" },
        include: { user: true },
        orderBy: { created_at: "desc" }
    });

    return {
        notifications: dbNotifs.map(n => ({
            id: n.id.toString(),
            type: n.type,
            title: n.title,
            message: n.message,
            isRead: n.is_read,
            createdAt: n.created_at
        })),
        friendRequests: pendingRequests.map(r => ({
            id: r.user.id.toString(),
            user: serializeUser(r.user),
            createdAt: r.created_at
        }))
    };
}

export async function markNotificationsRead(userId) {
    let currentUserId = 0n;
    try {
        currentUserId = BigInt(userId);
    } catch {
        return;
    }

    await prisma.user_notifications.updateMany({
        where: { user_id: currentUserId, is_read: false },
        data: { is_read: true }
    });
}
