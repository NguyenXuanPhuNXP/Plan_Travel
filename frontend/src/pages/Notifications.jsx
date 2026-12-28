import { usePreferences } from '../context/PreferencesContext';
import React from 'react';
import Layout from '../Components/Layout/Layout';
import { Bell, CalendarClock, MessageCircle, RefreshCw, Trash2, Users } from 'lucide-react';
import { useNotifications } from '../context/NotificationContext';
import './Notifications.css';

const Notifications = () => {
  const { t, locale } = usePreferences();
  const {
    notifications,
    enabled,
    setEnabled,
    markRead,
    markAllRead,
    clearNotifications
  } = useNotifications();

  const getIcon = (type) => {
    if (type === 'plan_update') return <RefreshCw size={18} />;
    if (type === 'group') return <Users size={18} />;
    if (type === 'message') return <MessageCircle size={18} />;
    return <CalendarClock size={18} />;
  };

  return (
    <Layout>
      <div className="notifications-page">
        <header className="notifications-header">
          <div>
            <h1 className="notifications-title"><Bell size={24} />{t(" Thông báo", " Notifications")}</h1>
            <p style={{ marginTop: 8, color: 'var(--text-muted)' }}>
              {t("Nhắc chuyến đi sắp tới và các thay đổi trong kế hoạch.", "Reminders for upcoming trips and changes to your plans.")}
            </p>
          </div>
          <div className="notifications-actions">
            <label className="notification-toggle">
              <input type="checkbox" checked={enabled} onChange={(e) => setEnabled(e.target.checked)} />
              {t("Bật thông báo nổi", "Enable desktop notifications")}
            </label>
            <button className="btn btn-outline" onClick={markAllRead}>{t("Đánh dấu đã đọc", "Mark as read")}</button>
            <button className="btn btn-outline" onClick={clearNotifications}><Trash2 size={16} />{t(" Xóa", " Clear")}</button>
          </div>
        </header>

        <div className="notification-list">
          {notifications.map((item) => (
            <button
              type="button"
              className={`notification-item ${item.read ? '' : 'unread'}`}
              key={item.id}
              onClick={() => markRead(item.id)}
            >
              <div className="notification-icon">
                {getIcon(item.type)}
              </div>
              <div className="notification-content">
                <div className="notification-title-row">
                  <h3 className="notification-title">{item.title}</h3>
                  {!item.read && <span className="notification-unread-pill">{t("Mới", "New")}</span>}
                </div>
                <p className="notification-message">{item.message}</p>
                <div className="notification-time">{new Date(item.createdAt).toLocaleString(locale)}</div>
              </div>
            </button>
          ))}
          {notifications.length === 0 && (
            <div className="card">
              <p style={{ color: 'var(--text-muted)' }}>
                {t("Chưa có thông báo mới. Khi có lịch sắp diễn ra hoặc kế hoạch thay đổi, mọi thứ sẽ nằm ở đây.", "You’re all caught up. Trip reminders and plan changes will appear here.")}
              </p>
            </div>
          )}
        </div>
      </div>
    </Layout>
  );
};

export default Notifications;
