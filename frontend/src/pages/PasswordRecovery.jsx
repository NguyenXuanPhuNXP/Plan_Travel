import { useState } from 'react';
import { Link, useLocation, useNavigate } from 'react-router-dom';
import { Lock, Mail } from 'lucide-react';
import AuthLayout from '../Components/Auth/AuthLayout';
import { useAuth } from '../context/AuthContext';
import { usePreferences } from '../context/PreferencesContext';
import { authService } from '../services/authService';
import { toast } from '../services/toast';

export default function PasswordRecovery({ reset = false }) {
  const { t } = usePreferences();
  const { state, hash } = useLocation();
  const navigate = useNavigate();
  const { logout } = useAuth();
  const [email, setEmail] = useState(state?.email ?? '');
  const [newPassword, setNewPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [sent, setSent] = useState(false);
  const [error, setError] = useState('');
  const [rejectedLink, setRejectedLink] = useState(false);
  const token = reset ? new URLSearchParams(hash.slice(1)).get('token') : null;
  const invalidLink = reset && (rejectedLink || !/^[A-Za-z0-9_-]{43}$/.test(token ?? ''));
  const backLink = state?.fromSettings ? '/settings?section=password' : '/login';

  async function submit(event) {
    event.preventDefault();
    setError('');
    setSent(false);
    if (reset && newPassword !== confirmPassword) {
      setError(t('Mật khẩu xác nhận không khớp.', 'Passwords do not match.'));
      return;
    }
    if (reset && new TextEncoder().encode(newPassword).length > 72) {
      setError(t('Mật khẩu mới quá dài. Hãy dùng tối đa 72 byte UTF-8.', 'Use at most 72 UTF-8 bytes for the new password.'));
      return;
    }
    setSubmitting(true);
    try {
      if (reset) {
        await authService.resetPassword({ token, newPassword, confirmPassword });
        logout();
        toast.success(t('Đã đặt lại mật khẩu. Hãy đăng nhập bằng mật khẩu mới.', 'Password reset. Sign in with your new password.'));
        navigate('/login', { replace: true });
      } else {
        await authService.forgotPassword(email);
        setSent(true);
      }
    } catch (failure) {
      if (failure.response?.data?.code === 'INVALID_RESET_LINK') {
        setRejectedLink(true);
        setNewPassword('');
        setConfirmPassword('');
      } else if (failure.response?.status === 503) {
        setError(t('Chức năng đặt lại mật khẩu qua email hiện chưa khả dụng.', 'Password recovery by email is currently unavailable.'));
      } else if (failure.response?.status === 429) {
        setError(t('Bạn đã thử quá nhiều lần. Vui lòng thử lại sau.', 'Too many attempts. Please try again later.'));
      } else {
        setError(failure.response?.data?.message || t('Không thể xử lý yêu cầu. Vui lòng thử lại.', 'Could not complete the request. Please try again.'));
      }
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <AuthLayout>
      <div className="auth-card-box">
        <header className="auth-header">
          <h1 className="auth-title">{reset ? t('Đặt lại mật khẩu', 'Reset password') : t('Quên mật khẩu', 'Forgot password')}</h1>
          {!invalidLink && <p className="auth-subtitle">{reset
            ? t('Nhập mật khẩu mới có ít nhất 6 ký tự.', 'Enter a new password with at least 6 characters.')
            : t('Nhập email tài khoản để nhận liên kết đặt lại mật khẩu.', 'Enter your account email to receive a password reset link.')}</p>}
        </header>
        {error && <p role="alert" className="auth-error-banner">{error}</p>}
        {invalidLink ? <>
          <p role="alert" className="auth-error-banner">{t('Liên kết đã hết hạn hoặc không hợp lệ.', 'This link has expired or is invalid.')}</p>
          <Link to="/login?recover=1" replace className="btn btn-primary auth-submit-btn">{t('Yêu cầu liên kết mới', 'Request a new link')}</Link>
        </> : <form className="auth-form" onSubmit={submit} aria-busy={submitting}>
          {reset ? <>
            <label className="auth-field">
              <span className="auth-label">{t('Mật khẩu mới', 'New password')}</span>
              <span className="auth-input-wrapper"><Lock size={18} className="auth-field-icon" aria-hidden="true" />
                <input className="auth-input" type="password" name="newPassword" autoComplete="new-password" minLength={6} required disabled={submitting} value={newPassword} onChange={event => setNewPassword(event.target.value)} />
              </span>
            </label>
            <label className="auth-field">
              <span className="auth-label">{t('Nhập lại mật khẩu mới', 'Confirm new password')}</span>
              <span className="auth-input-wrapper"><Lock size={18} className="auth-field-icon" aria-hidden="true" />
                <input className="auth-input" type="password" name="confirmPassword" autoComplete="new-password" required disabled={submitting} value={confirmPassword} onChange={event => setConfirmPassword(event.target.value)} />
              </span>
            </label>
          </> : <label className="auth-field">
            <span className="auth-label">Email</span>
            <span className="auth-input-wrapper"><Mail size={18} className="auth-field-icon" aria-hidden="true" />
              <input className="auth-input" type="email" name="email" autoComplete="email" maxLength={255} required disabled={submitting} value={email} onChange={event => { setEmail(event.target.value); setSent(false); }} />
            </span>
          </label>}
          <button type="submit" className="btn btn-primary auth-submit-btn" disabled={submitting}>
            {submitting ? t('Đang xử lý…', 'Working…') : reset ? t('Lưu mật khẩu mới', 'Save new password') : sent ? t('Gửi lại liên kết', 'Resend link') : t('Gửi liên kết đặt lại', 'Send reset link')}
          </button>
          {sent && <p role="status" className="auth-subtitle">{t('Nếu email thuộc tài khoản đang hoạt động, bạn sẽ nhận được liên kết đặt lại mật khẩu. Hãy kiểm tra hộp thư đến và thư rác.', 'If this email belongs to an active account, you’ll receive a password reset link. Check your inbox and spam folder.')}</p>}
        </form>}
        <p className="auth-footer">
          <Link to={backLink} state={state?.loginState} className="auth-footer-link">{state?.fromSettings ? t('Quay lại cài đặt', 'Back to settings') : t('Quay lại đăng nhập', 'Back to sign in')}</Link>
        </p>
      </div>
    </AuthLayout>
  );
}
