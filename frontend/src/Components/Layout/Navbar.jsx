import { usePreferences } from '../../context/PreferencesContext';
import React, { useRef, useEffect, useCallback, useId, useState } from 'react';
import { LogOut, User, Bell, Search, MapPin, Menu, Loader2, Users, ChevronDown, Shield } from 'lucide-react';
import { useAuth } from '../../context/AuthContext';
import { useNotifications } from '../../context/NotificationContext';
import { Link, useNavigate } from 'react-router-dom';
import { locationService } from '../../services/locationService';
import FriendModal from './FriendModal';
import BrandLogo from '../Common/BrandLogo';
import PreferenceControls from '../Common/PreferenceControls';
import './Navbar.css';

const Navbar = ({ onOpenMenu }) => {
  const { t } = usePreferences();
  const { user, logout } = useAuth();
  const { unreadCount } = useNotifications();
  const navigate = useNavigate();
  const [searchQuery, setSearchQuery] = useState('');
  const [searchResults, setSearchResults] = useState([]);
  const [isSearching, setIsSearching] = useState(false);
  const [showDropdown, setShowDropdown] = useState(false);
  const [showUserDropdown, setShowUserDropdown] = useState(false);
  const [showFriendModal, setShowFriendModal] = useState(false);
  const userName = user?.fullName || user?.name || t('Lữ khách', "Traveler");
  const userAvatar = user?.avatarUrl || user?.avatar || '/avatars/traveler.svg';
  const [avatarSrc, setAvatarSrc] = useState(userAvatar);

  const searchPanelId = useId();
  const userPanelId = useId();
  const userDropdownRef = useRef(null);
  const searchDropdownRef = useRef(null);
  const searchInputRef = useRef(null);
  const userTriggerRef = useRef(null);

  useEffect(() => {
    setAvatarSrc(userAvatar);
  }, [userAvatar]);

  const handleClickOutside = useCallback((e) => {
    if (userDropdownRef.current && !userDropdownRef.current.contains(e.target)) {
      setShowUserDropdown(false);
    }
    if (searchDropdownRef.current && !searchDropdownRef.current.contains(e.target)) {
      setShowDropdown(false);
    }
  }, []);

  useEffect(() => {
    document.addEventListener('pointerdown', handleClickOutside);
    return () => document.removeEventListener('pointerdown', handleClickOutside);
  }, [handleClickOutside]);

  useEffect(() => {
    if (searchQuery.trim().length < 2) return;
    let active = true;
    const timer = setTimeout(async () => {
      try {
        const results = await locationService.searchDestinations(searchQuery, 5);
        if (active) setSearchResults(results || []);
      } catch (err) {
        if (active) console.error('Search error:', err);
      } finally {
        if (active) setIsSearching(false);
      }
    }, 400);

    return () => { active = false; clearTimeout(timer); };
  }, [searchQuery]);

  const handleSearchChange = event => {
    const value = event.target.value;
    const canSearch = value.trim().length > 1;
    setSearchQuery(value);
    setSearchResults([]);
    setIsSearching(canSearch);
    setShowDropdown(canSearch);
  };

  const handleResultClick = (loc) => {
    setSearchQuery('');
    setShowDropdown(false);
    navigate(`/explore?q=${encodeURIComponent(loc.name)}`);
  };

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
          <div className="navbar-search-container" ref={searchDropdownRef}
            onBlur={event => { if (event.relatedTarget && !event.currentTarget.contains(event.relatedTarget)) setShowDropdown(false); }}
            onKeyDown={event => {
              if (event.key === 'Escape' && showDropdown) {
                event.stopPropagation();
                searchInputRef.current?.focus();
                setShowDropdown(false);
              }
            }}>
            <Search size={16} className="navbar-search-icon" />
            <input
              type="text"
              aria-label={t("Tìm kiếm điểm đến", "Search destinations")}
              placeholder={t("Tìm kiếm điểm đến...", "Search destinations…")}
              className="navbar-search-input"
              ref={searchInputRef}
              aria-controls={searchPanelId}
              value={searchQuery}
              onChange={handleSearchChange}
              onFocus={() => searchQuery.trim().length > 1 && setShowDropdown(true)}
              onClick={() => searchQuery.trim().length > 1 && setShowDropdown(true)}
            />

            <div className="navbar-search-dropdown" id={searchPanelId} data-open={showDropdown} inert={!showDropdown}>
              {isSearching ? (
                <div className="navbar-search-loading" role="status">
                  <Loader2 size={16} className="animate-spin" />
                  <span>{t("Đang tìm kiếm...", "Searching…")}</span>
                </div>
              ) : searchResults.length > 0 ? (
                <div className="navbar-search-results">
                  {searchResults.map(loc => (
                    <button type="button"
                      key={loc.id || loc.name}
                      className="navbar-search-item"
                      onClick={() => handleResultClick(loc)}
                    >
                      <MapPin size={14} className="navbar-search-item-icon" />
                      <div className="navbar-search-item-info">
                        <div className="navbar-search-item-name">{loc.name}</div>
                        <div className="navbar-search-item-region">{loc.region || loc.address || t('Việt Nam', "Vietnam")}</div>
                      </div>
                    </button>
                  ))}
                </div>
              ) : (
                <div className="navbar-search-no-results" role="status">
                  {t("Không tìm thấy điểm đến phù hợp", "No matching destinations")}
                </div>
              )}
            </div>
          </div>
        </div>

        <div className="navbar-right">
          <PreferenceControls />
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
          <Link to="/landing" className="navbar-brand" aria-label={t("PlanTravel — Trang giới thiệu", "PlanTravel — Landing page")}>
            <BrandLogo />
          </Link>
        </div>
      </header>

      {/* Friend & Group Modal */}
      <FriendModal isOpen={showFriendModal} onClose={() => setShowFriendModal(false)} />
    </>
  );
};

export default Navbar;
