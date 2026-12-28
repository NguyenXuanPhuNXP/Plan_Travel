import React, { createContext, useContext, useState, useEffect } from 'react';
import axios from 'axios';
import apiClient from '../services/apiClient';

const AuthContext = createContext();

const API_BASE = import.meta.env.VITE_API_URL || '/api';

export const AuthProvider = ({ children }) => {
  const [user, setUser] = useState(null);
  const [token, setToken] = useState(null);
  const [authSessionId, setAuthSessionId] = useState(() => sessionStorage.getItem('plantravel:auth-session') || null);
  const [loading, setLoading] = useState(true);
  const [presenceSession, setPresenceSession] = useState(null);

  useEffect(() => {
    let active = true;
    const syncSession = () => {
      if (!active) return;
      const currentToken = localStorage.getItem('access_token');
      setToken(currentToken);
      if (!currentToken) setUser(null);
    };
    window.addEventListener('auth:updated', syncSession);
    // Check localStorage for existing session
    const storedUser = localStorage.getItem('travel_user');
    const storedToken = localStorage.getItem('access_token') || localStorage.getItem('travel_token');
    if (storedUser && storedToken && storedToken.split('.').length === 3) {
      try {
        const parsed = JSON.parse(storedUser);
        const restoredSessionId = sessionStorage.getItem('plantravel:auth-session') || `${Date.now()}-${Math.random().toString(36).slice(2)}`;
        sessionStorage.setItem('plantravel:auth-session', restoredSessionId);
        // Restore persisted session before the server refresh resolves.
        setUser(parsed);
        setToken(storedToken || 'local_session');
        setAuthSessionId(restoredSessionId);
        // Synchronize tokens across both keys
        if (storedToken) {
          localStorage.setItem('access_token', storedToken);
          localStorage.setItem('travel_token', storedToken);
        }
      } catch (e) {
        console.error('Lỗi phân tích dữ liệu user:', e);
      }
    }
    const refreshCurrentUser = () => {
      const sessionId = sessionStorage.getItem('plantravel:auth-session');
      if (!sessionId || !localStorage.getItem('access_token')) return Promise.resolve();
      const isCurrent = () => active && sessionId === sessionStorage.getItem('plantravel:auth-session');
      return apiClient.get('/auth/me').then(({ data }) => {
        if (!isCurrent()) return;
        setUser(data);
        setToken(localStorage.getItem('access_token'));
        localStorage.setItem('travel_user', JSON.stringify(data));
      }).catch(error => {
        if (isCurrent() && [401, 403, 404].includes(error.response?.status)) {
          ['access_token', 'travel_token', 'refresh_token', 'travel_user'].forEach(key => localStorage.removeItem(key));
          sessionStorage.removeItem('plantravel:auth-session');
          setUser(null);
          setToken(null);
          setAuthSessionId(null);
        }
      });
    };
    window.addEventListener('auth:refresh-user', refreshCurrentUser);
    const roleRefresh = window.setInterval(refreshCurrentUser, 30000);
    if (storedToken) {
      refreshCurrentUser().finally(() => { if (active) setLoading(false); });
    } else {
      setLoading(false);
    }
    return () => {
      active = false;
      window.clearInterval(roleRefresh);
      window.removeEventListener('auth:updated', syncSession);
      window.removeEventListener('auth:refresh-user', refreshCurrentUser);
    };
  }, []);

  useEffect(() => {
    if (loading || !token || !authSessionId) return;
    const controller = new AbortController();
    let sending = false;
    const recordPresence = async () => {
      if (document.visibilityState !== 'visible' || sending) return;
      sending = true;
      try {
        await apiClient.post('/auth/presence', {}, { signal: controller.signal });
        if (!controller.signal.aborted) setPresenceSession(authSessionId);
      } catch {
        if (!controller.signal.aborted) setPresenceSession(null);
      } finally {
        sending = false;
      }
    };
    recordPresence();
    const timer = window.setInterval(recordPresence, 30_000);
    document.addEventListener('visibilitychange', recordPresence);
    return () => {
      controller.abort();
      window.clearInterval(timer);
      document.removeEventListener('visibilitychange', recordPresence);
    };
  }, [authSessionId, loading, token]);

  const saveSession = (userData, userToken, refreshToken = null) => {
    const nextSessionId = `${Date.now()}-${Math.random().toString(36).slice(2)}`;
    sessionStorage.setItem('plantravel:auth-session', nextSessionId);
    setAuthSessionId(nextSessionId);
    setUser(userData);
    setToken(userToken);
    localStorage.setItem('travel_user', JSON.stringify(userData));
    localStorage.setItem('travel_token', userToken);
    if (userToken) {
      localStorage.setItem('access_token', userToken);
    }
    if (refreshToken) {
      localStorage.setItem('refresh_token', refreshToken);
    }
  };

  const authenticate = async (endpoint, payload) => {
    try {
      const { data } = await axios.post(API_BASE + '/auth/' + endpoint, payload, { timeout: 10000 });
      if (!data.user || !data.token) throw new Error('Invalid authentication response');
      saveSession(data.user, data.token, data.refreshToken);
      return data.user;
    } catch (err) {
      throw new Error(err.response?.data?.message || 'Không thể xác thực. Vui lòng kiểm tra kết nối và thử lại.');
    }
  };
  const login = (email, password) => authenticate('login', { email, password });
  const loginWithGoogle = (googleData) => authenticate('google', googleData);
  const register = (data) => authenticate('register', { ...data, fullName: data.fullName || data.name });

  const logout = () => {
    window.google?.accounts?.id?.disableAutoSelect();
    setUser(null);
    setToken(null);
    sessionStorage.removeItem('plantravel:auth-session');
    setAuthSessionId(null);
    localStorage.removeItem('travel_user');
    localStorage.removeItem('travel_token');
    localStorage.removeItem('access_token');
    localStorage.removeItem('refresh_token');
  };

  const updateProfile = async (newData) => {
    const accountId = String(user?.id);
    const { data: updatedUser } = await apiClient.patch('/auth/profile', {
      fullName: newData.fullName || newData.name || user?.fullName,
      email: newData.email || user?.email,
      phone: newData.phone ?? user?.phone,
      avatarUrl: newData.avatarUrl ?? user?.avatarUrl,
      notifyInApp: newData.notifyInApp ?? user?.notifyInApp,
      notifyByEmail: newData.notifyByEmail ?? user?.notifyByEmail
    });
    const activeUser = JSON.parse(localStorage.getItem('travel_user') || 'null');
    if (String(activeUser?.id) === accountId) {
      setUser(updatedUser);
      localStorage.setItem('travel_user', JSON.stringify(updatedUser));
    }
    return updatedUser;
  };

  return (
    <AuthContext.Provider value={{ user, token, loading, authSessionId, accountOnline: Boolean(authSessionId && presenceSession === authSessionId), login, loginWithGoogle, register, logout, updateProfile }}>
      {children}
    </AuthContext.Provider>
  );
};

export const useAuth = () => {
  const context = useContext(AuthContext);
  if (!context) {
    throw new Error('useAuth must be used within an AuthProvider');
  }
  return context;
};
