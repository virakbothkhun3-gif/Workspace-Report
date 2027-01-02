import { FormEvent, useState } from 'react';
import { AtSign, Clock, Cloud, Eye, EyeOff, Lock, LogIn, Moon, Sun, User, UserPlus } from 'lucide-react';
import type { AuthUser } from '../../shared/authCrypto';
import {
  AuthProviderKind,
  createAccount,
  signInAccount,
} from '../services/authService';
import { useTheme } from '../utils/theme';
import { BrandLogo } from './BrandLogo';
import { MoodyBlueFlowBackdrop } from './MoodyBlueFlowBackdrop';

const USERNAME_PATTERN = /^[a-z0-9._-]{3,32}$/;

interface AuthScreenProps {
  provider: AuthProviderKind;
  kvConfigured: boolean;
  sessionNotice?: string | null;
  onAuthenticated: (user: AuthUser, provider: AuthProviderKind, kvConfigured: boolean) => void;
}

export function AuthScreen({
  provider,
  kvConfigured,
  sessionNotice = null,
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
    <div className="relative app-min-h overflow-y-auto overflow-x-hidden shell-navy-mesh flex items-center justify-center px-4 pt-[max(1rem,var(--tg-safe-top))] pb-[max(1rem,var(--tg-safe-bottom))] sm:p-6">
      {/* Clean Compact Theme Toggle */}
      <button
        type="button"
        onClick={toggleTheme}
        aria-label={isDark ? 'Switch to light mode' : 'Switch to dark mode'}
        aria-pressed={isDark}
        title={isDark ? 'Switch to light mode' : 'Switch to dark mode'}
        className="absolute top-[max(0.75rem,var(--tg-safe-top))] right-4 sm:top-6 sm:right-6 z-20 h-10 w-10 rounded-full inline-flex items-center justify-center bg-[#f0f8fa] hover:bg-[#e1f2f6] text-[#005D7B] border border-[#cde4ec] dark:bg-white/10 dark:hover:bg-white/18 dark:text-[#e6f4f8] dark:border-white/15 shadow-sm transition-colors focus:outline-none focus-visible:ring-2 focus-visible:ring-[#00A3C7]/50"
      >
        {isDark ? <Sun className="h-4.5 w-4.5" /> : <Moon className="h-4.5 w-4.5" />}
      </button>
      <MoodyBlueFlowBackdrop variant="auth" />

      <div className="relative z-10 w-full max-w-[360px] sm:max-w-[380px] glass-surface-strong rounded-[20px] sm:rounded-[22px] overflow-hidden">
        {/* Card Header */}
        <div className="relative overflow-hidden rounded-t-[19px] sm:rounded-t-[21px] bg-[linear-gradient(135deg,#005D7B_0%,#067498_56%,#004d67_100%)] dark:bg-[linear-gradient(135deg,#062a3a_0%,#004d68_56%,#005D7B_100%)] border-b border-[#00445b]/30 dark:border-[#68C1D5]/20 px-3.5 py-3 sm:px-4 sm:py-3.5 text-white shadow-[inset_0_1px_0_rgba(255,255,255,0.2)]">
          <div className="flex items-center gap-2.5">
            <BrandLogo size="sm" />
            <div className="min-w-0">
              <h1 className="text-[13px] sm:text-[14.5px] font-semibold text-white tracking-[-0.02em] leading-tight">
                Operation Workspace
              </h1>
              <p className="text-[10px] sm:text-[11px] text-[#dff4f9] mt-0.5 leading-snug">
                POS Integration &amp; Report
              </p>
            </div>
          </div>

          {/* Mode Tabs */}
          <div className="mt-3 grid grid-cols-2 gap-1 bg-black/20 border border-white/15 backdrop-blur-md p-0.5 rounded-full">
            <button
              type="button"
              onClick={() => switchMode('signin')}
              className={`min-h-[36px] sm:min-h-[30px] py-1 px-2 rounded-full text-xs sm:text-[11px] font-semibold inline-flex items-center justify-center gap-1.5 transition-colors ${
                mode === 'signin'
                  ? 'bg-white text-[#005D7B] shadow-sm'
                  : 'text-white hover:bg-white/15'
              }`}
            >
              <LogIn className="h-3.5 w-3.5 stroke-[2.2]" />
              Sign In
            </button>
            <button
              type="button"
              onClick={() => switchMode('register')}
              className={`min-h-[36px] sm:min-h-[30px] py-1 px-2 rounded-full text-xs sm:text-[11px] font-semibold inline-flex items-center justify-center gap-1.5 transition-colors ${
                mode === 'register'
                  ? 'bg-white text-[#005D7B] shadow-sm'
                  : 'text-white hover:bg-white/15'
              }`}
            >
              <UserPlus className="h-3.5 w-3.5 stroke-[2.2]" />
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

          {sessionNotice && !error && (
            <div
              role="status"
              className="flex items-start gap-2 rounded-lg bg-amber-50 border border-amber-200/80 dark:bg-amber-500/18 dark:border-amber-400/25 px-2.5 py-2 text-[10.5px] sm:text-[11px] text-amber-900 dark:text-amber-200 font-medium leading-snug"
            >
              <Clock className="h-3.5 w-3.5 shrink-0 mt-0.5 text-amber-600 dark:text-amber-300" />
              <span>{sessionNotice}</span>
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
                <User className="h-3 w-3 sm:h-3.5 sm:w-3.5 text-zinc-600 dark:text-[#a2c7dc] absolute left-2.5 top-1/2 -translate-y-1/2" />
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
                  className="w-full min-h-[42px] sm:min-h-0 pl-8 pr-3 py-2 sm:py-1.5 text-base sm:text-xs text-zinc-900 dark:text-[#e6f1fa] placeholder:text-zinc-500 dark:placeholder:text-[#89b1c9] bg-slate-900/[0.045] hover:bg-slate-900/[0.07] dark:bg-white/[0.06] dark:hover:bg-white/[0.09] rounded-lg focus:outline-none focus:bg-white dark:focus:bg-[#133250] focus-visible:ring-2 focus-visible:ring-[#00A3C7]/35 dark:focus-visible:ring-[#68C1D5]/45 transition-colors"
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
              <AtSign className="h-3 w-3 sm:h-3.5 sm:w-3.5 text-zinc-600 dark:text-[#a2c7dc] absolute left-2.5 top-1/2 -translate-y-1/2" />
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
                className="w-full min-h-[42px] sm:min-h-0 pl-8 pr-3 py-2 sm:py-1.5 text-base sm:text-xs text-zinc-900 dark:text-[#e6f1fa] placeholder:text-zinc-500 dark:placeholder:text-[#89b1c9] bg-slate-900/[0.045] hover:bg-slate-900/[0.07] dark:bg-white/[0.06] dark:hover:bg-white/[0.09] rounded-lg focus:outline-none focus:bg-white dark:focus:bg-[#133250] focus-visible:ring-2 focus-visible:ring-[#00A3C7]/35 dark:focus-visible:ring-[#68C1D5]/45 transition-colors"
              />
            </div>
            {mode === 'register' && (
              <p className="mt-1 text-[9.5px] sm:text-[10px] text-zinc-600 dark:text-[#8db2cf]">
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
              <Lock className="h-3 w-3 sm:h-3.5 sm:w-3.5 text-zinc-600 dark:text-[#a2c7dc] absolute left-2.5 top-1/2 -translate-y-1/2" />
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
                className="w-full min-h-[42px] sm:min-h-0 pl-8 pr-9 py-2 sm:py-1.5 text-base sm:text-xs text-zinc-900 dark:text-[#e6f1fa] placeholder:text-zinc-500 dark:placeholder:text-[#89b1c9] bg-slate-900/[0.045] hover:bg-slate-900/[0.07] dark:bg-white/[0.06] dark:hover:bg-white/[0.09] rounded-lg focus:outline-none focus:bg-white dark:focus:bg-[#133250] focus-visible:ring-2 focus-visible:ring-[#00A3C7]/35 dark:focus-visible:ring-[#68C1D5]/45 transition-colors"
              />
              <button
                type="button"
                onClick={() => setShowPassword((prev) => !prev)}
                className="absolute right-2.5 top-1/2 -translate-y-1/2 text-zinc-600 hover:text-zinc-700 dark:text-[#a2c7dc] dark:hover:text-[#e6f1fa]"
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
                <Lock className="h-3 w-3 sm:h-3.5 sm:w-3.5 text-zinc-600 dark:text-[#a2c7dc] absolute left-2.5 top-1/2 -translate-y-1/2" />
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
                  className="w-full min-h-[42px] sm:min-h-0 pl-8 pr-3 py-2 sm:py-1.5 text-base sm:text-xs text-zinc-900 dark:text-[#e6f1fa] placeholder:text-zinc-500 dark:placeholder:text-[#89b1c9] bg-slate-900/[0.045] hover:bg-slate-900/[0.07] dark:bg-white/[0.06] dark:hover:bg-white/[0.09] rounded-lg focus:outline-none focus:bg-white dark:focus:bg-[#133250] focus-visible:ring-2 focus-visible:ring-[#00A3C7]/35 dark:focus-visible:ring-[#68C1D5]/45 transition-colors"
                />
              </div>
            </div>
          )}

          <button
            type="submit"
            disabled={submitting}
            className="w-full min-h-[42px] sm:min-h-0 py-2 sm:py-1.5 px-3 rounded-full bg-[#005D7B] hover:bg-[#004a63] disabled:opacity-60 text-white text-sm sm:text-xs font-semibold shadow-[0_8px_22px_rgba(0,93,123,0.34)] transition-colors inline-flex items-center justify-center gap-1.5"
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

          <div className="pt-1 flex items-center justify-center gap-1.5 text-[9.5px] sm:text-[10px] text-[#004c66] dark:text-[#8db2cf]">
            <Cloud className="h-3 w-3 text-[#00A3C7] dark:text-[#68C1D5] shrink-0" />
            <span>Your username-Password in package VB</span>
          </div>
        </form>
      </div>
    </div>
  );
}
