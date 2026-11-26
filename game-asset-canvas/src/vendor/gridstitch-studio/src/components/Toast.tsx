import React from 'react';
import { AlertTriangle, Info, X, XCircle } from 'lucide-react';
import { useAppStore } from '../store/useAppStore';

export const Toast: React.FC = () => {
  const { toasts, dismissToast } = useAppStore();

  if (toasts.length === 0) return null;

  return (
    <div className="toast-stack" role="status" aria-live="polite">
      {toasts.map((item) => {
        const cls =
          item.kind === 'error'
            ? 'toast-item toast-item--error'
            : item.kind === 'warn'
              ? 'toast-item toast-item--warn'
              : 'toast-item';
        const Icon =
          item.kind === 'error'
            ? XCircle
            : item.kind === 'warn'
              ? AlertTriangle
              : Info;

        return (
          <div key={item.id} className={cls}>
            <Icon size={14} style={{ flexShrink: 0 }} />
            <span>{item.message}</span>
            <button
              type="button"
              className="btn-icon btn-xs"
              style={{
                color: 'inherit',
                marginLeft: 2,
                opacity: 0.78,
              }}
              onClick={() => dismissToast(item.id)}
              title="关闭"
              aria-label="关闭"
            >
              <X size={12} />
            </button>
          </div>
        );
      })}
    </div>
  );
};
