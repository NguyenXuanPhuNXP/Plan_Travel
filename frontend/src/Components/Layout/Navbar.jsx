import { usePreferences } from '../../context/PreferencesContext';
import React, { useRef, useEffect, useCallback, useId, useState } from 'react';
import { LogOut, User, Bell, Menu, Users, ChevronDown, Shield, Settings } from 'lucide-react';
import { useAuth } from '../../context/AuthContext';
import { useNotifications } from '../../context/NotificationContext';
import { Link, useNavigate } from 'react-router-dom';
import FriendModal from './FriendModal';
import BrandLogo from '../Common/BrandLogo';
import PreferenceControls from '../Common/PreferenceControls';
import './Navbar.css';

const Navbar = ({ onOpenMenu }) => {
  const { t } = usePreferences();
  const { user, logout } = useAuth();
  const { unreadCount } = useNotifications();
  const navigate = useNavigate();
  const [showUserDropdown, setShowUserDropdown] = useState(false);
  const [showFriendModal, setShowFriendModal] = useState(false);
  const userName = user?.fullName || user?.name || t('Lữ khách', "Traveler");
  const userAvatar = user?.avatarUrl || user?.avatar || '/avatars/traveler.svg';
  const [avatarSrc, setAvatarSrc] = useState(userAvatar);

  const userPanelId = useId();
  const userDropdownRef = useRef(null);
  const userTriggerRef = useRef(null);

  useEffect(() => {
    setAvatarSrc(userAvatar);
  }, [userAvatar]);

  const handleClickOutside = useCallback((e) => {
    if (userDropdownRef.current && !userDropdownRef.current.contains(e.target)) {
      setShowUserDropdown(false);
    }
  }, []);

  useEffect(() => {
    document.addEventListener('pointerdown', handleClickOutside);
    return () => document.removeEventListener('pointerdown', handleClickOutside);
  }, [handleClickOutside]);

  const handleOpenFriendModal = () => {
    setShowUserDropdown(false);
    setShowFriendModal(true);
  };

  const handleGoToProfile = () => {
    setShowUserDropdown(false);
    navigate('/profile');
  };

  const handleGoToAdmin = () => {
    setShowUserDropdown(false);
    navigate('/admin');
  };

  const handleLogout = () => {
    setShowUserDropdown(false);
    logout();
  };

  const isAdmin = user?.role === 1 || user?.role === 'admin';

  return (
    <>
      <header className="glass navbar-header">
        <div className="navbar-left">
          <button type="button" className="navbar-menu-toggle" aria-label={t("Mở menu", "Open menu")} aria-haspopup="dialog" aria-controls="mobile-navigation" onClick={onOpenMenu}><Menu size={22} /></button>
          <Link to="/landing" className="navbar-brand" aria-label={t("PlanTravel — Trang giới thiệu", "PlanTravel — Landing page")}>
            <BrandLogo />
          </Link>
        </div>

        <div className="navbar-right">
          {!user && <PreferenceControls />}
          {/* Admin quick entry */}
          {isAdmin && (
            <Link to="/admin" className="navbar-bell" title={t("Quản trị hệ thống (Admin Console)", "Admin console")} style={{ color: 'var(--primary)' }}>
              <Shield size={18} />
            </Link>
          )}

          {/* Notification Bell */}
          <Link to="/notifications" className="navbar-bell" title={t("Thông báo", "Notifications")}>
            <Bell size={18} />
            {unreadCount > 0 && (
              <span className="navbar-bell-badge">
                {unreadCount > 99 ? '99+' : unreadCount}
              </span>
            )}
          </Link>

          {user ? (
            <div className="navbar-user" ref={userDropdownRef}
              onBlur={event => { if (event.relatedTarget && !event.currentTarget.contains(event.relatedTarget)) setShowUserDropdown(false); }}
              onKeyDown={event => {
                if (event.key === 'Escape' && showUserDropdown) {
                  event.stopPropagation();
                  userTriggerRef.current?.focus();
                  setShowUserDropdown(false);
                }
              }}>
              <button type="button" aria-label={t("Menu tài khoản", "Account menu")} aria-expanded={showUserDropdown}
                className="navbar-user-trigger" ref={userTriggerRef} aria-controls={userPanelId}
                onClick={() => setShowUserDropdown(prev => !prev)}
              >
                <div className="navbar-user-info">
                  <div className="navbar-user-name">{userName}</div>
                </div>
                <img
                  src={avatarSrc}
                  alt={userName}
                  className="navbar-user-avatar"
                  onError={() => setAvatarSrc('/avatars/traveler.svg')}
                />
                <ChevronDown size={15} className={`navbar-chevron ${showUserDropdown ? 'open' : ''}`} />
              </button>

              <div className="navbar-user-dropdown" id={userPanelId} data-open={showUserDropdown} inert={!showUserDropdown}>
                <button type="button" className="navbar-user-dropdown-item" onClick={handleGoToProfile}>
                  <User size={15} /> <span>{t("Trang cá nhân", "Profile")}</span>
                </button>
                <button type="button" className="navbar-user-dropdown-item" onClick={handleOpenFriendModal}>
                  <Users size={15} /> <span>{t("Bạn bè & Lời mời", "Friends & invitations")}</span>
                </button>
                <Link to="/settings" className="navbar-user-dropdown-item" onClick={() => setShowUserDropdown(false)}>
                  <Settings size={15} aria-hidden="true" /> <span>{t('Cài đặt', 'Settings')}</span>
                </Link>
                {isAdmin && (
                  <button type="button" className="navbar-user-dropdown-item" onClick={handleGoToAdmin}>
                    <Shield size={15} /> <span>{t("Quản trị hệ thống", "Admin console")}</span>
                  </button>
                )}
                <div className="navbar-user-dropdown-divider" />
                <button type="button" className="navbar-user-dropdown-item navbar-user-dropdown-logout" onClick={handleLogout}>
                  <LogOut size={15} /> <span>{t("Đăng xuất", "Sign out")}</span>
                </button>
              </div>
            </div>
          ) : (
            <div className="navbar-auth">
              <Link to="/login" className="btn btn-outline">{t("Đăng nhập", "Sign in")}</Link>
              <Link to="/register" className="btn btn-primary">{t("Đăng ký", "Sign up")}</Link>
            </div>
          )}
        </div>
      </header>

      {/* Friend & Group Modal */}
      <FriendModal isOpen={showFriendModal} onClose={() => setShowFriendModal(false)} />
    </>
  );
};

export default Navbar;
