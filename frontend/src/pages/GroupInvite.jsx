import { usePreferences } from '../context/PreferencesContext';
import PreferenceControls from '../Components/Common/PreferenceControls';
import React, { useEffect, useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { Loader2, UserPlus, Users } from 'lucide-react';
import { sharingService } from '../services/sharingService';
import { useAuth } from '../context/AuthContext';
import { useTrips } from '../context/TripContext';
import { useNotifications } from '../context/NotificationContext';
import './GroupInvite.css';

const GroupInvite = () => {
  const { t } = usePreferences();
  const { token } = useParams();
  const navigate = useNavigate();
  const { user } = useAuth();
  const { fetchTrips } = useTrips();
  const { pushNotification } = useNotifications();
  const [invite, setInvite] = useState(null);
  const [loading, setLoading] = useState(true);
  const [joining, setJoining] = useState(false);
  const [error, setError] = useState('');

  useEffect(() => {
    const loadInvite = async () => {
      try {
        const data = await sharingService.getInviteInfo(token);
        setInvite(data);
      } catch (err) {
        setError(err.response?.data?.message || t('Link mời không tồn tại hoặc đã bị khóa.', "This invitation link is invalid or inactive."));
      } finally {
        setLoading(false);
      }
    };

    loadInvite();
  }, [token, t]);

  const handleJoin = async () => {
    if (!user) {
      navigate(`/login?redirect=/group-invite/${token}`);
      return;
    }

    setJoining(true);
    try {
      const data = await sharingService.joinInvite(token);
      await fetchTrips();
      pushNotification({
        id: `group_joined_${data.itinerary.id}_${Date.now()}`,
        type: 'group',
        title: data.alreadyJoined ? t('Bạn đã ở trong nhóm kế hoạch', "You’re already in this trip group") : t('Đã tham gia nhóm kế hoạch', "You joined the trip group"),
        message: t(`Bạn có thể theo dõi kế hoạch "${data.itinerary.name}" trong lịch sử chuyến đi.`, `You can find “${data.itinerary.name}” in your trip history.`)
      });
      navigate(`/trip/${data.itinerary.id}`);
    } catch (err) {
      setError(err.response?.data?.message || t('Không thể tham gia nhóm kế hoạch.', "Could not join this trip group."));
    } finally {
      setJoining(false);
    }
  };

  if (loading) {
    return (
      <div className="group-invite-page">
        <Loader2 className="animate-spin" size={32} />
      </div>
    );
  }

  return (
    <div className="group-invite-page">
      <div className="card group-invite-card">
        <PreferenceControls />
        <div className="group-invite-icon"><Users size={28} /></div>
        {error ? (
          <>
            <h1>{t("Link mời không khả dụng", "Invitation unavailable")}</h1>
            <p>{error}</p>
            <Link to="/" className="btn btn-primary">{t("Về trang chính", "Back to home")}</Link>
          </>
        ) : (
          <>
            <h1>{t("Tham gia nhóm kế hoạch", "Join trip group")}</h1>
            <p className="group-invite-plan">{invite.name}</p>
            <p>
              {t("Trưởng nhóm: ", "Group leader: ")}<strong>{invite.owner?.name || t('Chủ kế hoạch', "Itinerary owner")}</strong>
              {invite.destination ? ` · ${invite.destination}` : ''}
            </p>
            <p className="group-invite-muted">
              {t("Khi tham gia, bạn sẽ có quyền xem kế hoạch. Trưởng nhóm có thể cấp quyền chỉnh sửa sau.", "Members can view the itinerary. The group leader can grant editing access later.")}
            </p>
            <button className="btn btn-primary group-invite-action" onClick={handleJoin} disabled={joining}>
              {joining ? <Loader2 className="animate-spin" size={18} /> : <UserPlus size={18} />}
              {t("Tham gia nhóm", "Join group")}
            </button>
          </>
        )}
      </div>
    </div>
  );
};

export default GroupInvite;
