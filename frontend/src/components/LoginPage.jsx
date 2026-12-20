import React, { useEffect, useRef, useState } from 'react';
import {
  Check,
  Eye,
  EyeOff,
  Loader2,
  Lock,
  Mail,
  Trees,
  User,
} from 'lucide-react';
import {
  checkBackendHealth,
  getGoogleClientId,
  loginWithGmail,
  loginWithGoogle,
  registerWithGmail,
  setAuthSession,
  verifyEmailOnServer,
} from '../api/client';
import { inspectGmailLocally } from '../utils/emailVerifier';

function loadGoogleIdentityScript() {
  return new Promise((resolve, reject) => {
    if (typeof window === 'undefined') {
      reject(new Error('Browser unavailable'));
      return;
    }
    if (window.google?.accounts?.oauth2) {
      resolve(window.google);
      return;
    }
    const existing = document.querySelector('script[data-paramb-gsi="1"]');
    if (existing) {
      existing.addEventListener('load', () => resolve(window.google));
      existing.addEventListener('error', () =>
        reject(new Error('Failed to load Google Sign-In script'))
      );
      return;
    }
    const script = document.createElement('script');
    script.src = 'https://accounts.google.com/gsi/client';
    script.async = true;
    script.defer = true;
    script.dataset.parambGsi = '1';
    script.onload = () => resolve(window.google);
    script.onerror = () =>
      reject(new Error('Unable to load Google Sign-In. Check your connection.'));
    document.head.appendChild(script);
  });
}

function GoogleLogo() {
  return (
    <svg className="h-5 w-5 shrink-0" viewBox="0 0 24 24" aria-hidden="true">
      <path
        fill="#4285F4"
        d="M23.745 12.27c0-.7-.06-1.4-.19-2.07H12v4.51h6.6c-.29 1.52-1.14 2.82-2.4 3.68v3.05h3.88c2.27-2.09 3.665-5.17 3.665-9.17Z"
      />
      <path
        fill="#34A853"
        d="M12 24c3.24 0 5.95-1.08 7.93-2.91l-3.88-3.05c-1.08.72-2.45 1.16-4.05 1.16-3.12 0-5.77-2.11-6.72-4.96H1.29v3.14C3.26 21.3 7.31 24 12 24Z"
      />
      <path
        fill="#FBBC05"
        d="M5.28 14.24c-.24-.72-.38-1.49-.38-2.24s.14-1.52.38-2.24V6.62H1.29C.47 8.24 0 10.06 0 12s.47 3.76 1.29 5.38l3.99-3.14Z"
      />
      <path
        fill="#EA4335"
        d="M12 4.75c1.77 0 3.35.61 4.6 1.8l3.42-3.42C17.95 1.19 15.24 0 12 0 7.31 0 3.26 2.7 1.29 6.62l3.99 3.14c.95-2.85 3.6-4.96 6.72-4.96Z"
      />
    </svg>
  );
}

export function LoginPage({ onAuthenticated }) {
  const [mode, setMode] = useState('login'); // 'login' | 'signup'
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [fullName, setFullName] = useState('');
  const [showPassword, setShowPassword] = useState(false);

  const [emailCheck, setEmailCheck] = useState(null);
  const [isCheckingEmail, setIsCheckingEmail] = useState(false);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [isGoogleLoading, setIsGoogleLoading] = useState(false);
  const [error, setError] = useState('');
  const [hint, setHint] = useState('');

  const nameInputRef = useRef(null);
  const passwordInputRef = useRef(null);

  const isSignUp = mode === 'signup';
  const hasGoogleClient = Boolean(getGoogleClientId());

  // Silently wake up sleeping cloud backend as soon as the login page opens
  useEffect(() => {
    void checkBackendHealth().catch(() => {});
  }, []);

  const verifyEmail = async (rawValue, focusNext = false) => {
    setError('');
    setHint('');

    const local = inspectGmailLocally(rawValue);
    if (!local.is_valid) {
      const msg = local.is_temporary
        ? 'Please use a personal Gmail address instead of a temporary email.'
        : local.detail;
      setEmailCheck({ ...local, account_exists: null });
      setError(msg);
      return null;
    }

    setIsCheckingEmail(true);
    try {
      const res = await verifyEmailOnServer(local.normalized_email);
      setEmailCheck(res);

      if (!res.is_valid) {
        setError(res.detail);
        return null;
      }

      if (mode === 'login' && !res.account_exists) {
        setHint('No account found for this Gmail. Sign up below to create one.');
      } else if (mode === 'signup' && res.account_exists) {
        setHint('An account with this Gmail already exists. Log in instead.');
      }

      if (focusNext) {
        setTimeout(() => {
          if (mode === 'signup' && !nameInputRef.current?.value) {
            nameInputRef.current?.focus();
          } else {
            passwordInputRef.current?.focus();
          }
        }, 30);
      }
      return res;
    } catch {
      const offline = { ...local, account_exists: null };
      setEmailCheck(offline);
      if (focusNext) {
        setTimeout(() => passwordInputRef.current?.focus(), 30);
      }
      return offline;
    } finally {
      setIsCheckingEmail(false);
    }
  };

  const handleEmailKeyDown = async (e) => {
    if (e.key === 'Enter') {
      e.preventDefault();
      await verifyEmail(email, true);
    }
  };

  const handleEmailChange = (e) => {
    setEmail(e.target.value);
    if (emailCheck) setEmailCheck(null);
    if (error) setError('');
    if (hint) setHint('');
  };

  const switchMode = (nextMode) => {
    setMode(nextMode);
    setError('');
    setHint('');
  };

  const handleSubmit = async (e) => {
    e.preventDefault();
    setError('');
    setHint('');

    let activeCheck = emailCheck;
    if (
      !activeCheck ||
      activeCheck.normalized_email !== email.trim().toLowerCase()
    ) {
      activeCheck = await verifyEmail(email, false);
    }
    if (!activeCheck?.is_valid) return;

    if (password.length < 6) {
      setError('Password must be at least 6 characters.');
      return;
    }

    setIsSubmitting(true);
    try {
      const authRes = isSignUp
        ? await registerWithGmail({
            email: activeCheck.normalized_email,
            password,
            full_name: fullName,
          })
        : await loginWithGmail({
            email: activeCheck.normalized_email,
            password,
          });

      setAuthSession(authRes);
      onAuthenticated(authRes);
    } catch (err) {
      setError(
        err.message ||
          (isSignUp
            ? 'Could not create account.'
            : 'Incorrect Gmail or password.')
      );
    } finally {
      setIsSubmitting(false);
    }
  };

  const handleGoogleContinue = async () => {
    setError('');
    setHint('');
    const clientId = getGoogleClientId();
    if (!clientId) {
      setError(
        'Google sign-in is not configured yet (set VITE_GOOGLE_CLIENT_ID in frontend/.env).'
      );
      return;
    }

    setIsGoogleLoading(true);
    try {
      const googleObj = await loadGoogleIdentityScript();
      const tokenClient = googleObj.accounts.oauth2.initTokenClient({
        client_id: clientId,
        scope: 'openid email profile',
        callback: async (tokenResponse) => {
          if (tokenResponse?.error || !tokenResponse?.access_token) {
            setError('Google sign-in was cancelled.');
            setIsGoogleLoading(false);
            return;
          }
          try {
            const authRes = await loginWithGoogle({
              access_token: tokenResponse.access_token,
            });
            setAuthSession(authRes);
            onAuthenticated(authRes);
          } catch (err) {
            setError(err.message || 'Google sign-in failed.');
          } finally {
            setIsGoogleLoading(false);
          }
        },
      });
      tokenClient.requestAccessToken({ prompt: 'select_account' });
    } catch (err) {
      setError(err.message || 'Unable to start Google sign-in.');
      setIsGoogleLoading(false);
    }
  };

  return (
    <div className="flex min-h-screen flex-col justify-center bg-[#f4f7f2] px-4 py-8 text-[#14281d]">
      <div className="mx-auto w-full max-w-md">
        <div className="overflow-hidden rounded-3xl border border-emerald-900/10 bg-white shadow-xl">
          {/* Botanical Header */}
          <div className="bg-gradient-to-br from-[#143928] via-[#1b4332] to-[#2d6a4f] px-6 py-7 text-white">
            <div className="flex items-center gap-3">
              <div className="flex h-12 w-12 items-center justify-center rounded-2xl bg-white/15 text-amber-300 ring-1 ring-white/25">
                <Trees className="h-7 w-7" />
              </div>
              <div>
                <h1 className="text-2xl font-extrabold tracking-tight">
                  ParambGuard
                </h1>
                <p className="text-xs font-medium text-emerald-100/85">
                  Land &amp; Tree Locator
                </p>
              </div>
            </div>
            <p className="mt-3.5 text-sm text-emerald-50/90">
              {isSignUp
                ? 'Create your landowner account to map and protect your trees.'
                : 'Log in to view your land map and tree records.'}
            </p>
          </div>

          <div className="p-6">
            <form onSubmit={handleSubmit} className="space-y-4">
              {isSignUp && (
                <div>
                  <label
                    htmlFor="auth-fullname"
                    className="text-xs font-bold uppercase tracking-wider text-[#1b4332]"
                  >
                    Full Name
                  </label>
                  <div className="relative mt-1.5">
                    <User className="pointer-events-none absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-[#2d6a4f]" />
                    <input
                      id="auth-fullname"
                      ref={nameInputRef}
                      type="text"
                      required
                      placeholder="Your full name"
                      value={fullName}
                      onChange={(e) => setFullName(e.target.value)}
                      className="min-h-12 w-full rounded-xl border border-stone-300 bg-[#f9fbf8] pl-10 pr-3 text-sm font-semibold text-[#14281d] focus:border-[#2d6a4f] focus:bg-white focus:outline-none"
                    />
                  </div>
                </div>
              )}

              {/* Gmail Input */}
              <div>
                <label
                  htmlFor="auth-gmail"
                  className="text-xs font-bold uppercase tracking-wider text-[#1b4332]"
                >
                  Gmail
                </label>
                <div className="relative mt-1.5">
                  <Mail className="pointer-events-none absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-[#2d6a4f]" />
                  <input
                    id="auth-gmail"
                    type="email"
                    autoComplete="email"
                    required
                    placeholder="name@gmail.com"
                    value={email}
                    onChange={handleEmailChange}
                    onKeyDown={handleEmailKeyDown}
                    className="min-h-12 w-full rounded-xl border border-stone-300 bg-[#f9fbf8] pl-10 pr-10 text-sm font-semibold text-[#14281d] focus:border-[#2d6a4f] focus:bg-white focus:outline-none"
                  />
                  {isCheckingEmail && (
                    <Loader2 className="absolute right-3.5 top-1/2 h-4 w-4 -translate-y-1/2 animate-spin text-[#2d6a4f]" />
                  )}
                  {!isCheckingEmail && emailCheck?.is_valid && (
                    <Check className="absolute right-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-emerald-600" />
                  )}
                </div>
              </div>

              {/* Password Input */}
              <div>
                <label
                  htmlFor="auth-password"
                  className="text-xs font-bold uppercase tracking-wider text-[#1b4332]"
                >
                  Password
                </label>
                <div className="relative mt-1.5">
                  <Lock className="pointer-events-none absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-[#2d6a4f]" />
                  <input
                    id="auth-password"
                    ref={passwordInputRef}
                    type={showPassword ? 'text' : 'password'}
                    autoComplete={isSignUp ? 'new-password' : 'current-password'}
                    required
                    minLength={6}
                    placeholder={
                      isSignUp ? 'Create a password' : 'Enter your password'
                    }
                    value={password}
                    onChange={(e) => {
                      setPassword(e.target.value);
                      if (error) setError('');
                    }}
                    className="min-h-12 w-full rounded-xl border border-stone-300 bg-[#f9fbf8] pl-10 pr-12 text-sm font-semibold text-[#14281d] focus:border-[#2d6a4f] focus:bg-white focus:outline-none"
                  />
                  <button
                    type="button"
                    onClick={() => setShowPassword((prev) => !prev)}
                    aria-label={showPassword ? 'Hide password' : 'Show password'}
                    className="absolute right-2 top-1/2 flex h-9 w-9 -translate-y-1/2 items-center justify-center rounded-lg text-stone-500 hover:bg-stone-100"
                  >
                    {showPassword ? (
                      <EyeOff className="h-4 w-4" />
                    ) : (
                      <Eye className="h-4 w-4" />
                    )}
                  </button>
                </div>
              </div>

              {hint && !error && (
                <p className="rounded-xl border border-amber-200 bg-amber-50 px-3.5 py-2.5 text-xs font-semibold text-amber-900">
                  {hint}
                </p>
              )}

              {error && (
                <p className="rounded-xl border border-rose-200 bg-rose-50 px-3.5 py-2.5 text-xs font-semibold text-rose-800">
                  {error}
                </p>
              )}

              <button
                type="submit"
                disabled={isSubmitting || isCheckingEmail || isGoogleLoading}
                className="inline-flex min-h-12 w-full items-center justify-center gap-2 rounded-xl bg-[#1b4332] px-5 text-sm font-extrabold text-white shadow-sm transition hover:bg-[#23533d] disabled:opacity-55"
              >
                {isSubmitting ? (
                  <>
                    <Loader2 className="h-4 w-4 animate-spin" />
                    <span>{isSignUp ? 'Creating Account…' : 'Logging In…'}</span>
                  </>
                ) : (
                  <span>{isSignUp ? 'Sign Up' : 'Log In'}</span>
                )}
              </button>
            </form>

            {hasGoogleClient && (
              <>
                <div className="my-5 flex items-center gap-3">
                  <div className="h-px flex-1 bg-stone-200" />
                  <span className="text-xs font-semibold uppercase tracking-wider text-stone-400">
                    or
                  </span>
                  <div className="h-px flex-1 bg-stone-200" />
                </div>

                <button
                  type="button"
                  onClick={handleGoogleContinue}
                  disabled={isGoogleLoading || isSubmitting}
                  className="inline-flex min-h-12 w-full items-center justify-center gap-3 rounded-xl border border-stone-300 bg-white px-4 text-sm font-bold text-[#14281d] shadow-sm transition hover:bg-stone-50 disabled:opacity-55"
                >
                  {isGoogleLoading ? (
                    <Loader2 className="h-4 w-4 animate-spin text-[#1b4332]" />
                  ) : (
                    <GoogleLogo />
                  )}
                  <span>
                    {isSignUp ? 'Sign up with Google' : 'Continue with Google'}
                  </span>
                </button>
              </>
            )}

            {/* Login <-> Sign Up Switch */}
            <p className="mt-5 text-center text-sm text-stone-600">
              {isSignUp ? (
                <>
                  Already have an account?{' '}
                  <button
                    type="button"
                    onClick={() => switchMode('login')}
                    className="font-extrabold text-[#1b4332] underline-offset-4 hover:underline"
                  >
                    Log in
                  </button>
                </>
              ) : (
                <>
                  Don&apos;t have an account?{' '}
                  <button
                    type="button"
                    onClick={() => switchMode('signup')}
                    className="font-extrabold text-[#1b4332] underline-offset-4 hover:underline"
                  >
                    Sign up
                  </button>
                </>
              )}
            </p>
          </div>
        </div>
      </div>
    </div>
  );
}
