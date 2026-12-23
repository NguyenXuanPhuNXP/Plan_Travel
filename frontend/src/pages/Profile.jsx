import { usePreferences } from '../context/PreferencesContext';
import React, { useRef, useState } from 'react';
import { useClearDraft, useDraft } from '../hooks/useDraft';
import Layout from '../Components/Layout/Layout';
import { useAuth } from '../context/AuthContext';
import { useNotifications } from '../context/NotificationContext';
import { motion } from 'framer-motion';
import { Bell, LogOut, LockKeyhole, Eye, EyeOff, Globe2, AtSign, Pencil, Settings, Store } from 'lucide-react';
import { toast } from '../services/toast';
import { authService } from '../services/authService';
import ProfileItineraries from '../Components/ProfileItineraries';
import PlanDialog from '../Components/Layout/PlanDialog';
import './Profile.css';
import { BusinessProfileServices } from './BusinessServices';
import AccountPresence from '../Components/AccountPresence';
import { useSearchParams } from 'react-router-dom';

const AVATAR_OPTIONS = [
  ['/avatars/traveler.svg', 'Khách du lịch'],
  ['/avatars/coast.svg', 'Biển'],
  ['/avatars/mountain.svg', 'Núi'],
];
const defaultAvatar = AVATAR_OPTIONS[0][0];
const emptyPassword = { currentPassword: '', newPassword: '', confirmPassword: '' };
const avatarOf = user => user?.avatarUrl || user?.avatar || defaultAvatar;
const nameOf = user => user?.fullName || user?.name || '';
const fallbackAvatar = event => {
  if (!event.currentTarget.src.endsWith(defaultAvatar)) event.currentTarget.src = defaultAvatar;
};

function EditProfileDialog({ user, onClose, onSave }) {
  const { t } = usePreferences();
  const [draft, setDraft] = useDraft('profile', 'form', { fullName: nameOf(user), email: user.email || '', phone: user.phone || '', avatarUrl: avatarOf(user) });
  const [saving, setSaving] = useDraft('profile', 'saving', false);
  const [reading, setReading] = useDraft('profile', 'reading', false);
  const [error, setError] = useState('');
  const busy = saving || reading;
  const change = (key, value) => setDraft(current => ({ ...current, [key]: value }));

  function loadAvatar(event) {
    const file = event.target.files?.[0];
    event.target.value = '';
    if (!file) return;
    if (!file.type.startsWith('image/')) {
      setError(t('Hãy chọn một tệp hình ảnh.', "Choose an image file."));
      return;
    }
    setReading(true);
    setError('');
    const reader = new FileReader();
    reader.onload = () => change('avatarUrl', String(reader.result));
    reader.onerror = () => setError(t('Không thể đọc ảnh. Hãy chọn lại tệp.', "Could not read this image. Choose another file."));
    reader.onloadend = () => setReading(false);
    reader.readAsDataURL(file);
  }

  async function save(event) {
    event.preventDefault();
    if (busy) return;
    setSaving(true);
    setError('');
    try { await onSave(draft); }
    catch (err) { setError(err.response?.data?.message || t('Không thể lưu hồ sơ. Vui lòng thử lại.', "Could not save your profile. Try again.")); }
    finally { setSaving(false); }
  }

  return <PlanDialog title={t("Chỉnh sửa thông tin cá nhân", "Edit personal details")} onClose={onClose} busy={busy}>
    <form className="profile-edit-form" onSubmit={save}>
      {error && <p role="alert" className="profile-error">{error}</p>}
      <fieldset disabled={busy}>
        <label>{t("Tên hiển thị", "Display name")}<input autoFocus name="name" autoComplete="name" required value={draft.fullName} onChange={event => change('fullName', event.target.value)} /></label>
        <label>{t("Email liên hệ", "Contact email")}<input type="email" name="email" autoComplete="email" required value={draft.email} onChange={event => change('email', event.target.value)} /></label>
        <label>{t("Số điện thoại", "Phone number")}<input type="tel" name="tel" autoComplete="tel" maxLength={20} value={draft.phone} onChange={event => change('phone', event.target.value)} /></label>
        <div className="profile-edit-avatar">
          <img src={draft.avatarUrl} alt={t("Xem trước ảnh đại diện", "Avatar preview")} onError={fallbackAvatar} />
          <label>{t("Ảnh đại diện", "Avatar")}<input type="file" accept="image/*" onChange={loadAvatar} /></label>
        </div>
        <div className="profile-avatar-options" role="group" aria-label={t("Ảnh đại diện có sẵn", "Available avatars")}>
          {AVATAR_OPTIONS.map(([avatar, label]) => <button type="button" key={avatar} className="profile-avatar-option" aria-label={label} aria-pressed={draft.avatarUrl === avatar} onClick={() => change('avatarUrl', avatar)}><img src={avatar} alt="" /></button>)}
        </div>
      </fieldset>
      {reading && <p role="status">{t("Đang đọc ảnh…", "Reading image…")}</p>}
      <footer>
        <button type="button" className="btn btn-outline" disabled={busy} onClick={onClose}>{t("Hủy", "Cancel")}</button>
        <button type="submit" className="btn btn-primary" disabled={busy}>{saving ? t('Đang lưu…', "Saving…") : t('Lưu thay đổi', "Save changes")}</button>
      </footer>
    </form>
  </PlanDialog>;
}

const Profile = () => {
  const { t } = usePreferences();
  const { user, updateProfile, logout } = useAuth();
  const { enabled, setEnabled, emailEnabled, setEmailEnabled } = useNotifications();
  const [editing, setEditing] = useDraft('profile', 'editing', false);
  const clearDraft = useClearDraft('profile');
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [businessServicesOpen, setBusinessServicesOpen] = useState(false);
  const [searchParams, setSearchParams] = useSearchParams();
  const [passwordForm, setPasswordForm] = useState(emptyPassword);
  const [isChangingPassword, setIsChangingPassword] = useState(false);
  const [isSavingPreference, setIsSavingPreference] = useState(false);
  const [showPasswordModal, setShowPasswordModal] = useState(false);
  const [showPassword, setShowPassword] = useState(false);
  const [preferenceError, setPreferenceError] = useState('');
  const [passwordError, setPasswordError] = useState('');
  const editButton = useRef(null);
  const settingsButton = useRef(null);
  const businessServicesButton = useRef(null);


  const closeEditor = () => {
    clearDraft();
    requestAnimationFrame(() => editButton.current?.focus());
  };

  const returnToSettings = () => {
    setShowPasswordModal(false);
    setShowPassword(false);
    setPasswordForm(emptyPassword);
    setPasswordError('');
  };

  const handlePasswordChange = async (event) => {
    event.preventDefault(); setIsChangingPassword(true); setPasswordError('');
    try { await authService.changePassword(passwordForm); returnToSettings(); toast.success(t('Đã đổi mật khẩu.', 'Password changed.')); }
    catch (err) { setPasswordError(err.response?.data?.message || err.message || t('Không thể đổi mật khẩu.', "Could not change your password.")); }
    finally { setIsChangingPassword(false); }
  };

  const handlePreferenceChange = async (preference, value) => {
    setIsSavingPreference(true);
    setPreferenceError('');
    const nextInApp = preference === 'inApp' ? value : enabled;
    const nextByEmail = preference === 'byEmail' ? value : emailEnabled;
    if (preference === 'inApp') setEnabled(value);
    else setEmailEnabled(value);
    try {
      await updateProfile({ notifyInApp: nextInApp, notifyByEmail: nextByEmail });
    } catch (err) {
      if (preference === 'inApp') setEnabled(!value);
      else setEmailEnabled(!value);
      setPreferenceError(err.response?.data?.message || t('Không thể lưu tùy chọn thông báo.', "Could not save notification preferences."));
    } finally { setIsSavingPreference(false); }
  };

  const showBusinessServices = [0, 2, 'user', 'business'].includes(user?.role);
  const hasBusinessRole = user?.role === 'business' || user?.role === 2;

  return (
    <Layout>
      <div className="profile-container">
        <header className="profile-header">
          <h1 className="profile-title">{t("Hồ sơ cá nhân", "My profile")}</h1>
          <button ref={settingsButton} className="btn btn-outline profile-settings-button" type="button" onClick={() => setSettingsOpen(true)}>
            <Settings size={17} aria-hidden="true" />{t(" Cài đặt tài khoản", " Account settings")}
          </button>
        </header>
        <div className="profile-grid">
          <aside className="profile-sidebar">
            <section className="card profile-identity" aria-labelledby="profile-identity-heading">
              <h2 id="profile-identity-heading">{t("Thông tin cá nhân", "Personal details")}</h2>
              <div className="profile-identity-name">
                <img src={avatarOf(user)} alt="" onError={fallbackAvatar} />
                <div className="profile-person-label">
                  <strong>{nameOf(user) || t('Người dùng PlanTravel', "PlanTravel user")}</strong>
                  <AccountPresence profileId={user.id} />
                </div>
              </div>
              <dl>
                <div><dt>{t("Email liên hệ", "Contact email")}</dt><dd>{user?.email || t('Chưa cập nhật', "Not set")}</dd></div>
                <div><dt>{t("Số điện thoại", "Phone number")}</dt><dd>{user?.phone || t('Chưa cập nhật', "Not set")}</dd></div>
              </dl>
              <button ref={editButton} type="button" className="btn btn-outline" onClick={() => setEditing(true)}><Pencil size={16} aria-hidden="true" />{t(" Chỉnh sửa", " Edit")}</button>
              {showBusinessServices && <button ref={businessServicesButton} type="button" className="btn btn-primary profile-business-link" aria-haspopup="dialog" onClick={() => setBusinessServicesOpen(true)}>
                <Store size={17} aria-hidden="true" />
                {hasBusinessRole ? t('Gói quyền Business', 'Business role plan') : t('Đăng ký vai trò Business', 'Apply for the Business role')}
              </button>}
            </section>
          </aside>
          <div className="profile-main">
            <ProfileItineraries key={user.id} profileId={user.id} manage canUsePlanner={user.role === 'user'} />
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
              return next;
            }, { replace: true });
            requestAnimationFrame(() => businessServicesButton.current?.focus());
          }}
        >
          <BusinessProfileServices key={user.id} hasBusinessRole={hasBusinessRole} />
        </PlanDialog>}
        {editing && <EditProfileDialog key={user.id} user={user} onClose={closeEditor} onSave={async draft => {
          await updateProfile(draft);
          closeEditor();
          toast.success(t('Đã lưu thay đổi hồ sơ.', 'Profile changes saved.'));
        }} />}
        {settingsOpen && <PlanDialog title={showPasswordModal ? t('Đổi mật khẩu', "Change password") : t('Cài đặt tài khoản', "Account settings")}
          busy={isChangingPassword || isSavingPreference}
          onBack={showPasswordModal && !isChangingPassword ? returnToSettings : undefined}
          onClose={() => {
            returnToSettings();
            setSettingsOpen(false);
            requestAnimationFrame(() => settingsButton.current?.focus());
          }}>
          {showPasswordModal ? <form onSubmit={handlePasswordChange} className="profile-edit-form">
            {passwordError && <p role="alert" className="profile-error">{passwordError}</p>}
            <fieldset disabled={isChangingPassword}>
              <label>{t("Mật khẩu hiện tại", "Current password")}<input type="password" autoComplete="current-password" required value={passwordForm.currentPassword} onChange={event => setPasswordForm({ ...passwordForm, currentPassword: event.target.value })} /></label>
              <div className="profile-password-field">
                <label>{t("Mật khẩu mới", "New password")}<input type={showPassword ? 'text' : 'password'} autoComplete="new-password" minLength={6} required value={passwordForm.newPassword} onChange={event => setPasswordForm({ ...passwordForm, newPassword: event.target.value })} /></label>
                <button type="button" onClick={() => setShowPassword(!showPassword)} aria-label={showPassword ? t('Ẩn mật khẩu', "Hide password") : t('Hiện mật khẩu', "Show password")}>{showPassword ? <EyeOff size={18} /> : <Eye size={18} />}</button>
              </div>
              <label>{t("Nhập lại mật khẩu mới", "Confirm new password")}<input type="password" autoComplete="new-password" required value={passwordForm.confirmPassword} onChange={event => setPasswordForm({ ...passwordForm, confirmPassword: event.target.value })} /></label>
            </fieldset>
            <footer><button type="submit" className="btn btn-primary" disabled={isChangingPassword}>{isChangingPassword ? t('Đang lưu…', "Saving…") : t('Xác nhận đổi mật khẩu', "Confirm password change")}</button></footer>
          </form> : <div className="profile-settings-shell">
            {user?.hasPassword !== false && <section>
              <h3 className="profile-settings-heading"><LockKeyhole size={18} aria-hidden="true" />{t(" Bảo mật", " Security")}</h3>
              <div className="profile-security-row"><span>{t("Mật khẩu", "Password")}</span><button type="button" className="btn btn-outline" disabled={isSavingPreference} onClick={() => setShowPasswordModal(true)}>{t("Đổi mật khẩu", "Change password")}</button></div>
            </section>}
            <section id="profile-notifications">
              <h3 className="profile-settings-heading"><Bell size={18} aria-hidden="true" />{t(" Thông báo", " Notifications")}</h3>
              {preferenceError && <p role="alert" className="profile-error">{preferenceError}</p>}
              <div className="notification-setting-row"><Globe2 size={18} aria-hidden="true" /><span>{t("Thông báo trong web", "In-app notifications")}</span><label className="switch"><input type="checkbox" aria-label={t("Thông báo trong web", "In-app notifications")} checked={enabled} disabled={isSavingPreference} onChange={event => handlePreferenceChange('inApp', event.target.checked)} /><span /></label></div>
              <div className="notification-setting-row"><AtSign size={18} aria-hidden="true" /><span>{t("Thông báo qua email", "Email notifications")}</span><label className="switch"><input type="checkbox" aria-label={t("Thông báo qua email", "Email notifications")} checked={emailEnabled} disabled={isSavingPreference} onChange={event => handlePreferenceChange('byEmail', event.target.checked)} /><span /></label></div>
            </section>
            <button type="button" onClick={logout} className="btn btn-outline profile-logout-btn"><LogOut size={16} />{t(" Đăng xuất", " Sign out")}</button>
          </div>}
        </PlanDialog>}
      </div>
    </Layout>
  );
};

export default Profile;
