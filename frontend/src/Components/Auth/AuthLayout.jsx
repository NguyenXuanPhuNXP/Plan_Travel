import { Compass } from 'lucide-react';
import { Link } from 'react-router-dom';
import { usePreferences } from '../../context/PreferencesContext';
import PreferenceControls from '../Common/PreferenceControls';
import '../../pages/Auth.css';

export default function AuthLayout({ children }) {
  const { t } = usePreferences();
  return (
    <div className="auth-split-wrapper">
      <figure className="auth-hero-panel">
        <img className="auth-destination-photo" src="/images/destinations/ha-long.jpg" alt="" fetchPriority="high" />
        <figcaption className="auth-destination-caption">{t('Vịnh Hạ Long, Quảng Ninh', 'Hạ Long Bay, Quảng Ninh')}</figcaption>
      </figure>
      <main className="auth-form-panel">
        <div className="auth-form-top">
          <Link to="/landing" className="auth-home-link"><Compass size={23} aria-hidden="true" />PlanTravel</Link>
          <PreferenceControls />
        </div>
        {children}
      </main>
    </div>
  );
}
