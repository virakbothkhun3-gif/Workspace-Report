import { FormEvent, useState } from 'react';
import { AtSign, Cloud, Eye, EyeOff, Lock, LogIn, Snowflake, User, UserPlus } from 'lucide-react';
import type { AuthUser } from '../../shared/authCrypto';
import {
  AuthProviderKind,
  createAccount,
  signInAccount,
} from '../services/authService';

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

      <div className="relative z-10 w-full max-w-[308px] sm:max-w-[390px] bg-white rounded-[18px] sm:rounded-[22px] shadow-[0_24px_60px_rgba(0,0,0,0.28)] border border-white/20 overflow-hidden">
        {/* Card Header */}
        <div className="hero-mesh px-3.5 py-3 sm:px-5 sm:py-4.5 text-white">
          <div className="flex items-center gap-2.5">
            {logoFailed ? (
              <div className="h-8 w-8 sm:h-9 sm:w-9 rounded-lg bg-white text-[#10243a] flex items-center justify-center font-bold text-[11px] sm:text-xs tracking-tight shrink-0">
                OW
              </div>
            ) : (
              <img
                src={WEBAPP_LOGO_URL}
                alt="Operation Workspace logo"
                referrerPolicy="no-referrer"
                onError={() => setLogoFailed(true)}
                className="h-8 w-8 sm:h-9 sm:w-9 rounded-lg object-cover border border-white/25 shrink-0 bg-[#10243a]"
              />
            )}
            <div className="min-w-0">
              <h1 className="text-[13px] sm:text-[15px] font-semibold text-white tracking-[-0.02em] leading-tight">
                Operation Workspace
              </h1>
              <p className="text-[10px] sm:text-[11px] text-white/80 mt-0.5">
                POS Integration &amp; UAT Command
              </p>
            </div>
          </div>

          {/* Mode Tabs */}
          <div className="mt-3 sm:mt-4 grid grid-cols-2 gap-1 bg-black/20 p-1 rounded-full">
            <button
              type="button"
              onClick={() => switchMode('signin')}
              className={`min-h-[30px] sm:min-h-[34px] py-1 sm:py-1.5 px-2 rounded-full text-[10px] sm:text-[11px] font-semibold inline-flex items-center justify-center gap-1 transition-colors ${
                mode === 'signin'
                  ? 'bg-white text-[#10243a] shadow-sm'
                  : 'text-white/85 hover:text-white'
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
                  ? 'bg-white text-[#10243a] shadow-sm'
                  : 'text-white/85 hover:text-white'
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
            <div className="rounded-lg bg-amber-50 border border-amber-200 px-2.5 py-2 sm:px-3 sm:py-2 text-[10px] sm:text-[11px] text-amber-900">
              Cloudflare <span className="font-mono font-semibold">WORKSPACE_KV</span> binding is
              not configured in <span className="font-mono">wrangler.jsonc</span> yet. Bind a KV
              namespace to store accounts on Cloudflare.
            </div>
          )}

          {error && (
            <div
              role="alert"
              className="rounded-lg bg-red-50 border border-red-200 px-2.5 py-2 sm:px-3 sm:py-2 text-[10px] sm:text-[11px] text-red-700 font-medium"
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
                  className="w-full pl-8 pr-2.5 py-1.5 sm:pl-9 sm:pr-3 sm:py-2 text-xs sm:text-[13px] text-zinc-900 bg-zinc-50 border border-zinc-200 rounded-lg focus:outline-none focus:bg-white focus:border-[#2d5c86]"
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
                className="w-full pl-8 pr-2.5 py-1.5 sm:pl-9 sm:pr-3 sm:py-2 text-xs sm:text-[13px] text-zinc-900 bg-zinc-50 border border-zinc-200 rounded-lg focus:outline-none focus:bg-white focus:border-[#2d5c86]"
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
                className="w-full pl-8 pr-8 py-1.5 sm:pl-9 sm:pr-9 sm:py-2 text-xs sm:text-[13px] text-zinc-900 bg-zinc-50 border border-zinc-200 rounded-lg focus:outline-none focus:bg-white focus:border-[#2d5c86]"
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
                  className="w-full pl-8 pr-2.5 py-1.5 sm:pl-9 sm:pr-3 sm:py-2 text-xs sm:text-[13px] text-zinc-900 bg-zinc-50 border border-zinc-200 rounded-lg focus:outline-none focus:bg-white focus:border-[#2d5c86]"
                />
              </div>
            </div>
          )}

          <button
            type="submit"
            disabled={submitting}
            className="w-full py-1.5 sm:py-2 px-3.5 rounded-full bg-[#10243a] hover:bg-[#2d5c86] disabled:opacity-60 text-white text-xs sm:text-[13px] font-semibold transition-colors inline-flex items-center justify-center gap-1.5"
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

          <div className="pt-1.5 border-t border-zinc-100 flex items-center justify-center gap-1.5 text-[9.5px] sm:text-[10.5px] text-zinc-500">
            <Cloud className="h-3 w-3 text-[#2d5c86] shrink-0" />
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
