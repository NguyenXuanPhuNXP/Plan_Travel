import { usePreferences } from '../context/PreferencesContext';
import React, { useState } from 'react';
import { useAuth } from '../context/AuthContext';
import { useNavigate, useLocation, Link } from 'react-router-dom';
import { Mail, Lock, Eye, EyeOff, Loader2, ArrowRight } from 'lucide-react';
import { motion } from 'framer-motion';
import GoogleOneTap from '../Components/Auth/GoogleOneTap';
import AuthLayout from '../Components/Auth/AuthLayout';
import { authRedirect } from '../utils/authRedirect';


const Login = () => {
  const { t } = usePreferences();
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [rememberMe, setRememberMe] = useState(true);
  const [error, setError] = useState('');
  const [isSubmitting, setIsSubmitting] = useState(false);

  const { login, loginWithGoogle } = useAuth();
  const navigate = useNavigate();
  const { state } = useLocation();
  const fromPlanner = /^\/(?:planner|ai-planner)(?:\/|\?|$)/.test(state?.from || '');

  const handleSubmit = async (e) => {
    e.preventDefault();
    setError('');
    setIsSubmitting(true);

    try {
      const user = await login(email, password);
      navigate(authRedirect(user, state?.from), { replace: true });
    } catch (err) {
      setError(err.message || t('Đăng nhập không thành công', "Could not sign in."));
    } finally {
      setIsSubmitting(false);
    }
  };

  const handleGoogleSuccess = async (account) => {
    setIsSubmitting(true);
    setError('');
    try {
      const user = await loginWithGoogle(account);
      navigate(authRedirect(user, state?.from), { replace: true });
    } catch (err) {
      setError(err.message || t('Lỗi đăng nhập Google', "Could not sign in with Google."));
    } finally {
      setIsSubmitting(false);
    }
  };

  return (
    <AuthLayout>
        <motion.div
          initial={{ opacity: 0, y: 12 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ duration: 0.25 }}
          className="auth-card-box"
        >
          <div className="auth-header">
            <h1 className="auth-title">{t("Đăng nhập", "Sign in")}</h1>
            <p className="auth-subtitle">{fromPlanner ? t('Đăng nhập bằng tài khoản du lịch để tiếp tục lập lịch trình.', "Sign in with a traveler account to continue planning.") : t('Chào mừng bạn quay trở lại với PlanTravel', "Welcome back to PlanTravel")}</p>
          </div>

          {error && (
            <div className="auth-error-banner">
              <span>{error}</span>
            </div>
          )}

          {/* Google Sign-in */}
          <div className="auth-social-wrap"><GoogleOneTap onCredential={handleGoogleSuccess} onError={setError} disabled={isSubmitting} /></div>

          <div className="auth-divider">
            <span>{t("hoặc đăng nhập bằng email", "or sign in with email")}</span>
          </div>

          <form onSubmit={handleSubmit} className="auth-form">
            <div className="auth-field">
              <label className="auth-label">Email</label>
              <div className="auth-input-wrapper">
                <Mail size={18} className="auth-field-icon" />
                <input
                  type="email"
                  required
                  className="auth-input"
                  placeholder="name@example.com"
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                />
              </div>
            </div>

            <div className="auth-field">
              <label className="auth-label">{t("Mật khẩu", "Password")}</label>
              <div className="auth-input-wrapper">
                <Lock size={18} className="auth-field-icon" />
                <input
                  type={showPassword ? 'text' : 'password'}
                  required
                  className="auth-input auth-input-password"
                  placeholder="••••••••"
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                />
                <button
                  type="button"
                  onClick={() => setShowPassword(!showPassword)}
                  className="auth-toggle-pwd"
                  tabIndex={-1}
                >
                  {showPassword ? <EyeOff size={18} /> : <Eye size={18} />}
                </button>
              </div>
            </div>

            <div className="auth-form-aux">
              <label className="auth-remember-check">
                <input
                  type="checkbox"
                  checked={rememberMe}
                  onChange={(e) => setRememberMe(e.target.checked)}
                />
                <span>{t("Ghi nhớ", "Remember me")}</span>
              </label>
              <Link to="/login?recover=1" state={{ email, loginState: state }} className="auth-forgot-link">
                {t("Quên mật khẩu?", "Forgot password?")}
              </Link>
            </div>

            <button
              type="submit"
              disabled={isSubmitting}
              className="btn btn-primary auth-submit-btn"
            >
              {isSubmitting ? (
                <Loader2 className="animate-spin" size={18} />
              ) : (
                <>
                  <span>{t("Đăng nhập", "Sign in")}</span>
                  <ArrowRight size={17} />
                </>
              )}
            </button>
          </form>

          <div className="auth-footer">
            {t("Chưa có tài khoản?", "New to PlanTravel?")}
            <Link to="/register" state={state} className="auth-footer-link">
              {t("Đăng ký ngay", "Create an account")}
            </Link>
          </div>
        </motion.div>
    </AuthLayout>
  );
};

export default Login;
