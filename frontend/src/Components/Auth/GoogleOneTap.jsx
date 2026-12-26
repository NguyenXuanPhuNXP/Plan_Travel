import { usePreferences } from '../../context/PreferencesContext';
import { useEffect, useRef, useState } from 'react';

const CLIENT_ID = import.meta.env.VITE_GOOGLE_CLIENT_ID;
const HAS_CLIENT_ID = /^\d+-[a-zA-Z0-9_-]+\.apps\.googleusercontent\.com$/.test(CLIENT_ID || '');
const API_BASE = import.meta.env.VITE_API_URL || '/api';
let sdkPromise;

function loadGoogleSDK() {
  if (window.google?.accounts?.id) return Promise.resolve(window.google.accounts.id);
  if (!sdkPromise) {
    sdkPromise = new Promise((resolve, reject) => {
      let script = document.querySelector('script[src="https://accounts.google.com/gsi/client"]');
      if (!script) {
        script = document.createElement('script');
        script.src = 'https://accounts.google.com/gsi/client';
        script.async = true;
        document.head.appendChild(script);
      }
      // Also supports an SDK already loading through GoogleOAuthProvider.
      const started = Date.now();
      const timer = window.setInterval(() => {
        if (window.google?.accounts?.id) {
          window.clearInterval(timer);
          resolve(window.google.accounts.id);
        } else if (Date.now() - started > 15000) {
          window.clearInterval(timer);
          reject(new Error('Không tải được dịch vụ Google. Bạn vẫn có thể đăng nhập bằng email.'));
        }
      }, 100);
    }).catch((error) => { sdkPromise = undefined; throw error; });
  }
  return sdkPromise;
}

export default function GoogleOneTap({ onCredential, onError, disabled = false }) {
  const { language, theme, t } = usePreferences();
  const container = useRef(null);
  const callbacks = useRef({ onCredential, onError, disabled });
  const [unavailable, setUnavailable] = useState(false);
  const [attempt, setAttempt] = useState(0);
  useEffect(() => { callbacks.current = { onCredential, onError, disabled }; });

  useEffect(() => {
    if (!HAS_CLIENT_ID) return;
    let cancelled = false;
    let google;
    let processing = false;
    const abort = new AbortController();
    // A challenge expires after five minutes; renew before it becomes stale.
    const renewal = window.setTimeout(() => setAttempt(value => value + 1), 4 * 60 * 1000);
    (async () => {
      try {
        setUnavailable(false);
        const response = await fetch(`${API_BASE}/auth/google/challenge`, { signal: abort.signal });
        const challenge = await response.json();
        if (!response.ok) throw new Error(challenge.message || t('Không khởi tạo được đăng nhập Google.', "Could not start Google sign-in."));
        google = await loadGoogleSDK();
        if (cancelled) return;
        google.initialize({
          client_id: CLIENT_ID,
          nonce: challenge.nonce,
          auto_select: false,
          callback: async ({ credential }) => {
            if (cancelled || processing || callbacks.current.disabled || !credential) return;
            processing = true;
            try {
              await callbacks.current.onCredential({ credential, nonceToken: challenge.nonceToken });
            } catch (error) {
              callbacks.current.onError?.(error.message || t('Đăng nhập Google thất bại.', "Google sign-in failed."));
            } finally { processing = false; }
          }
        });
        container.current.replaceChildren();
        const width = Math.min(300, container.current.clientWidth || 300);
        google.renderButton(container.current, { locale: language, theme: theme === 'dark' ? 'filled_black' : 'outline', size: 'large', text: 'continue_with', width });
        google.prompt();
      } catch (error) {
        if (!cancelled && error.name !== 'AbortError') setUnavailable(true);
      }
    })();
    return () => {
      cancelled = true;
      window.clearTimeout(renewal);
      abort.abort();
      google?.cancel();
    };
  }, [attempt, language, theme, t]);

  if (!HAS_CLIENT_ID) {
    return <div className="auth-social-wrap">
      <button type="button" className="auth-google-btn" disabled>{t("Tiếp tục với Google", "Continue with Google")}</button>
      <p className="auth-google-status" role="status">{t("Bạn có thể tiếp tục bằng email.", "You can continue with email.")}</p>
    </div>;
  }
  return <div aria-busy={disabled} style={{ marginBottom: 16 }}>
    <div ref={container} style={{ pointerEvents: disabled ? 'none' : 'auto', opacity: disabled ? 0.6 : 1 }} />
    {unavailable && <div className="auth-google-status">
      <p role="status">{t("Tạm thời không kết nối được với Google. Bạn có thể tiếp tục bằng email.", "Google sign-in is temporarily unavailable. You can continue with email.")}</p>
      <button type="button" onClick={() => setAttempt(value => value + 1)}>{t("Thử lại với Google", "Retry Google sign-in")}</button>
    </div>}
  </div>;
}
