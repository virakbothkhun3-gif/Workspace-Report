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
                card: 'border-[#E5E9F0] border-l-[#22A06B] dark:border-[#242B5E] dark:border-l-[#22A06B]',
                badge:
                  'bg-[#22A06B]/12 text-[#22A06B] border border-[#22A06B]/25',
              }
            : t.type === 'error'
              ? {
                  card: 'border-[#E5E9F0] border-l-[#D94A4A] dark:border-[#242B5E] dark:border-l-[#D94A4A]',
                  badge:
                    'bg-[#D94A4A]/12 text-[#D94A4A] border border-[#D94A4A]/25',
                }
              : t.type === 'warning'
                ? {
                    card: 'border-[#E5E9F0] border-l-amber-500 dark:border-[#242B5E] dark:border-l-amber-400',
                    badge:
                      'bg-amber-500/12 text-amber-600 border border-amber-500/25 dark:text-amber-300',
                  }
                : {
                    card: 'border-[#E5E9F0] border-l-[#2589FF] dark:border-[#242B5E] dark:border-l-[#2589FF]',
                    badge:
                      'bg-[#E1F0FF] text-[#2589FF] border border-[#2589FF]/20 dark:bg-[#2589FF]/20 dark:text-[#E1F0FF]',
                  };

        return (
          <div
            key={t.id}
            role={t.type === 'error' ? 'alert' : 'status'}
            className={`pointer-events-auto flex items-center gap-3 rounded-[20px] bg-white dark:bg-[#131847] border border-l-4 px-3.5 py-3 shadow-[0_14px_34px_-12px_rgba(13,17,55,0.2)] dark:shadow-[0_18px_44px_-10px_rgba(2,4,16,0.72)] transition-[transform,opacity] ${theme.card}`}
          >
            <span
              className={`h-9 w-9 rounded-full inline-flex items-center justify-center shrink-0 ${theme.badge}`}
              aria-hidden="true"
            >
              <Icon className="h-[18px] w-[18px] stroke-[2.25]" />
            </span>
            <div className="flex-1 min-w-0">
              <p className="text-sm font-semibold text-[#0D1137] dark:text-white leading-snug tracking-[-0.01em]">
                {t.title}
              </p>
              {t.description && (
                <p className="text-xs font-medium text-[#8E95A5] dark:text-[#9BA3B8] mt-0.5 leading-relaxed">
                  {t.description}
                </p>
              )}
            </div>
            <button
              type="button"
              onClick={() => onDismiss(t.id)}
              className="h-7 w-7 inline-flex items-center justify-center rounded-full text-[#8E95A5] hover:text-[#0D1137] hover:bg-[#F4F6FA] dark:text-[#9BA3B8] dark:hover:text-white dark:hover:bg-white/10 transition-colors shrink-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#2589FF]"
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
