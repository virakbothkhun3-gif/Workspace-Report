interface MoodyBlueFlowBackdropProps {
  variant?: 'workspace' | 'hero' | 'auth';
}

export function MoodyBlueFlowBackdrop({ variant = 'workspace' }: MoodyBlueFlowBackdropProps) {
  const isHero = variant === 'hero';

  return (
    <div
      aria-hidden="true"
      className="pointer-events-none absolute inset-0 overflow-hidden select-none"
    >
      {/* Deeply Defocused Sky Glass Light Pools (#E2EFF6 / #B7D7EA / #8DBEDC / #4893C6) */}
      <div
        className={`moody-flow-orb moody-flow-orb-1 absolute -top-36 -left-28 rounded-full blur-[135px] ${
          isHero
            ? 'h-80 w-80 sm:h-[26rem] sm:w-[26rem] bg-[#E2EFF6]/35 dark:bg-[#4893C6]/28'
            : 'h-[34rem] w-[34rem] sm:h-[48rem] sm:w-[48rem] bg-[#B7D7EA]/70 dark:bg-[#1c4f7a]/45'
        }`}
      />
      <div
        className={`moody-flow-orb moody-flow-orb-2 absolute top-[12%] -right-32 rounded-full blur-[145px] ${
          isHero
            ? 'h-72 w-72 sm:h-96 sm:w-96 bg-[#8DBEDC]/38 dark:bg-[#2c6f9e]/32'
            : 'h-[32rem] w-[32rem] sm:h-[46rem] sm:w-[46rem] bg-[#8DBEDC]/62 dark:bg-[#16426b]/48'
        }`}
      />
      <div
        className={`moody-flow-orb moody-flow-orb-3 absolute -bottom-40 left-[22%] rounded-full blur-[155px] ${
          isHero
            ? 'h-64 w-96 bg-[#4893C6]/30 dark:bg-[#3478a8]/28'
            : 'h-[30rem] w-[40rem] sm:h-[40rem] sm:w-[54rem] bg-[#4893C6]/28 dark:bg-[#286494]/30'
        }`}
      />
      {!isHero && (
        <div className="moody-flow-orb moody-flow-orb-1 absolute top-[44%] left-[44%] h-[26rem] w-[26rem] sm:h-[38rem] sm:w-[38rem] rounded-full bg-[#E2EFF6]/65 dark:bg-[#0f3454]/42 blur-[140px]" />
      )}

      {/* Heavily Blurred Soft Sky Silk Waves */}
      <div
        className={`moody-flow-wave moody-flow-wave-slow absolute inset-y-0 -left-[14%] w-[128%] blur-[52px] ${
          isHero ? 'opacity-45 dark:opacity-35' : 'opacity-60 dark:opacity-28'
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
              <stop offset="0%" stopColor="#E2EFF6" stopOpacity="0" />
              <stop offset="30%" stopColor="#B7D7EA" stopOpacity="0.45" />
              <stop offset="58%" stopColor="#8DBEDC" stopOpacity="0.4" />
              <stop offset="84%" stopColor="#4893C6" stopOpacity="0.22" />
              <stop offset="100%" stopColor="#E2EFF6" stopOpacity="0" />
            </linearGradient>
            <linearGradient id={`skyRibbonB-${variant}`} x1="100%" y1="0%" x2="0%" y2="100%">
              <stop offset="0%" stopColor="#E2EFF6" stopOpacity="0" />
              <stop offset="35%" stopColor="#8DBEDC" stopOpacity="0.34" />
              <stop offset="68%" stopColor="#4893C6" stopOpacity="0.24" />
              <stop offset="100%" stopColor="#B7D7EA" stopOpacity="0" />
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
            ? 'bg-[radial-gradient(ellipse_at_50%_30%,rgba(226,239,246,0.14)_0%,rgba(28,76,114,0.22)_100%)] dark:bg-[radial-gradient(ellipse_at_50%_30%,rgba(72,147,198,0.12)_0%,rgba(4,16,28,0.34)_100%)]'
            : 'bg-[radial-gradient(ellipse_at_50%_38%,rgba(226,239,246,0.22)_0%,rgba(183,215,234,0.18)_100%)] dark:bg-[radial-gradient(ellipse_at_50%_38%,rgba(12,38,62,0.12)_0%,rgba(5,16,28,0.42)_100%)]'
        }`}
      />
    </div>
  );
}
