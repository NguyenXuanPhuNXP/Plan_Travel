import React, { useRef, useState } from 'react';
import { useClearDraft, useDraft } from '../hooks/useDraft';
import Layout from '../Components/Layout/Layout';
import { useAuth } from '../context/AuthContext';
import { useNotifications } from '../context/NotificationContext';
import { motion, AnimatePresence } from 'framer-motion';
import { Bell, LogOut, CheckCircle, LockKeyhole, Eye, EyeOff, Globe2, AtSign, Pencil, Settings } from 'lucide-react';
import { authService } from '../services/authService';
import ProfileItineraries from '../Components/ProfileItineraries';
import PlanDialog from '../Components/Layout/PlanDialog';
import './Profile.css';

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
      setError('Hãy chọn một tệp hình ảnh.');
      return;
    }
    setReading(true);
    setError('');
    const reader = new FileReader();
    reader.onload = () => change('avatarUrl', String(reader.result));
    reader.onerror = () => setError('Không thể đọc ảnh. Hãy chọn lại tệp.');
    reader.onloadend = () => setReading(false);
    reader.readAsDataURL(file);
  }

  async function save(event) {
    event.preventDefault();
    if (busy) return;
    setSaving(true);
    setError('');
    try { await onSave(draft); }
    catch (err) { setError(err.response?.data?.message || 'Không thể lưu hồ sơ. Vui lòng thử lại.'); }
    finally { setSaving(false); }
  }

  return <PlanDialog title="Chỉnh sửa thông tin cá nhân" onClose={onClose} busy={busy}>
    <form className="profile-edit-form" onSubmit={save}>
      {error && <p role="alert" className="profile-error">{error}</p>}
      <fieldset disabled={busy}>
        <label>Tên hiển thị<input autoFocus name="name" autoComplete="name" required value={draft.fullName} onChange={event => change('fullName', event.target.value)} /></label>
        <label>Email liên hệ<input type="email" name="email" autoComplete="email" required value={draft.email} onChange={event => change('email', event.target.value)} /></label>
        <label>Số điện thoại<input type="tel" name="tel" autoComplete="tel" maxLength={20} value={draft.phone} onChange={event => change('phone', event.target.value)} /></label>
        <div className="profile-edit-avatar">
          <img src={draft.avatarUrl} alt="Xem trước ảnh đại diện" onError={fallbackAvatar} />
          <label>Ảnh đại diện<input type="file" accept="image/*" onChange={loadAvatar} /></label>
        </div>
        <div className="profile-avatar-options" role="group" aria-label="Ảnh đại diện có sẵn">
          {AVATAR_OPTIONS.map(([avatar, label]) => <button type="button" key={avatar} className="profile-avatar-option" aria-label={label} aria-pressed={draft.avatarUrl === avatar} onClick={() => change('avatarUrl', avatar)}><img src={avatar} alt="" /></button>)}
        </div>
      </fieldset>
      {reading && <p role="status">Đang đọc ảnh…</p>}
      <footer>
        <button type="button" className="btn btn-outline" disabled={busy} onClick={onClose}>Hủy</button>
        <button type="submit" className="btn btn-primary" disabled={busy}>{saving ? 'Đang lưu…' : 'Lưu thay đổi'}</button>
      </footer>
    </form>
  </PlanDialog>;
}

const Profile = () => {
  const { user, updateProfile, logout } = useAuth();
  const { enabled, setEnabled, emailEnabled, setEmailEnabled } = useNotifications();
  const [editing, setEditing] = useDraft('profile', 'editing', false);
  const clearDraft = useClearDraft('profile');
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [passwordForm, setPasswordForm] = useState(emptyPassword);
  const [isChangingPassword, setIsChangingPassword] = useState(false);
  const [isSavingPreference, setIsSavingPreference] = useState(false);
  const [showPasswordModal, setShowPasswordModal] = useState(false);
  const [showPassword, setShowPassword] = useState(false);
  const [showToast, setShowToast] = useState(false);
  const [preferenceError, setPreferenceError] = useState('');
  const [passwordError, setPasswordError] = useState('');
  const editButton = useRef(null);
  const settingsButton = useRef(null);

  const showSuccess = () => { setShowToast(true); window.setTimeout(() => setShowToast(false), 3000); };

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
    try { await authService.changePassword(passwordForm); returnToSettings(); showSuccess(); }
    catch (err) { setPasswordError(err.response?.data?.message || err.message || 'Không thể đổi mật khẩu.'); }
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
      setPreferenceError(err.response?.data?.message || 'Không thể lưu tùy chọn thông báo.');
    } finally { setIsSavingPreference(false); }
  };

  return (
    <Layout>
      <div className="profile-container">
        <header className="profile-header">
          <h1 className="profile-title">Hồ sơ cá nhân</h1>
          <button ref={settingsButton} className="btn btn-outline profile-settings-button" type="button" onClick={() => setSettingsOpen(true)}>
            <Settings size={17} aria-hidden="true" /> Cài đặt tài khoản
          </button>
        </header>
        <div className="profile-grid">
          <aside className="profile-sidebar">
            <section className="card profile-identity" aria-labelledby="profile-identity-heading">
              <h2 id="profile-identity-heading">Thông tin cá nhân</h2>
              <div className="profile-identity-name"><img src={avatarOf(user)} alt="" onError={fallbackAvatar} /><strong>{nameOf(user) || 'Người dùng PlanTravel'}</strong></div>
              <dl>
                <div><dt>Email liên hệ</dt><dd>{user?.email || 'Chưa cập nhật'}</dd></div>
                <div><dt>Số điện thoại</dt><dd>{user?.phone || 'Chưa cập nhật'}</dd></div>
              </dl>
              <button ref={editButton} type="button" className="btn btn-outline" onClick={() => setEditing(true)}><Pencil size={16} aria-hidden="true" /> Chỉnh sửa</button>
            </section>
          </aside>
          <div className="profile-main">
            <ProfileItineraries key={user.id} profileId={user.id} manage canUsePlanner={user.role === 'user'} />
          </div>
        </div>
        {editing && <EditProfileDialog key={user.id} user={user} onClose={closeEditor} onSave={async draft => {
          await updateProfile(draft);
          closeEditor();
          showSuccess();
        }} />}
        <AnimatePresence>{showToast && <motion.div initial={{ opacity: 0, y: 40 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0, y: 40 }} className="profile-toast"><CheckCircle size={20} /> Đã lưu thay đổi thành công.</motion.div>}</AnimatePresence>
        {settingsOpen && <PlanDialog title={showPasswordModal ? 'Đổi mật khẩu' : 'Cài đặt tài khoản'}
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
              <label>Mật khẩu hiện tại<input type="password" autoComplete="current-password" required value={passwordForm.currentPassword} onChange={event => setPasswordForm({ ...passwordForm, currentPassword: event.target.value })} /></label>
              <div className="profile-password-field">
                <label>Mật khẩu mới<input type={showPassword ? 'text' : 'password'} autoComplete="new-password" minLength={6} required value={passwordForm.newPassword} onChange={event => setPasswordForm({ ...passwordForm, newPassword: event.target.value })} /></label>
                <button type="button" onClick={() => setShowPassword(!showPassword)} aria-label={showPassword ? 'Ẩn mật khẩu' : 'Hiện mật khẩu'}>{showPassword ? <EyeOff size={18} /> : <Eye size={18} />}</button>
              </div>
              <label>Nhập lại mật khẩu mới<input type="password" autoComplete="new-password" required value={passwordForm.confirmPassword} onChange={event => setPasswordForm({ ...passwordForm, confirmPassword: event.target.value })} /></label>
            </fieldset>
            <footer><button type="submit" className="btn btn-primary" disabled={isChangingPassword}>{isChangingPassword ? 'Đang lưu…' : 'Xác nhận đổi mật khẩu'}</button></footer>
          </form> : <div className="profile-settings-shell">
            {user?.hasPassword !== false && <section>
              <h3 className="profile-settings-heading"><LockKeyhole size={18} aria-hidden="true" /> Bảo mật</h3>
              <div className="profile-security-row"><span>Mật khẩu</span><button type="button" className="btn btn-outline" disabled={isSavingPreference} onClick={() => setShowPasswordModal(true)}>Đổi mật khẩu</button></div>
            </section>}
            <section id="profile-notifications">
              <h3 className="profile-settings-heading"><Bell size={18} aria-hidden="true" /> Thông báo</h3>
              {preferenceError && <p role="alert" className="profile-error">{preferenceError}</p>}
              <div className="notification-setting-row"><Globe2 size={18} aria-hidden="true" /><span>Thông báo trong web</span><label className="switch"><input type="checkbox" aria-label="Thông báo trong web" checked={enabled} disabled={isSavingPreference} onChange={event => handlePreferenceChange('inApp', event.target.checked)} /><span /></label></div>
              <div className="notification-setting-row"><AtSign size={18} aria-hidden="true" /><span>Thông báo qua email</span><label className="switch"><input type="checkbox" aria-label="Thông báo qua email" checked={emailEnabled} disabled={isSavingPreference} onChange={event => handlePreferenceChange('byEmail', event.target.checked)} /><span /></label></div>
            </section>
            <button type="button" onClick={logout} className="btn btn-outline profile-logout-btn"><LogOut size={16} /> Đăng xuất</button>
          </div>}
        </PlanDialog>}
      </div>
    </Layout>
  );
};

export default Profile;
