import { AlertCircle, AlertTriangle, CheckCircle2, Info, X } from 'lucide-react';
import { ToastMessage } from '../types/pos';

interface ToastContainerProps {
  toasts: ToastMessage[];
  onDismiss: (id: string) => void;
}

export function ToastContainer({ toasts, onDismiss }: ToastContainerProps) {
  if (toasts.length === 0) return null;

  return (
    <div
      aria-live="polite"
      className="fixed bottom-16 lg:bottom-4 left-3 right-3 sm:left-auto sm:right-4 z-50 flex flex-col gap-2.5 sm:max-w-sm sm:w-full pointer-events-none"
    >
      {toasts.map((t) => {
        const styles = 'glass-surface-strong text-slate-900 dark:text-[#e6f1fa]';

        const Icon =
          t.type === 'success'
            ? CheckCircle2
            : t.type === 'error'
              ? AlertCircle
              : t.type === 'warning'
                ? AlertTriangle
                : Info;

        const iconColor =
          t.type === 'success'
            ? 'text-emerald-600 dark:text-emerald-400'
            : t.type === 'error'
              ? 'text-red-600 dark:text-red-400'
              : t.type === 'warning'
                ? 'text-amber-600 dark:text-amber-400'
                : 'text-[#2d5c86] dark:text-[#6ab3e6]';

        return (
          <div
            key={t.id}
            className={`pointer-events-auto flex items-start gap-3 rounded-2xl px-4 py-3 shadow-[0_12px_32px_rgba(15,23,42,0.18)] dark:shadow-[0_16px_40px_rgba(0,6,14,0.6)] transition-all ${styles}`}
          >
            <Icon className={`h-4 w-4 mt-0.5 shrink-0 ${iconColor}`} />
            <div className="flex-1 min-w-0">
              <p className="text-sm font-medium text-zinc-900 dark:text-[#e6f1fa] leading-snug">{t.title}</p>
              {t.description && (
                <p className="text-xs text-zinc-600 dark:text-[#9cbcd4] mt-0.5 leading-relaxed">{t.description}</p>
              )}
            </div>
            <button
              type="button"
              onClick={() => onDismiss(t.id)}
              className="text-zinc-400 hover:text-zinc-700 dark:text-[#7da3c2] dark:hover:text-[#e6f1fa] p-0.5 rounded-full focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#2d5c86]"
              aria-label="Dismiss notification"
            >
              <X className="h-4 w-4" />
            </button>
          </div>
        );
      })}
    </div>
  );
}
