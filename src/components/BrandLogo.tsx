import { useId } from 'react';

interface BrandLogoProps {
  size?: 'sm' | 'md' | 'lg';
  className?: string;
}

const SIZE_CLASSES: Record<NonNullable<BrandLogoProps['size']>, string> = {
  sm: 'h-7 w-7 sm:h-8 sm:w-8',
  md: 'h-8 w-8',
  lg: 'h-12 w-12',
};

export function BrandLogo({ size = 'md', className = '' }: BrandLogoProps) {
  const uid = useId().replace(/:/g, '');
  const bgId = `brand-bg-${uid}`;
  const frameId = `brand-frame-${uid}`;
  const clipId = `brand-clip-${uid}`;
  const sheenId = `brand-sheen-${uid}`;

  return (
    <span
      className={`brand-logo-wrap relative inline-flex shrink-0 items-center justify-center ${SIZE_CLASSES[size]} ${className}`}
    >
      {/* Outer soft pulsing halo ring */}
      <span
        aria-hidden="true"
        className="brand-logo-halo pointer-events-none absolute -inset-1 rounded-[12px] border border-[#2589FF]/50"
      />
      <svg
        viewBox="0 0 64 64"
        className="brand-logo-svg relative h-full w-full drop-shadow-[0_3px_10px_rgba(37,137,255,0.35)]"
        role="img"
        aria-label="Operation Workspace logo"
      >
        <defs>
          <linearGradient id={bgId} x1="0" y1="0" x2="64" y2="64" gradientUnits="userSpaceOnUse">
            <stop offset="0%" stopColor="#1B6EF3" />
            <stop offset="55%" stopColor="#2589FF" />
            <stop offset="100%" stopColor="#4FA3FF" />
          </linearGradient>
          <linearGradient id={frameId} x1="15" y1="16" x2="49" y2="48" gradientUnits="userSpaceOnUse">
            <stop offset="0%" stopColor="#FFFFFF" />
            <stop offset="100%" stopColor="#E1F0FF" />
          </linearGradient>
          <linearGradient id={sheenId} x1="0" y1="0" x2="1" y2="0">
            <stop offset="0%" stopColor="#FFFFFF" stopOpacity="0" />
            <stop offset="50%" stopColor="#FFFFFF" stopOpacity="0.45" />
            <stop offset="100%" stopColor="#FFFFFF" stopOpacity="0" />
          </linearGradient>
          <clipPath id={clipId}>
            <rect x="2" y="2" width="60" height="60" rx="16" />
          </clipPath>
        </defs>

        {/* Rounded squircle badge (animated breathe + sheen) */}
        <rect
          className="brand-logo-tile"
          x="2"
          y="2"
          width="60"
          height="60"
          rx="16"
          fill={`url(#${bgId})`}
        />

        {/* Animated diagonal light-sweep sheen clipped inside squircle */}
        <g clipPath={`url(#${clipId})`}>
          <g className="brand-logo-sheen">
            <rect x="-28" y="-12" width="22" height="88" fill={`url(#${sheenId})`} transform="rotate(24 32 32)" />
          </g>
        </g>

        <rect
          className="brand-logo-border"
          x="2.75"
          y="2.75"
          width="58.5"
          height="58.5"
          rx="15.25"
          fill="none"
          stroke="#E1F0FF"
          strokeOpacity="0.55"
          strokeWidth="1.6"
        />

        {/* Subtle top gloss */}
        <path
          d="M18 4H46C53.732 4 60 10.268 60 18V22C49 16 15 16 4 22V18C4 10.268 10.268 4 18 4Z"
          fill="#FFFFFF"
          fillOpacity="0.14"
        />

        {/* Geometric POS terminal frame */}
        <rect
          x="15"
          y="16"
          width="34"
          height="32"
          rx="9"
          fill="none"
          stroke={`url(#${frameId})`}
          strokeWidth="3.6"
        />

        {/* Terminal live status bars */}
        <rect className="brand-logo-bar-1" x="22" y="25" width="13" height="3.6" rx="1.8" fill="#FFFFFF" />
        <rect className="brand-logo-bar-2" x="22" y="33" width="20" height="3.6" rx="1.8" fill="#E1F0FF" />

        {/* Contactless NFC signal arc */}
        <path
          className="brand-logo-arc"
          d="M40.5 22.5C42.2 23.6 43.2 25.3 43.4 27.2"
          fill="none"
          stroke="#FFFFFF"
          strokeWidth="2.4"
          strokeLinecap="round"
        />

        {/* Dual animated live operational beacon rings */}
        <circle
          className="brand-logo-ring"
          cx="39.5"
          cy="26.8"
          r="3.8"
          fill="none"
          stroke="#FFFFFF"
          strokeWidth="1.8"
        />
        <circle
          className="brand-logo-ring brand-logo-ring-delay"
          cx="39.5"
          cy="26.8"
          r="3.8"
          fill="none"
          stroke="#E1F0FF"
          strokeWidth="1.4"
        />
        <circle className="brand-logo-dot" cx="39.5" cy="26.8" r="3.4" fill="#0D1137" />
        <circle cx="39.5" cy="26.8" r="1.5" fill="#FFFFFF" />
      </svg>
    </span>
  );
}
