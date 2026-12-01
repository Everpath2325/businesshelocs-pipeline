import { useEffect, useState } from 'react';
import { MfaEnroll } from '../components/MfaScreens';
import { Check, Field, TextInput } from '../components/ui';
import { useStore } from '../lib/store';

export function Account() {
  const { me, demo, settings, updateMyPrefs, mfaStatus, mfaUnenroll, ask, notify } = useStore();
  const [name, setName] = useState<string | null>(me?.full_name ?? '');
  const [alerts, setAlerts] = useState<boolean>(me?.email_notifications !== false);
  const [factorId, setFactorId] = useState<string | null | undefined>(undefined);
  const [enrolling, setEnrolling] = useState(false);
  useEffect(() => { setName(me?.full_name ?? ''); setAlerts(me?.email_notifications !== false); }, [me?.full_name, me?.email_notifications]);
  useEffect(() => { mfaStatus().then((s) => setFactorId(s.factorId)).catch(() => setFactorId(null)); }, [mfaStatus]);

  const required = me?.role === 'broker' ? settings.require_broker_mfa === true : settings.require_staff_mfa !== false;
  const dirty = (name ?? '') !== (me?.full_name ?? '') || alerts !== (me?.email_notifications !== false);

  return (
    <div className="account">
      <div className="page-head"><div><h1>My account</h1><p className="muted">{me?.email}</p></div></div>

      <section className="card narrow-card">
        <div className="card-head"><h3>Profile</h3></div>
        <div className="grid2">
          <Field label="Display name"><TextInput value={name} onChange={setName} /></Field>
          <Field label="Email"><div className="readout readout-plain">{me?.email}</div></Field>
        </div>
        <div style={{ marginTop: 12 }}>
          <Check checked={alerts} onChange={setAlerts} label={me?.role === 'broker'
            ? 'Email me when there’s an update on one of my deals'
            : 'Email me about new broker submissions and broker messages on my deals'} />
        </div>
        {dirty && <div className="right"><button className="btn btn-primary" onClick={() => updateMyPrefs(name, alerts)}>Save</button></div>}
      </section>

      <section className="card narrow-card">
        <div className="card-head"><h3>Two-factor sign-in</h3>{factorId ? <span className="tag tag-good">On</span> : factorId === null ? <span className={`tag ${required ? 'tag-bad' : ''}`}>Off</span> : null}</div>
        {demo ? (
          <p className="muted small">Two-factor runs on the live site. In demo mode it’s treated as already set up.</p>
        ) : factorId === undefined ? <div className="spinner" /> : factorId ? (
          <>
            <p className="muted small">You’ll be asked for a code from your authenticator app each time you sign in.</p>
            <button className="btn" onClick={async () => {
              const msg = required
                ? 'Move two-factor to a new phone? This removes the current one. You’ll set up the new phone right away.'
                : 'Turn off two-factor? You can turn it back on any time.';
              if (await ask(msg, { confirmLabel: required ? 'Continue' : 'Turn off', danger: !required })) {
                try { await mfaUnenroll(factorId); } catch { /* toast already shown */ }
              }
            }}>{required ? 'Move to a new phone' : 'Turn off'}</button>
          </>
        ) : enrolling ? (
          <MfaEnroll onDone={() => { setEnrolling(false); notify('Two-factor is on'); }} onCancel={() => setEnrolling(false)} />
        ) : (
          <>
            <p className="muted small">Add a second step at sign-in using an authenticator app on your phone.{required ? ' Your account requires it.' : ''}</p>
            <button className="btn btn-primary" onClick={() => setEnrolling(true)}>Set up two-factor</button>
          </>
        )}
      </section>
    </div>
  );
}
