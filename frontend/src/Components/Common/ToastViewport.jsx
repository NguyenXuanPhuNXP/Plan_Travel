import { useLayoutEffect, useRef, useState, useSyncExternalStore } from 'react';
import { createPortal } from 'react-dom';
import { Bell, CircleAlert, CircleCheck, X } from 'lucide-react';
import { useAuth } from '../../context/AuthContext';
import { usePreferences } from '../../context/PreferencesContext';
import { clearToasts, dismissToast, toastStore } from '../../services/toast';
import './ToastViewport.css';

const icons = { success: CircleCheck, error: CircleAlert, info: Bell };

export default function ToastViewport() {
  const { t } = usePreferences();
  const { user } = useAuth();
  const accountId = user?.id;
  const messages = useSyncExternalStore(toastStore.subscribe, toastStore.getSnapshot, toastStore.getServerSnapshot);
  const active = messages.length > 0;
  const [container, setContainer] = useState(null);
  const viewport = useRef(null);
  const previousAccount = useRef(accountId);

  useLayoutEffect(() => {
    if (previousAccount.current !== accountId) {
      previousAccount.current = accountId;
      clearToasts();
    }
  }, [accountId]);

  useLayoutEffect(() => {
    if (!active) return;
    const locate = () => setContainer([...document.querySelectorAll('dialog:modal')].at(-1) || document.body);
    locate();
    const observer = new MutationObserver(locate);
    observer.observe(document.body, { subtree: true, childList: true, attributes: true, attributeFilter: ['open'] });
    return () => observer.disconnect();
  }, [active]);

  const target = container?.isConnected ? container : null;
  useLayoutEffect(() => {
    const element = viewport.current;
    if (active && element?.showPopover && !element.matches(':popover-open')) element.showPopover();
  }, [active, target]);

  if (!active || !target) return null;
  return createPortal(
    <div className="toast-viewport" popover="manual" ref={viewport}>
      {messages.map(({ id, type, text, title }) => {
        const Icon = icons[type];
        return <div className="toast-card" data-type={type} key={id}>
          <span className="toast-icon"><Icon size={19} aria-hidden="true" /></span>
          <div className="toast-text" role={type === 'error' ? 'alert' : 'status'} aria-atomic="true">
            {title && <strong>{title}</strong>}
            {text && <p>{text}</p>}
          </div>
          <button type="button" className="toast-dismiss" aria-label={t('Đóng thông báo', 'Dismiss notification')} onClick={() => dismissToast(id)}><X size={17} aria-hidden="true" /></button>
        </div>;
      })}
    </div>,
    target,
  );
}
