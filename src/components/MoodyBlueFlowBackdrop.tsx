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
            ? 'bg-[radial-gradient(ellipse_55%_65%_at_8%_12%,rgba(225,240,255,0.45)_0%,transparent_68%),radial-gradient(ellipse_50%_60%_at_92%_22%,rgba(37,137,255,0.16)_0%,transparent_68%),radial-gradient(ellipse_55%_55%_at_38%_100%,rgba(13,17,55,0.08)_0%,transparent_70%)] dark:bg-[radial-gradient(ellipse_55%_65%_at_8%_12%,rgba(37,137,255,0.2)_0%,transparent_68%),radial-gradient(ellipse_50%_60%_at_92%_22%,rgba(13,17,55,0.45)_0%,transparent_68%)]'
            : 'bg-[radial-gradient(ellipse_52%_58%_at_6%_8%,rgba(225,240,255,0.5)_0%,transparent_68%),radial-gradient(ellipse_48%_56%_at_94%_18%,rgba(37,137,255,0.14)_0%,transparent_68%),radial-gradient(ellipse_56%_52%_at_35%_96%,rgba(13,17,55,0.08)_0%,transparent_70%)] dark:bg-[radial-gradient(ellipse_52%_58%_at_6%_8%,rgba(13,17,55,0.55)_0%,transparent_68%),radial-gradient(ellipse_48%_56%_at_94%_18%,rgba(37,137,255,0.14)_0%,transparent_68%)]'
        }`}
      />

      {/* Subtle Silk Waves */}
      <div
        className={`absolute inset-y-0 -left-[10%] w-[120%] ${
          isHero ? 'opacity-30 dark:opacity-20' : 'opacity-40 dark:opacity-18'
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
              <stop offset="0%" stopColor="#E1F0FF" stopOpacity="0" />
              <stop offset="35%" stopColor="#E1F0FF" stopOpacity="0.45" />
              <stop offset="65%" stopColor="#2589FF" stopOpacity="0.16" />
              <stop offset="100%" stopColor="#0D1137" stopOpacity="0" />
            </linearGradient>
            <linearGradient id={`skyRibbonB-${variant}`} x1="100%" y1="0%" x2="0%" y2="100%">
              <stop offset="0%" stopColor="#E1F0FF" stopOpacity="0" />
              <stop offset="40%" stopColor="#2589FF" stopOpacity="0.14" />
              <stop offset="100%" stopColor="#0D1137" stopOpacity="0" />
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

      {/* Soft Mist Veil */}
      <div
        className={`absolute inset-0 ${
          isHero
            ? 'bg-[radial-gradient(ellipse_at_50%_30%,rgba(244,246,250,0.1)_0%,rgba(13,17,55,0.06)_100%)] dark:bg-[radial-gradient(ellipse_at_50%_30%,rgba(13,17,55,0.12)_0%,rgba(8,11,36,0.34)_100%)]'
            : 'bg-[radial-gradient(ellipse_at_50%_38%,rgba(244,246,250,0.12)_0%,rgba(225,240,255,0.12)_100%)] dark:bg-[radial-gradient(ellipse_at_50%_38%,rgba(13,17,55,0.14)_0%,rgba(8,11,36,0.4)_100%)]'
        }`}
      />
    </div>
  );
}
