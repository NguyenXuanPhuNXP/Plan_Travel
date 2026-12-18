import { usePreferences } from '../../context/PreferencesContext';
import './PageLoader.css';
import BrandMascot from './BrandMascot';

export default function PageLoader() {
  const { t } = usePreferences();
  return (
    <div className="page-loader" role="status" aria-label={t("Đang tải trang", "Loading page")}>
      <div className="page-loader-art" aria-hidden="true">
        <BrandMascot />
        <div className="page-loader-dots"><i /><i /><i /></div>
      </div>
    </div>
  );
}
