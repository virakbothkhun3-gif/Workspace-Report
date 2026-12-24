interface MoodyBlueFlowBackdropProps {
  variant?: 'workspace' | 'hero' | 'auth';
}

export function MoodyBlueFlowBackdrop({ variant = 'workspace' }: MoodyBlueFlowBackdropProps) {
  const isHero = variant === 'hero';
  const isAuth = variant === 'auth';

  return (
    <div
      aria-hidden="true"
      className={`pointer-events-none absolute inset-0 overflow-hidden select-none ${
        isAuth ? '' : 'hidden dark:block'
      }`}
    >
      {/* Pure CSS radial-gradient light pools — same defocused teal-blue look with zero GPU blur filter cost */}
      <div
        className={`absolute inset-0 ${
          isHero
            ? 'bg-[radial-gradient(ellipse_55%_65%_at_8%_12%,rgba(230,244,247,0.34)_0%,transparent_68%),radial-gradient(ellipse_50%_60%_at_92%_22%,rgba(104,193,213,0.28)_0%,transparent_68%),radial-gradient(ellipse_55%_55%_at_38%_100%,rgba(0,93,123,0.24)_0%,transparent_70%)] dark:bg-[radial-gradient(ellipse_55%_65%_at_8%_12%,rgba(0,163,199,0.24)_0%,transparent_68%),radial-gradient(ellipse_50%_60%_at_92%_22%,rgba(0,109,136,0.28)_0%,transparent_68%),radial-gradient(ellipse_55%_55%_at_38%_100%,rgba(0,127,160,0.24)_0%,transparent_70%)]'
            : 'bg-[radial-gradient(ellipse_52%_58%_at_6%_8%,rgba(104,193,213,0.32)_0%,transparent_68%),radial-gradient(ellipse_48%_56%_at_94%_18%,rgba(104,193,213,0.28)_0%,transparent_68%),radial-gradient(ellipse_56%_52%_at_35%_96%,rgba(0,93,123,0.2)_0%,transparent_70%),radial-gradient(ellipse_42%_42%_at_52%_52%,rgba(230,244,247,0.4)_0%,transparent_70%)] dark:bg-[radial-gradient(ellipse_52%_58%_at_6%_8%,rgba(0,93,123,0.38)_0%,transparent_68%),radial-gradient(ellipse_48%_56%_at_94%_18%,rgba(0,76,102,0.4)_0%,transparent_68%),radial-gradient(ellipse_56%_52%_at_35%_96%,rgba(0,93,123,0.26)_0%,transparent_70%),radial-gradient(ellipse_42%_42%_at_52%_52%,rgba(11,52,68,0.34)_0%,transparent_70%)]'
        }`}
      />

      {/* Soft Sky Silk Waves (unblurred translucent gradients for silky scrolling) */}
      <div
        className={`absolute inset-y-0 -left-[10%] w-[120%] ${
          isHero ? 'opacity-35 dark:opacity-26' : 'opacity-45 dark:opacity-22'
        }`}
      >
        <svg
          viewBox="0 0 1600 900"
          preserveAspectRatio="none"
          className="h-full w-full"
          fill="none"
        >
          <defs>
            <linearGradient id={`skyRibbonA-${variant}`} x1="0%" y1="18%" x2="100%" y2="82%">
              <stop offset="0%" stopColor="#e6f4f7" stopOpacity="0" />
              <stop offset="30%" stopColor="#68C1D5" stopOpacity="0.28" />
              <stop offset="58%" stopColor="#00A3C7" stopOpacity="0.2" />
              <stop offset="84%" stopColor="#005D7B" stopOpacity="0.14" />
              <stop offset="100%" stopColor="#e6f4f7" stopOpacity="0" />
            </linearGradient>
            <linearGradient id={`skyRibbonB-${variant}`} x1="100%" y1="0%" x2="0%" y2="100%">
              <stop offset="0%" stopColor="#e6f4f7" stopOpacity="0" />
              <stop offset="35%" stopColor="#68C1D5" stopOpacity="0.22" />
              <stop offset="68%" stopColor="#00A3C7" stopOpacity="0.16" />
              <stop offset="100%" stopColor="#005D7B" stopOpacity="0" />
            </linearGradient>
          </defs>

          <path
            d="M-60,310 C220,170 470,420 820,250 C1140,95 1380,295 1660,185 L1660,380 C1380,495 1130,295 810,445 C460,610 215,365 -60,490 Z"
            fill={`url(#skyRibbonA-${variant})`}
          />
          <path
            d="M-60,640 C260,505 520,740 880,580 C1185,445 1390,630 1660,515 L1660,730 C1385,835 1165,660 860,785 C510,930 255,700 -60,820 Z"
            fill={`url(#skyRibbonB-${variant})`}
          />
        </svg>
      </div>

      {/* Soft Luminous Mist Veil */}
      <div
        className={`absolute inset-0 ${
          isHero
            ? 'bg-[radial-gradient(ellipse_at_50%_30%,rgba(226,239,246,0.12)_0%,rgba(28,76,114,0.18)_100%)] dark:bg-[radial-gradient(ellipse_at_50%_30%,rgba(0,93,123,0.1)_0%,rgba(4,16,28,0.3)_100%)]'
            : 'bg-[radial-gradient(ellipse_at_50%_38%,rgba(226,239,246,0.18)_0%,rgba(183,215,234,0.14)_100%)] dark:bg-[radial-gradient(ellipse_at_50%_38%,rgba(12,38,62,0.1)_0%,rgba(5,16,28,0.38)_100%)]'
        }`}
      />
    </div>
  );
}
