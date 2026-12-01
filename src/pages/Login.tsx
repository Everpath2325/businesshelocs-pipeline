import { useState } from 'react';
import { supabase } from '../lib/backend';
import { rememberReturnPath, takeIdleNotice } from '../lib/store';

export function Login() {
  const [email, setEmail] = useState('');
  const [sent, setSent] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [idle] = useState(() => takeIdleNotice());
  const [usePassword, setUsePassword] = useState(false);
  const [password, setPassword] = useState('');

  const signInPassword = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!supabase) return;
    setBusy(true); setErr(null);
    const { error } = await supabase.auth.signInWithPassword({ email: email.trim(), password });
    setBusy(false);
    setPassword('');
    // Same message for a wrong password and an unknown email, so it doesn't reveal who has access.
    if (error) setErr(/rate|too many/i.test(error.message) ? 'Too many attempts. Wait a few minutes and try again.' : 'That email and password didn’t match.');
    // On success the app picks up the new session and moves on (including the 2-step check).
  };

  const send = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!supabase) return;
    setBusy(true); setErr(null);
    rememberReturnPath(); // so a link from an email alert lands on the right deal after sign-in
    // shouldCreateUser:false -> only people you've invited in Supabase can sign in.
    const { error } = await supabase.auth.signInWithOtp({
      email: email.trim(),
      options: { shouldCreateUser: false, emailRedirectTo: window.location.origin },
    });
    setBusy(false);
    // Don't reveal whether an email has access: uninvited addresses get the same "check your email" screen.
    if (error && !/signups not allowed|user not found/i.test(error.message)) setErr(error.message);
    else setSent(true);
  };

  return (
    <div className="login">
      <div className="login-card">
        <div className="brand brand-dark">
          <svg viewBox="0 0 32 32" width="34" height="34" aria-hidden><rect width="32" height="32" rx="7" fill="#0f3d3e" /><path d="M8 17l8-7 8 7v7H8z" fill="#f2c14e" /></svg>
          <div><strong>Business HELOCs</strong><span>Pipeline manager</span></div>
        </div>
        {sent ? (
          <>
            <h2>Check your email</h2>
            <p className="muted">If <strong>{email}</strong> has access, a sign-in link is on its way. It expires in about an hour.</p>
            <p className="muted small">Not seeing it? Check spam, or ask your admin to confirm you’ve been invited.</p>
            <button className="link-btn" onClick={() => setSent(false)}>Use a different email</button>
          </>
        ) : (
          <form onSubmit={usePassword ? signInPassword : send}>
            <h2>Sign in</h2>
            <p className="muted">{usePassword ? 'Team members and partners only.' : 'Team members and partners only. We’ll email you a one-time sign-in link.'}</p>
            {idle && <div className="banner banner-info">You were signed out after {idle} minutes of inactivity.</div>}
            <label className="field"><span className="field-label">Work email</span>
              <input type="email" required autoFocus value={email} onChange={(e) => setEmail(e.target.value)} placeholder="you@company.com" />
            </label>
            {usePassword && (
              <label className="field"><span className="field-label">Password</span>
                <input type="password" required autoComplete="current-password" value={password} onChange={(e) => setPassword(e.target.value)} />
              </label>
            )}
            {err && <div className="banner banner-bad">{err}</div>}
            <button className="btn btn-primary btn-block" disabled={busy}>
              {usePassword ? (busy ? 'Signing in…' : 'Sign in') : (busy ? 'Sending…' : 'Email me a sign-in link')}
            </button>
            <button type="button" className="link-btn small" style={{ marginTop: 12 }} onClick={() => { setUsePassword((v) => !v); setErr(null); setPassword(''); }}>
              {usePassword ? 'Email me a sign-in link instead' : 'Sign in with a password instead'}
            </button>
          </form>
        )}
        <p className="login-foot">Authorized users only.</p>
      </div>
    </div>
  );
}
