import React, { useEffect, useState } from 'react';
import { X } from 'lucide-react';
import type { PublicUser } from '../shared/types';
import { api, ApiError, setAuthToken } from '../lib/api';
import { signInWithGoogle } from '../lib/firebase';

interface AuthModalProps {
  open: boolean;
  onClose: () => void;
  onAuthenticated: (user: PublicUser) => void;
}

type Mode = 'login' | 'signup' | 'admin';

export const AuthModal: React.FC<AuthModalProps> = ({ open, onClose, onAuthenticated }) => {
  const [mode, setMode] = useState<Mode>('signup');
  const [name, setName] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [adminConfigured, setAdminConfigured] = useState(true);
  const [submitting, setSubmitting] = useState(false);
  const [googleBusy, setGoogleBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!open) return;
    setError(null);
    void api
      .getAdminStatus()
      .then((res) => setAdminConfigured(res.configured))
      .catch(() => setAdminConfigured(true));
  }, [open]);

  if (!open) return null;

  const handleGoogleSignIn = async () => {
    setGoogleBusy(true);
    setError(null);
    try {
      const cred = await signInWithGoogle();
      const idToken = await cred.user.getIdToken();
      setAuthToken(idToken);
      const { user } = await api.getMe();
      onAuthenticated(user);
      onClose();
    } catch (err) {
      setAuthToken(null);
      const msg =
        err instanceof ApiError
          ? err.message
          : err instanceof Error
            ? err.message.replace(/^Firebase:\s*/i, '')
            : 'Google sign-in failed.';
      setError(msg);
    } finally {
      setGoogleBusy(false);
    }
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setSubmitting(true);
    setError(null);
    try {
      const res =
        mode === 'login'
          ? await api.login({ email, password })
          : mode === 'admin'
            ? await api.claimAdmin({ name, email, password })
            : await api.signup({ name, email, password });

      setAuthToken(res.token);
      onAuthenticated(res.user);
      setName('');
      setEmail('');
      setPassword('');
      onClose();
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Authentication failed.');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="auth-modal-title"
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 p-4"
    >
      <div className="w-full max-w-md bg-[#111827] rounded-2xl border border-[#263244] shadow-2xl overflow-hidden text-[#F3F4F6]">
        <div className="px-6 py-4 border-b border-[#1F2937] flex items-center justify-between">
          <h2 id="auth-modal-title" className="font-display text-xl font-bold text-[#F3F4F6] tracking-tight">
            {mode === 'login'
              ? 'Sign in'
              : mode === 'admin'
                ? 'Claim admin account'
                : 'Create fan account'}
          </h2>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close dialog"
            className="w-9 h-9 inline-flex items-center justify-center rounded-lg text-[#9CA3AF] hover:text-white hover:bg-[#1F2937] cursor-pointer"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        <div className="px-6 pt-5 space-y-4">
          <button
            type="button"
            onClick={() => void handleGoogleSignIn()}
            disabled={googleBusy || submitting}
            className="w-full min-h-[44px] px-4 py-2.5 rounded-xl bg-white hover:bg-[#F3F4F6] text-[#090E16] text-sm font-semibold inline-flex items-center justify-center gap-2.5 disabled:opacity-60 transition-colors cursor-pointer"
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
            {googleBusy ? 'Connecting Google...' : 'Continue with Google'}
          </button>

          <div className="flex items-center gap-3 text-[11px] font-medium uppercase tracking-wider text-[#6B7280]">
            <span className="flex-1 h-px bg-[#1F2937]" />
            <span>or email</span>
            <span className="flex-1 h-px bg-[#1F2937]" />
          </div>

          <div className="flex gap-1 p-1 bg-[#090E16] border border-[#1F2937] rounded-lg">
            <button
              type="button"
              onClick={() => { setMode('signup'); setError(null); }}
              className={`flex-1 py-1.5 text-xs font-semibold rounded-md transition-colors cursor-pointer ${
                mode === 'signup' ? 'bg-[#1F2937] text-white' : 'text-[#9CA3AF] hover:text-white'
              }`}
            >
              Sign Up
            </button>
            <button
              type="button"
              onClick={() => { setMode('login'); setError(null); }}
              className={`flex-1 py-1.5 text-xs font-semibold rounded-md transition-colors cursor-pointer ${
                mode === 'login' ? 'bg-[#1F2937] text-white' : 'text-[#9CA3AF] hover:text-white'
              }`}
            >
              Sign In
            </button>
            {!adminConfigured && (
              <button
                type="button"
                onClick={() => { setMode('admin'); setError(null); }}
                className={`flex-1 py-1.5 text-xs font-semibold rounded-md transition-colors cursor-pointer ${
                  mode === 'admin' ? 'bg-[#1F2937] text-white' : 'text-[#9CA3AF] hover:text-white'
                }`}
              >
                Admin Setup
              </button>
            )}
          </div>
        </div>

        <form onSubmit={(e) => void handleSubmit(e)} className="p-6 pt-4 space-y-4">
          {mode !== 'login' && (
            <div>
              <label htmlFor="auth-name" className="block text-xs font-semibold text-[#D1D5DB] mb-1">
                Name
              </label>
              <input
                id="auth-name"
                type="text"
                required
                minLength={2}
                value={name}
                onChange={(e) => setName(e.target.value)}
                placeholder="e.g. Rohan Mehta"
                className="w-full min-h-[42px] px-3 py-2 text-sm bg-[#090E16] text-white placeholder-[#6B7280] border border-[#263244] rounded-lg focus:outline-none focus:border-[#10B981]"
              />
            </div>
          )}

          <div>
            <label htmlFor="auth-email" className="block text-xs font-semibold text-[#D1D5DB] mb-1">
              Email
            </label>
            <input
              id="auth-email"
              type="email"
              required
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              placeholder="fan@example.com"
              className="w-full min-h-[42px] px-3 py-2 text-sm bg-[#090E16] text-white placeholder-[#6B7280] border border-[#263244] rounded-lg focus:outline-none focus:border-[#10B981]"
            />
          </div>

          <div>
            <label htmlFor="auth-password" className="block text-xs font-semibold text-[#D1D5DB] mb-1">
              Password
            </label>
            <input
              id="auth-password"
              type="password"
              required
              minLength={mode === 'login' ? 1 : 6}
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              placeholder={mode === 'login' ? 'Your password' : 'At least 6 characters'}
              className="w-full min-h-[42px] px-3 py-2 text-sm bg-[#090E16] text-white placeholder-[#6B7280] border border-[#263244] rounded-lg focus:outline-none focus:border-[#10B981]"
            />
          </div>

          {mode === 'admin' && (
            <p className="text-xs text-[#9CA3AF]">
              This one-time setup creates the server admin account to unlock live match simulator controls. It locks permanently after claiming.
            </p>
          )}

          {error && (
            <p role="alert" className="text-xs font-medium text-[#FCA5A5]">
              {error}
            </p>
          )}

          <button
            type="submit"
            disabled={submitting || googleBusy}
            className="w-full min-h-[44px] py-2.5 rounded-xl bg-[#10B981] hover:bg-[#059669] text-[#052E1E] text-sm font-bold disabled:opacity-50 transition-colors cursor-pointer"
          >
            {submitting
              ? 'Please wait...'
              : mode === 'login'
                ? 'Sign In'
                : mode === 'admin'
                  ? 'Claim Admin Access'
                  : 'Create Fan Account'}
          </button>
        </form>
      </div>
    </div>
  );
};
