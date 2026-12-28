import { Moon, Sun } from 'lucide-react';
import { usePreferences } from '../../context/PreferencesContext';
import './PreferenceControls.css';

export default function PreferenceControls() {
  const { language, theme, toggleLanguage, toggleTheme, t } = usePreferences();
  const languageLabel = t('Chuyển sang tiếng Anh', 'Switch to Vietnamese');
  const themeLabel = t('Chế độ tối', 'Dark mode');
  const ThemeIcon = theme === 'dark' ? Sun : Moon;

  return (
    <div className="preference-controls" role="group" aria-label={t('Tùy chọn hiển thị', 'Display preferences')}>
      <button type="button" onClick={toggleLanguage} aria-label={languageLabel} title={languageLabel}>
        <span lang={language}>{language.toUpperCase()}</span>
      </button>
      <button type="button" onClick={toggleTheme} aria-pressed={theme === 'dark'} aria-label={themeLabel} title={themeLabel}>
        <ThemeIcon size={17} aria-hidden="true" />
      </button>
    </div>
  );
}

