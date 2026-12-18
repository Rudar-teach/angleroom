import React, { useState } from 'react';
import { Download, Trash2, LogOut, MailX } from 'lucide-react';
import { apiFetch } from '../utils/apiClient';
import { CosmicModal, MagneticButton } from './MotionPrimitives';

export default function AuthModal({
  open,
  user,
  reducedMotion,
  onClose,
  onAuthChange,
  onOpenLegal,
}) {
  const [mode, setMode] = useState('login'); // 'login' | 'register' | 'forgot' | 'reset'
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [name, setName] = useState('');
  const [acceptedTerms, setAcceptedTerms] = useState(false);
  const [ageConfirmed, setAgeConfirmed] = useState(false);
  const [marketingOptIn, setMarketingOptIn] = useState(false);
  const [resetToken, setResetToken] = useState('');
  const [message, setMessage] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  const submitAuth = async (e) => {
    e.preventDefault();
    setError('');
    setMessage('');
    setBusy(true);
    try {
      if (mode === 'login') {
        const r = await apiFetch('/api/auth/login', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ email, password }),
        });
        const data = await r.json();
        if (!r.ok) return setError(data.error || 'Login failed');
        onAuthChange(data.user);
        onClose();
      } else if (mode === 'register') {
        const r = await apiFetch('/api/auth/register', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            email,
            password,
            name,
            acceptedTerms,
            ageConfirmed,
            marketingOptIn,
          }),
        });
        const data = await r.json();
        if (!r.ok) return setError(data.error || 'Registration failed');
        onAuthChange(data.user);
        onClose();
      } else if (mode === 'forgot') {
        const r = await apiFetch('/api/auth/forgot-password', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ email }),
        });
        const data = await r.json();
        if (!r.ok) return setError(data.error || 'Request failed');
        if (data.devResetToken) setResetToken(data.devResetToken);
        setMessage(data.message || 'Check your email for an expiring reset link.');
        setMode('reset');
      } else if (mode === 'reset') {
        const r = await apiFetch('/api/auth/reset-password', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ token: resetToken, password }),
        });
        const data = await r.json();
        if (!r.ok) return setError(data.error || 'Reset failed');
        setMessage('Password updated. You can now sign in.');
        setMode('login');
      }
    } finally {
      setBusy(false);
    }
  };

  const handleExport = async () => {
    const r = await apiFetch('/api/account/export');
    if (!r.ok) return;
    const blob = new Blob([JSON.stringify(await r.json(), null, 2)], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = 'angleroom-data-export.json';
    a.click();
    URL.revokeObjectURL(url);
  };

  const handleUnsubscribe = async () => {
    const r = await apiFetch('/api/auth/unsubscribe', { method: 'POST' });
    if (r.ok) {
      const data = await r.json();
      onAuthChange(data.user);
      setMessage('Unsubscribed from marketing emails.');
    }
  };

  const handleDeleteAccount = async () => {
    const r = await apiFetch('/api/account', { method: 'DELETE' });
    if (r.ok) {
      onAuthChange(null);
      onClose();
    }
  };

  const handleLogout = async () => {
    await apiFetch('/api/auth/logout', { method: 'POST' });
    onAuthChange(null);
    onClose();
  };

  return (
    <CosmicModal open={open} onClose={onClose} id="authModal" title="Account and Privacy Center" maxWidth="max-w-md">
      {user ? (
        <div className="space-y-4">
          <div>
            <h3 className="text-lg font-bold text-white m-0">Account &amp; Privacy Center</h3>
            <p className="text-xs text-slate-300 mt-1">
              Signed in as <strong>{user.name}</strong> ({user.email})
            </p>
            <p className="text-[11px] font-mono text-slate-300 mt-1">
              Terms accepted: {user.acceptedTermsVersion} · Marketing: {user.marketingOptIn ? 'Opted in' : 'Unsubscribed'}
            </p>
          </div>

          {message && <div className="rounded-lg bg-emerald-500/15 border border-emerald-400/40 px-3 py-2 text-xs text-emerald-200">{message}</div>}

          <div className="flex flex-col gap-2">
            <MagneticButton id="btnExportData" reducedMotion={reducedMotion} onClick={handleExport} className="w-full justify-start">
              <Download className="w-4 h-4 text-indigo-300" />
              <span>Export My Data (JSON)</span>
            </MagneticButton>

            {user.marketingOptIn && (
              <MagneticButton id="btnUnsubscribe" reducedMotion={reducedMotion} onClick={handleUnsubscribe} className="w-full justify-start">
                <MailX className="w-4 h-4 text-amber-300" />
                <span>Unsubscribe from Marketing Emails</span>
              </MagneticButton>
            )}

            <MagneticButton id="btnLogout" reducedMotion={reducedMotion} onClick={handleLogout} className="w-full justify-start">
              <LogOut className="w-4 h-4" />
              <span>Sign Out</span>
            </MagneticButton>

            <MagneticButton id="btnDeleteAccount" reducedMotion={reducedMotion} onClick={handleDeleteAccount} className="w-full justify-start !border-rose-500/40 !text-rose-200">
              <Trash2 className="w-4 h-4 text-rose-400" />
              <span>Delete Account &amp; Owned Rooms</span>
            </MagneticButton>
          </div>

          <div className="flex justify-end">
            <MagneticButton reducedMotion={reducedMotion} onClick={onClose}>Close</MagneticButton>
          </div>
        </div>
      ) : (
        <form onSubmit={submitAuth} className="space-y-3">
          <div className="flex items-center justify-between gap-2">
            <h3 className="text-lg font-bold text-white m-0">
              {mode === 'login' ? 'Sign In' : mode === 'register' ? 'Create Account' : mode === 'forgot' ? 'Reset Password' : 'Enter New Password'}
            </h3>
            <div className="flex gap-1.5">
              <button type="button" onClick={() => { setMode('login'); setError(''); }} className={`px-2 py-1 text-xs rounded-lg cursor-pointer ${mode === 'login' ? 'bg-pink-500/30 text-white' : 'text-slate-300 hover:bg-white/10'}`}>Sign In</button>
              <button type="button" onClick={() => { setMode('register'); setError(''); }} className={`px-2 py-1 text-xs rounded-lg cursor-pointer ${mode === 'register' ? 'bg-pink-500/30 text-white' : 'text-slate-300 hover:bg-white/10'}`}>Register</button>
            </div>
          </div>

          {error && <div role="alert" className="rounded-lg bg-rose-500/20 border border-rose-400/50 px-3 py-2 text-xs text-rose-200">{error}</div>}
          {message && <div className="rounded-lg bg-emerald-500/15 border border-emerald-400/40 px-3 py-2 text-xs text-emerald-200">{message}</div>}

          {mode === 'register' && (
            <div>
              <label htmlFor="authName" className="block text-xs text-slate-300 mb-1">Display name</label>
              <input id="authName" type="text" value={name} onChange={(e) => setName(e.target.value)} required className="cosmic-input w-full" placeholder="Alex" />
            </div>
          )}

          {(mode === 'login' || mode === 'register' || mode === 'forgot') && (
            <div>
              <label htmlFor="authEmail" className="block text-xs text-slate-300 mb-1">Email</label>
              <input id="authEmail" type="email" value={email} onChange={(e) => setEmail(e.target.value)} required className="cosmic-input w-full" placeholder="alex@example.com" />
            </div>
          )}

          {mode === 'reset' && (
            <div>
              <label htmlFor="authResetToken" className="block text-xs text-slate-300 mb-1">Reset Token (15-min expiry)</label>
              <input id="authResetToken" type="text" value={resetToken} onChange={(e) => setResetToken(e.target.value)} required className="cosmic-input w-full font-mono text-xs" />
            </div>
          )}

          {(mode === 'login' || mode === 'register' || mode === 'reset') && (
            <div>
              <label htmlFor="authPassword" className="block text-xs text-slate-300 mb-1">Password (min 8 characters)</label>
              <input id="authPassword" type="password" value={password} onChange={(e) => setPassword(e.target.value)} required minLength={8} className="cosmic-input w-full" />
            </div>
          )}

          {mode === 'register' && (
            <div className="space-y-2 pt-1 text-xs text-slate-200">
              <label className="flex items-start gap-2 cursor-pointer">
                <input id="chkAcceptTerms" type="checkbox" checked={acceptedTerms} onChange={(e) => setAcceptedTerms(e.target.checked)} className="mt-0.5" />
                <span>
                  I accept the{' '}
                  <button type="button" onClick={() => onOpenLegal('privacy')} className="underline text-pink-300 cursor-pointer">Privacy Policy</button>{' '}
                  and{' '}
                  <button type="button" onClick={() => onOpenLegal('terms')} className="underline text-pink-300 cursor-pointer">Terms of Service</button>.
                </span>
              </label>

              <label className="flex items-start gap-2 cursor-pointer">
                <input id="chkAgeConfirm" type="checkbox" checked={ageConfirmed} onChange={(e) => setAgeConfirmed(e.target.checked)} className="mt-0.5" />
                <span>I am 13+ years old (or have verified parental/guardian consent).</span>
              </label>

              <label className="flex items-start gap-2 cursor-pointer">
                <input id="chkMarketingOptIn" type="checkbox" checked={marketingOptIn} onChange={(e) => setMarketingOptIn(e.target.checked)} className="mt-0.5" />
                <span>Optional: Send me product updates (easy one-click unsubscribe anytime).</span>
              </label>
            </div>
          )}

          <div className="flex flex-wrap items-center justify-between gap-2 pt-2">
            {mode === 'login' ? (
              <button type="button" onClick={() => setMode('forgot')} className="text-xs text-indigo-300 underline cursor-pointer">
                Forgot password?
              </button>
            ) : (
              <span />
            )}
            <div className="flex gap-2">
              <MagneticButton reducedMotion={reducedMotion} onClick={onClose}>Cancel</MagneticButton>
              <MagneticButton id="btnAuthSubmit" type="submit" variant="primary" disabled={busy} reducedMotion={reducedMotion}>
                {mode === 'login' ? 'Sign In' : mode === 'register' ? 'Create Account' : mode === 'forgot' ? 'Send Reset Link' : 'Update Password'}
              </MagneticButton>
            </div>
          </div>
        </form>
      )}
    </CosmicModal>
  );
}
