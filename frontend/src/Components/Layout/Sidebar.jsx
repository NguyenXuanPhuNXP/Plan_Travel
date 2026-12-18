import { usePreferences } from '../../context/PreferencesContext';
import React from 'react';
import { Link, NavLink, useLocation } from 'react-router-dom';
import {
  Compass,
  Map as MapIcon,
  Sparkles,
  History,
  User,
  PlusCircle,
  CompassIcon,
  Shield,
  Newspaper,
  Store
} from 'lucide-react';
import { useAuth } from '../../context/AuthContext';
import './Sidebar.css';

const Sidebar = () => {
  const { t } = usePreferences();
  const location = useLocation();
  const { user } = useAuth();
  const isAdmin = user?.role === 1 || user?.role === 'admin';
  const isBusiness = user?.role === 2 || user?.role === 'business';

  const travelerItems = [
    { key: 'dashboard', icon: Compass, label: t('Bảng điều khiển', "Dashboard"), path: '/dashboard', matchStartsWith: ['/dashboard'] },
    { key: 'planner-manual', icon: MapIcon, label: t('Lập kế hoạch thủ công', "Plan manually"), path: '/planner/map', matchStartsWith: ['/planner/map', '/planner/manual'] },
    { key: 'planner-ai', icon: Sparkles, label: t('Lập kế hoạch (AI)', "Plan with AI"), path: '/planner', matchStartsWith: ['/planner', '/ai-planner'] },
    { key: 'explore', icon: CompassIcon, label: t('Khám phá điểm đến', "Explore destinations"), path: '/explore', matchStartsWith: ['/explore'] },
    { key: 'community', icon: Newspaper, label: t('Bản tin chuyến đi', "Trip feed"), path: '/community', matchStartsWith: ['/community'] },
    { key: 'history', icon: History, label: t('Danh sách chuyến đi', "My trips"), path: '/history', matchStartsWith: ['/history', '/trip'] },
  ];
  const menuItems = [
    ...(isBusiness || isAdmin ? [] : travelerItems),
    { key: 'business-places', icon: Store, label: t('Cơ sở du lịch', "Travel businesses"), path: '/business/places', matchStartsWith: ['/business/places'] },
    ...(isBusiness ? [
      { key: 'business-dashboard', icon: Store, label: t('Tổng quan cơ sở', "Business overview"), path: '/business', matchStartsWith: ['/business'] },
      { key: 'business-reviews', icon: Newspaper, label: t('Đánh giá và phản hồi', "Reviews and replies"), path: '/business/reviews', matchStartsWith: ['/business/reviews'] },
      { key: 'business-reports', icon: History, label: t('Báo cáo hoạt động', "Activity reports"), path: '/business/reports', matchStartsWith: ['/business/reports'] },
      { key: 'business-registration', icon: PlusCircle, label: t('Hồ sơ Business', "Business profile"), path: '/business/registration', matchStartsWith: ['/business/registration'] },
    ] : []),
  ];

  const profileItems = [
    { icon: User, label: t('Hồ sơ cá nhân', "My profile"), path: '/profile' },
    ...(isBusiness ? [] : [{ icon: Store, label: t('Đăng ký Business', "Register a business"), path: '/business/registration' }]),
  ];

  const isMenuItemActive = (item) => {
    const path = location.pathname;
    if (item.key === 'dashboard') return path === '/dashboard';
    if (item.key === 'business-dashboard') return path === '/business' || /^\/business\/[^/]+\/edit$/.test(path);
    if (item.key === 'business-reviews') return path === '/business/reviews';
    if (item.key === 'business-reports') return path === '/business/reports';
    if (item.key === 'business-registration') return path === '/business/registration';
    if (item.key === 'planner-manual') return path === '/planner/map' || path === '/planner/manual';
    if (item.key === 'planner-ai') return path === '/planner' || path === '/ai-planner';
    return item.matchStartsWith?.some((prefix) => path === prefix || path.startsWith(`${prefix}/`));
  };

  return (
    <aside className="sidebar-container">
      <div className="sidebar-group">
        <div className="sidebar-section-title">{t("Menu chính", "Main menu")}</div>
        <nav className="sidebar-nav">
          {menuItems.map((item) => {
            const isActive = isMenuItemActive(item);
            return (
              <Link
                key={item.key}
                to={item.path}
                className={`sidebar-link ${isActive ? 'active' : ''}`}
                aria-current={isActive ? 'page' : undefined}
              >
                <item.icon size={18} className="sidebar-link-icon" />
                <span>{item.label}</span>
                {item.key === 'planner-ai' && <span className="sidebar-ai-tag">AI</span>}
              </Link>
            );
          })}
        </nav>
      </div>

      <div className="sidebar-group">
        <div className="sidebar-section-title">{t("Tài khoản & Kết nối", "Account & connections")}</div>
        <nav className="sidebar-nav">
          {profileItems.map((item) => (
            <NavLink
              key={item.path}
              to={item.path}
              className={({ isActive }) => `sidebar-link ${isActive ? 'active' : ''}`}
            >
              <item.icon size={18} className="sidebar-link-icon" />
              <span>{item.label}</span>
            </NavLink>
          ))}
        </nav>
      </div>

      {isAdmin && (
        <div className="sidebar-group">
          <div className="sidebar-section-title">{t("Quản trị hệ thống", "Administration")}</div>
          <nav className="sidebar-nav">
            <NavLink
              to="/admin"
              className={({ isActive }) => `sidebar-link ${isActive ? 'active' : ''}`}
            >
              <Shield size={18} className="sidebar-link-icon" style={{ color: 'var(--primary)' }} />
              <span>{t("Trang quản trị", "Admin console")}</span>
            </NavLink>
          </nav>
        </div>
      )}

      {!isBusiness && !isAdmin && <div className="sidebar-cta-card">
        <h4 className="sidebar-cta-title">{t("Tạo kế hoạch mới", "Plan a new trip")}</h4>
        <p className="sidebar-cta-text">{t("Tự do lên kế hoạch thủ công chi tiết hoặc để AI gợi ý thông minh.", "Build an itinerary yourself or get suggestions from AI.")}</p>
        <div style={{ display: 'flex', flexDirection: 'column', gap: '0.5rem', marginTop: '0.75rem' }}>
          <Link to="/planner/map" className="btn btn-primary sidebar-cta-btn">
            <PlusCircle size={16} />{t(" Lập kế hoạch thủ công", " Plan manually")}
          </Link>
          <Link to="/planner" className="btn btn-outline" style={{ display: 'inline-flex', alignItems: 'center', justifyContent: 'center', gap: '0.5rem', fontSize: '0.85rem' }}>
            <Sparkles size={16} />{t(" Lập kế hoạch (AI)", " Plan with AI")}
          </Link>
        </div>
      </div>}
    </aside>
  );
};

export default Sidebar;
