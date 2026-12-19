import { createContext, useCallback, useContext, useMemo, useRef, useState } from 'react';
import { AlertCircle, AlertTriangle, CheckCircle2, Info, X } from 'lucide-react';

const ToastContext = createContext(null);

const ICONS = {
  success: CheckCircle2,
  error: AlertCircle,
  warn: AlertTriangle,
  info: Info,
};

export function ToastProvider({ children }) {
  const [items, setItems] = useState([]);
  const seq = useRef(1);
  const timers = useRef(new Map());

  const dismiss = useCallback((id) => {
    const t = timers.current.get(id);
    if (t) {
      clearTimeout(t);
      timers.current.delete(id);
    }
    setItems((prev) => prev.filter((x) => x.id !== id));
  }, []);

  const push = useCallback((kind, message, duration) => {
    if (!message) return;
    const sticky = kind === 'warn' || duration === 0;
    const ms = sticky ? 0 : (duration ?? 4500);
    const id = seq.current++;
    setItems((prev) => {
      if (prev.some((x) => x.kind === kind && x.message === message)) return prev;
      return [...prev.slice(-2), { id, kind, message, sticky }];
    });
    if (!sticky && ms > 0) {
      const t = setTimeout(() => dismiss(id), ms);
      timers.current.set(id, t);
    }
  }, [dismiss]);

  const api = useMemo(() => ({
    success: (m, d) => push('success', m, d),
    error: (m, d) => push('error', m, d),
    warn: (m) => push('warn', m, 0),
    info: (m, d) => push('info', m, d),
    dismiss,
  }), [push, dismiss]);

  return (
    <ToastContext.Provider value={api}>
      {children}
      <div className="toasts" role="region" aria-label="Notifications" aria-live="polite">
        {items.map((item) => {
          const Icon = ICONS[item.kind] || Info;
          return (
            <div key={item.id} className={`toast toast-${item.kind}`} role={item.sticky ? 'alert' : 'status'}>
              <Icon size={18} className="toast-icon" aria-hidden="true" />
              <div className="toast-msg">{item.message}</div>
              <button type="button" className="toast-close" onClick={() => dismiss(item.id)} aria-label="Dismiss notification">
                <X size={15} aria-hidden="true" />
              </button>
              {!item.sticky && <span className="toast-bar" aria-hidden="true" />}
            </div>
          );
        })}
      </div>
    </ToastContext.Provider>
  );
}

const NOOP = { success() {}, error() {}, warn() {}, info() {}, dismiss() {} };

export function useToast() {
  return useContext(ToastContext) || NOOP;
}
