import apiClient from './apiClient';

export const authService = {
  loginWithGoogle: async (data) => {
    const response = await apiClient.post('/auth/google', data);
    return response.data;
  },
  login: async (email, password) => {
    const response = await apiClient.post('/auth/login', { email, password });
    return response.data;
  },
  register: async (data) => {
    const response = await apiClient.post('/auth/register', {
      fullName: data.name,
      email: data.email,
      phone: data.phone || null,
      password: data.password,
      confirmPassword: data.confirmPassword,
    });
    return response.data;
  },
  logout: async (refreshToken) => {
    const response = await apiClient.post('/auth/logout', { refreshToken });
    return response.data;
  },
  refreshToken: async (refreshToken) => {
    const response = await apiClient.post('/auth/refresh', { refreshToken });
    return response.data;
  },
  getMe: async () => {
    const response = await apiClient.get('/auth/me');
    return response.data;
  },
  updateProfile: async (data) => {
    const response = await apiClient.patch('/auth/profile', data);
    return response.data;
  },
  changePassword: async (data) => {
    const response = await apiClient.patch('/auth/change-password', data);
    return response.data;
  },
  forgotPassword: async (email) => {
    const response = await apiClient.post('/auth/forgot-password', { email }, { timeout: 10000 });
    return response.data;
  },
  startPasswordSetup: async () => {
    const response = await apiClient.post('/auth/password-setup', {}, { timeout: 25000 });
    return response.data;
  },
  finishPasswordSetup: async (data) => {
    const response = await apiClient.patch('/auth/password-setup', data, { timeout: 10000 });
    return response.data;
  },
  resetPassword: async (data) => {
    const response = await apiClient.post('/auth/reset-password', data, { timeout: 10000 });
    return response.data;
  }
};
