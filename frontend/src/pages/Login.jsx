import { usePreferences } from '../context/PreferencesContext';
import React, { useState } from 'react';
import { useAuth } from '../context/AuthContext';
import { useNavigate, useLocation, Link } from 'react-router-dom';
import { Mail, Lock, Eye, EyeOff, Loader2, ArrowRight, Compass } from 'lucide-react';
import { motion } from 'framer-motion';
import GoogleOneTap from '../Components/Auth/GoogleOneTap';
import PreferenceControls from '../Components/Common/PreferenceControls';
import { authRedirect } from '../utils/authRedirect';
import { toast } from '../services/toast';
import './Auth.css';

const HERO_BG = 'https://images.unsplash.com/photo-1528127269322-539801943592?auto=format&fit=crop&q=80&w=1600';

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
    <div className="auth-split-wrapper">
      {/* Left Column: Visual Showcase */}
      <div
        className="auth-hero-panel"
        style={{ backgroundImage: `url(${HERO_BG})` }}
      >
        <div className="auth-hero-overlay" />

        <div className="auth-hero-content">
          <div className="auth-brand-logo">
            <div className="auth-brand-icon">
              <Compass size={22} />
            </div>
            <span className="auth-brand-title">PlanTravel</span>
          </div>

          <div className="auth-hero-middle">
            <h2 className="auth-hero-heading">
              {t("Lập kế hoạch và khám phá những điểm đến tuyệt vời", "Plan trips and discover remarkable destinations")}
            </h2>
            <p className="auth-hero-desc">
              {t("Tạo lịch trình du lịch thông minh, tối ưu cung đường và lưu lại các điểm đến đáng nhớ.", "Build travel itineraries, find better routes, and save your favorite places.")}
            </p>
          </div>

          <div className="auth-hero-footer">
            <span>© 2026 PlanTravel</span>
          </div>
        </div>
      </div>

      {/* Right Column: Clean Form */}
      <div className="auth-form-panel">
        <PreferenceControls />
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
              <a href="#forgot" onClick={(e) => { e.preventDefault(); toast.info(t('Bạn có thể sử dụng Đăng nhập bằng Google để vào tài khoản ngay.', "You can use Google sign-in to access your account.")); }} className="auth-forgot-link">
                {t("Quên mật khẩu?", "Forgot password?")}
              </a>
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
      </div>
    </div>
  );
};

export default Login;
