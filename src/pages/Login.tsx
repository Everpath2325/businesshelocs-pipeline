import { useState } from 'react';
import { supabase } from '../lib/backend';
import { rememberReturnPath, takeIdleNotice } from '../lib/store';

export function Login() {
  const [email, setEmail] = useState('');
  const [sent, setSent] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [idle] = useState(() => takeIdleNotice());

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
          <form onSubmit={send}>
            <h2>Sign in</h2>
            <p className="muted">Team members and partners only. We’ll email you a one-time sign-in link.</p>
            {idle && <div className="banner banner-info">You were signed out after {idle} minutes of inactivity.</div>}
            <label className="field"><span className="field-label">Work email</span>
              <input type="email" required autoFocus value={email} onChange={(e) => setEmail(e.target.value)} placeholder="you@company.com" />
            </label>
            {err && <div className="banner banner-bad">{err}</div>}
            <button className="btn btn-primary btn-block" disabled={busy}>{busy ? 'Sending…' : 'Email me a sign-in link'}</button>
          </form>
        )}
        <p className="login-foot">Authorized users only.</p>
      </div>
    </div>
  );
}
