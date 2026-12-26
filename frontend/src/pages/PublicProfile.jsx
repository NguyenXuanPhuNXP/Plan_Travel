import { usePreferences } from '../context/PreferencesContext';
import { useParams, useSearchParams } from 'react-router-dom';
import Layout from '../Components/Layout/Layout';
import ProfileItineraries from '../Components/ProfileItineraries';
import { useAuth } from '../context/AuthContext';
import './Profile.css';

export default function PublicProfile() {
  const { t } = usePreferences();
  const { userId } = useParams();
  const [params, setParams] = useSearchParams();
  const { user, loading } = useAuth();
  return <Layout>
    <div className="profile-container profile-itinerary-page">
      {loading ? <p role="status">{t("Đang tải hồ sơ…", "Loading profile…")}</p> : <ProfileItineraries
        key={`${userId}:${user?.id || 'guest'}`}
        profileId={userId}
        viewerId={user?.id}
        linkedPlanId={params.get('plan')}
        onCloseLinkedPlan={() => setParams(current => {
          const next = new URLSearchParams(current);
          next.delete('plan');
          return next;
        }, { replace: true })}
      />}
    </div>
  </Layout>;
}
