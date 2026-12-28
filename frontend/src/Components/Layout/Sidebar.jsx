import { Link, useLocation } from 'react-router-dom';
import { Compass, House, Map, MapPin, MessageSquare, Route, Shield, Sparkles, Store, UserRound } from 'lucide-react';
import { usePreferences } from '../../context/PreferencesContext';
import { useAuth } from '../../context/AuthContext';
import './Sidebar.css';

const activePaths = {
  '/history': /^\/(history|trip)(\/|$)/,
  '/planner': /^\/(planner|ai-planner)\/?$/,
  '/planner/map': /^\/planner\/(map|manual)\/?$/,
  '/business': /^\/business(?:\/[^/]+\/edit)?\/?$/,
};

export default function Sidebar() {
  const { t } = usePreferences();
  const { user } = useAuth();
  const { pathname } = useLocation();
  const current = pathname.replace(/\/+$/, '').toLowerCase();
  const isAdmin = user?.role === 1 || user?.role === 'admin';
  const isBusiness = user?.role === 2 || user?.role === 'business';
  const isTraveler = user && !isAdmin && !isBusiness;
  const groups = [
    [t('Hành trình', 'Trips'), isTraveler ? [
      ['/dashboard', House, t('Tổng quan', 'Overview')],
      ['/history', Route, t('Chuyến đi của tôi', 'My trips')],
      ['/planner/map', Map, t('Lập kế hoạch thủ công', 'Plan manually')],
      ['/planner', Sparkles, t('Lập kế hoạch với AI', 'Plan with AI')],
    ] : []],
    [t('Khám phá', 'Explore'), [
      ...(user ? [['/explore', Compass, t('Điểm đến', 'Destinations')]] : []),
      ['/community', MessageSquare, t('Diễn đàn du lịch', 'Travel forum')],
      ...(isBusiness ? [['/business/places', MapPin, t('Cơ sở du lịch', 'Travel businesses')]] : []),
    ]],
    [t('Quản lý cơ sở', 'Business management'), isBusiness ? [
      ['/business', Store, t('Tổng quan cơ sở', 'Business overview')],
      ['/business/reviews', MessageSquare, t('Đánh giá và phản hồi', 'Reviews and replies')],
      ['/business/reports', Route, t('Báo cáo hoạt động', 'Activity reports')],
      ['/business/registration', Store, t('Hồ sơ Business', 'Business profile')],
    ] : []],
    [t('Tài khoản', 'Account'), [
      ...(user ? [['/profile', UserRound, t('Hồ sơ cá nhân', 'My profile')]] : []),
      ...(isAdmin ? [['/admin', Shield, t('Trang quản trị', 'Admin console')]] : []),
    ]],
  ];

  return (
    <aside className="sidebar-container">
      {groups.filter(([, items]) => items.length).map(([title, items]) => (
        <div className="sidebar-group" key={title}>
          <div className="sidebar-section-title">{title}</div>
          <nav className="sidebar-nav" aria-label={title}>
            {items.map(([path, Icon, label]) => {
              const active = activePaths[path]?.test(current) ||
                current === path || (path === '/business/places' && current.startsWith(`${path}/`));
              return (
                <Link key={path} to={path} className={`sidebar-link${active ? ' active' : ''}`}
                  aria-current={active ? (current === path ? 'page' : 'location') : undefined}>
                  <Icon size={18} className="sidebar-link-icon" aria-hidden="true" />
                  <span>{label}</span>
                </Link>
              );
            })}
          </nav>
        </div>
      ))}
    </aside>
  );
}
