import React, { createContext, useContext, useEffect, useCallback, useRef, useState } from 'react';
import { Bell, X } from 'lucide-react';
import { useTrips } from './TripContext';
import { useAuth } from './AuthContext';
import { friendService } from '../services/friendService';
import '../pages/Notifications.css';

/* Preference hydration intentionally resets account-scoped state in this effect. */
/* eslint-disable react-hooks/set-state-in-effect */

const NotificationContext = createContext();

const readStored = (key) => {
  try {
    return JSON.parse(localStorage.getItem(key) || '[]');
  } catch {
    return [];
  }
};

const getDateOnly = (value) => {
  if (!value) return null;
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return null;
  return new Date(date.getFullYear(), date.getMonth(), date.getDate());
};

const dayDiff = (target) => {
  const today = getDateOnly(new Date());
  const date = getDateOnly(target);
  if (!today || !date) return null;
  return Math.round((date - today) / 86400000);
};

export const NotificationProvider = ({ children }) => {
  const { trips } = useTrips();
  const { user } = useAuth();
  const STORAGE_KEY = 'travel_notifications:' + (user?.id || 'guest');
  const ENABLED_KEY = 'travel_notifications_enabled:' + (user?.id || 'guest');
  const EMAIL_ENABLED_KEY = 'travel_notifications_email_enabled:' + (user?.id || 'guest');
  const [notifications, setNotifications] = useState(() => user?.id ? readStored(STORAGE_KEY) : []);
  const [enabled, setEnabled] = useState(localStorage.getItem(ENABLED_KEY) !== 'false');
  const [emailEnabled, setEmailEnabled] = useState(localStorage.getItem(EMAIL_ENABLED_KEY) !== 'false');
  const [toast, setToast] = useState(null);
  const seenUpdates = useRef(new Map());
  const seenCollaborators = useRef(new Map());
  const initialized = useRef(false);

  useEffect(() => {
    const storedInApp = localStorage.getItem(ENABLED_KEY);
    const storedByEmail = localStorage.getItem(EMAIL_ENABLED_KEY);
    // Hydrate account-scoped preferences after the authenticated user changes.
    // This is an intentional synchronous state reset, not a render loop.
    setEnabled(storedInApp === null ? user?.notifyInApp !== false : storedInApp !== 'false');
    setEmailEnabled(storedByEmail === null ? user?.notifyByEmail === true : storedByEmail !== 'false');
    setNotifications(user?.id ? readStored(STORAGE_KEY) : []);
  }, [user?.id]);

  const pushNotification = useCallback((item, showPopup = true) => {
    setNotifications((prev) => {
      const existingIndex = prev.findIndex((n) => n.id === item.id);
      let next;

      if (existingIndex >= 0) {
        // Update existing item, but never revert a 'read' status from true to false
        next = [...prev];
        const existingItem = next[existingIndex];
        next[existingIndex] = {
          ...existingItem,
          ...item,
          read: existingItem.read || item.read
        };
      } else {
        // Add new item
        next = [{
          type: 'general',
          ...item,
          createdAt: item.createdAt || new Date().toISOString(),
          read: item.read ?? false
        }, ...prev].slice(0, 80);
      }

      localStorage.setItem(STORAGE_KEY, JSON.stringify(next));
      return next;
    });

    if (enabled && showPopup) {
      setToast(item);
      setTimeout(() => setToast(null), 4200);
    }
  }, [enabled, STORAGE_KEY]);

  useEffect(() => {
    if (user?.id) localStorage.setItem(ENABLED_KEY, String(enabled));
  }, [enabled, ENABLED_KEY, user?.id]);

  useEffect(() => {
    if (user?.id) localStorage.setItem(EMAIL_ENABLED_KEY, String(emailEnabled));
  }, [emailEnabled, EMAIL_ENABLED_KEY, user?.id]);

  useEffect(() => {
    let active = true;
    if (user?.id) {
      const refresh = () => friendService.getNotifications().then(data => {
        if (!active) return;
        if (data && data.notifications) {
          data.notifications.forEach(n => {
            pushNotification({
              id: n.id,
              type: n.type,
              title: n.title,
              message: n.message,
              read: n.isRead,
              createdAt: n.createdAt
            }, false);
          });
        }
      }).catch(err => {
        console.error("Failed to fetch notifications:", err);
      });
      refresh();
      const timer = setInterval(refresh, 30000);
      window.addEventListener('friends:updated', refresh);
      return () => { active = false; clearInterval(timer); window.removeEventListener('friends:updated', refresh); };
    }
    return () => { active = false; };
  }, [user?.id, pushNotification]);

  useEffect(() => {
    if (!user?.id) return;
    const pushScheduleReminder = reminder => {
      pushNotification(reminder);
      friendService.sendScheduleReminder({
        reminderKey: reminder.id,
        title: reminder.title,
        message: reminder.message
      }).catch(error => console.error('Failed to send schedule reminder email:', error));
    };
    trips.forEach((trip) => {
      const diff = dayDiff(trip.startDate);
      if (diff === 1) {
        pushScheduleReminder({
          id: `trip_tomorrow_${trip.id}_${trip.startDate}`,
          type: 'reminder',
          title: `Ngày mai bạn có chuyến đi ${trip.endLocation || trip.destination || trip.title}`,
          message: 'Chuẩn bị hành lý nhẹ nhàng thôi, niềm vui để hệ thống nhắc giúp bạn.',
        });
      }
      if (diff === 0) {
        const firstStop = trip.locations?.[0]?.name;
        pushScheduleReminder({
          id: `trip_today_${trip.id}_${trip.startDate}`,
          type: 'reminder',
          title: `Hôm nay lên đường: ${trip.title}`,
          message: firstStop ? `8:00 AM — check-in tại ${firstStop}. Đừng quên mang áo mưa nhé.` : 'Đừng quên giấy tờ, sạc điện thoại và một tâm trạng thật vui.',
        });
      }

      const previousUpdatedAt = seenUpdates.current.get(String(trip.id));
      const ownerId = String(trip.userId || trip.owner?.id || '');
      const currentUserId = String(user?.id || '');
      const collaboratorIds = (trip.collaborators || [])
        .map((member) => String(member.userId || member.user?.id || ''))
        .filter(Boolean)
        .sort();
      const collaboratorSignature = collaboratorIds.join('|');
      const previousCollaborators = seenCollaborators.current.get(String(trip.id));

      if (initialized.current && currentUserId && ownerId && ownerId !== currentUserId && collaboratorIds.includes(currentUserId) && !previousCollaborators) {
        pushNotification({
          id: `group_joined_visible_${trip.id}_${currentUserId}`,
          type: 'group',
          title: `Bạn đã tham gia nhóm kế hoạch`,
          message: `"${trip.title || trip.name}" hiện nằm trong danh sách kế hoạch của bạn.`
        });
      }

      if (initialized.current && currentUserId && ownerId === currentUserId && previousCollaborators !== undefined && previousCollaborators !== collaboratorSignature) {
        pushNotification({
          id: `group_members_changed_${trip.id}_${Date.now()}`,
          type: 'group',
          title: `Nhóm kế hoạch vừa thay đổi`,
          message: `Danh sách thành viên của "${trip.title || trip.name}" đã được cập nhật.`
        });
      }

      if (initialized.current && previousUpdatedAt && previousUpdatedAt !== trip.updatedAt) {
        pushNotification({
          id: `plan_updated_${trip.id}_${trip.updatedAt}`,
          type: 'plan_update',
          title: `Kế hoạch "${trip.title}" vừa có thay đổi`,
          message: 'Có cập nhật mới trong lịch trình. Ghé xem lại để khỏi lỡ nhịp chuyến đi.',
        });
      }
      seenUpdates.current.set(String(trip.id), trip.updatedAt);
      seenCollaborators.current.set(String(trip.id), collaboratorSignature);
    });
    initialized.current = true;
  }, [trips, user?.id, pushNotification]);

  const unreadCount = notifications.filter((item) => !item.read).length;

  const value = {
    notifications,
    unreadCount,
    enabled,
    setEnabled,
    emailEnabled,
    setEmailEnabled,
    pushNotification,
    markRead: (id) => {
      setNotifications((prev) => {
        const next = prev.map((n) => n.id === id ? { ...n, read: true } : n);
        localStorage.setItem(STORAGE_KEY, JSON.stringify(next));
        return next;
      });
    },
    markAllRead: () => {
      setNotifications((prev) => {
        const next = prev.map((n) => ({ ...n, read: true }));
        localStorage.setItem(STORAGE_KEY, JSON.stringify(next));
        return next;
      });
      if (user?.id) {
        friendService.markNotificationsRead().catch(console.error);
      }
    },
    clearNotifications: () => {
      localStorage.removeItem(STORAGE_KEY);
      setNotifications([]);
    }
  };

  return (
    <NotificationContext.Provider value={value}>
      {children}
      {enabled && toast && (
        <div className="notification-toast">
          <div className="notification-toast-icon"><Bell size={18} /></div>
          <div>
            <strong>{toast.title}</strong>
            <p>{toast.message}</p>
          </div>
          <button onClick={() => setToast(null)} className="notification-toast-close"><X size={16} /></button>
        </div>
      )}
    </NotificationContext.Provider>
  );
};

export const useNotifications = () => {
  const context = useContext(NotificationContext);
  if (!context) throw new Error('useNotifications must be used within NotificationProvider');
  return context;
};
