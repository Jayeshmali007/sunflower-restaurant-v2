import React, { useState } from 'react';
import { Lock, Mail, Phone, ShieldCheck, User, X } from 'lucide-react';
import { useApp } from '../context/AppContext.tsx';
import { BrandLockup } from './BrandLogo.tsx';

type AuthMode = 'login' | 'register' | 'forgot' | 'claim_manager';

export const AuthModal: React.FC = () => {
  const {
    authModalOpen,
    setAuthModalOpen,
    hasManagerAccount,
    loginWithGoogle,
    loginWithEmail,
    registerCustomer,
    claimInitialManager,
    pushToast,
  } = useApp();

  const [mode, setMode] = useState<AuthMode>('login');
  const [name, setName] = useState('');
  const [email, setEmail] = useState('');
  const [phone, setPhone] = useState('');
  const [address, setAddress] = useState('');
  const [password, setPassword] = useState('');
  const [resetCode, setResetCode] = useState('');
  const [issuedCodeHint, setIssuedCodeHint] = useState('');
  const [resetStep, setResetStep] = useState<1 | 2>(1);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState('');

  if (!authModalOpen) return null;

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');
    setSubmitting(true);
    try {
      if (mode === 'login') {
        await loginWithEmail(email, password);
      } else if (mode === 'register') {
        await registerCustomer({ name, email, phone, address, password });
      } else if (mode === 'claim_manager') {
        await claimInitialManager({ name, email, phone, password });
      } else if (mode === 'forgot') {
        if (resetStep === 1) {
          const res = await fetch('/api/auth/forgot-password', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ email, phone }),
          });
          const data = await res.json();
          if (!res.ok) throw new Error(data.error || 'Verification failed.');
          setIssuedCodeHint(data.resetCode || '');
          setResetStep(2);
          pushToast('info', 'Account verified. Enter the reset code to update your password.');
        } else {
          const res = await fetch('/api/auth/reset-password', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ email, resetCode, newPassword: password }),
          });
          const data = await res.json();
          if (!res.ok) throw new Error(data.error || 'Password reset failed.');
          pushToast('success', 'Password updated! Sign in with your new password.');
          setMode('login');
          setResetStep(1);
          setPassword('');
        }
      }
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : 'Authentication error.');
    } finally {
      setSubmitting(false);
    }
  };

  const handleGoogle = async () => {
    setError('');
    setSubmitting(true);
    try {
      await loginWithGoogle();
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : 'Google Sign-In cancelled or failed.');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 backdrop-blur-sm p-4">
      <div className="w-full max-w-md bg-white rounded-2xl border border-gray-200 shadow-2xl overflow-hidden">
        <div className="flex items-center justify-between px-6 py-4 bg-[#111111] text-white">
          <BrandLockup dark subtitle={
            mode === 'login'
              ? 'SIGN IN'
              : mode === 'register'
                ? 'NEW ACCOUNT'
                : mode === 'forgot'
                  ? 'PASSWORD RESET'
                  : 'OWNER SETUP'
          } />
          <button
            type="button"
            onClick={() => setAuthModalOpen(false)}
            className="min-h-[36px] min-w-[36px] rounded-lg flex items-center justify-center text-gray-300 hover:bg-white/10 hover:text-white transition-colors cursor-pointer"
            aria-label="Close sign in dialog"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        <div className="p-6 space-y-5">
          <div>
            <h2 className="font-display font-bold text-xl text-[#111111]">
              {mode === 'login' && 'Welcome back to Sunflower Restaurant'}
              {mode === 'register' && 'Create Customer Account'}
              {mode === 'forgot' && 'Reset Your Password'}
              {mode === 'claim_manager' && 'Claim Restaurant Owner Access'}
            </h2>
            <p className="text-xs text-gray-500 mt-0.5">
              Sign in with Google or email to track orders, save favourites, and manage reservations.
            </p>
          </div>

          {mode !== 'forgot' && (
            <>
              <button
                type="button"
                onClick={handleGoogle}
                disabled={submitting}
                className="w-full min-h-[46px] rounded-xl flex items-center justify-center gap-2.5 px-4 py-2.5 border-2 border-gray-200 bg-white hover:border-[#EA580C] hover:bg-orange-50/40 text-sm font-bold text-[#111111] transition-colors cursor-pointer disabled:opacity-50"
              >
                <svg className="w-4 h-4" viewBox="0 0 24 24" aria-hidden="true">
                  <path fill="#EA4335" d="M12 10.2v3.9h5.5c-.2 1.3-1.5 3.8-5.5 3.8-3.3 0-6-2.7-6-6s2.7-6 6-6c1.9 0 3.1.8 3.9 1.5l2.7-2.6C16.9 3.2 14.7 2.2 12 2.2 6.6 2.2 2.2 6.6 2.2 12s4.4 9.8 9.8 9.8c5.7 0 9.4-4 9.4-9.6 0-.6-.1-1.1-.2-1.6H12z" />
                </svg>
                Continue with Google / Gmail
              </button>

              <div className="relative flex items-center py-0.5">
                <div className="flex-grow border-t border-gray-200" />
                <span className="shrink-0 mx-3 text-[11px] uppercase tracking-wider text-gray-400">or with email &amp; password</span>
                <div className="flex-grow border-t border-gray-200" />
              </div>
            </>
          )}

          {error && (
            <div className="p-3 rounded-xl bg-red-50 border border-red-200 text-xs font-medium text-[#DC2626]">
              {error}
            </div>
          )}

          <form onSubmit={handleSubmit} className="space-y-3.5">
            {(mode === 'register' || mode === 'claim_manager') && (
              <div>
                <label className="block text-[11px] uppercase tracking-wider font-semibold text-gray-600 mb-1">
                  Full Name
                </label>
                <div className="relative">
                  <User className="w-4 h-4 text-gray-400 absolute left-3 top-1/2 -translate-y-1/2" />
                  <input
                    type="text"
                    required
                    value={name}
                    onChange={(e) => setName(e.target.value)}
                    placeholder="e.g. Aarav Deshmukh"
                    className="w-full pl-9 pr-3 py-2.5 text-sm rounded-xl border border-gray-200 bg-white text-[#111111] focus:outline-none focus:border-[#EA580C]"
                  />
                </div>
              </div>
            )}

            <div>
              <label className="block text-[11px] uppercase tracking-wider font-semibold text-gray-600 mb-1">
                Email Address
              </label>
              <div className="relative">
                <Mail className="w-4 h-4 text-gray-400 absolute left-3 top-1/2 -translate-y-1/2" />
                <input
                  type="email"
                  required
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  placeholder="name@gmail.com"
                  className="w-full pl-9 pr-3 py-2.5 text-sm rounded-xl border border-gray-200 bg-white text-[#111111] focus:outline-none focus:border-[#EA580C]"
                />
              </div>
            </div>

            {(mode === 'register' || mode === 'claim_manager' || (mode === 'forgot' && resetStep === 1)) && (
              <div>
                <label className="block text-[11px] uppercase tracking-wider font-semibold text-gray-600 mb-1">
                  Phone Number
                </label>
                <div className="relative">
                  <Phone className="w-4 h-4 text-gray-400 absolute left-3 top-1/2 -translate-y-1/2" />
                  <input
                    type="tel"
                    required={mode === 'forgot'}
                    value={phone}
                    onChange={(e) => setPhone(e.target.value)}
                    placeholder="+91 98234 56789"
                    className="w-full pl-9 pr-3 py-2.5 text-sm rounded-xl border border-gray-200 bg-white text-[#111111] focus:outline-none focus:border-[#EA580C]"
                  />
                </div>
              </div>
            )}

            {mode === 'register' && (
              <div>
                <label className="block text-[11px] uppercase tracking-wider font-semibold text-gray-600 mb-1">
                  Delivery Address (Shirpur)
                </label>
                <input
                  type="text"
                  value={address}
                  onChange={(e) => setAddress(e.target.value)}
                  placeholder="Street, Landmark, Shirpur"
                  className="w-full px-3 py-2.5 text-sm rounded-xl border border-gray-200 bg-white text-[#111111] focus:outline-none focus:border-[#EA580C]"
                />
              </div>
            )}

            {mode === 'forgot' && resetStep === 2 && (
              <>
                {issuedCodeHint && (
                  <div className="p-3 rounded-xl bg-orange-50 border border-orange-200 text-xs text-[#111111]">
                    Verification code: <span className="font-mono font-bold text-[#EA580C]">{issuedCodeHint}</span>
                  </div>
                )}
                <div>
                  <label className="block text-[11px] uppercase tracking-wider font-semibold text-gray-600 mb-1">
                    6-Digit Verification Code
                  </label>
                  <input
                    type="text"
                    required
                    value={resetCode}
                    onChange={(e) => setResetCode(e.target.value)}
                    placeholder="6-digit code"
                    className="w-full px-3 py-2.5 text-sm font-mono rounded-xl border border-gray-200 bg-white text-[#111111] focus:outline-none focus:border-[#EA580C]"
                  />
                </div>
              </>
            )}

            {(mode !== 'forgot' || resetStep === 2) && (
              <div>
                <label className="block text-[11px] uppercase tracking-wider font-semibold text-gray-600 mb-1">
                  {mode === 'forgot' ? 'New Password' : 'Password'}
                </label>
                <div className="relative">
                  <Lock className="w-4 h-4 text-gray-400 absolute left-3 top-1/2 -translate-y-1/2" />
                  <input
                    type="password"
                    required
                    minLength={6}
                    value={password}
                    onChange={(e) => setPassword(e.target.value)}
                    placeholder="Minimum 6 characters"
                    className="w-full pl-9 pr-3 py-2.5 text-sm rounded-xl border border-gray-200 bg-white text-[#111111] focus:outline-none focus:border-[#EA580C]"
                  />
                </div>
              </div>
            )}

            <button
              type="submit"
              disabled={submitting}
              className="w-full min-h-[44px] py-2.5 px-4 rounded-xl bg-[#EA580C] hover:bg-[#DC2626] text-white text-sm font-bold transition-colors cursor-pointer disabled:opacity-50"
            >
              {submitting
                ? 'Please wait...'
                : mode === 'login'
                  ? 'Sign In'
                  : mode === 'register'
                    ? 'Create Account'
                    : mode === 'claim_manager'
                      ? 'Create Owner Account'
                      : resetStep === 1
                        ? 'Verify Account'
                        : 'Update Password'}
            </button>
          </form>

          <div className="flex flex-wrap items-center justify-between gap-2 pt-3 border-t border-gray-200 text-xs">
            {mode === 'login' ? (
              <>
                <button
                  type="button"
                  onClick={() => {
                    setError('');
                    setMode('register');
                  }}
                  className="text-[#EA580C] font-bold hover:underline cursor-pointer"
                >
                  New customer? Register
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setError('');
                    setResetStep(1);
                    setMode('forgot');
                  }}
                  className="text-gray-500 hover:text-[#111111] cursor-pointer"
                >
                  Forgot password?
                </button>
              </>
            ) : (
              <button
                type="button"
                onClick={() => {
                  setError('');
                  setMode('login');
                }}
                className="text-[#EA580C] font-bold hover:underline cursor-pointer"
              >
                Back to Sign In
              </button>
            )}

            {!hasManagerAccount && mode !== 'claim_manager' && (
              <button
                type="button"
                onClick={() => {
                  setError('');
                  setMode('claim_manager');
                }}
                className="inline-flex items-center gap-1 text-[#111111] font-semibold hover:text-[#EA580C] cursor-pointer"
              >
                <ShieldCheck className="w-3.5 h-3.5 text-[#EA580C]" />
                First-run Owner Setup
              </button>
            )}
          </div>
        </div>
      </div>
    </div>
  );
};
