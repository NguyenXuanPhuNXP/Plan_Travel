import { useState } from 'react';
import { Link, useLocation } from 'react-router-dom';
import { UserCheck, UserPlus, UserRoundX } from 'lucide-react';
import { usePreferences } from '../context/PreferencesContext';
import { friendService } from '../services/friendService';

export default function ProfileFriendActions({ profileId, viewerId, status, onChange, onRetry }) {
  const { t } = usePreferences();
  const location = useLocation();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  async function update(action) {
    if (busy) return;
    setBusy(true);
    setError('');
    try {
      const next = await action();
      onChange(next);
    } catch (error) {
      setError(error.response?.data?.message || t('Không thể cập nhật lời mời. Hãy thử lại.', 'Could not update the request. Try again.'));
      onRetry();
    } finally {
      setBusy(false);
    }
  }

  if (String(viewerId) === String(profileId)) return null;
  if (!viewerId) return <Link className="btn btn-outline profile-friend-login" to="/login" state={{ from: location.pathname + location.search }}>
    <UserPlus size={17} aria-hidden="true" />{t('Đăng nhập để kết bạn', 'Sign in to add friend')}
  </Link>;

  return <div className="profile-friend-controls" aria-busy={busy}>
    <div className="profile-friend-buttons">
      {status === 'accepted' ? <span className="profile-friend-status" role="status">
        <UserCheck size={17} aria-hidden="true" />{t('Bạn bè', 'Friends')}
      </span> : status === 'sent' ? <>
        <span className="profile-friend-status" role="status">{t('Đã gửi lời mời', 'Request sent')}</span>
        <button type="button" className="btn btn-outline" disabled={busy} onClick={() => update(async () => {
          const response = await friendService.cancelFriendRequest(profileId);
          return response.requestStatus;
        })}><UserRoundX size={17} aria-hidden="true" />{t('Hủy lời mời', 'Cancel request')}</button>
      </> : status === 'received' ? <>
        <button type="button" className="btn btn-primary" disabled={busy} onClick={() => update(async () => {
          await friendService.acceptFriendRequest(profileId);
          return 'accepted';
        })}><UserCheck size={17} aria-hidden="true" />{t('Chấp nhận', 'Accept request')}</button>
        <button type="button" className="btn btn-outline" disabled={busy} onClick={() => update(async () => {
          await friendService.rejectFriendRequest(profileId);
          return null;
        })}>{t('Từ chối', 'Decline request')}</button>
      </> : <button type="button" className="btn btn-primary" disabled={busy} onClick={() => update(async () => {
        const response = await friendService.sendFriendRequest(profileId);
        return Array.isArray(response) ? 'accepted' : 'sent';
      })}><UserPlus size={17} aria-hidden="true" />{t('Kết bạn', 'Add friend')}</button>}
    </div>
    {error && <p role="alert">{error}</p>}
  </div>;
}
