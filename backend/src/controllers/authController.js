import * as authService from "../services/authService.js";
import * as passwordRecovery from '../services/passwordRecoveryService.js';

export async function register(req, res) {
    const response = await authService.register(req.body);
    res.status(200).json(response);
}

export async function login(req, res) {
    const response = await authService.login(req.body);
    res.status(200).json(response);
}

export async function loginWithGoogle(req, res) {
    const response = await authService.loginWithGoogle(req.body);
    res.status(200).json(response);
}

export async function refreshToken(req, res) {
    if (!req.body.refreshToken) {
        throw { status: 400, message: "Thiếu refresh token." };
    }

    const response = await authService.refreshToken(req.body.refreshToken);
    res.status(200).json(response);
}

export async function logout(req, res) {
    if (!req.body.refreshToken) {
        throw { status: 400, message: "Thiếu refresh token." };
    }

    await authService.logout(req.body.refreshToken);
    res.status(200).json({ message: "Đăng xuất thành công." });
}

export async function getMe(req, res) {
    const userProfile = await authService.getUserProfile(req.user.id);

    if (!userProfile) {
        throw { status: 404, message: "Không tìm thấy người dùng." };
    }

    res.status(200).json(userProfile);
}

export async function updateProfile(req, res) {
    const response = await authService.updateUserProfile(req.user.id, req.body);
    res.status(200).json(response);
}

export async function changePassword(req, res) {
    const response = await authService.changePassword(req.user.id, req.body);
    res.status(200).json(response);
}

async function handleRecovery(req, res, operation) {
    res.set('Cache-Control', 'no-store');
    try {
        res.json(await operation(req.body));
    } catch (error) {
        if (error.status) throw error;
        console.warn('Lỗi xử lý yêu cầu khôi phục mật khẩu:', error.code || error.name);
        throw { status: 500, message: 'Không thể xử lý yêu cầu đặt lại mật khẩu. Vui lòng thử lại.' };
    }
}

export const forgotPassword = (req, res) => handleRecovery(req, res, passwordRecovery.requestPasswordReset);
export const resetPassword = (req, res) => handleRecovery(req, res, passwordRecovery.resetPassword);
export const startPasswordSetup = (req, res) => handleRecovery(req, res, () => passwordRecovery.requestPasswordSetup(req.user.id));
export const finishPasswordSetup = (req, res) => handleRecovery(req, res, body => passwordRecovery.resetPassword(body, req.user.id));
