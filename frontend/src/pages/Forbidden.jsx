import { usePreferences } from '../context/PreferencesContext';
import React from 'react';
import { Link } from 'react-router-dom';
import { ShieldX } from 'lucide-react';
import { useAuth } from '../context/AuthContext';
import { homeForRole } from '../utils/authRedirect';
import './Auth.css';

export default function Forbidden() {
  const { t } = usePreferences();
  const { user } = useAuth();
  return <main className="auth-page" style={{ minHeight: '100vh' }}>
    <section className="auth-card" style={{ textAlign: 'center' }}>
      <ShieldX size={48} aria-hidden="true" />
      <h1>{t("403 · Không có quyền truy cập", "403 · Access denied")}</h1>
      <p>{t("Tài khoản hiện tại không được phép sử dụng chức năng này.", "Your account does not have permission to use this feature.")}</p>
      <Link className="auth-submit" to={homeForRole(user?.role)}>{t("Quay về khu vực của bạn", "Go to your dashboard")}</Link>
    </section>
  </main>;
}
