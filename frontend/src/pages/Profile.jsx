import { usePreferences } from '../context/PreferencesContext';
import React, { useRef, useState } from 'react';
import Layout from '../Components/Layout/Layout';
import { useAuth } from '../context/AuthContext';
import { Store } from 'lucide-react';
import ProfileItineraries from '../Components/ProfileItineraries';
import ProfileAchievements from '../Components/ProfileAchievements';
import PlanDialog from '../Components/Layout/PlanDialog';
import './Profile.css';
import { BusinessProfileServices } from './BusinessServices';
import AccountPresence from '../Components/AccountPresence';
import BusinessProfileBadge from '../Components/BusinessProfileBadge';
import { useSearchParams } from 'react-router-dom';
import { AccountAvatar } from '../Components/ProfileEditor';

const nameOf = user => user?.fullName || user?.name || '';

const Profile = () => {
  const { t } = usePreferences();
  const { user } = useAuth();
  const [businessServicesOpen, setBusinessServicesOpen] = useState(false);
  const [searchParams, setSearchParams] = useSearchParams();
  const businessServicesButton = useRef(null);

  const showBusinessServices = [0, 2, 'user', 'business'].includes(user?.role);
  const hasBusinessRole = user?.role === 'business' || user?.role === 2;

  return (
    <Layout>
      <div className="profile-container">
        <header className="profile-header">
          <h1 className="profile-title">{t("Hồ sơ cá nhân", "My profile")}</h1>
        </header>
        <div className="profile-grid">
          <aside className="profile-sidebar">
            <section className="card profile-identity" aria-labelledby="profile-identity-heading">
              <h2 id="profile-identity-heading">{t("Thông tin cá nhân", "Personal details")}</h2>
              <div className="profile-identity-name">
                <AccountAvatar user={user} />
                <div className="profile-person-label">
                  <strong>{nameOf(user) || t('Người dùng PlanTravel', "PlanTravel user")}</strong>
                  {hasBusinessRole && <BusinessProfileBadge />}
                  <AccountPresence profileId={user.id} />
                </div>
              </div>
              <dl>
                <div><dt>{t("Email liên hệ", "Contact email")}</dt><dd>{user?.email || t('Chưa cập nhật', "Not set")}</dd></div>
                <div><dt>{t("Số điện thoại", "Phone number")}</dt><dd>{user?.phone || t('Chưa cập nhật', "Not set")}</dd></div>
              </dl>
              {showBusinessServices && <button ref={businessServicesButton} type="button" className="btn btn-primary profile-business-link" aria-haspopup="dialog" onClick={() => setBusinessServicesOpen(true)}>
                <Store size={17} aria-hidden="true" />
                {hasBusinessRole ? t('Gói quyền Business', 'Business role plan') : t('Đăng ký vai trò Business', 'Apply for the Business role')}
              </button>}
            </section>
          </aside>
          <div className="profile-main">
            <ProfileAchievements key={`achievements:${user.id}`} />
            <ProfileItineraries key={`itineraries:${user.id}`} profileId={user.id} manage canUsePlanner={user.role === 'user'} />
          </div>
        </div>
        {showBusinessServices && (businessServicesOpen || searchParams.get('business-role') === '1') && <PlanDialog
          title={t('Gói quyền Business', 'Business role plan')}
          className="business-services-dialog"
          onClose={() => {
            setBusinessServicesOpen(false);
            if (searchParams.has('business-role')) setSearchParams(current => {
              const next = new URLSearchParams(current);
              next.delete('business-role');
              if (next.has('payosOrder')) {
                for (const key of ['payosOrder', 'code', 'id', 'cancel', 'status', 'orderCode']) next.delete(key);
              }
              return next;
            }, { replace: true });
            requestAnimationFrame(() => businessServicesButton.current?.focus());
          }}
        >
          <BusinessProfileServices key={user.id} hasBusinessRole={hasBusinessRole} paymentOrder={searchParams.get('payosOrder')} />
        </PlanDialog>}
      </div>
    </Layout>
  );
};

export default Profile;
