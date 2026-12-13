import {
  ArrowRight,
  Check,
  Coins,
  Copy,
  ExternalLink,
  Eye,
  EyeOff,
  KeyRound,
  Lock,
  Mail,
  Moon,
  Scale,
  Server,
  Sun,
  User as UserIcon,
  Users,
} from 'lucide-react';
import React, { useState } from 'react';
import { isValidUsername } from '../lib/validation';
import {
  AuthProviderKind,
  FIREBASE_AUTH_HANDLER_URL,
  FIREBASE_CONSOLE_PROVIDERS_URL,
} from '../services/authService';
import { executeRecaptchaAction, verifyRecaptchaAction } from '../services/recaptchaService';

export type AuthModeTab = 'signin' | 'signup' | 'reset';

interface AuthViewProps {
  onGoogleSignIn: () => Promise<void>;
  onFacebookSignIn: () => Promise<void>;
  onManualSignIn: (identifier: string, password: string) => Promise<void>;
  onManualSignUp: (params: {
    username: string;
    email: string;
    password: string;
    displayName?: string;
  }) => Promise<{ verificationEmailSent: boolean }>;
  onPasswordReset: (identifier: string) => Promise<string>;
  signingIn: boolean;
  error: string | null;
  disabledProvider?: AuthProviderKind | null;
  onClearError: () => void;
  darkMode: boolean;
  onToggleDarkMode: () => void;
}

export const AuthView: React.FC<AuthViewProps> = ({
  onGoogleSignIn,
  onFacebookSignIn,
  onManualSignIn,
  onManualSignUp,
  onPasswordReset,
  signingIn,
  error,
  disabledProvider,
  onClearError,
  darkMode,
  onToggleDarkMode,
}) => {
  const [tab, setTab] = useState<AuthModeTab>('signin');
  const [identifier, setIdentifier] = useState('');
  const [password, setPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [username, setUsername] = useState('');
  const [displayName, setDisplayName] = useState('');
  const [email, setEmail] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [localError, setLocalError] = useState<string | null>(null);
  const [infoMessage, setInfoMessage] = useState<string | null>(null);
  const [copiedRedirect, setCopiedRedirect] = useState(false);

  const switchTab = (next: AuthModeTab) => {
    setTab(next);
    setLocalError(null);
    setInfoMessage(null);
    onClearError();
  };

  const handleSignInSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setLocalError(null);
    setInfoMessage(null);
    onClearError();
    if (!identifier.trim()) {
      setLocalError('Enter your username or email address.');
      return;
    }
    if (!password) {
      setLocalError('Enter your password.');
      return;
    }
    try {
      await verifyRecaptchaAction('LOGIN');
      await onManualSignIn(identifier.trim(), password);
    } catch (err) {
      setLocalError(err instanceof Error ? err.message : 'Unable to sign in.');
    }
  };

  const handleSignUpSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setLocalError(null);
    setInfoMessage(null);
    onClearError();
    const cleanUser = username.trim();
    if (!isValidUsername(cleanUser)) {
      setLocalError(
        'Username must be 3–32 characters using letters, numbers, underscores, hyphens, or dots.'
      );
      return;
    }
    if (!email.trim() || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email.trim())) {
      setLocalError('Enter a valid email address.');
      return;
    }
    if (password.length < 6) {
      setLocalError('Password must be at least 6 characters.');
      return;
    }
    if (password !== confirmPassword) {
      setLocalError('Passwords do not match.');
      return;
    }
    try {
      await verifyRecaptchaAction('SIGNUP');
      const res = await onManualSignUp({
        username: cleanUser,
        email: email.trim(),
        password,
        displayName: displayName.trim() || cleanUser,
      });
      if (res.verificationEmailSent) {
        setInfoMessage('Account created. Verification email sent.');
      }
    } catch (err) {
      setLocalError(err instanceof Error ? err.message : 'Unable to create account.');
    }
  };

  const handleResetSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setLocalError(null);
    setInfoMessage(null);
    onClearError();
    if (!identifier.trim()) {
      setLocalError('Enter your username or email address to reset your password.');
      return;
    }
    try {
      await verifyRecaptchaAction('PASSWORD_RESET');
      const sentTo = await onPasswordReset(identifier.trim());
      setInfoMessage(`Password reset link sent to ${sentTo}. Check your inbox or spam folder.`);
    } catch (err) {
      setLocalError(err instanceof Error ? err.message : 'Unable to send password reset email.');
    }
  };

  const displayError = localError || error;

  return (
    <div className="min-h-screen bg-slate-50 dark:bg-[#0f1720] text-slate-900 dark:text-slate-100 flex flex-col justify-between">
      <header className="w-full max-w-[1200px] mx-auto px-6 py-4 flex items-center justify-between gap-4 border-b border-slate-200 dark:border-[#2b3543]">
        <div className="flex items-center gap-3">
          <span className="text-base font-semibold tracking-tight text-slate-900 dark:text-slate-100 font-display whitespace-nowrap shrink-0">
            Fieldline
          </span>
          <span className="text-xs text-slate-500 dark:text-slate-400 hidden sm:inline">
            Co-Trade &amp; Deriv FIX Terminal
          </span>
        </div>

        <button
          type="button"
          onClick={onToggleDarkMode}
          aria-label={darkMode ? 'Switch to light theme' : 'Switch to dark theme'}
          className="p-1.5 text-slate-600 dark:text-slate-300 hover:bg-slate-200/70 dark:hover:bg-[#262f3f] rounded transition-colors"
        >
          {darkMode ? <Sun className="w-4 h-4" /> : <Moon className="w-4 h-4" />}
        </button>
      </header>

      <main className="w-full max-w-[1200px] mx-auto px-6 py-10 lg:py-14 grid grid-cols-1 lg:grid-cols-12 gap-10 lg:gap-12 items-center">
        {/* Left: Welcome Hero & Platform Overview */}
        <div className="lg:col-span-6 space-y-6">
          <div className="space-y-3">
            <p className="text-xs font-mono uppercase tracking-wider text-blue-600 dark:text-blue-400">
              Deriv Market · Co-Trade Room · US–MX Rails
            </p>
            <h1 className="text-3xl sm:text-4xl font-semibold tracking-tight text-slate-900 dark:text-slate-100 text-balance leading-tight">
              Sign in to enter your live trading terminal.
            </h1>
            <p className="text-sm text-slate-600 dark:text-slate-400 max-w-lg leading-relaxed">
              Authenticate with Google, Facebook, or your Fieldline username and password to access live Deriv charts, the cTrader FIX 4.4 bridge, and synchronized two-trader rooms.
            </p>
          </div>

          <div className="bg-white dark:bg-[#151e29] border border-slate-200 dark:border-[#2b3543] rounded-md divide-y divide-slate-200 dark:divide-[#2b3543]">
            <div className="p-4 flex items-start gap-3.5">
              <Server className="w-4 h-4 text-blue-500 shrink-0 mt-0.5" />
              <div>
                <h2 className="text-xs font-semibold text-slate-900 dark:text-slate-100">
                  Live Deriv Feed &amp; FIX 4.4 Bridge
                </h2>
                <p className="mt-0.5 text-[11px] text-slate-600 dark:text-slate-400 leading-relaxed">
                  Real-time Boom 50 &amp; synthetic quotes with server-side SSL FIX 4.4 connectivity to <span className="font-mono">demo.cfixapi.com:5212</span>.
                </p>
              </div>
            </div>
            <div className="p-4 flex items-start gap-3.5">
              <Users className="w-4 h-4 text-blue-500 shrink-0 mt-0.5" />
              <div>
                <h2 className="text-xs font-semibold text-slate-900 dark:text-slate-100">
                  Split-Screen Co-Trading
                </h2>
                <p className="mt-0.5 text-[11px] text-slate-600 dark:text-slate-400 leading-relaxed">
                  Invite a partner remotely or log them into the right terminal on the same screen with isolated session controls.
                </p>
              </div>
            </div>
            <div className="p-4 flex items-start gap-3.5">
              <Coins className="w-4 h-4 text-amber-500 shrink-0 mt-0.5" />
              <div>
                <h2 className="text-xs font-semibold text-slate-900 dark:text-slate-100">
                  Shared Profit Pot &amp; Unanimous Release
                </h2>
                <p className="mt-0.5 text-[11px] text-slate-600 dark:text-slate-400 leading-relaxed">
                  Contribute realized profits into the room vault with automatic SL/TP guards; withdrawals unlock only when both traders agree.
                </p>
              </div>
            </div>
            <div className="p-4 flex items-start gap-3.5">
              <Scale className="w-4 h-4 text-emerald-500 shrink-0 mt-0.5" />
              <div>
                <h2 className="text-xs font-semibold text-slate-900 dark:text-slate-100">
                  US ↔ Mexico Regulated Cashier Rails
                </h2>
                <p className="mt-0.5 text-[11px] text-slate-600 dark:text-slate-400 leading-relaxed">
                  Debit/Credit, Bitcoin, and SPEI flows with CFPB Reg E disclosures, Banxico CLABE checks, and FinCEN Travel Rule screening.
                </p>
              </div>
            </div>
          </div>
        </div>

        {/* Right: Single-Elevation Welcome Auth Card */}
        <div className="lg:col-span-6">
          <div className="max-w-md mx-auto bg-white dark:bg-[#151e29] border border-slate-200 dark:border-[#2b3543] rounded-md p-6 space-y-5">
            <div>
              <h2 className="text-base font-semibold text-slate-900 dark:text-slate-100">
                {tab === 'signin'
                  ? 'Welcome back'
                  : tab === 'signup'
                  ? 'Create your Fieldline account'
                  : 'Reset your password'}
              </h2>
              <p className="mt-0.5 text-xs text-slate-500 dark:text-slate-400">
                {tab === 'signin'
                  ? 'Choose a sign-in provider or enter your username and password.'
                  : tab === 'signup'
                  ? 'Claim a unique username with your email address to enter.'
                  : 'We will email a password reset link to your registered address.'}
              </p>
            </div>

            {/* Social Auth Buttons */}
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
              <button
                type="button"
                onClick={() => {
                  setLocalError(null);
                  setInfoMessage(null);
                  void executeRecaptchaAction('LOGIN');
                  void onGoogleSignIn();
                }}
                disabled={signingIn}
                className="w-full py-2 px-3 inline-flex items-center justify-center gap-2 text-xs font-medium bg-white dark:bg-[#0f1720] hover:bg-slate-50 dark:hover:bg-[#1a2431] text-slate-800 dark:text-slate-100 border border-slate-300 dark:border-[#2b3543] rounded transition-colors disabled:opacity-60 whitespace-nowrap"
              >
                <svg className="w-4 h-4 shrink-0" viewBox="0 0 24 24" aria-hidden="true">
                  <path
                    fill="#4285F4"
                    d="M22.56 12.25c0-.78-.07-1.53-.2-2.25H12v4.26h5.92c-.26 1.37-1.04 2.53-2.21 3.31v2.77h3.57c2.08-1.92 3.28-4.74 3.28-8.09z"
                  />
                  <path
                    fill="#34A853"
                    d="M12 23c2.97 0 5.46-.98 7.28-2.66l-3.57-2.77c-.98.66-2.23 1.06-3.71 1.06-2.86 0-5.29-1.93-6.16-4.53H2.18v2.84C3.99 20.53 7.7 23 12 23z"
                  />
                  <path
                    fill="#FBBC05"
                    d="M5.84 14.09c-.22-.66-.35-1.36-.35-2.09s.13-1.43.35-2.09V7.07H2.18C1.43 8.55 1 10.22 1 12s.43 3.45 1.18 4.93l2.85-2.22.81-.62z"
                  />
                  <path
                    fill="#EA4335"
                    d="M12 5.38c1.62 0 3.06.56 4.21 1.64l3.15-3.15C17.45 2.09 14.97 1 12 1 7.7 1 3.99 3.47 2.18 7.07l3.66 2.84c.87-2.6 3.3-4.53 6.16-4.53z"
                  />
                </svg>
                <span>Continue with Google</span>
              </button>

              <button
                type="button"
                onClick={() => {
                  setLocalError(null);
                  setInfoMessage(null);
                  void executeRecaptchaAction('LOGIN');
                  void onFacebookSignIn();
                }}
                disabled={signingIn}
                className="w-full py-2 px-3 inline-flex items-center justify-center gap-2 text-xs font-medium bg-[#1877F2] hover:bg-[#166FE5] text-white rounded transition-colors disabled:opacity-60 whitespace-nowrap"
              >
                <svg className="w-4 h-4 shrink-0 fill-current" viewBox="0 0 24 24" aria-hidden="true">
                  <path d="M24 12.073c0-6.627-5.373-12-12-12s-12 5.373-12 12c0 5.99 4.388 10.954 10.125 11.854v-8.385H7.078v-3.47h3.047V9.43c0-3.007 1.792-4.669 4.533-4.669 1.312 0 2.686.235 2.686.235v2.953H15.83c-1.491 0-1.956.925-1.956 1.874v2.25h3.328l-.532 3.47h-2.796v8.385C19.612 23.027 24 18.062 24 12.073z" />
                </svg>
                <span>Continue with Facebook</span>
              </button>
            </div>

            <div className="relative flex items-center py-0.5">
              <div className="flex-grow border-t border-slate-200 dark:border-[#2b3543]" />
              <span className="shrink mx-3 text-[11px] uppercase tracking-wider text-slate-400 dark:text-slate-500 font-mono">
                or username / email
              </span>
              <div className="flex-grow border-t border-slate-200 dark:border-[#2b3543]" />
            </div>

            {/* Segmented Mode Tabs */}
            <div
              role="tablist"
              aria-label="Account authentication mode"
              className="grid grid-cols-3 p-0.5 bg-slate-100 dark:bg-[#0f1720] border border-slate-200 dark:border-[#2b3543] rounded"
            >
              {(
                [
                  { id: 'signin', label: 'Sign In' },
                  { id: 'signup', label: 'Create Account' },
                  { id: 'reset', label: 'Reset' },
                ] as const
              ).map((item) => (
                <button
                  key={item.id}
                  type="button"
                  role="tab"
                  aria-selected={tab === item.id}
                  onClick={() => switchTab(item.id)}
                  className={`py-1.5 text-xs font-medium rounded-xs transition-colors whitespace-nowrap ${
                    tab === item.id
                      ? 'bg-white dark:bg-[#262f3f] text-slate-900 dark:text-slate-100'
                      : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-200'
                  }`}
                >
                  {item.label}
                </button>
              ))}
            </div>

            {/* Sign In Form */}
            {tab === 'signin' && (
              <form onSubmit={handleSignInSubmit} className="space-y-3.5">
                <div className="space-y-1">
                  <label
                    htmlFor="auth-signin-identifier"
                    className="block text-[11px] font-medium text-slate-700 dark:text-slate-300"
                  >
                    Username or Email
                  </label>
                  <div className="relative">
                    <UserIcon className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
                    <input
                      id="auth-signin-identifier"
                      type="text"
                      autoComplete="username"
                      value={identifier}
                      onChange={(e) => setIdentifier(e.target.value)}
                      placeholder="trader_name or you@domain.com"
                      className="w-full pl-8 pr-3 py-2 text-xs bg-slate-50 dark:bg-[#0f1720] border border-slate-300 dark:border-[#2b3543] rounded text-slate-900 dark:text-slate-100 focus:outline-none focus:border-blue-500"
                    />
                  </div>
                </div>

                <div className="space-y-1">
                  <div className="flex items-center justify-between">
                    <label
                      htmlFor="auth-signin-password"
                      className="block text-[11px] font-medium text-slate-700 dark:text-slate-300"
                    >
                      Password
                    </label>
                    <button
                      type="button"
                      onClick={() => switchTab('reset')}
                      className="text-[11px] text-blue-600 dark:text-blue-400 hover:underline"
                    >
                      Forgot password?
                    </button>
                  </div>
                  <div className="relative">
                    <Lock className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
                    <input
                      id="auth-signin-password"
                      type={showPassword ? 'text' : 'password'}
                      autoComplete="current-password"
                      value={password}
                      onChange={(e) => setPassword(e.target.value)}
                      placeholder="Enter your password"
                      className="w-full pl-8 pr-9 py-2 text-xs bg-slate-50 dark:bg-[#0f1720] border border-slate-300 dark:border-[#2b3543] rounded text-slate-900 dark:text-slate-100 focus:outline-none focus:border-blue-500"
                    />
                    <button
                      type="button"
                      onClick={() => setShowPassword((s) => !s)}
                      aria-label={showPassword ? 'Hide password' : 'Show password'}
                      className="absolute right-2.5 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-600 dark:hover:text-slate-200"
                    >
                      {showPassword ? <EyeOff className="w-3.5 h-3.5" /> : <Eye className="w-3.5 h-3.5" />}
                    </button>
                  </div>
                </div>

                <button
                  type="submit"
                  disabled={signingIn}
                  className="w-full py-2.5 px-4 inline-flex items-center justify-center gap-2 text-xs font-semibold bg-blue-600 hover:bg-blue-700 disabled:opacity-60 text-white rounded transition-colors"
                >
                  <span>{signingIn ? 'Signing in...' : 'Sign In to Terminal'}</span>
                  <ArrowRight className="w-3.5 h-3.5" />
                </button>
              </form>
            )}

            {/* Create Account Form */}
            {tab === 'signup' && (
              <form onSubmit={handleSignUpSubmit} className="space-y-3">
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                  <div className="space-y-1">
                    <label
                      htmlFor="auth-signup-username"
                      className="block text-[11px] font-medium text-slate-700 dark:text-slate-300"
                    >
                      Username
                    </label>
                    <input
                      id="auth-signup-username"
                      type="text"
                      autoComplete="username"
                      value={username}
                      onChange={(e) => setUsername(e.target.value)}
                      placeholder="trader_219"
                      className="w-full px-3 py-2 text-xs font-mono bg-slate-50 dark:bg-[#0f1720] border border-slate-300 dark:border-[#2b3543] rounded text-slate-900 dark:text-slate-100 focus:outline-none focus:border-blue-500"
                    />
                  </div>
                  <div className="space-y-1">
                    <label
                      htmlFor="auth-signup-display"
                      className="block text-[11px] font-medium text-slate-700 dark:text-slate-300"
                    >
                      Display Name
                    </label>
                    <input
                      id="auth-signup-display"
                      type="text"
                      autoComplete="name"
                      value={displayName}
                      onChange={(e) => setDisplayName(e.target.value)}
                      placeholder="Optional"
                      className="w-full px-3 py-2 text-xs bg-slate-50 dark:bg-[#0f1720] border border-slate-300 dark:border-[#2b3543] rounded text-slate-900 dark:text-slate-100 focus:outline-none focus:border-blue-500"
                    />
                  </div>
                </div>

                <div className="space-y-1">
                  <label
                    htmlFor="auth-signup-email"
                    className="block text-[11px] font-medium text-slate-700 dark:text-slate-300"
                  >
                    Email Address
                  </label>
                  <div className="relative">
                    <Mail className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
                    <input
                      id="auth-signup-email"
                      type="email"
                      autoComplete="email"
                      value={email}
                      onChange={(e) => setEmail(e.target.value)}
                      placeholder="you@domain.com"
                      className="w-full pl-8 pr-3 py-2 text-xs bg-slate-50 dark:bg-[#0f1720] border border-slate-300 dark:border-[#2b3543] rounded text-slate-900 dark:text-slate-100 focus:outline-none focus:border-blue-500"
                    />
                  </div>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                  <div className="space-y-1">
                    <label
                      htmlFor="auth-signup-password"
                      className="block text-[11px] font-medium text-slate-700 dark:text-slate-300"
                    >
                      Password (6+ chars)
                    </label>
                    <div className="relative">
                      <input
                        id="auth-signup-password"
                        type={showPassword ? 'text' : 'password'}
                        autoComplete="new-password"
                        value={password}
                        onChange={(e) => setPassword(e.target.value)}
                        placeholder="••••••"
                        className="w-full pl-3 pr-8 py-2 text-xs bg-slate-50 dark:bg-[#0f1720] border border-slate-300 dark:border-[#2b3543] rounded text-slate-900 dark:text-slate-100 focus:outline-none focus:border-blue-500"
                      />
                      <button
                        type="button"
                        onClick={() => setShowPassword((s) => !s)}
                        aria-label={showPassword ? 'Hide password' : 'Show password'}
                        className="absolute right-2 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-600 dark:hover:text-slate-200"
                      >
                        {showPassword ? <EyeOff className="w-3.5 h-3.5" /> : <Eye className="w-3.5 h-3.5" />}
                      </button>
                    </div>
                  </div>
                  <div className="space-y-1">
                    <label
                      htmlFor="auth-signup-confirm"
                      className="block text-[11px] font-medium text-slate-700 dark:text-slate-300"
                    >
                      Confirm Password
                    </label>
                    <input
                      id="auth-signup-confirm"
                      type={showPassword ? 'text' : 'password'}
                      autoComplete="new-password"
                      value={confirmPassword}
                      onChange={(e) => setConfirmPassword(e.target.value)}
                      placeholder="••••••"
                      className="w-full px-3 py-2 text-xs bg-slate-50 dark:bg-[#0f1720] border border-slate-300 dark:border-[#2b3543] rounded text-slate-900 dark:text-slate-100 focus:outline-none focus:border-blue-500"
                    />
                  </div>
                </div>

                <button
                  type="submit"
                  disabled={signingIn}
                  className="w-full py-2.5 px-4 inline-flex items-center justify-center gap-2 text-xs font-semibold bg-blue-600 hover:bg-blue-700 disabled:opacity-60 text-white rounded transition-colors"
                >
                  <span>{signingIn ? 'Creating Account...' : 'Create Account & Enter'}</span>
                  <ArrowRight className="w-3.5 h-3.5" />
                </button>
              </form>
            )}

            {/* Password Reset Form */}
            {tab === 'reset' && (
              <form onSubmit={handleResetSubmit} className="space-y-3.5">
                <div className="space-y-1">
                  <label
                    htmlFor="auth-reset-identifier"
                    className="block text-[11px] font-medium text-slate-700 dark:text-slate-300"
                  >
                    Username or Registered Email
                  </label>
                  <div className="relative">
                    <KeyRound className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
                    <input
                      id="auth-reset-identifier"
                      type="text"
                      autoComplete="username"
                      value={identifier}
                      onChange={(e) => setIdentifier(e.target.value)}
                      placeholder="trader_name or you@domain.com"
                      className="w-full pl-8 pr-3 py-2 text-xs bg-slate-50 dark:bg-[#0f1720] border border-slate-300 dark:border-[#2b3543] rounded text-slate-900 dark:text-slate-100 focus:outline-none focus:border-blue-500"
                    />
                  </div>
                </div>

                <button
                  type="submit"
                  disabled={signingIn}
                  className="w-full py-2.5 px-4 inline-flex items-center justify-center gap-2 text-xs font-semibold bg-blue-600 hover:bg-blue-700 disabled:opacity-60 text-white rounded transition-colors"
                >
                  <span>{signingIn ? 'Sending Reset Link...' : 'Send Password Reset Email'}</span>
                  <ArrowRight className="w-3.5 h-3.5" />
                </button>

                <div className="text-center">
                  <button
                    type="button"
                    onClick={() => switchTab('signin')}
                    className="text-[11px] text-slate-500 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-200"
                  >
                    Back to Sign In
                  </button>
                </div>
              </form>
            )}

            {displayError && (
              <p
                role="alert"
                className="p-2.5 text-xs bg-red-500/10 border border-red-500/30 text-red-600 dark:text-red-400 rounded leading-relaxed"
              >
                {displayError}
              </p>
            )}

            {disabledProvider && disabledProvider !== 'google' && (
              <div className="p-3 bg-amber-500/10 border border-amber-500/30 rounded text-[11px] text-slate-700 dark:text-slate-200 space-y-2">
                <div className="flex items-center justify-between gap-2">
                  <span className="font-semibold text-amber-700 dark:text-amber-300">
                    Enable {disabledProvider === 'facebook' ? 'Facebook' : 'Email/Password'} in Firebase Console
                  </span>
                  <a
                    href={FIREBASE_CONSOLE_PROVIDERS_URL}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="inline-flex items-center gap-1 px-2 py-0.5 font-medium bg-amber-600 hover:bg-amber-700 text-white rounded whitespace-nowrap"
                  >
                    <span>Open Sign-in Method</span>
                    <ExternalLink className="w-3 h-3" />
                  </a>
                </div>
                {disabledProvider === 'email_password' ? (
                  <ol className="list-decimal list-inside space-y-0.5 text-slate-600 dark:text-slate-300 leading-relaxed">
                    <li>Click <strong>Open Sign-in Method</strong> above.</li>
                    <li>Click <strong>Add new provider → Email/Password</strong>.</li>
                    <li>Toggle <strong>Enable</strong> on and click <strong>Save</strong>, then retry here.</li>
                  </ol>
                ) : (
                  <div className="space-y-1.5 text-slate-600 dark:text-slate-300 leading-relaxed">
                    <ol className="list-decimal list-inside space-y-0.5">
                      <li>Click <strong>Open Sign-in Method</strong> → <strong>Add new provider → Facebook</strong>.</li>
                      <li>Enter your Meta App ID &amp; App Secret and click <strong>Save</strong>.</li>
                      <li>Add this OAuth Redirect URI in Meta for Developers:</li>
                    </ol>
                    <div className="flex items-center gap-1.5 bg-white dark:bg-[#0f1720] border border-slate-200 dark:border-[#2b3543] rounded px-2 py-1">
                      <code className="flex-1 text-[10px] font-mono truncate text-slate-800 dark:text-slate-200">
                        {FIREBASE_AUTH_HANDLER_URL}
                      </code>
                      <button
                        type="button"
                        onClick={() => {
                          void navigator.clipboard.writeText(FIREBASE_AUTH_HANDLER_URL);
                          setCopiedRedirect(true);
                          window.setTimeout(() => setCopiedRedirect(false), 2000);
                        }}
                        className="inline-flex items-center gap-1 text-[10px] font-medium text-blue-600 dark:text-blue-400 shrink-0"
                      >
                        {copiedRedirect ? <Check className="w-3 h-3" /> : <Copy className="w-3 h-3" />}
                        <span>{copiedRedirect ? 'Copied' : 'Copy'}</span>
                      </button>
                    </div>
                  </div>
                )}
                <p className="text-[10px] text-slate-500 dark:text-slate-400">
                  Tip: <strong>Continue with Google</strong> is already active right now if you want to enter the terminal immediately.
                </p>
              </div>
            )}

            {infoMessage && (
              <p
                role="status"
                className="p-2.5 text-xs bg-emerald-500/10 border border-emerald-500/30 text-emerald-700 dark:text-emerald-400 rounded leading-relaxed"
              >
                {infoMessage}
              </p>
            )}
          </div>
        </div>
      </main>

      <footer className="w-full max-w-[1200px] mx-auto px-6 py-4 border-t border-slate-200 dark:border-[#2b3543] flex flex-wrap items-center justify-between gap-2 text-xs text-slate-500 dark:text-slate-400">
        <span>Fieldline Terminal</span>
        <span>Protected by Google, Facebook &amp; Email/Password Auth + Firestore Security Rules</span>
      </footer>
    </div>
  );
};
