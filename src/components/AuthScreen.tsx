import { FormEvent, useState } from 'react';
import { AtSign, Cloud, Eye, EyeOff, Lock, LogIn, Snowflake, User, UserPlus } from 'lucide-react';
import type { AuthUser } from '../../shared/authCrypto';
import {
  AuthProviderKind,
  createAccount,
  signInAccount,
} from '../services/authService';
import { MoodyBlueFlowBackdrop } from './MoodyBlueFlowBackdrop';

const WEBAPP_LOGO_URL = '/assets/aistudio/Logo_eb34ec6f.jpg';
const USERNAME_PATTERN = /^[a-z0-9._-]{3,32}$/;

const REINDEER_TEAM = [
  {
    id: 'reindeer-1',
    transform: 'translate(185 22) scale(0.92)',
    furFill: 'url(#deerFurBack)',
    nearLeg: '#7c421d',
    farLeg: '#4a2511',
    bobClass: 'christmas-reindeer-bob',
    frontLegClass: 'christmas-leg-front',
    backLegClass: 'christmas-leg-back',
    isRudolph: false,
  },
  {
    id: 'reindeer-2',
    transform: 'translate(255 17) scale(0.95)',
    furFill: 'url(#deerFurLead)',
    nearLeg: '#9a5220',
    farLeg: '#5e2f14',
    bobClass: 'christmas-reindeer-bob-offset',
    frontLegClass: 'christmas-leg-front-offset',
    backLegClass: 'christmas-leg-back-offset',
    isRudolph: false,
  },
  {
    id: 'reindeer-3',
    transform: 'translate(328 12) scale(0.97)',
    furFill: 'url(#deerFurBack)',
    nearLeg: '#7c421d',
    farLeg: '#4a2511',
    bobClass: 'christmas-reindeer-bob-late',
    frontLegClass: 'christmas-leg-front-late',
    backLegClass: 'christmas-leg-back-late',
    isRudolph: false,
  },
  {
    id: 'reindeer-4',
    transform: 'translate(404 7) scale(0.99)',
    furFill: 'url(#deerFurLead)',
    nearLeg: '#9a5220',
    farLeg: '#5e2f14',
    bobClass: 'christmas-reindeer-bob-offset',
    frontLegClass: 'christmas-leg-front-offset',
    backLegClass: 'christmas-leg-back-offset',
    isRudolph: false,
  },
  {
    id: 'rudolph',
    transform: 'translate(482 2) scale(1.02)',
    furFill: 'url(#deerFurLead)',
    nearLeg: '#9a5220',
    farLeg: '#5e2f14',
    bobClass: 'christmas-reindeer-bob',
    frontLegClass: 'christmas-leg-front',
    backLegClass: 'christmas-leg-back',
    isRudolph: true,
  },
] as const;

interface AuthScreenProps {
  provider: AuthProviderKind;
  kvConfigured: boolean;
  onAuthenticated: (user: AuthUser, provider: AuthProviderKind, kvConfigured: boolean) => void;
}

export function AuthScreen({
  provider,
  kvConfigured,
  onAuthenticated,
}: AuthScreenProps) {
  const [mode, setMode] = useState<'signin' | 'register'>('signin');
  const [name, setName] = useState('');
  const [username, setUsername] = useState('');
  const [password, setPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [logoFailed, setLogoFailed] = useState(false);

  const switchMode = (next: 'signin' | 'register') => {
    setMode(next);
    setError(null);
  };

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    setError(null);

    const trimmedUsername = username.trim().toLowerCase();
    if (!trimmedUsername || !password) {
      setError('Please enter your username and password.');
      return;
    }

    if (!USERNAME_PATTERN.test(trimmedUsername)) {
      setError('Username must be 3–32 characters using letters, numbers, ., _, or -.');
      return;
    }

    if (mode === 'register') {
      if (name.trim().length < 2) {
        setError('Display name must be at least 2 characters.');
        return;
      }
      if (password.length < 8) {
        setError('Password must be at least 8 characters.');
        return;
      }
      if (password !== confirmPassword) {
        setError('Passwords do not match.');
        return;
      }
    }

    setSubmitting(true);
    try {
      const result =
        mode === 'signin'
          ? await signInAccount(trimmedUsername, password)
          : await createAccount(name.trim(), trimmedUsername, password);
      onAuthenticated(result.user, result.provider, result.kvConfigured);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Authentication failed.');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="relative min-h-screen overflow-hidden shell-navy-mesh flex items-center justify-center p-4 sm:p-6">
      <MoodyBlueFlowBackdrop variant="auth" />
      {/* Animated Christmas Season Backdrop */}
      <div className="pointer-events-none absolute inset-0 overflow-hidden" aria-hidden="true">
        {/* Soft Festive Winter Aurora Glows */}
        <div className="christmas-aurora absolute -top-24 -left-20 h-72 w-72 sm:h-96 sm:w-96 rounded-full bg-emerald-400/15 blur-3xl" />
        <div className="christmas-aurora absolute -bottom-24 -right-16 h-72 w-72 sm:h-96 sm:w-96 rounded-full bg-rose-400/15 blur-3xl" />
        <div className="christmas-aurora absolute top-1/4 right-1/4 h-52 w-52 rounded-full bg-amber-300/10 blur-3xl" />

        {/* Soft Glowing Winter Moon */}
        <div className="absolute top-10 right-6 sm:top-12 sm:right-14 h-12 w-12 sm:h-16 sm:w-16 rounded-full bg-amber-100/25 shadow-[0_0_45px_rgba(254,243,199,0.4)] border border-amber-100/30" />

        {/* Animated Realistic Santa Claus Sleigh & Five Prancing Reindeer */}
        <div className="christmas-sleigh-track absolute top-7 sm:top-10 left-0">
          <svg
            viewBox="0 0 600 120"
            className="w-[310px] sm:w-[460px] md:w-[560px] h-auto drop-shadow-[0_8px_18px_rgba(0,0,0,0.45)]"
            fill="none"
          >
            <defs>
              <linearGradient id="stardustTrail" x1="0%" y1="50%" x2="100%" y2="50%">
                <stop offset="0%" stopColor="#fde68a" stopOpacity="0" />
                <stop offset="65%" stopColor="#fcd34d" stopOpacity="0.32" />
                <stop offset="100%" stopColor="#fef3c7" stopOpacity="0.72" />
              </linearGradient>
              <linearGradient id="sleighRed" x1="0%" y1="0%" x2="0%" y2="100%">
                <stop offset="0%" stopColor="#dc2626" />
                <stop offset="60%" stopColor="#991b1b" />
                <stop offset="100%" stopColor="#6b1111" />
              </linearGradient>
              <linearGradient id="sleighGold" x1="0%" y1="0%" x2="100%" y2="100%">
                <stop offset="0%" stopColor="#fef08a" />
                <stop offset="50%" stopColor="#f59e0b" />
                <stop offset="100%" stopColor="#b45309" />
              </linearGradient>
              <linearGradient id="deerFurBack" x1="0%" y1="0%" x2="0%" y2="100%">
                <stop offset="0%" stopColor="#854d27" />
                <stop offset="100%" stopColor="#4a2511" />
              </linearGradient>
              <linearGradient id="deerFurLead" x1="0%" y1="0%" x2="0%" y2="100%">
                <stop offset="0%" stopColor="#a15c2d" />
                <stop offset="100%" stopColor="#5e2f14" />
              </linearGradient>
              <radialGradient id="rudolphNoseGlow" cx="50%" cy="50%" r="50%">
                <stop offset="0%" stopColor="#fff1f2" stopOpacity="1" />
                <stop offset="30%" stopColor="#ef4444" stopOpacity="0.95" />
                <stop offset="65%" stopColor="#dc2626" stopOpacity="0.45" />
                <stop offset="100%" stopColor="#dc2626" stopOpacity="0" />
              </radialGradient>
            </defs>

            <g transform="translate(0 10)">
              {/* Shimmering Stardust Magic Mist & Twinkling Stars Behind Sleigh */}
              <path
                d="M4 76 Q44 74 78 69 L80 79 Q42 84 4 82 Z"
                fill="url(#stardustTrail)"
              />
              <path
                d="M16 66 Q48 64 76 60"
                stroke="#fde68a"
                strokeWidth="1.2"
                strokeDasharray="2 5"
                opacity="0.65"
              />
              <g className="christmas-stardust">
                <path d="M22 68 L23.5 72 L27.5 73.5 L23.5 75 L22 79 L20.5 75 L16.5 73.5 L20.5 72 Z" fill="#fef08a" />
                <circle cx="48" cy="61" r="1.6" fill="#ffffff" />
                <circle cx="64" cy="79" r="1.9" fill="#fcd34d" />
              </g>
              <g className="christmas-stardust-delay">
                <path d="M39 78 L40 81 L43 82 L40 83 L39 86 L38 83 L35 82 L38 81 Z" fill="#fde68a" />
                <circle cx="14" cy="79" r="1.4" fill="#fef3c7" />
                <circle cx="56" cy="68" r="1.3" fill="#ffffff" />
                <circle cx="71" cy="64" r="1.5" fill="#fde047" />
              </g>

              {/* Sleigh + Presents + Detailed Santa Claus */}
              <g>
                {/* Sleigh Back Runner (depth) */}
                <path
                  d="M74 84 H142 C151 84 156 78 152 72"
                  stroke="#b45309"
                  strokeWidth="2.4"
                  strokeLinecap="round"
                />

                {/* Toy Sack & Wrapped Presents Inside Sleigh */}
                <path
                  d="M84 62 C78 46 89 35 102 39 C110 42 113 51 111 63 Z"
                  fill="#78350f"
                  stroke="#92400e"
                  strokeWidth="1"
                />
                {/* Gift Boxes */}
                <rect x="88" y="47" width="12" height="12" rx="1.5" fill="#16a34a" transform="rotate(-10 88 47)" />
                <path d="M93 46 L95 58 M88 52 L100 50" stroke="#fde047" strokeWidth="1.4" />
                <rect x="99" y="44" width="11" height="11" rx="1.5" fill="#2563eb" transform="rotate(8 99 44)" />
                <path d="M104 44 L103 55 M99 49 L110 51" stroke="#fecaca" strokeWidth="1.4" />

                {/* Santa Claus */}
                <g>
                  <path
                    d="M107 62 C106 47 113 42 122 42 C131 42 136 48 136 62 Z"
                    fill="#dc2626"
                  />
                  <path d="M108 56 H135" stroke="#18181b" strokeWidth="3.2" />
                  <rect x="120" y="54" width="5" height="4.5" rx="0.8" stroke="#fbbf24" strokeWidth="1.2" fill="#f59e0b" />
                  <path
                    d="M124 46 Q135 50 144 48"
                    stroke="#b91c1c"
                    strokeWidth="5"
                    strokeLinecap="round"
                  />
                  <circle cx="144.5" cy="48" r="2.6" fill="#18181b" />
                  <path
                    d="M113 43 Q121 47 129 43"
                    stroke="#fff7ed"
                    strokeWidth="3.5"
                    strokeLinecap="round"
                  />
                  <circle cx="122" cy="36" r="5.8" fill="#fed7aa" />
                  <circle cx="124.8" cy="36.8" r="1.4" fill="#fb7185" opacity="0.7" />
                  <path
                    d="M115 37 C115 46 121 50 126 48 C130 46 131 41 128 37 C124 38 119 38 115 37 Z"
                    fill="#ffffff"
                  />
                  <path
                    d="M115 33 C115 24 123 21 129 25 C132 27 131 31 127 32 Z"
                    fill="#dc2626"
                  />
                  <path d="M114 33 Q122 30 129 33" stroke="#ffffff" strokeWidth="3.2" strokeLinecap="round" />
                  <circle cx="114.5" cy="27.5" r="2.2" fill="#ffffff" />
                </g>

                {/* Main Crimson Sleigh Body */}
                <path
                  d="M76 52 C80 68 92 76 112 76 H136 C145 76 150 69 150 61 C143 60 139 64 132 64 H103 C94 64 89 57 85 50 Z"
                  fill="url(#sleighRed)"
                  stroke="#fbbf24"
                  strokeWidth="1.8"
                />
                <path
                  d="M84 58 C92 67 104 69 124 69 C134 69 142 67 146 64"
                  stroke="url(#sleighGold)"
                  strokeWidth="1.5"
                  strokeLinecap="round"
                />

                {/* Front Gold Scroll Runner & Struts */}
                <path
                  d="M88 75 L84 85 M128 75 L131 85"
                  stroke="url(#sleighGold)"
                  strokeWidth="2.4"
                  strokeLinecap="round"
                />
                <path
                  d="M72 86 H146 C155 86 161 79 157 72 C154 67 147 69 148 74 C149 77 152 77 153 75"
                  stroke="url(#sleighGold)"
                  strokeWidth="2.8"
                  strokeLinecap="round"
                />
              </g>
            </g>

            {/* Taut Golden Reins Connecting Santa's Hand Across All 5 Reindeer */}
            <path
              d="M145 58 Q186 70 222 57 Q258 64 293 52 Q330 58 368 48 Q408 53 446 43 Q485 48 525 38"
              stroke="rgba(253, 224, 71, 0.72)"
              strokeWidth="1.15"
              strokeLinecap="round"
            />
            <path
              d="M145 58 Q192 76 226 60 Q262 67 297 55 Q334 61 372 51 Q412 56 450 46 Q488 51 529 41"
              stroke="rgba(253, 224, 71, 0.5)"
              strokeWidth="0.95"
              strokeLinecap="round"
            />

            {/* 5 Prancing Reindeer Team in Staggered Gallop */}
            {REINDEER_TEAM.map((deer) => (
              <g key={deer.id} transform={deer.transform}>
                <g className={deer.bobClass}>
                  {/* Hind Leg (far) */}
                  <path
                    d="M16 47 L6 60 L-1 63"
                    stroke={deer.farLeg}
                    strokeWidth="3.2"
                    strokeLinecap="round"
                    strokeLinejoin="round"
                    className={deer.backLegClass}
                  />
                  {/* Front Leg (far) */}
                  <path
                    d="M39 46 L50 57 L57 54"
                    stroke={deer.farLeg}
                    strokeWidth="3"
                    strokeLinecap="round"
                    strokeLinejoin="round"
                    className={deer.frontLegClass}
                  />

                  {/* Muscular Torso, Neck & Head */}
                  <path
                    d="M9 44 C9 37 18 34 29 36 C37 37 40 35 44 29 L50 17 L61 19 C63 20 63 23 60 25 L52 26 L47 41 C45 47 37 50 27 50 C17 50 9 48 9 44 Z"
                    fill={deer.furFill}
                  />
                  {/* Cream Belly & White Tail */}
                  <path d="M15 47 Q28 50 39 46" stroke="#f3d8b8" strokeWidth="2.3" strokeLinecap="round" />
                  <path d="M9 41 L3 37 L7 43 Z" fill="#ffffff" />
                  {/* Ear */}
                  <path d="M49 18 L44 13 L51 16 Z" fill={deer.nearLeg} />
                  {/* Branching Antlers */}
                  <path
                    d="M51 17 L46 3 M49 11 L43 8 M47 6 L52 4 M53 17 L58 4 M56 10 L62 8"
                    stroke="#e7cfa8"
                    strokeWidth="1.5"
                    strokeLinecap="round"
                  />
                  {/* Red & Gold Harness Collar + Sleigh Bell */}
                  <path d="M39 35 L47 42" stroke="#ef4444" strokeWidth="2.7" strokeLinecap="round" />
                  <circle cx="43" cy="38.5" r="1.6" fill="#fde047" />
                  {/* Eye */}
                  <circle cx="54.5" cy="20" r="1" fill="#1c1917" />

                  {/* Hind Leg (near) */}
                  <path
                    d="M14 46 L2 59 L-6 61"
                    stroke={deer.nearLeg}
                    strokeWidth="3.5"
                    strokeLinecap="round"
                    strokeLinejoin="round"
                    className={deer.backLegClass}
                  />
                  {/* Front Leg (near) */}
                  <path
                    d="M41 45 L53 55 L62 51"
                    stroke={deer.nearLeg}
                    strokeWidth="3.3"
                    strokeLinecap="round"
                    strokeLinejoin="round"
                    className={deer.frontLegClass}
                  />

                  {/* Rudolph's Glowing Red Nose on the Lead Reindeer */}
                  {deer.isRudolph && (
                    <>
                      <circle cx="62.5" cy="21.5" r="9.5" fill="url(#rudolphNoseGlow)" className="christmas-rudolph-glow" />
                      <circle cx="62.5" cy="21.5" r="2.4" fill="#ef4444" />
                      <circle cx="62" cy="20.9" r="0.8" fill="#ffe4e6" />
                    </>
                  )}
                </g>
              </g>
            ))}
          </svg>
        </div>

        {/* Subtle Twinkling Holiday String Lights Across Top Edge */}
        <div className="absolute top-0 inset-x-0 flex items-start justify-around px-3 sm:px-8 pt-1.5 sm:pt-2 opacity-85">
          <span className="christmas-twinkle h-2 w-2 rounded-full bg-amber-300 shadow-[0_0_10px_rgba(252,211,77,0.95)]" />
          <span className="christmas-twinkle mt-1.5 h-2 w-2 rounded-full bg-rose-400 shadow-[0_0_10px_rgba(251,113,133,0.95)]" />
          <span className="christmas-twinkle mt-2.5 h-2 w-2 rounded-full bg-emerald-300 shadow-[0_0_10px_rgba(110,231,183,0.95)]" />
          <span className="christmas-twinkle mt-1 h-2 w-2 rounded-full bg-amber-200 shadow-[0_0_10px_rgba(253,230,138,0.95)]" />
          <span className="christmas-twinkle mt-2 h-2 w-2 rounded-full bg-sky-200 shadow-[0_0_10px_rgba(186,230,253,0.95)]" />
          <span className="christmas-twinkle mt-0.5 h-2 w-2 rounded-full bg-rose-400 shadow-[0_0_10px_rgba(251,113,133,0.95)]" />
          <span className="christmas-twinkle mt-2.5 h-2 w-2 rounded-full bg-emerald-300 shadow-[0_0_10px_rgba(110,231,183,0.95)]" />
          <span className="christmas-twinkle mt-1 h-2 w-2 rounded-full bg-amber-300 shadow-[0_0_10px_rgba(252,211,77,0.95)]" />
          <span className="christmas-twinkle mt-2 h-2 w-2 rounded-full bg-rose-300 shadow-[0_0_10px_rgba(253,164,175,0.95)] hidden sm:inline-block" />
          <span className="christmas-twinkle mt-1 h-2 w-2 rounded-full bg-emerald-300 shadow-[0_0_10px_rgba(110,231,183,0.95)] hidden sm:inline-block" />
          <span className="christmas-twinkle mt-2 h-2 w-2 rounded-full bg-amber-200 shadow-[0_0_10px_rgba(253,230,138,0.95)] hidden sm:inline-block" />
          <span className="christmas-twinkle mt-0.5 h-2 w-2 rounded-full bg-sky-200 shadow-[0_0_10px_rgba(186,230,253,0.95)] hidden sm:inline-block" />
        </div>

        {/* Gentle Falling Snowflakes & Winter Bokeh */}
        <div className="absolute inset-0">
          <span className="christmas-snow-particle christmas-snow-dot" />
          <span className="christmas-snow-particle">
            <Snowflake className="w-full h-full opacity-75" />
          </span>
          <span className="christmas-snow-particle christmas-snow-dot" />
          <span className="christmas-snow-particle">
            <Snowflake className="w-full h-full opacity-70" />
          </span>
          <span className="christmas-snow-particle christmas-snow-dot" />
          <span className="christmas-snow-particle">
            <Snowflake className="w-full h-full opacity-65" />
          </span>
          <span className="christmas-snow-particle christmas-snow-dot" />
          <span className="christmas-snow-particle">
            <Snowflake className="w-full h-full opacity-75" />
          </span>
          <span className="christmas-snow-particle christmas-snow-dot" />
          <span className="christmas-snow-particle">
            <Snowflake className="w-full h-full opacity-70" />
          </span>
          <span className="christmas-snow-particle christmas-snow-dot" />
          <span className="christmas-snow-particle">
            <Snowflake className="w-full h-full opacity-65" />
          </span>
          <span className="christmas-snow-particle christmas-snow-dot" />
          <span className="christmas-snow-particle">
            <Snowflake className="w-full h-full opacity-75" />
          </span>
          <span className="christmas-snow-particle christmas-snow-dot" />
          <span className="christmas-snow-particle">
            <Snowflake className="w-full h-full opacity-70" />
          </span>
          <span className="christmas-snow-particle christmas-snow-dot" />
          <span className="christmas-snow-particle">
            <Snowflake className="w-full h-full opacity-65" />
          </span>
          <span className="christmas-snow-particle christmas-snow-dot" />
          <span className="christmas-snow-particle christmas-snow-dot" />
          <span className="christmas-snow-particle christmas-snow-dot" />
          <span className="christmas-snow-particle christmas-snow-dot" />
        </div>

        {/* Soft Frosted Snowy Horizon Silhouette */}
        <svg
          viewBox="0 0 1440 160"
          preserveAspectRatio="none"
          className="absolute bottom-0 inset-x-0 w-full h-16 sm:h-24 text-white/10"
        >
          <path
            fill="currentColor"
            d="M0,120 C240,70 420,145 720,105 C1020,65 1230,135 1440,95 L1440,160 L0,160 Z"
          />
        </svg>
      </div>

      <div className="relative z-10 w-full max-w-[308px] sm:max-w-[400px] glass-surface-strong rounded-[22px] sm:rounded-[26px] overflow-hidden">
        {/* Card Header */}
        <div className="hero-mesh relative overflow-hidden rounded-t-[21px] sm:rounded-t-[25px] border-x-0 border-t-0 px-4 py-3.5 sm:px-5 sm:py-5 text-white">
          <div className="flex items-center gap-2.5">
            {logoFailed ? (
              <div className="h-8 w-8 sm:h-9 sm:w-9 rounded-lg bg-white text-[#1c4e75] flex items-center justify-center font-bold text-[11px] sm:text-xs tracking-tight shrink-0">
                OW
              </div>
            ) : (
              <img
                src={WEBAPP_LOGO_URL}
                alt="Operation Workspace logo"
                referrerPolicy="no-referrer"
                onError={() => setLogoFailed(true)}
                className="h-8 w-8 sm:h-9 sm:w-9 rounded-lg object-cover shrink-0 bg-[#4893C6]"
              />
            )}
            <div className="min-w-0">
              <h1 className="text-[13px] sm:text-[15px] font-semibold text-white tracking-[-0.02em] leading-tight">
                Operation Workspace
              </h1>
              <p className="text-[10px] sm:text-[11px] text-[#E2EFF6]/90 mt-0.5">
                POS Integration &amp; UAT Command
              </p>
            </div>
          </div>

          {/* Mode Tabs */}
          <div className="mt-3 sm:mt-4 grid grid-cols-2 gap-1 bg-white/18 backdrop-blur-md p-1 rounded-full">
            <button
              type="button"
              onClick={() => switchMode('signin')}
              className={`min-h-[30px] sm:min-h-[34px] py-1 sm:py-1.5 px-2 rounded-full text-[10px] sm:text-[11px] font-semibold inline-flex items-center justify-center gap-1 transition-colors ${
                mode === 'signin'
                  ? 'bg-white text-[#1c4e75] shadow-sm'
                  : 'text-white/90 hover:text-white'
              }`}
            >
              <LogIn className="h-3 w-3 sm:h-3.5 sm:w-3.5" />
              Sign In
            </button>
            <button
              type="button"
              onClick={() => switchMode('register')}
              className={`min-h-[30px] sm:min-h-[34px] py-1 sm:py-1.5 px-2 rounded-full text-[10px] sm:text-[11px] font-semibold inline-flex items-center justify-center gap-1 transition-colors ${
                mode === 'register'
                  ? 'bg-white text-[#1c4e75] shadow-sm'
                  : 'text-white/90 hover:text-white'
              }`}
            >
              <UserPlus className="h-3 w-3 sm:h-3.5 sm:w-3.5" />
              Create Account
            </button>
          </div>
        </div>

        {/* Form Body */}
        <form onSubmit={handleSubmit} className="p-3.5 sm:p-5 space-y-2.5 sm:space-y-3.5">
          {provider === 'unconfigured' && !kvConfigured && (
            <div className="rounded-lg bg-amber-50 px-2.5 py-2 sm:px-3 sm:py-2 text-[10px] sm:text-[11px] text-amber-900">
              Cloudflare <span className="font-mono font-semibold">WORKSPACE_KV</span> binding is
              not configured in <span className="font-mono">wrangler.jsonc</span> yet. Bind a KV
              namespace to store accounts on Cloudflare.
            </div>
          )}

          {error && (
            <div
              role="alert"
              className="rounded-lg bg-red-50 px-2.5 py-2 sm:px-3 sm:py-2 text-[10px] sm:text-[11px] text-red-700 font-medium"
            >
              {error}
            </div>
          )}

          {mode === 'register' && (
            <div>
              <label
                htmlFor="auth-name"
                className="block text-[10px] sm:text-[11px] font-medium text-zinc-700 mb-1"
              >
                Display Name
              </label>
              <div className="relative">
                <User className="h-3 w-3 sm:h-3.5 sm:w-3.5 text-zinc-400 absolute left-2.5 sm:left-3 top-1/2 -translate-y-1/2" />
                <input
                  id="auth-name"
                  type="text"
                  autoComplete="name"
                  required
                  minLength={2}
                  maxLength={80}
                  value={name}
                  onChange={(e) => setName(e.target.value)}
                  placeholder="Enter your name"
                  className="w-full pl-8 pr-2.5 py-1.5 sm:pl-9 sm:pr-3 sm:py-2 text-xs sm:text-[13px] text-zinc-900 bg-slate-900/[0.045] hover:bg-slate-900/[0.07] rounded-lg focus:outline-none focus:bg-white focus-visible:ring-2 focus-visible:ring-[#2d5c86]/35 transition-colors"
                />
              </div>
            </div>
          )}

          <div>
            <label
              htmlFor="auth-username"
              className="block text-[10px] sm:text-[11px] font-medium text-zinc-700 mb-1"
            >
              Username
            </label>
            <div className="relative">
              <AtSign className="h-3 w-3 sm:h-3.5 sm:w-3.5 text-zinc-400 absolute left-2.5 sm:left-3 top-1/2 -translate-y-1/2" />
              <input
                id="auth-username"
                type="text"
                autoComplete="username"
                autoCapitalize="none"
                autoCorrect="off"
                spellCheck={false}
                required
                minLength={3}
                maxLength={32}
                value={username}
                onChange={(e) => setUsername(e.target.value)}
                placeholder="e.g. pos_operator"
                className="w-full pl-8 pr-2.5 py-1.5 sm:pl-9 sm:pr-3 sm:py-2 text-xs sm:text-[13px] text-zinc-900 bg-slate-900/[0.045] hover:bg-slate-900/[0.07] rounded-lg focus:outline-none focus:bg-white focus-visible:ring-2 focus-visible:ring-[#2d5c86]/35 transition-colors"
              />
            </div>
            {mode === 'register' && (
              <p className="mt-1 text-[9.5px] sm:text-[10.5px] text-zinc-500">
                3–32 characters using letters, numbers, dots (.), underscores (_), or hyphens (-).
                New accounts start as read-only viewers until an admin assigns a higher role.
              </p>
            )}
          </div>

          <div>
            <label
              htmlFor="auth-password"
              className="block text-[10px] sm:text-[11px] font-medium text-zinc-700 mb-1"
            >
              Password
            </label>
            <div className="relative">
              <Lock className="h-3 w-3 sm:h-3.5 sm:w-3.5 text-zinc-400 absolute left-2.5 sm:left-3 top-1/2 -translate-y-1/2" />
              <input
                id="auth-password"
                type={showPassword ? 'text' : 'password'}
                autoComplete={mode === 'signin' ? 'current-password' : 'new-password'}
                required
                minLength={mode === 'register' ? 8 : 1}
                maxLength={128}
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                placeholder={mode === 'register' ? 'Minimum 8 characters' : 'Enter your password'}
                className="w-full pl-8 pr-8 py-1.5 sm:pl-9 sm:pr-9 sm:py-2 text-xs sm:text-[13px] text-zinc-900 bg-slate-900/[0.045] hover:bg-slate-900/[0.07] rounded-lg focus:outline-none focus:bg-white focus-visible:ring-2 focus-visible:ring-[#2d5c86]/35 transition-colors"
              />
              <button
                type="button"
                onClick={() => setShowPassword((prev) => !prev)}
                className="absolute right-2.5 top-1/2 -translate-y-1/2 text-zinc-400 hover:text-zinc-700"
                aria-label={showPassword ? 'Hide password' : 'Show password'}
              >
                {showPassword ? (
                  <EyeOff className="h-3.5 w-3.5" />
                ) : (
                  <Eye className="h-3.5 w-3.5" />
                )}
              </button>
            </div>
          </div>

          {mode === 'register' && (
            <div>
              <label
                htmlFor="auth-confirm-password"
                className="block text-[10px] sm:text-[11px] font-medium text-zinc-700 mb-1"
              >
                Confirm Password
              </label>
              <div className="relative">
                <Lock className="h-3 w-3 sm:h-3.5 sm:w-3.5 text-zinc-400 absolute left-2.5 sm:left-3 top-1/2 -translate-y-1/2" />
                <input
                  id="auth-confirm-password"
                  type={showPassword ? 'text' : 'password'}
                  autoComplete="new-password"
                  required
                  minLength={8}
                  maxLength={128}
                  value={confirmPassword}
                  onChange={(e) => setConfirmPassword(e.target.value)}
                  placeholder="Re-enter your password"
                  className="w-full pl-8 pr-2.5 py-1.5 sm:pl-9 sm:pr-3 sm:py-2 text-xs sm:text-[13px] text-zinc-900 bg-slate-900/[0.045] hover:bg-slate-900/[0.07] rounded-lg focus:outline-none focus:bg-white focus-visible:ring-2 focus-visible:ring-[#2d5c86]/35 transition-colors"
                />
              </div>
            </div>
          )}

          <button
            type="submit"
            disabled={submitting}
            className="w-full py-1.5 sm:py-2 px-3.5 rounded-full bg-gradient-to-r from-[#4893C6] to-[#3478a8] hover:brightness-105 disabled:opacity-60 text-white text-xs sm:text-[13px] font-semibold shadow-[0_8px_22px_rgba(72,147,198,0.34)] transition-all inline-flex items-center justify-center gap-1.5"
          >
            {mode === 'signin' ? (
              <>
                <LogIn className="h-3.5 w-3.5" />
                {submitting ? 'Signing In...' : 'Sign In to Workspace'}
              </>
            ) : (
              <>
                <UserPlus className="h-3.5 w-3.5" />
                {submitting ? 'Creating Account...' : 'Create Account'}
              </>
            )}
          </button>

          <div className="pt-2 flex items-center justify-center gap-1.5 text-[9.5px] sm:text-[10.5px] text-[#436a89]">
            <Cloud className="h-3 w-3 text-[#4893C6] shrink-0" />
            <span>
              {kvConfigured
                ? 'Connected to Cloudflare Worker KV authentication'
                : provider === 'local_server'
                  ? 'Preview server auth · Cloudflare KV ready on deployment'
                  : 'Cloudflare Worker authentication'}
            </span>
          </div>
        </form>
      </div>
    </div>
  );
}
