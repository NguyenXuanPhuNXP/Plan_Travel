import { usePreferences } from '../context/PreferencesContext';
import React, { useState } from 'react';
import { useAuth } from '../context/AuthContext';
import { useNavigate, useLocation, Link } from 'react-router-dom';
import { User, Mail, Lock, Eye, EyeOff, Loader2, ArrowRight, Compass } from 'lucide-react';
import { motion } from 'framer-motion';
import GoogleOneTap from '../Components/Auth/GoogleOneTap';
import PreferenceControls from '../Components/Common/PreferenceControls';
import { authRedirect } from '../utils/authRedirect';
import './Auth.css';


const Register = () => {
  const { t } = usePreferences();
  const [formData, setFormData] = useState({
    name: '',
    email: '',
    password: '',
    confirmPassword: ''
  });
  const [showPassword, setShowPassword] = useState(false);
  const [error, setError] = useState('');
  const [isSubmitting, setIsSubmitting] = useState(false);

  const { register, loginWithGoogle } = useAuth();
  const navigate = useNavigate();
  const { state } = useLocation();

  const handleChange = (e) => {
    setFormData({ ...formData, [e.target.name]: e.target.value });
  };

  const handleSubmit = async (e) => {
    e.preventDefault();
    setError('');

    if (formData.password !== formData.confirmPassword) {
      setError(t('Mật khẩu xác nhận không khớp', "Your passwords do not match."));
      return;
    }

    if (formData.password.length < 6) {
      setError(t('Mật khẩu phải có ít nhất 6 ký tự', "Your password must be at least 6 characters."));
      return;
    }

    setIsSubmitting(true);

    try {
      const user = await register(formData);
      navigate(authRedirect(user, state?.from), { replace: true });
    } catch (err) {
      setError(err.message || t('Đăng ký không thành công', "Could not create your account."));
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
      setError(err.message || t('Lỗi đăng ký Google', "Could not sign up with Google."));
    } finally {
      setIsSubmitting(false);
    }
  };

  return (
    <div className="auth-split-wrapper">
      <figure className="auth-hero-panel">
        <img className="auth-destination-photo" src="/images/destinations/sa-pa.jpg" alt="" fetchPriority="high" />
        <figcaption className="auth-destination-caption">Sa Pa, Lào Cai</figcaption>
      </figure>

      {/* Right Column: Register Form */}
      <div className="auth-form-panel">
        <div className="auth-form-top">
          <Link to="/landing" className="auth-home-link"><Compass size={23} aria-hidden="true" />PlanTravel</Link>
          <PreferenceControls />
        </div>
        <motion.div
          initial={{ opacity: 0, y: 12 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ duration: 0.25 }}
          className="auth-card-box"
        >
          <div className="auth-header">
            <h1 className="auth-title">{t("Đăng ký tài khoản", "Create an account")}</h1>
            <p className="auth-subtitle">{t("Bắt đầu lên lịch trình cho chuyến đi của bạn", "Start planning your trip")}</p>
          </div>

          {error && (
            <div className="auth-error-banner">
              <span>{error}</span>
            </div>
          )}

          {/* Google Sign-in */}
          <div className="auth-social-wrap"><GoogleOneTap onCredential={handleGoogleSuccess} onError={setError} disabled={isSubmitting} /></div>

          <div className="auth-divider">
            <span>{t("hoặc điền thông tin bên dưới", "or fill in your details below")}</span>
          </div>

          <form onSubmit={handleSubmit} className="auth-form">
            <div className="auth-field">
              <label className="auth-label">{t("Họ và tên", "Full name")}</label>
              <div className="auth-input-wrapper">
                <User size={18} className="auth-field-icon" />
                <input
                  type="text"
                  name="name"
                  required
                  className="auth-input"
                  placeholder={t("Nguyễn Văn A", "Alex Nguyen")}
                  value={formData.name}
                  onChange={handleChange}
                />
              </div>
            </div>

            <div className="auth-field">
              <label className="auth-label">Email</label>
              <div className="auth-input-wrapper">
                <Mail size={18} className="auth-field-icon" />
                <input
                  type="email"
                  name="email"
                  required
                  className="auth-input"
                  placeholder="name@example.com"
                  value={formData.email}
                  onChange={handleChange}
                />
              </div>
            </div>

            <div className="auth-field">
              <label className="auth-label">{t("Mật khẩu (tối thiểu 6 ký tự)", "Password (at least 6 characters)")}</label>
              <div className="auth-input-wrapper">
                <Lock size={18} className="auth-field-icon" />
                <input
                  type={showPassword ? 'text' : 'password'}
                  name="password"
                  required
                  className="auth-input auth-input-password"
                  placeholder="••••••••"
                  value={formData.password}
                  onChange={handleChange}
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

            <div className="auth-field">
              <label className="auth-label">{t("Xác nhận mật khẩu", "Confirm password")}</label>
              <div className="auth-input-wrapper">
                <Lock size={18} className="auth-field-icon" />
                <input
                  type={showPassword ? 'text' : 'password'}
                  name="confirmPassword"
                  required
                  className="auth-input auth-input-password"
                  placeholder="••••••••"
                  value={formData.confirmPassword}
                  onChange={handleChange}
                />
              </div>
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
                  <span>{t("Đăng ký", "Sign up")}</span>
                  <ArrowRight size={17} />
                </>
              )}
            </button>
          </form>

          <div className="auth-footer">
            {t("Đã có tài khoản?", "Already have an account?")}
            <Link to="/login" state={state} className="auth-footer-link">
              {t("Đăng nhập", "Sign in")}
            </Link>
          </div>
        </motion.div>
      </div>
    </div>
  );
};

export default Register;
