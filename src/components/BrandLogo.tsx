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

  return (
    <span
      className={`brand-logo-wrap relative inline-flex shrink-0 items-center justify-center ${SIZE_CLASSES[size]} ${className}`}
    >
      <svg
        viewBox="0 0 64 64"
        className="h-full w-full drop-shadow-[0_3px_8px_rgba(0,93,123,0.28)]"
        role="img"
        aria-label="Operation Workspace logo"
      >
        <defs>
          <linearGradient id={bgId} x1="0" y1="0" x2="64" y2="64" gradientUnits="userSpaceOnUse">
            <stop offset="0%" stopColor="#005D7B" />
            <stop offset="55%" stopColor="#0083A3" />
            <stop offset="100%" stopColor="#00A3C7" />
          </linearGradient>
          <linearGradient id={frameId} x1="15" y1="16" x2="49" y2="48" gradientUnits="userSpaceOnUse">
            <stop offset="0%" stopColor="#FFFFFF" />
            <stop offset="100%" stopColor="#D7F2F8" />
          </linearGradient>
        </defs>

        {/* Rounded squircle badge */}
        <rect x="2" y="2" width="60" height="60" rx="16" fill={`url(#${bgId})`} />
        <rect
          x="2.75"
          y="2.75"
          width="58.5"
          height="58.5"
          rx="15.25"
          fill="none"
          stroke="#FFFFFF"
          strokeOpacity="0.24"
          strokeWidth="1.5"
        />

        {/* Subtle top gloss */}
        <path
          d="M18 4H46C53.732 4 60 10.268 60 18V22C49 16 15 16 4 22V18C4 10.268 10.268 4 18 4Z"
          fill="#FFFFFF"
          fillOpacity="0.1"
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

        {/* Terminal status bars */}
        <rect x="22" y="25" width="13" height="3.6" rx="1.8" fill="#FFFFFF" />
        <rect x="22" y="33" width="20" height="3.6" rx="1.8" fill="#9EE2F0" />

        {/* Contactless NFC signal arc */}
        <path
          className="brand-logo-arc"
          d="M40.5 22.5C42.2 23.6 43.2 25.3 43.4 27.2"
          fill="none"
          stroke="#68C1D5"
          strokeWidth="2.4"
          strokeLinecap="round"
        />

        {/* Animated live operational beacon */}
        <circle
          className="brand-logo-ring"
          cx="39.5"
          cy="26.8"
          r="3.4"
          fill="none"
          stroke="#68C1D5"
          strokeWidth="1.8"
        />
        <circle className="brand-logo-dot" cx="39.5" cy="26.8" r="3.1" fill="#68C1D5" />
        <circle cx="39.5" cy="26.8" r="1.4" fill="#FFFFFF" />
      </svg>
    </span>
  );
}
