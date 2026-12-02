import React from 'react';
import { createPortal } from 'react-dom';
import { AlertCircle, CheckCircle2, Info, X } from 'lucide-react';
import type { ToastMessage } from '../../types/cutflow';
import { useI18n } from '../../i18n/I18nContext';

interface ToastContainerProps {
  toasts: ToastMessage[];
  onDismiss: (id: string) => void;
}

export const ToastContainer: React.FC<ToastContainerProps> = ({ toasts, onDismiss }) => {
  const { t } = useI18n();
  if (toasts.length === 0) return null;

  return createPortal(
    <div
      aria-live="polite"
      className="fixed top-[88px] left-4 z-[140] flex flex-col gap-2 max-w-sm pointer-events-none"
    >
      {toasts.map((toast) => {
        const icon =
          toast.type === 'success' ? (
            <CheckCircle2 className="w-4 h-4 text-[#10B981] shrink-0" />
          ) : toast.type === 'error' ? (
            <AlertCircle className="w-4 h-4 text-[#EF4444] shrink-0" />
          ) : (
            <Info className="w-4 h-4 text-[#3B82F6] shrink-0" />
          );

        const borderClass =
          toast.type === 'success'
            ? 'border-[#10B981]/40'
            : toast.type === 'error'
              ? 'border-[#EF4444]/40'
              : 'border-[#30363D]';

        return (
          <div
            key={toast.id}
            role="status"
            className={`pointer-events-auto flex items-start gap-2.5 px-3.5 py-2.5 rounded-lg bg-[#1C2128] border ${borderClass} shadow-xl shadow-black/50 text-[13px] text-[#E6EDF3]`}
          >
            <span className="mt-0.5">{icon}</span>
            <span className="flex-1 leading-snug">{toast.message}</span>
            <button
              type="button"
              onClick={() => onDismiss(toast.id)}
              aria-label={t('common.dismissNotification')}
              className="p-0.5 rounded text-[#8B949E] hover:text-[#E6EDF3] hover:bg-[#30363D]/50 transition-colors cursor-pointer shrink-0"
            >
              <X className="w-3.5 h-3.5" />
            </button>
          </div>
        );
      })}
    </div>,
    document.body
  );
};
