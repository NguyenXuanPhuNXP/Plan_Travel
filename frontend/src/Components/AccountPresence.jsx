import { useEffect, useState } from 'react';
import { useAuth } from '../context/AuthContext';
import { usePreferences } from '../context/PreferencesContext';
import api from '../services/apiClient';

export default function AccountPresence({ profileId }) {
  const { user, accountOnline } = useAuth();
  const { t } = usePreferences();
  const [presence, setPresence] = useState(null);
  const isSelf = user?.id != null && String(user.id) === String(profileId);

  useEffect(() => {
    if (!user?.id || !profileId || isSelf) return;
    const controller = new AbortController();
    let loading = false;
    const load = async () => {
      if (document.visibilityState !== 'visible' || loading) return;
      loading = true;
      try {
        const { data } = await api.get(`/auth/presence/${profileId}`, { signal: controller.signal });
        if (!controller.signal.aborted) setPresence({ id: profileId, online: data.online });
      } catch {
        if (!controller.signal.aborted) setPresence(null);
      } finally {
        loading = false;
      }
    };
    load();
    const timer = window.setInterval(load, 30_000);
    document.addEventListener('visibilitychange', load);
    return () => {
      controller.abort();
      window.clearInterval(timer);
      document.removeEventListener('visibilitychange', load);
    };
  }, [isSelf, profileId, user?.id]);

  const online = isSelf ? accountOnline : presence?.id === profileId ? presence.online : undefined;
  if (!user || typeof online !== 'boolean') return null;
  return <span className={`profile-presence${online ? ' profile-presence-online' : ''}`} role="status">
    <span aria-hidden="true" />
    {online ? t('Đang trực tuyến', 'Online') : t('Ngoại tuyến', 'Offline')}
  </span>;
}
