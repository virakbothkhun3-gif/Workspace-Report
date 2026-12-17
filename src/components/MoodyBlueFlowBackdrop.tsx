interface MoodyBlueFlowBackdropProps {
  variant?: 'workspace' | 'hero' | 'auth';
}

export function MoodyBlueFlowBackdrop({ variant = 'workspace' }: MoodyBlueFlowBackdropProps) {
  const isHero = variant === 'hero';
  const isAuth = variant === 'auth';

  return (
    <div
      aria-hidden="true"
      className="pointer-events-none absolute inset-0 overflow-hidden select-none"
    >
      {/* Deep Obsidian-Cobalt Ambient Glow Pools */}
      <div
        className={`moody-flow-orb moody-flow-orb-1 absolute -top-28 -left-24 rounded-full blur-3xl ${
          isHero
            ? 'h-72 w-72 sm:h-96 sm:w-96 bg-blue-500/25'
            : 'h-[26rem] w-[26rem] sm:h-[36rem] sm:w-[36rem] bg-blue-600/22'
        }`}
      />
      <div
        className={`moody-flow-orb moody-flow-orb-2 absolute top-1/4 -right-24 rounded-full blur-3xl ${
          isHero
            ? 'h-64 w-64 sm:h-80 sm:w-80 bg-sky-400/20'
            : 'h-[24rem] w-[24rem] sm:h-[34rem] sm:w-[34rem] bg-sky-500/18'
        }`}
      />
      <div
        className={`moody-flow-orb moody-flow-orb-3 absolute -bottom-32 left-1/4 rounded-full blur-3xl ${
          isHero
            ? 'h-64 w-96 bg-indigo-500/22'
            : 'h-[22rem] w-[30rem] sm:h-[30rem] sm:w-[42rem] bg-indigo-600/20'
        }`}
      />

      {/* Smooth Flowing Blue Silk Ribbons */}
      <div className="moody-flow-wave moody-flow-wave-slow absolute inset-y-0 -left-[12%] w-[124%]">
        <svg
          viewBox="0 0 1600 900"
          preserveAspectRatio="none"
          className={`h-full w-full ${isAuth ? 'opacity-90' : isHero ? 'opacity-95' : 'opacity-85'}`}
          fill="none"
        >
          <defs>
            <linearGradient id={`blueRibbonA-${variant}`} x1="0%" y1="20%" x2="100%" y2="80%">
              <stop offset="0%" stopColor="#0ea5e9" stopOpacity="0" />
              <stop offset="28%" stopColor="#1d4ed8" stopOpacity="0.26" />
              <stop offset="56%" stopColor="#38bdf8" stopOpacity="0.2" />
              <stop offset="82%" stopColor="#1e40af" stopOpacity="0.14" />
              <stop offset="100%" stopColor="#0284c7" stopOpacity="0" />
            </linearGradient>
            <linearGradient id={`blueRibbonB-${variant}`} x1="100%" y1="0%" x2="0%" y2="100%">
              <stop offset="0%" stopColor="#1e3a8a" stopOpacity="0" />
              <stop offset="35%" stopColor="#2563eb" stopOpacity="0.22" />
              <stop offset="65%" stopColor="#60a5fa" stopOpacity="0.16" />
              <stop offset="100%" stopColor="#0f172a" stopOpacity="0" />
            </linearGradient>
            <linearGradient id={`blueCrest-${variant}`} x1="0%" y1="50%" x2="100%" y2="50%">
              <stop offset="0%" stopColor="#7dd3fc" stopOpacity="0" />
              <stop offset="35%" stopColor="#93c5fd" stopOpacity="0.34" />
              <stop offset="68%" stopColor="#38bdf8" stopOpacity="0.26" />
              <stop offset="100%" stopColor="#60a5fa" stopOpacity="0" />
            </linearGradient>
          </defs>

          {/* Upper Sweeping Current */}
          <path
            d="M-60,310 C220,170 470,420 820,250 C1140,95 1380,295 1660,185 L1660,360 C1380,475 1130,275 810,425 C460,590 215,345 -60,470 Z"
            fill={`url(#blueRibbonA-${variant})`}
          />
          <path
            d="M-60,310 C220,170 470,420 820,250 C1140,95 1380,295 1660,185"
            stroke={`url(#blueCrest-${variant})`}
            strokeWidth="1.5"
          />

          {/* Lower Silk Tide */}
          <path
            d="M-60,640 C260,505 520,740 880,580 C1185,445 1390,630 1660,515 L1660,720 C1385,825 1165,650 860,775 C510,920 255,690 -60,810 Z"
            fill={`url(#blueRibbonB-${variant})`}
          />
          <path
            d="M-60,640 C260,505 520,740 880,580 C1185,445 1390,630 1660,515"
            stroke={`url(#blueCrest-${variant})`}
            strokeWidth="1.25"
            opacity="0.7"
          />
        </svg>
      </div>

      {/* Counter-Drifting Secondary Highlight Wave */}
      <div className="moody-flow-wave moody-flow-wave-reverse absolute inset-y-0 -left-[12%] w-[124%]">
        <svg
          viewBox="0 0 1600 900"
          preserveAspectRatio="none"
          className="h-full w-full opacity-75"
          fill="none"
        >
          <defs>
            <linearGradient id={`blueRibbonC-${variant}`} x1="0%" y1="100%" x2="100%" y2="0%">
              <stop offset="0%" stopColor="#0f172a" stopOpacity="0" />
              <stop offset="30%" stopColor="#0284c7" stopOpacity="0.16" />
              <stop offset="60%" stopColor="#3b82f6" stopOpacity="0.22" />
              <stop offset="100%" stopColor="#1e3a8a" stopOpacity="0" />
            </linearGradient>
          </defs>
          <path
            d="M-60,490 C280,625 560,340 930,495 C1245,625 1425,380 1660,460 L1660,610 C1420,530 1235,765 920,635 C550,485 275,760 -60,625 Z"
            fill={`url(#blueRibbonC-${variant})`}
          />
        </svg>
      </div>

      {/* Subtle Dark Moody Vignette Edge for Depth */}
      <div
        className="absolute inset-0"
        style={{
          background:
            'radial-gradient(ellipse at 50% 42%, transparent 48%, rgba(2, 6, 16, 0.52) 100%)',
        }}
      />
    </div>
  );
}
