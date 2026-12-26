import { createHash, randomBytes } from 'node:crypto';
import bcrypt from 'bcryptjs';
import prisma from '../config/db.js';
import { validateNewPassword } from './authService.js';
import { isEmailConfigured, sendNotificationEmail } from './emailService.js';

const lifetimeMs = 30 * 60_000;
const resendDelayMs = 60_000;
const hash = token => createHash('sha256').update(token).digest('hex');
const validEmail = email => email.length <= 255 && /^[^\s\p{Cc}<>@]+@[^\s\p{Cc}<>@]+\.[^\s\p{Cc}<>@]+$/u.test(email);

function resetLink(setup) {
    try {
        const [frontend] = (process.env.FRONTEND_URL || 'http://localhost:5173').split(',');
        const url = new URL(setup ? '/settings' : '/reset-password', frontend.trim());
        const localHttp = url.protocol === 'http:' && ['localhost', '127.0.0.1', '[::1]'].includes(url.hostname);
        if ((url.protocol === 'https:' || localHttp) && !url.username && !url.password) return url;
    } catch {
        // An invalid frontend URL makes recovery unavailable for every account.
    }
    throw { status: 503, message: 'Chức năng đặt lại mật khẩu qua email hiện chưa khả dụng.' };
}

export async function requestPasswordReset(dto, sendEmail = sendNotificationEmail) {
    const email = typeof dto?.email === 'string' ? dto.email.trim().toLowerCase() : '';
    if (!validEmail(email)) {
        throw { status: 400, message: 'Vui lòng nhập địa chỉ email hợp lệ.' };
    }
    const account = await prisma.users.findUnique({ where: { email }, select: { id: true, email: true } });
    await sendPasswordLink(account?.id, account?.email ?? email, sendEmail, false);
    return { message: 'Nếu email thuộc tài khoản đang hoạt động, bạn sẽ nhận được liên kết đặt lại mật khẩu.' };
}

export async function requestPasswordSetup(userId, sendEmail = sendNotificationEmail) {
    const account = await prisma.users.findUnique({ where: { id: BigInt(userId) }, select: { id: true, email: true, is_active: true, password_hash: true } });
    if (!account?.is_active || account.password_hash) throw { status: 409, message: 'Tài khoản đã có mật khẩu. Hãy dùng chức năng đổi mật khẩu.' };
    if (!validEmail(account.email)) throw { status: 400, message: 'Email tài khoản không hợp lệ.' };

    await sendPasswordLink(account.id, account.email, sendEmail, true);
    return { message: 'Hãy kiểm tra email tài khoản để mở liên kết tạo mật khẩu.' };
}

async function sendPasswordLink(userId, recipient, sendEmail, setup) {
    if (!isEmailConfigured()) {
        throw { status: 503, message: 'Chức năng xác minh mật khẩu qua email hiện chưa khả dụng.' };
    }
    const link = resetLink(setup);
    const token = randomBytes(32).toString('base64url');
    const tokenHash = hash(token);
    const now = Date.now();
    const issued = await prisma.users.updateMany({
        where: {
            id: userId && validEmail(recipient) ? userId : 0n,
            email: recipient,
            is_active: true,
            ...(setup ? { password_hash: null } : {}),
            OR: [
                { password_reset_expires_at: null },
                { password_reset_expires_at: { lte: new Date(now + lifetimeMs - resendDelayMs) } },
                { password_reset_email: { not: recipient } }
            ]
        },
        data: {
            password_reset_hash: tokenHash,
            password_reset_email: recipient,
            password_reset_expires_at: new Date(now + lifetimeMs)
        }
    });
    if (!issued.count) {
        if (setup) throw { status: 429, message: 'Hãy chờ một phút trước khi yêu cầu liên kết mới.' };
        return;
    }

    // Fragments stay out of HTTP requests and referrer headers.
    link.hash = new URLSearchParams({ token }).toString();
    const deliver = async () => {
        const result = await sendEmail({
            to: recipient,
            title: setup ? 'Xác minh để tạo mật khẩu PlanTravel' : 'Đặt lại mật khẩu PlanTravel',
            message: `Mở liên kết sau để đặt mật khẩu mới cho tài khoản PlanTravel. Liên kết dùng một lần và hết hạn sau 30 phút.\r\n\r\n${link.href}\r\n\r\nNếu bạn không yêu cầu đổi mật khẩu, hãy bỏ qua email này.`
        });
        if (!result.sent) throw new Error('SMTP did not accept the message.');
    };
    const delivery = deliver().catch(async error => {
        console.warn('Không gửi được thư đặt mật khẩu qua SMTP.', error.smtpStatus || error.code || error.name);
        await prisma.users.updateMany({
            where: { id: userId, password_reset_hash: tokenHash },
            data: { password_reset_hash: null, password_reset_email: null, password_reset_expires_at: null }
        }).catch(cleanupError => console.warn('Không xóa được liên kết chưa gửi.', cleanupError.code || cleanupError.name));
        if (setup) throw { status: 503, code: 'EMAIL_DELIVERY_FAILED', message: 'Không gửi được email xác minh. Vui lòng thử lại sau.' };
    });
    // Keep the public response independent of account existence and mail delivery.
    if (setup) await delivery;
}

export async function resetPassword(dto, setupUserId) {
    const invalidLink = { status: 400, code: 'INVALID_RESET_LINK', message: 'Liên kết đặt lại mật khẩu đã hết hạn hoặc không hợp lệ. Vui lòng yêu cầu liên kết mới.' };
    if (typeof dto?.token !== 'string' || !/^[A-Za-z0-9_-]{43}$/.test(dto.token)) throw invalidLink;

    const newPassword = validateNewPassword(dto);
    const tokenHash = hash(dto.token);
    const account = await prisma.users.findUnique({
        where: { password_reset_hash: tokenHash },
        select: { id: true, password_reset_email: true, password_reset_expires_at: true, email: true, is_active: true, password_hash: true }
    });
    if (!account?.is_active || account.email !== account.password_reset_email || account.password_reset_expires_at <= new Date()) throw invalidLink;
    if (setupUserId !== undefined && (account.id !== BigInt(setupUserId) || account.password_hash)) throw invalidLink;

    const passwordHash = await bcrypt.hash(newPassword, 10);
    const changed = await prisma.users.updateMany({
        where: {
            id: account.id, is_active: true, email: account.email,
            ...(setupUserId !== undefined ? { password_hash: null } : {}),
            password_reset_hash: tokenHash,
            password_reset_expires_at: { gt: new Date() }
        },
        data: {
            password_hash: passwordHash,
            password_version: { increment: 1 },
            updated_at: new Date(),
            password_reset_hash: null,
            password_reset_email: null,
            password_reset_expires_at: null
        }
    });
    if (!changed.count) throw invalidLink;

    return { message: 'Đã đặt lại mật khẩu. Vui lòng đăng nhập bằng mật khẩu mới.' };
}
