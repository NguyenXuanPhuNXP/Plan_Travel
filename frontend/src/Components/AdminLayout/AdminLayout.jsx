import React from 'react';
import { NavLink, Link } from 'react-router-dom';
import { BarChart3, Users, Home, LogOut, MapPinned, Route, Store } from 'lucide-react';
import { useAuth } from '../../context/AuthContext';
import BrandLogo from '../Common/BrandLogo';
import './AdminLayout.css';

const AdminLayout = ({ children }) => {
  const { user, logout } = useAuth();
  const name = user?.fullName || user?.name || 'Admin';

  const navItems = [
    { to: '/admin', label: 'Tổng quan', icon: BarChart3, end: true },
    { to: '/admin/users', label: 'Người dùng', icon: Users },
    { to: '/admin/plans', label: 'Kế hoạch', icon: Route },
    { to: '/admin/places', label: 'Địa điểm', icon: MapPinned },
    { to: '/admin/business', label: 'Cơ sở', icon: Store },
  ];

  return (
    <div className="admin-shell">
      <aside className="admin-shell-sidebar">
        <Link to="/admin" className="admin-shell-brand" aria-label="PlanTravel – Trang quản trị">
          <BrandLogo />
        </Link>

        <nav className="admin-shell-nav" aria-label="Điều hướng quản trị">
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
          <Home size={16} /> Về trang chính
        </Link>
      </aside>

      <main className="admin-shell-main">
        <header className="admin-shell-topbar">
          <div className="admin-shell-topbar-title">Quản trị</div>
          <div className="admin-shell-user">
            <strong className="admin-shell-name">{name}</strong>
            <div className="admin-shell-avatar" aria-hidden="true">{name.charAt(0).toUpperCase()}</div>
            <button type="button" className="btn btn-outline admin-shell-logout" onClick={logout} aria-label="Đăng xuất" title="Đăng xuất">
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
