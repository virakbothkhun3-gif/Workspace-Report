import { FormEvent, useState } from 'react';
import { AtSign, Cloud, Eye, EyeOff, Lock, LogIn, Moon, Snowflake, Sun, User, UserPlus } from 'lucide-react';
import type { AuthUser } from '../../shared/authCrypto';
import {
  AuthProviderKind,
  createAccount,
  signInAccount,
} from '../services/authService';
import { useTheme } from '../utils/theme';
import { MoodyBlueFlowBackdrop } from './MoodyBlueFlowBackdrop';

const WEBAPP_LOGO_URL = '/assets/aistudio/Logo_eb34ec6f.jpg';
const USERNAME_PATTERN = /^[a-z0-9._-]{3,32}$/;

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
  const { isDark, toggleTheme } = useTheme();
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
      {/* Interactive Glowing Winter Moon / Sun Theme Toggle */}
      <button
        type="button"
        onClick={toggleTheme}
        aria-label={isDark ? 'Switch to light mode' : 'Switch to dark mode'}
        aria-pressed={isDark}
        title={isDark ? 'Switch to light mode' : 'Switch to dark mode'}
        className={`group absolute top-9 right-6 sm:top-11 sm:right-14 z-20 h-14 w-14 sm:h-16 sm:w-16 rounded-full flex items-center justify-center cursor-pointer transition-all duration-500 ease-out hover:scale-110 active:scale-95 focus:outline-none focus-visible:ring-2 focus-visible:ring-amber-200/80 focus-visible:ring-offset-2 focus-visible:ring-offset-transparent ${
          isDark
            ? 'bg-gradient-to-br from-amber-50/90 via-amber-100/75 to-sky-100/50 border border-amber-100/60 shadow-[0_0_52px_rgba(254,243,199,0.55),inset_-6px_-4px_14px_rgba(148,186,216,0.45)]'
            : 'bg-gradient-to-br from-amber-200 via-amber-300/95 to-orange-300/85 border border-amber-100/90 shadow-[0_0_56px_rgba(251,191,36,0.65),0_0_18px_rgba(253,230,138,0.85),inset_0_2px_8px_rgba(255,255,255,0.7)]'
        }`}
      >
        <span className="sr-only">{isDark ? 'Light mode' : 'Dark mode'}</span>
        {isDark ? (
          <span
            aria-hidden="true"
            className="relative flex items-center justify-center h-full w-full rounded-full overflow-hidden"
          >
            {/* Subtle moon craters */}
            <span className="absolute top-3 left-3.5 h-2.5 w-2.5 rounded-full bg-amber-900/10" />
            <span className="absolute bottom-3.5 right-3.5 h-3.5 w-3.5 rounded-full bg-amber-900/10" />
            <span className="absolute top-6 right-4 h-1.5 w-1.5 rounded-full bg-amber-900/10" />
            <Moon className="h-5 w-5 sm:h-6 sm:w-6 text-[#1c4e75]/80 transition-transform duration-300 group-hover:-rotate-12" />
          </span>
        ) : (
          <span
            aria-hidden="true"
            className="relative flex items-center justify-center h-full w-full rounded-full"
          >
            <span className="absolute -inset-2 rounded-full bg-amber-300/25 blur-md opacity-80 group-hover:opacity-100 transition-opacity" />
            <Sun className="relative h-6 w-6 sm:h-7 sm:w-7 text-amber-800/85 transition-transform duration-500 group-hover:rotate-45" />
          </span>
        )}
        <span
          aria-hidden="true"
          className="pointer-events-none absolute top-[calc(100%+10px)] right-1/2 translate-x-1/2 whitespace-nowrap rounded-full px-2.5 py-1 text-[11px] font-medium bg-[#12334f]/85 text-white dark:bg-slate-950/85 dark:text-amber-100 shadow-lg opacity-0 translate-y-1 transition-all duration-200 group-hover:opacity-100 group-hover:translate-y-0 group-focus-visible:opacity-100 group-focus-visible:translate-y-0"
        >
          {isDark ? 'Light Mode' : 'Dark Mode'}
        </span>
      </button>
      <MoodyBlueFlowBackdrop variant="auth" />
      {/* Animated Christmas Season Backdrop */}
      <div className="pointer-events-none absolute inset-0 overflow-hidden" aria-hidden="true">
        {/* Soft Festive Winter Aurora Glows */}
        <div className="christmas-aurora absolute -top-24 -left-20 h-72 w-72 sm:h-96 sm:w-96 rounded-full bg-emerald-400/15 blur-3xl" />
        <div className="christmas-aurora absolute -bottom-24 -right-16 h-72 w-72 sm:h-96 sm:w-96 rounded-full bg-rose-400/15 blur-3xl" />
        <div className="christmas-aurora absolute top-1/4 right-1/4 h-52 w-52 rounded-full bg-amber-300/10 blur-3xl" />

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

      <div className="relative z-10 w-full max-w-[288px] sm:max-w-[348px] glass-surface-strong rounded-[20px] sm:rounded-[22px] overflow-hidden">
        {/* Card Header */}
        <div className="hero-mesh relative overflow-hidden rounded-t-[19px] sm:rounded-t-[21px] border-x-0 border-t-0 px-3.5 py-3 sm:px-4 sm:py-3.5 text-white">
          <div className="flex items-center gap-2.5">
            {logoFailed ? (
              <div className="h-7 w-7 sm:h-8 sm:w-8 rounded-lg bg-white text-[#1c4e75] flex items-center justify-center font-bold text-[10.5px] sm:text-[11px] tracking-tight shrink-0">
                OW
              </div>
            ) : (
              <img
                src={WEBAPP_LOGO_URL}
                alt="Operation Workspace logo"
                referrerPolicy="no-referrer"
                onError={() => setLogoFailed(true)}
                className="h-7 w-7 sm:h-8 sm:w-8 rounded-lg object-cover shrink-0 bg-[#4893C6]"
              />
            )}
            <div className="min-w-0">
              <h1 className="text-[12.5px] sm:text-[14px] font-semibold text-white tracking-[-0.02em] leading-tight">
                Operation Workspace
              </h1>
              <p className="text-[9.5px] sm:text-[10.5px] text-[#E2EFF6]/90 mt-0.5">
                POS Integration &amp; UAT Command
              </p>
            </div>
          </div>

          {/* Mode Tabs */}
          <div className="mt-2.5 sm:mt-3 grid grid-cols-2 gap-1 bg-white/18 backdrop-blur-md p-0.5 rounded-full">
            <button
              type="button"
              onClick={() => switchMode('signin')}
              className={`min-h-[28px] sm:min-h-[30px] py-1 px-2 rounded-full text-[10px] sm:text-[10.5px] font-semibold inline-flex items-center justify-center gap-1 transition-colors ${
                mode === 'signin'
                  ? 'bg-white text-[#1c4e75] shadow-sm'
                  : 'text-white/90 hover:text-white'
              }`}
            >
              <LogIn className="h-3 w-3" />
              Sign In
            </button>
            <button
              type="button"
              onClick={() => switchMode('register')}
              className={`min-h-[28px] sm:min-h-[30px] py-1 px-2 rounded-full text-[10px] sm:text-[10.5px] font-semibold inline-flex items-center justify-center gap-1 transition-colors ${
                mode === 'register'
                  ? 'bg-white text-[#1c4e75] shadow-sm'
                  : 'text-white/90 hover:text-white'
              }`}
            >
              <UserPlus className="h-3 w-3" />
              Create Account
            </button>
          </div>
        </div>

        {/* Form Body */}
        <form onSubmit={handleSubmit} className="p-3 sm:p-4 space-y-2 sm:space-y-2.5">
          {provider === 'unconfigured' && !kvConfigured && (
            <div className="rounded-lg bg-amber-50 dark:bg-amber-500/18 px-2.5 py-2 text-[10px] sm:text-[10.5px] text-amber-900 dark:text-amber-200">
              Cloudflare <span className="font-mono font-semibold">WORKSPACE_KV</span> binding is
              not configured in <span className="font-mono">wrangler.jsonc</span> yet. Bind a KV
              namespace to store accounts on Cloudflare.
            </div>
          )}

          {error && (
            <div
              role="alert"
              className="rounded-lg bg-red-50 dark:bg-red-500/18 px-2.5 py-2 text-[10px] sm:text-[10.5px] text-red-700 dark:text-red-300 font-medium"
            >
              {error}
            </div>
          )}

          {mode === 'register' && (
            <div>
              <label
                htmlFor="auth-name"
                className="block text-[10px] sm:text-[10.5px] font-medium text-zinc-700 dark:text-[#b7d1e5] mb-1"
              >
                Display Name
              </label>
              <div className="relative">
                <User className="h-3 w-3 sm:h-3.5 sm:w-3.5 text-zinc-400 dark:text-[#7da3c2] absolute left-2.5 top-1/2 -translate-y-1/2" />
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
                  className="w-full pl-8 pr-2.5 py-1.5 sm:pr-3 text-xs text-zinc-900 dark:text-[#e6f1fa] placeholder:text-zinc-400 dark:placeholder:text-[#6f96b6] bg-slate-900/[0.045] hover:bg-slate-900/[0.07] dark:bg-white/[0.06] dark:hover:bg-white/[0.09] rounded-lg focus:outline-none focus:bg-white dark:focus:bg-[#133250] focus-visible:ring-2 focus-visible:ring-[#2d5c86]/35 dark:focus-visible:ring-[#5ca8dc]/45 transition-colors"
                />
              </div>
            </div>
          )}

          <div>
            <label
              htmlFor="auth-username"
              className="block text-[10px] sm:text-[10.5px] font-medium text-zinc-700 dark:text-[#b7d1e5] mb-1"
            >
              Username
            </label>
            <div className="relative">
              <AtSign className="h-3 w-3 sm:h-3.5 sm:w-3.5 text-zinc-400 dark:text-[#7da3c2] absolute left-2.5 top-1/2 -translate-y-1/2" />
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
                className="w-full pl-8 pr-2.5 py-1.5 sm:pr-3 text-xs text-zinc-900 dark:text-[#e6f1fa] placeholder:text-zinc-400 dark:placeholder:text-[#6f96b6] bg-slate-900/[0.045] hover:bg-slate-900/[0.07] dark:bg-white/[0.06] dark:hover:bg-white/[0.09] rounded-lg focus:outline-none focus:bg-white dark:focus:bg-[#133250] focus-visible:ring-2 focus-visible:ring-[#2d5c86]/35 dark:focus-visible:ring-[#5ca8dc]/45 transition-colors"
              />
            </div>
            {mode === 'register' && (
              <p className="mt-1 text-[9.5px] sm:text-[10px] text-zinc-500 dark:text-[#8db2cf]">
                3–32 characters using letters, numbers, dots (.), underscores (_), or hyphens (-).
                New accounts start as read-only viewers until an admin assigns a higher role.
              </p>
            )}
          </div>

          <div>
            <label
              htmlFor="auth-password"
              className="block text-[10px] sm:text-[10.5px] font-medium text-zinc-700 dark:text-[#b7d1e5] mb-1"
            >
              Password
            </label>
            <div className="relative">
              <Lock className="h-3 w-3 sm:h-3.5 sm:w-3.5 text-zinc-400 dark:text-[#7da3c2] absolute left-2.5 top-1/2 -translate-y-1/2" />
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
                className="w-full pl-8 pr-8 py-1.5 text-xs text-zinc-900 dark:text-[#e6f1fa] placeholder:text-zinc-400 dark:placeholder:text-[#6f96b6] bg-slate-900/[0.045] hover:bg-slate-900/[0.07] dark:bg-white/[0.06] dark:hover:bg-white/[0.09] rounded-lg focus:outline-none focus:bg-white dark:focus:bg-[#133250] focus-visible:ring-2 focus-visible:ring-[#2d5c86]/35 dark:focus-visible:ring-[#5ca8dc]/45 transition-colors"
              />
              <button
                type="button"
                onClick={() => setShowPassword((prev) => !prev)}
                className="absolute right-2.5 top-1/2 -translate-y-1/2 text-zinc-400 hover:text-zinc-700 dark:text-[#7da3c2] dark:hover:text-[#e6f1fa]"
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
                className="block text-[10px] sm:text-[10.5px] font-medium text-zinc-700 dark:text-[#b7d1e5] mb-1"
              >
                Confirm Password
              </label>
              <div className="relative">
                <Lock className="h-3 w-3 sm:h-3.5 sm:w-3.5 text-zinc-400 dark:text-[#7da3c2] absolute left-2.5 top-1/2 -translate-y-1/2" />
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
                  className="w-full pl-8 pr-2.5 py-1.5 sm:pr-3 text-xs text-zinc-900 dark:text-[#e6f1fa] placeholder:text-zinc-400 dark:placeholder:text-[#6f96b6] bg-slate-900/[0.045] hover:bg-slate-900/[0.07] dark:bg-white/[0.06] dark:hover:bg-white/[0.09] rounded-lg focus:outline-none focus:bg-white dark:focus:bg-[#133250] focus-visible:ring-2 focus-visible:ring-[#2d5c86]/35 dark:focus-visible:ring-[#5ca8dc]/45 transition-colors"
                />
              </div>
            </div>
          )}

          <button
            type="submit"
            disabled={submitting}
            className="w-full py-1.5 px-3 rounded-full bg-gradient-to-r from-[#4893C6] to-[#3478a8] hover:brightness-105 disabled:opacity-60 text-white text-xs font-semibold shadow-[0_8px_22px_rgba(72,147,198,0.34)] transition-all inline-flex items-center justify-center gap-1.5"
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

          <div className="pt-1 flex items-center justify-center gap-1.5 text-[9.5px] sm:text-[10px] text-[#436a89] dark:text-[#8db2cf]">
            <Cloud className="h-3 w-3 text-[#4893C6] dark:text-[#6ab3e6] shrink-0" />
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
