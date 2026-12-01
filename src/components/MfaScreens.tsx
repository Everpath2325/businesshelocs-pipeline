import { useEffect, useRef, useState } from 'react';
import { useStore } from '../lib/store';
import type { MfaEnrollment } from '../lib/backend';

function CodeInput({ value, onChange, onSubmit, autoFocus = true }: { value: string; onChange: (v: string) => void; onSubmit: () => void; autoFocus?: boolean }) {
  return (
    <input
      className="code-input"
      inputMode="numeric"
      autoComplete="one-time-code"
      maxLength={6}
      placeholder="123456"
      autoFocus={autoFocus}
      aria-label="6-digit code from your authenticator app"
      value={value}
      onChange={(e) => onChange(e.target.value.replace(/\D/g, '').slice(0, 6))}
      onKeyDown={(e) => { if (e.key === 'Enter' && value.length === 6) onSubmit(); }}
    />
  );
}

/** Set up an authenticator app: scan the QR code, type the 6-digit code. */
export function MfaEnroll({ onDone, onCancel, intro }: { onDone?: () => void; onCancel?: () => void; intro?: string }) {
  const { mfaEnroll, mfaVerify } = useStore();
  const [enr, setEnr] = useState<MfaEnrollment | null>(null);
  const [code, setCode] = useState('');
  const [err, setErr] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [showSecret, setShowSecret] = useState(false);
  const started = useRef(false);

  useEffect(() => {
    if (started.current) return;
    started.current = true;
    mfaEnroll().then(setEnr).catch((e) => setErr(e?.message ?? String(e)));
  }, [mfaEnroll]);

  const verify = async () => {
    if (!enr || code.length !== 6) return;
    setBusy(true); setErr(null);
    try { await mfaVerify(enr.factorId, code); onDone?.(); }
    catch (e: any) { setErr(e?.message ?? String(e)); setCode(''); }
    finally { setBusy(false); }
  };

  return (
    <div className="mfa">
      <p className="muted">{intro ?? 'Use an authenticator app on your phone, like Google Authenticator, Microsoft Authenticator, 1Password or Authy.'}</p>
      <ol className="mfa-steps">
        <li>
          <strong>Scan this code</strong> with your authenticator app.
          <div className="qr-box">
            {enr ? <img src={enr.qrCode} alt="QR code for your authenticator app" width={184} height={184} /> : err ? null : <div className="spinner" />}
          </div>
          {enr && (
            <button className="link-btn small" onClick={() => setShowSecret((v) => !v)}>{showSecret ? 'Hide setup key' : 'Can’t scan? Enter a key instead'}</button>
          )}
          {enr && showSecret && <code className="secret">{enr.secret.replace(/(.{4})/g, '$1 ').trim()}</code>}
        </li>
        <li>
          <strong>Enter the 6-digit code</strong> the app shows.
          <div className="row-gap" style={{ marginTop: 8 }}>
            <CodeInput value={code} onChange={setCode} onSubmit={verify} autoFocus={false} />
            <button className="btn btn-primary" disabled={!enr || code.length !== 6 || busy} onClick={verify}>{busy ? 'Checking…' : 'Turn on two-factor'}</button>
          </div>
        </li>
      </ol>
      {err && <div className="banner banner-bad">{err}</div>}
      {onCancel && <button className="link-btn small" onClick={onCancel}>Cancel</button>}
    </div>
  );
}

/** Ask for the current 6-digit code. */
export function MfaChallenge({ factorId }: { factorId: string }) {
  const { mfaVerify } = useStore();
  const [code, setCode] = useState('');
  const [err, setErr] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const verify = async () => {
    if (code.length !== 6) return;
    setBusy(true); setErr(null);
    try { await mfaVerify(factorId, code); }
    catch (e: any) { setErr(e?.message ?? String(e)); setCode(''); }
    finally { setBusy(false); }
  };
  return (
    <div className="mfa">
      <p className="muted">Open your authenticator app and enter the 6-digit code for Business HELOCs.</p>
      <div className="row-gap">
        <CodeInput value={code} onChange={setCode} onSubmit={verify} />
        <button className="btn btn-primary" disabled={code.length !== 6 || busy} onClick={verify}>{busy ? 'Checking…' : 'Verify'}</button>
      </div>
      {err && <div className="banner banner-bad">{err}</div>}
      <p className="muted small">Lost your phone? Ask an admin to reset your two-factor, then sign in again to set it up on your new phone.</p>
    </div>
  );
}

/** Full-screen gate shown after sign-in until two-factor is passed (or set up). */
export function MfaGateScreen() {
  const { mfaGate, me, signOut } = useStore();
  if (!mfaGate) return null;
  return (
    <div className="login">
      <div className="login-card login-card-wide">
        <div className="brand brand-dark">
          <svg viewBox="0 0 32 32" width="34" height="34" aria-hidden><rect width="32" height="32" rx="7" fill="#0f3d3e" /><path d="M8 17l8-7 8 7v7H8z" fill="#f2c14e" /></svg>
          <div><strong>Business HELOCs</strong><span>Two-factor sign-in</span></div>
        </div>
        {mfaGate.mode === 'challenge' ? (
          <>
            <h2>Enter your code</h2>
            <MfaChallenge factorId={mfaGate.factorId!} />
          </>
        ) : (
          <>
            <h2>Set up two-factor sign-in</h2>
            <p className="muted small">This app holds borrower information, so {me?.role === 'broker' ? 'partner' : 'team'} accounts need a second step at sign-in. It takes about a minute, and you only do it once per phone.</p>
            <MfaEnroll />
          </>
        )}
        <div className="mfa-foot"><span className="muted small">Signed in as {me?.email}</span><button className="link-btn small" onClick={signOut}>Sign out</button></div>
      </div>
    </div>
  );
}
