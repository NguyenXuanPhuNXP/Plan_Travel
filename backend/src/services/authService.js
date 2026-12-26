import { OAuth2Client } from "google-auth-library";
import bcrypt from "bcryptjs";
import prisma from "../config/db.js";
import {
    generateAccessToken,
    generateRefreshToken,
    hashToken
} from "./jwtService.js";

/**
 * Đăng ký user mới
 * Tương đương AuthService.RegisterAsync trong C#
 */
export async function register(dto) {
    const fullName = String(dto.fullName || dto.name || "").trim();
    const email = String(dto.email || "").trim().toLowerCase();
    const phone = dto.phone ? String(dto.phone).trim() : null;
    const password = String(dto.password || "");
    const confirmPassword = String(dto.confirmPassword || "");

    if (!fullName) {
        throw { status: 400, message: "Họ và tên là bắt buộc." };
    }
    if (!email) {
        throw { status: 400, message: "Email là bắt buộc." };
    }
    if (password.length < 6) {
        throw { status: 400, message: "Mật khẩu cần ít nhất 6 ký tự." };
    }
    if (password !== confirmPassword) {
        throw { status: 400, message: "Mật khẩu xác nhận không khớp." };
    }

    const existingEmail = await prisma.users.findUnique({ where: { email } });
    if (existingEmail) {
        throw { status: 400, message: "Email này đã được sử dụng." };
    }

    if (phone) {
        const existingPhone = await prisma.users.findUnique({ where: { phone } });
        if (existingPhone) {
            throw { status: 400, message: "Số điện thoại này đã được sử dụng." };
        }
    }

    const passwordHash = await bcrypt.hash(password, 10);


    const user = await prisma.users.create({
        data: {
            full_name: fullName,
            email,
            phone: phone || null,
            password_hash: passwordHash,
            role: "user",
            is_active: true
        }
    });

    return await createAuthResponse(user);
}

/**
 * Đăng nhập
 * Tương đương AuthService.LoginAsync trong C#
 */
export async function login(dto) {
    const email = String(dto.email || "").trim().toLowerCase();
    const password = String(dto.password || "");

    const user = await prisma.users.findUnique({ where: { email } });
    if (!user || !user.password_hash) {
        throw { status: 401, message: "Email hoặc mật khẩu không chính xác." };
    }

    const isValid = await bcrypt.compare(password, user.password_hash);
    if (!isValid) {
        throw { status: 401, message: "Email hoặc mật khẩu không chính xác." };
    }

    if (!user.is_active) {
        throw { status: 401, message: "Tài khoản của bạn đã bị vô hiệu hóa." };
    }

    return await createAuthResponse(user);
}

/**
 * Refresh token
 * Tương đương AuthService.RefreshTokenAsync trong C#
 */
export async function refreshToken(refreshTokenValue) {
    if (typeof refreshTokenValue !== 'string' || !refreshTokenValue) throw { status: 400, message: 'Refresh token không hợp lệ.' };
    const tokenHash = hashToken(refreshTokenValue);
    return prisma.$transaction(async tx => {
        const savedToken = await tx.refresh_tokens.findUnique({
            where: { token_hash: tokenHash },
            include: { users: true }
        });

        if (
            !savedToken ||
            savedToken.revoked_at !== null ||
            savedToken.expires_at <= new Date() ||
            !savedToken.users.is_active ||
            savedToken.password_version !== savedToken.users.password_version
        ) {
            throw { status: 401, message: "Refresh token không hợp lệ hoặc đã hết hạn." };
        }

        // Revoke token hiện tại
        const claimed = await tx.refresh_tokens.updateMany({
            where: { id: savedToken.id, revoked_at: null, expires_at: { gt: new Date() } },
            data: { revoked_at: new Date() }
        });
        if (claimed.count !== 1) throw { status: 401, message: 'Refresh token đã được sử dụng.' };
        return createAuthResponse(savedToken.users, tx);
    });
}

/**
 * Đăng xuất - revoke refresh token
 * Tương đương AuthService.LogoutAsync trong C#
 */
export async function logout(refreshTokenValue) {
    if (typeof refreshTokenValue !== 'string' || !refreshTokenValue) throw { status: 400, message: 'Refresh token không hợp lệ.' };
    const tokenHash = hashToken(refreshTokenValue);

    const savedToken = await prisma.refresh_tokens.findUnique({
        where: { token_hash: tokenHash }
    });

    if (savedToken && savedToken.revoked_at === null) {
        await prisma.$transaction(async tx => {
            const revoked = await tx.refresh_tokens.updateMany({
                where: { id: savedToken.id, revoked_at: null }, data: { revoked_at: new Date() }
            });
            if (revoked.count) await tx.trip_executions.updateMany({
                where: { user_id: savedToken.user_id, location_sharing: true },
                data: { location_sharing: false, sharing_version: { increment: 1 }, latitude: null, longitude: null, accuracy_meters: null, captured_at: null }
            });
        });
    }
}

/**
 * Lấy profile user
 * Tương đương AuthService.GetUserProfileAsync trong C#
 */
export async function getUserProfile(userId) {
    const user = await prisma.users.findUnique({
        where: { id: BigInt(userId) }
    });

    if (!user) return null;

    return buildUserProfile(user);
}

export async function updateUserProfile(userId, dto) {
    const fullName = String(dto.fullName || "").trim();
    const email = String(dto.email || "").trim().toLowerCase();
    const phone = String(dto.phone || "").trim() || null;
    const avatarUrl = String(dto.avatarUrl || "").trim() || null;
    const notifyInApp = dto.notifyInApp === undefined ? undefined : Boolean(dto.notifyInApp);
    const notifyByEmail = dto.notifyByEmail === undefined ? undefined : Boolean(dto.notifyByEmail);

    if (!fullName || !email) {
        throw { status: 400, message: "Tên hiển thị và email là bắt buộc." };
    }

    const duplicateEmail = await prisma.users.findFirst({
        where: {
            email,
            NOT: { id: BigInt(userId) }
        }
    });
    if (duplicateEmail) {
        throw { status: 400, message: "Email này đã được sử dụng." };
    }

    if (phone) {
        const duplicatePhone = await prisma.users.findFirst({
            where: {
                phone,
                NOT: { id: BigInt(userId) }
            }
        });
        if (duplicatePhone) {
            throw { status: 400, message: "Số điện thoại này đã được sử dụng." };
        }
    }

    const updated = await prisma.users.update({
        where: { id: BigInt(userId) },
        data: {
            full_name: fullName,
            email,
            phone,
            avatar_url: avatarUrl,
            updated_at: new Date()
        }
    });

    // Use raw SQL for preferences so an older generated Prisma Client does
    // not reject the profile update before `prisma generate` is run.
    if (notifyInApp !== undefined || notifyByEmail !== undefined) {
        try {
            if (notifyInApp !== undefined && notifyByEmail !== undefined) {
                await prisma.$executeRaw`UPDATE users SET notify_in_app = ${notifyInApp}, notify_by_email = ${notifyByEmail} WHERE id = ${BigInt(userId)}`;
            } else if (notifyInApp !== undefined) {
                await prisma.$executeRaw`UPDATE users SET notify_in_app = ${notifyInApp} WHERE id = ${BigInt(userId)}`;
            } else {
                await prisma.$executeRaw`UPDATE users SET notify_by_email = ${notifyByEmail} WHERE id = ${BigInt(userId)}`;
            }
        } catch (error) {
            throw { status: 500, message: "Chưa cập nhật được tùy chọn thông báo. Vui lòng chạy migration database rồi thử lại.", cause: error };
        }
    }

    return buildUserProfile(updated);
}

export async function changePassword(userId, dto) {
    const currentPassword = dto?.currentPassword;
    const newPassword = validateNewPassword(dto);
    const user = await prisma.users.findUnique({ where: { id: BigInt(userId) } });
    if (typeof currentPassword !== 'string' || !user?.is_active || !user.password_hash || !(await bcrypt.compare(currentPassword, user.password_hash))) {
        throw { status: 400, message: "Mật khẩu hiện tại không đúng." };
    }

    const changed = await prisma.users.updateMany({
        where: { id: user.id, is_active: true, password_hash: user.password_hash },
        data: {
            password_hash: await bcrypt.hash(newPassword, 10),
            updated_at: new Date(),
            password_reset_hash: null,
            password_reset_email: null,
            password_reset_expires_at: null
        }
    });
    if (!changed.count) throw { status: 409, message: 'Mật khẩu đã được cập nhật. Vui lòng thử lại.' };

    return { message: "Đổi mật khẩu thành công." };
}

export function validateNewPassword(dto) {
    const { newPassword, confirmPassword } = dto ?? {};
    if (typeof newPassword !== 'string' || newPassword.length < 6) {
        throw { status: 400, message: 'Mật khẩu mới cần ít nhất 6 ký tự.' };
    }
    if (Buffer.byteLength(newPassword, 'utf8') > 72) {
        throw { status: 400, message: 'Mật khẩu mới quá dài. Hãy dùng tối đa 72 byte UTF-8.' };
    }
    if (newPassword !== confirmPassword) {
        throw { status: 400, message: 'Mật khẩu xác nhận không khớp.' };
    }
    return newPassword;
}

// ===== HELPERS =====

export async function createAuthResponse(user, db = prisma) {
    const accessToken = generateAccessToken(user);
    const newRefreshToken = generateRefreshToken();
    const refreshTokenHash = hashToken(newRefreshToken);

    const expiryDays = parseInt(process.env.REFRESH_TOKEN_EXPIRY_DAYS || "7", 10);

    await db.refresh_tokens.create({
        data: {
            user_id: user.id,
            token_hash: refreshTokenHash,
            password_version: user.password_version ?? 0,
            expires_at: new Date(Date.now() + expiryDays * 24 * 60 * 60 * 1000)
        }
    });

    return {
        token: accessToken,
        refreshToken: newRefreshToken,
        user: buildUserProfile(user)
    };
}

function buildUserProfile(user) {
    return {
        id: Number(user.id),
        fullName: user.full_name,
        email: user.email,
        phone: user.phone || null,
        avatarUrl: user.avatar_url || null,
        hasPassword: Boolean(user.password_hash),
        notifyInApp: user.notify_in_app ?? true,
        notifyByEmail: user.notify_by_email ?? false,
        role: user.role === "admin" ? 1 : user.role === "business" ? 2 : 0
    };
}


/**
 * Đăng nhập / đăng ký qua Google
 */
export async function loginWithGoogle(dto) {
    const idToken = dto.credential || dto.idToken;
    if (!idToken || String(idToken).startsWith('mock-')) {
        throw { status: 401, message: 'Google ID token is required.' };
    }
    if (!process.env.GOOGLE_CLIENT_ID) {
        throw { status: 503, message: 'Google sign-in is not configured.' };
    }
    let payload;
    try {
        const ticket = await new OAuth2Client(process.env.GOOGLE_CLIENT_ID).verifyIdToken({
            idToken, audience: process.env.GOOGLE_CLIENT_ID
        });
        payload = ticket.getPayload();
        if (!payload?.email_verified || !payload.email) throw new Error('Unverified email');
    } catch {
        throw { status: 401, message: 'Invalid Google ID token.' };
    }
    const email = payload.email.trim().toLowerCase();
    const fullName = payload.name || email.split('@')[0];
    const avatarUrl = payload.picture || null;

    let user = await prisma.users.findUnique({ where: { email } });

    if (!user) {
        const dummyPassword = await bcrypt.hash(Math.random().toString(36), 10);
        user = await prisma.users.create({
            data: {
                full_name: fullName,
                email,
                phone: null,
                password_hash: dummyPassword,
                role: "user",
                avatar_url: avatarUrl,
                is_active: true
            }
        });
    }

    if (!user.is_active) {
        throw { status: 401, message: "Tài khoản của bạn đã bị vô hiệu hóa." };
    }

    return await createAuthResponse(user);
}

/**
 * Đảm bảo tài khoản admin mặc định tồn tại trong hệ thống
 */
export async function ensureAdminAccount() {
    try {
        const adminEmail = process.env.ADMIN_EMAIL;
        const adminPassword = process.env.ADMIN_PASSWORD;
        if (!adminEmail || !adminPassword) return;
        const existingAdmin = await prisma.users.findUnique({
            where: { email: adminEmail }
        });

        if (!existingAdmin) {
            const passwordHash = await bcrypt.hash(adminPassword, 10);
            await prisma.users.create({
                data: {
                    full_name: "Quản Trị Viên",
                    email: adminEmail,
                    phone: "0900000000",
                    password_hash: passwordHash,
                    role: "admin",
                    is_active: true,
                    avatar_url: "https://images.unsplash.com/photo-1534528741775-53994a69daeb?auto=format&fit=crop&q=80&w=200"
                }
            });
            console.log("Admin account initialized.");
        }
    } catch (err) {
        console.warn("⚠️ Không thể kết nối DB để kiểm tra tài khoản Admin mặc định:", err.message);
    }
}
