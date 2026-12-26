import { useState } from 'react';
import { Link, useLocation, useNavigate } from 'react-router-dom';
import { Bell, Eye, EyeOff, LockKeyhole, Monitor, UserRound } from 'lucide-react';
import Layout from '../Components/Layout/Layout';
import ProfileEditor, { AccountAvatar } from '../Components/ProfileEditor';
import { useAuth } from '../context/AuthContext';
import { useNotifications } from '../context/NotificationContext';
import { usePreferences } from '../context/PreferencesContext';
import { authService } from '../services/authService';
import { toast } from '../services/toast';
import './AccountSettings.css';

const emptyPassword = { currentPassword: '', newPassword: '', confirmPassword: '' };
const passwordSettingsPath = '/settings?section=password';

function PasswordSettings({ token, setupEmailSent }) {
  const { user, logout } = useAuth();
  const { t } = usePreferences();
  const navigate = useNavigate();
  const [password, setPassword] = useState(emptyPassword);
  const [pending, setPending] = useState(false);
  const [emailSent, setEmailSent] = useState(false);
  const [error, setError] = useState('');
  const [rejectedLink, setRejectedLink] = useState(false);
  const [showPassword, setShowPassword] = useState(false);
  const needsPassword = user.hasPassword === false;
  const setup = needsPassword || Boolean(token);
  const canSetPassword = needsPassword && /^[A-Za-z0-9_-]{43}$/.test(token ?? '') && !rejectedLink;

  async function sendVerification() {
    setPending(true);
    setEmailSent(false);
    setError('');
    try {
      await authService.startPasswordSetup();
      if (token) navigate(passwordSettingsPath, { replace: true, state: { setupEmailSent: true } });
      setEmailSent(true);
    } catch (failure) {
      setError(failure.response?.data?.message || t('Không gửi được email xác minh.', 'Could not send the verification email.'));
    } finally {
      setPending(false);
    }
  }

  async function savePassword(event) {
    event.preventDefault();
    if (pending || (setup && !canSetPassword)) return;
    setError('');
    if (password.newPassword !== password.confirmPassword) {
      setError(t('Mật khẩu xác nhận không khớp.', 'Passwords do not match.'));
      return;
    }
    if (new TextEncoder().encode(password.newPassword).length > 72) {
      setError(t('Mật khẩu mới quá dài. Hãy dùng tối đa 72 byte UTF-8.', 'Use at most 72 UTF-8 bytes for the new password.'));
      return;
    }

    setPending(true);
    try {
      if (setup) {
        await authService.finishPasswordSetup({ token, newPassword: password.newPassword, confirmPassword: password.confirmPassword });
        logout();
        toast.success(t('Đã tạo mật khẩu. Bạn có thể đăng nhập bằng mật khẩu mới hoặc Google.', 'Password created. Sign in with your new password or Google.'));
        navigate('/login', { replace: true });
      } else {
        await authService.changePassword(password);
        setPassword(emptyPassword);
        setShowPassword(false);
        toast.success(t('Đã đổi mật khẩu.', 'Password changed.'));
      }
    } catch (failure) {
      if (failure.response?.data?.code === 'INVALID_RESET_LINK') {
        setRejectedLink(true);
        setPassword(emptyPassword);
      } else {
        setError(failure.response?.data?.message || t('Không thể lưu mật khẩu.', 'Could not save the password.'));
      }
    } finally {
      setPending(false);
    }
  }

  function passwordInput(name, label) {
    const visible = name === 'newPassword' && showPassword;
    return <label>{label}<input type={visible ? 'text' : 'password'} name={name} required minLength={name === 'newPassword' ? 6 : undefined}
      autoComplete={name === 'currentPassword' ? 'current-password' : 'new-password'} value={password[name]}
      onChange={event => setPassword(current => ({ ...current, [name]: event.target.value }))} /></label>;
  }

  return (
    <div className="account-settings-panel">
      {setup && <p className="account-settings-note">{canSetPassword
        ? t('Tạo mật khẩu để đăng nhập bằng email hoặc Google.', 'Create a password to sign in by email or Google.')
        : t('Mở liên kết xác minh gửi đến email tài khoản để nhập mật khẩu mới.', 'Open the verification link sent to your account email to enter a new password.')}</p>}
      {token && !canSetPassword && <p className="account-settings-error" role="alert">{t('Liên kết hết hạn, đã được dùng hoặc thuộc tài khoản khác.', 'The link has expired, was already used, or belongs to a different account.')}</p>}
      {token && !needsPassword && <Link to={passwordSettingsPath} replace className="account-settings-link">{t('Quay lại cài đặt mật khẩu', 'Back to password settings')}</Link>}
      {error && <p className="account-settings-error" role="alert">{error}</p>}
      {needsPassword && !canSetPassword && <div className="account-settings-verify">
        <button type="button" className="btn btn-outline" onClick={sendVerification} disabled={pending}>{t('Gửi email xác minh', 'Send verification email')}</button>
        {!error && (emailSent || setupEmailSent) && <p role="status">{t('Email xác minh đã được gửi. Hãy kiểm tra hộp thư đến và thư rác.', 'Verification email sent. Check your inbox and spam folder.')}</p>}
      </div>}
      <form className="account-settings-password" onSubmit={savePassword}>
        <fieldset disabled={pending || (setup && !canSetPassword)}>
          {!setup && passwordInput('currentPassword', t('Mật khẩu hiện tại', 'Current password'))}
          <div className="account-settings-password-field">
            {passwordInput('newPassword', t('Mật khẩu mới', 'New password'))}
            <button type="button" onClick={() => setShowPassword(value => !value)} aria-label={showPassword ? t('Ẩn mật khẩu', 'Hide password') : t('Hiện mật khẩu', 'Show password')}>
              {showPassword ? <EyeOff size={18} /> : <Eye size={18} />}
            </button>
          </div>
          {passwordInput('confirmPassword', t('Nhập lại mật khẩu mới', 'Confirm new password'))}
          <button type="submit" className="btn btn-primary">{pending ? t('Đang xử lý…', 'Working…') : setup ? t('Tạo mật khẩu', 'Create password') : t('Đổi mật khẩu', 'Change password')}</button>
        </fieldset>
        {!setup && <Link to="/login?recover=1" state={{ email: user.email, fromSettings: true }} className="account-settings-link">{t('Quên mật khẩu hiện tại?', 'Forgot your current password?')}</Link>}
      </form>
    </div>
  );
}

function NotificationSettings() {
  const { t } = usePreferences();
  const { updateProfile } = useAuth();
  const { enabled, setEnabled, emailEnabled, setEmailEnabled } = useNotifications();
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');

  async function update(key, value, commit) {
    setSaving(true);
    setError('');
    try {
      await updateProfile({ [key]: value });
      commit(value);
    } catch (failure) {
      setError(failure.response?.data?.message || t('Không thể lưu tùy chọn thông báo.', 'Could not save your notification preferences.'));
    } finally {
      setSaving(false);
    }
  }

  return <div className="account-settings-panel">
    {error && <p className="account-settings-error" role="alert">{error}</p>}
    <label className="account-settings-row">{t('Thông báo trong web', 'In-app notifications')}
      <input type="checkbox" role="switch" checked={enabled} disabled={saving} onChange={event => update('notifyInApp', event.target.checked, setEnabled)} />
    </label>
    <label className="account-settings-row">{t('Thông báo qua email', 'Email notifications')}
      <input type="checkbox" role="switch" checked={emailEnabled} disabled={saving} onChange={event => update('notifyByEmail', event.target.checked, setEmailEnabled)} />
    </label>
  </div>;
}

function DisplaySettings() {
  const { t, language, theme, toggleLanguage, toggleTheme } = usePreferences();
  return <div className="account-settings-panel">
    <label className="account-settings-row">{t('Ngôn ngữ', 'Language')}
      <select value={language} onChange={toggleLanguage}><option value="vi" lang="vi">Tiếng Việt</option><option value="en" lang="en">English</option></select>
    </label>
    <label className="account-settings-row">{t('Giao diện', 'Theme')}
      <select value={theme} onChange={toggleTheme}><option value="light">{t('Sáng', 'Light')}</option><option value="dark">{t('Tối', 'Dark')}</option></select>
    </label>
  </div>;
}

export default function AccountSettings() {
  const { t } = usePreferences();
  const { user, updateProfile } = useAuth();
  const { hash, search, state } = useLocation();
  const token = new URLSearchParams(hash.slice(1)).get('token');
  const sections = [
    { id: 'profile', label: t('Hồ sơ', 'Profile'), title: t('Thông tin cá nhân', 'Personal details'), Icon: UserRound },
    { id: 'display', label: t('Hiển thị', 'Display'), Icon: Monitor },
    { id: 'notifications', label: t('Thông báo', 'Notifications'), Icon: Bell },
    { id: 'password', label: t('Mật khẩu', 'Password'), Icon: LockKeyhole },
  ];
  const requested = token ? 'password' : new URLSearchParams(search).get('section');
  const section = sections.find(item => item.id === requested) ?? sections[0];

  return <Layout showSidebar={false}>
    <div className="account-settings">
      <header className="account-settings-header">
        <AccountAvatar user={user} />
        <div>
          <h1>{t('Cài đặt', 'Settings')}</h1>
          <p>{user.fullName || user.name || user.email}</p>
        </div>
      </header>
      <div className="account-settings-grid">
        <nav className="account-settings-nav" aria-label={t('Các mục cài đặt', 'Settings sections')}>
          {sections.map(({ id, label, Icon }) => (
            <Link key={id} to={id === 'profile' ? '/settings' : `/settings?section=${id}`} aria-current={id === section.id ? 'page' : undefined}>
              <Icon size={18} aria-hidden="true" />{label}
            </Link>
          ))}
        </nav>
        <section className="account-settings-content" aria-labelledby="account-settings-title">
          <h2 id="account-settings-title">{section.title || section.label}</h2>
          {section.id === 'profile' && <ProfileEditor user={user} onSave={async draft => {
            await updateProfile(draft);
            toast.success(t('Đã lưu thay đổi hồ sơ.', 'Profile changes saved.'));
          }} />}
          {section.id === 'display' && <DisplaySettings />}
          {section.id === 'notifications' && <NotificationSettings />}
          {section.id === 'password' && <PasswordSettings key={token} token={token} setupEmailSent={state?.setupEmailSent} />}
        </section>
      </div>
    </div>
  </Layout>;
}
