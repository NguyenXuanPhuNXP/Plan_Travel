import { usePreferences } from '../../context/PreferencesContext';
import React from 'react';
import { NavLink, Link } from 'react-router-dom';
import { BarChart3, Users, Home, LogOut, MapPinned, Route, Store, Settings } from 'lucide-react';
import { useAuth } from '../../context/AuthContext';
import BrandLogo from '../Common/BrandLogo';
import './AdminLayout.css';

const AdminLayout = ({ children }) => {
  const { t } = usePreferences();
  const { user, logout } = useAuth();
  const name = user?.fullName || user?.name || 'Admin';

  const navItems = [
    { to: '/admin', label: t('Tổng quan', "Overview"), icon: BarChart3, end: true },
    { to: '/admin/users', label: t('Người dùng', "Users"), icon: Users },
    { to: '/admin/plans', label: t('Kế hoạch', "Itineraries"), icon: Route },
    { to: '/admin/places', label: t('Địa điểm', "Places"), icon: MapPinned },
    { to: '/admin/business', label: t('Cơ sở', "Businesses"), icon: Store },
  ];

  return (
    <div className="admin-shell">
      <aside className="admin-shell-sidebar">
        <Link to="/admin" className="admin-shell-brand" aria-label={t("PlanTravel – Trang quản trị", "PlanTravel – Admin console")}>
          <BrandLogo />
        </Link>

        <nav className="admin-shell-nav" aria-label={t("Điều hướng quản trị", "Admin navigation")}>
          {navItems.map((item) => (
            <NavLink
              key={item.to}
              to={item.to}
              end={item.end}
              className={({ isActive }) => `admin-shell-link ${isActive ? 'active' : ''}`}
            >
              <item.icon size={18} aria-hidden="true" />
              {item.label}
            </NavLink>
          ))}
        </nav>

        <Link to="/" className="btn btn-outline admin-shell-back">
          <Home size={16} />{t(" Về trang chính", " Back to home")}
        </Link>
      </aside>

      <main className="admin-shell-main">
        <header className="admin-shell-topbar">
          <div className="admin-shell-topbar-title">{t("Quản trị", "Administration")}</div>
          <div className="admin-shell-user">
            <Link to="/settings" className="btn btn-outline" aria-label={t('Cài đặt', 'Settings')} title={t('Cài đặt', 'Settings')}><Settings size={17} aria-hidden="true" /></Link>
            <strong className="admin-shell-name">{name}</strong>
            <div className="admin-shell-avatar" aria-hidden="true">{name.charAt(0).toUpperCase()}</div>
            <button type="button" className="btn btn-outline admin-shell-logout" onClick={logout} aria-label={t("Đăng xuất", "Sign out")} title={t("Đăng xuất", "Sign out")}>
              <LogOut size={16} />
            </button>
          </div>
        </header>

        <div className="admin-shell-content">
          {children}
        </div>
      </main>
    </div>
  );
};

export default AdminLayout;
