import { createContext, useCallback, useContext, useLayoutEffect, useState } from 'react';

const PreferencesContext = createContext(null);
const storageKey = 'plantravel.preferences';

function readPreferences() {
  try {
    const saved = JSON.parse(localStorage.getItem(storageKey));
    return {
      language: saved?.language === 'en' ? 'en' : 'vi',
      theme: saved?.theme === 'dark' ? 'dark' : 'light',
    };
  } catch {
    return { language: 'vi', theme: 'light' };
  }
}

export function PreferencesProvider({ children }) {
  const [preferences, setPreferences] = useState(readPreferences);
  const { language, theme } = preferences;

  useLayoutEffect(() => {
    document.documentElement.lang = language;
    document.documentElement.dataset.theme = theme;
    document.title = language === 'en' ? 'PlanTravel — Travel to discover. Travel to remember.' : 'PlanTravel — Đi để thấy. Đi để nhớ.';
    try {
      localStorage.setItem(storageKey, JSON.stringify(preferences));
    } catch {
      // The controls still work when the browser blocks storage.
    }
  }, [preferences, language, theme]);

  const toggleLanguage = () => setPreferences(current => ({
    ...current, language: current.language === 'vi' ? 'en' : 'vi',
  }));
  const toggleTheme = () => setPreferences(current => ({
    ...current, theme: current.theme === 'light' ? 'dark' : 'light',
  }));
  const t = useCallback((vi, en) => language === 'en' ? en : vi, [language]);

  return (
    <PreferencesContext.Provider value={{
      language, theme, toggleLanguage, toggleTheme, t,
      locale: language === 'en' ? 'en-US' : 'vi-VN',
    }}>
      {children}
    </PreferencesContext.Provider>
  );
}

export function usePreferences() {
  return useContext(PreferencesContext);
}

