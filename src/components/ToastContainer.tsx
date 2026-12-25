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
      className="fixed bottom-[calc(4.75rem+var(--tg-safe-bottom))] lg:bottom-4 left-[max(0.75rem,var(--tg-safe-left))] right-[max(0.75rem,var(--tg-safe-right))] sm:left-auto sm:right-4 z-50 flex flex-col gap-2.5 sm:max-w-sm sm:w-full pointer-events-none"
    >
      {toasts.map((t) => {
        const Icon =
          t.type === 'success'
            ? CheckCircle2
            : t.type === 'error'
              ? AlertCircle
              : t.type === 'warning'
                ? AlertTriangle
                : Info;

        const theme =
          t.type === 'success'
            ? {
                card: 'border-emerald-200/90 border-l-emerald-600 dark:border-emerald-400/25 dark:border-l-emerald-400',
                badge:
                  'bg-emerald-100 text-emerald-700 border border-emerald-200/90 dark:bg-emerald-500/20 dark:text-emerald-300 dark:border-emerald-400/30',
              }
            : t.type === 'error'
              ? {
                  card: 'border-red-200/90 border-l-red-600 dark:border-red-400/25 dark:border-l-red-400',
                  badge:
                    'bg-red-100 text-red-700 border border-red-200/90 dark:bg-red-500/20 dark:text-red-300 dark:border-red-400/30',
                }
              : t.type === 'warning'
                ? {
                    card: 'border-orange-200/90 border-l-orange-500 dark:border-orange-400/25 dark:border-l-orange-400',
                    badge:
                      'bg-orange-100 text-orange-700 border border-orange-200/90 dark:bg-orange-500/20 dark:text-orange-300 dark:border-orange-400/30',
                  }
                : {
                    card: 'border-[#b8e0ea] border-l-[#00A3C7] dark:border-[#68C1D5]/25 dark:border-l-[#68C1D5]',
                    badge:
                      'bg-[#e0f3f8] text-[#005D7B] border border-[#b4dee9] dark:bg-[#00A3C7]/25 dark:text-[#68C1D5] dark:border-[#68C1D5]/30',
                  };

        return (
          <div
            key={t.id}
            role={t.type === 'error' ? 'alert' : 'status'}
            className={`pointer-events-auto flex items-center gap-3 rounded-2xl bg-white dark:bg-[#0b2735] border border-l-4 px-3.5 py-3 shadow-[0_14px_34px_-10px_rgba(0,56,75,0.28)] dark:shadow-[0_18px_44px_-10px_rgba(0,6,14,0.72)] transition-[transform,opacity] ${theme.card}`}
          >
            <span
              className={`h-9 w-9 rounded-xl inline-flex items-center justify-center shrink-0 ${theme.badge}`}
              aria-hidden="true"
            >
              <Icon className="h-[18px] w-[18px] stroke-[2.25]" />
            </span>
            <div className="flex-1 min-w-0">
              <p className="text-sm font-semibold text-[#002430] dark:text-white leading-snug tracking-[-0.01em]">
                {t.title}
              </p>
              {t.description && (
                <p className="text-xs font-medium text-[#2f4d59] dark:text-[#c7e2ec] mt-0.5 leading-relaxed">
                  {t.description}
                </p>
              )}
            </div>
            <button
              type="button"
              onClick={() => onDismiss(t.id)}
              className="h-7 w-7 inline-flex items-center justify-center rounded-full text-[#355360] hover:text-[#002430] hover:bg-slate-100 dark:text-[#a8d2e2] dark:hover:text-white dark:hover:bg-white/10 transition-colors shrink-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#00A3C7]"
              aria-label="Dismiss notification"
            >
              <X className="h-4 w-4 stroke-[2.25]" />
            </button>
          </div>
        );
      })}
    </div>
  );
}
