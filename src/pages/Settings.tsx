import { useEffect, useState } from 'react';
import { Check, NumInput } from '../components/ui';
import { ImportDeals } from '../components/ImportDeals';
import type { AppSettings } from '../lib/types';
import { useStore } from '../lib/store';
import type { Lender, Profile } from '../lib/types';

const NEW_LENDER: Partial<Lender> = { name: '', default_bps: 125, business_bps: null, broker_eligible: false, broker_split_pct: 0, manual_comp: false, allowed_purpose: 'any', active: true };

export function Settings() {
  const { lenders, profiles, brokers, settings, me, demo, saveLender, updateProfile, updateSettings, notify, invite, resetMfa, ask } = useStore();
  const team = profiles.filter((p) => p.role !== 'broker');
  const brokerUsers = profiles.filter((p) => p.role === 'broker');

  return (
    <div className="settings">
      <div className="page-head"><div><h1>Settings</h1><p className="muted">Comp rules, team, and defaults</p></div></div>

      <section className="card">
        <div className="card-head"><h3>Lenders & comp rules</h3></div>
        <p className="muted small">Your comp = line amount × bps. “Handles” limits a lender to business- or consumer-purpose offers (Figure is business only; consumer Figure deals go through Lit Financial’s white label). “Business bps” is an optional different rate for business deals at lenders that do both. Broker split applies only to business-purpose deals at lenders marked “Broker eligible”. Funded deals keep the rate locked at funding.</p>
        <table className="table settings-table">
          <thead><tr><th>Lender / program</th><th>Handles</th><th>Standard bps</th><th>Business bps</th><th>Broker eligible</th><th>Broker split %</th><th>Manual $ comp</th><th>Active</th><th /></tr></thead>
          <tbody>
            {lenders.map((l) => <LenderRow key={l.id} lender={l} onSave={async (p) => { await saveLender(p); notify(`${p.name ?? l.name} saved`); }} />)}
            <LenderRow lender={NEW_LENDER} isNew
              onSave={async (p) => { await saveLender(p); notify('Lender added'); }} />
          </tbody>
        </table>
        <div className="example">
          <strong>Example:</strong> $150,000 Figure (business) offer → 400 bps = $6,000 gross → broker 50% = $3,000 → you net $3,000.
          Same borrower as a Lit Financial (consumer) offer → 125 bps = $1,875 gross → broker $0.
        </div>
      </section>

      <section className="card">
        <div className="card-head"><h3>Team</h3></div>
        <table className="table settings-table">
          <thead><tr><th>Name</th><th>Email</th><th>Role</th><th>LOA split %</th><th>Active</th><th /></tr></thead>
          <tbody>{team.map((p) => <ProfileRow key={p.id} p={p} isMe={p.id === me?.id} brokers={brokers} onSave={async (patch) => { await updateProfile(p.id, patch); notify('Saved'); }}
            onResetMfa={demo ? undefined : async () => { if (await ask(`Reset two-factor for ${p.full_name ?? p.email}? They’ll set it up again on their next sign-in.`, { confirmLabel: 'Reset two-factor', danger: true })) await resetMfa(p.id, p.full_name ?? p.email ?? 'user'); }} />)}</tbody>
        </table>
        <InviteTeam onInvite={invite} />
        {brokerUsers.length > 0 && <p className="muted small">{brokerUsers.length} broker portal login{brokerUsers.length > 1 ? 's' : ''} — manage those under Brokers → (company) → Portal logins.</p>}
        <p className="muted small">
          LOA split = % of your comp <em>after</em> the broker share, paid to the assigned LOA. Leave at 0 for no split. The rate is locked onto each deal when it funds.
        </p>
        <div className="howto">
          <strong>Roles:</strong> Admins see everything. LOAs see only deals assigned to them and never see comp or the ledger.
          Anyone who signs in without an invite shows up as <em>Pending</em> with no access until you give them a role here.{demo ? ' (Invites are simulated in demo mode.)' : ''}
        </div>
      </section>

      <SecuritySettings settings={settings} demo={demo} onSave={async (p) => { await updateSettings(p); notify('Security settings saved'); }} />
      <ImportDeals />
      <GeneralSettings settings={settings} onSave={async (p) => { await updateSettings(p); notify('Settings saved'); }} />
    </div>
  );
}

function LenderRow({ lender, onSave, isNew }: { lender: Partial<Lender>; onSave: (l: Partial<Lender>) => Promise<void>; isNew?: boolean }) {
  const [l, setL] = useState<Partial<Lender>>(lender);
  useEffect(() => setL(lender), [JSON.stringify(lender)]); // eslint-disable-line react-hooks/exhaustive-deps
  const dirty = JSON.stringify(l) !== JSON.stringify(lender);
  const set = <K extends keyof Lender>(k: K) => (v: Lender[K]) => setL((x) => ({ ...x, [k]: v }));
  return (
    <tr className={isNew ? 'new-row' : ''}>
      <td><input value={l.name ?? ''} placeholder={isNew ? 'Add a lender…' : ''} onChange={(e) => set('name')(e.target.value)} /></td>
      <td>
        <select value={l.allowed_purpose ?? 'any'} onChange={(e) => set('allowed_purpose')(e.target.value as Lender['allowed_purpose'])}>
          <option value="any">Both</option><option value="business">Business</option><option value="consumer">Consumer</option>
        </select>
      </td>
      <td><NumInput value={l.manual_comp ? null : l.default_bps} disabled={l.manual_comp} onChange={(v) => set('default_bps')(v ?? 0)} suffix="bps" /></td>
      <td><NumInput value={l.business_bps} disabled={l.manual_comp || l.allowed_purpose !== 'any'} onChange={set('business_bps')} suffix="bps" placeholder="same" /></td>
      <td><Check checked={!!l.broker_eligible} onChange={set('broker_eligible')} label="" /></td>
      <td><NumInput value={l.broker_split_pct} disabled={!l.broker_eligible} onChange={(v) => set('broker_split_pct')(v ?? 0)} suffix="%" /></td>
      <td><Check checked={!!l.manual_comp} onChange={set('manual_comp')} label="" /></td>
      <td><Check checked={!!l.active} onChange={set('active')} label="" /></td>
      <td>{dirty && <button className="btn btn-primary btn-sm" disabled={!l.name?.trim()} onClick={async () => { await onSave({ ...l, name: l.name!.trim() }); if (isNew) setL(lender); }}>{isNew ? 'Add' : 'Save'}</button>}</td>
    </tr>
  );
}

function InviteTeam({ onInvite }: { onInvite: (i: { email: string; full_name?: string | null; role: 'admin' | 'loa' }) => Promise<void> }) {
  const [name, setName] = useState('');
  const [email, setEmail] = useState('');
  const [role, setRole] = useState<'admin' | 'loa'>('loa');
  const [busy, setBusy] = useState(false);
  return (
    <div className="invite-row invite-team">
      <input placeholder="Name" value={name} onChange={(e) => setName(e.target.value)} />
      <input placeholder="Email to invite" type="email" value={email} onChange={(e) => setEmail(e.target.value)} />
      <select value={role} onChange={(e) => setRole(e.target.value as 'admin' | 'loa')}><option value="loa">LOA</option><option value="admin">Admin</option></select>
      <button className="btn btn-primary" disabled={busy || !/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email)} onClick={async () => {
        setBusy(true);
        try { await onInvite({ email: email.trim(), full_name: name.trim() || null, role }); setName(''); setEmail(''); } finally { setBusy(false); }
      }}>{busy ? 'Sending…' : 'Invite'}</button>
    </div>
  );
}

function ProfileRow({ p, isMe, onSave, brokers, onResetMfa }: { p: Profile; isMe: boolean; onSave: (patch: Partial<Profile>) => Promise<void>; brokers: { id: string; company: string }[]; onResetMfa?: () => void }) {
  const [x, setX] = useState(p);
  useEffect(() => setX(p), [JSON.stringify(p)]); // eslint-disable-line react-hooks/exhaustive-deps
  const dirty = JSON.stringify(x) !== JSON.stringify(p);
  return (
    <tr>
      <td><input value={x.full_name ?? ''} onChange={(e) => setX({ ...x, full_name: e.target.value })} /></td>
      <td className="muted small">{x.email}{x.role === 'pending' && <div><span className="tag tag-warn">Needs a role</span></div>}</td>
      <td>
        <select value={x.role} disabled={isMe} onChange={(e) => setX({ ...x, role: e.target.value as Profile['role'] })} title={isMe ? 'You can’t change your own role' : ''}>
          <option value="admin">Admin</option><option value="loa">LOA</option><option value="broker">Broker portal</option><option value="pending">Pending (no access)</option>
        </select>
        {x.role === 'broker' && (
          <select value={x.broker_id ?? ''} onChange={(e) => setX({ ...x, broker_id: e.target.value || null })} style={{ marginTop: 4 }}>
            <option value="">Which broker?</option>{brokers.map((b) => <option key={b.id} value={b.id}>{b.company}</option>)}
          </select>
        )}
      </td>
      <td><NumInput value={x.loa_split_pct} onChange={(v) => setX({ ...x, loa_split_pct: v ?? 0 })} suffix="%" /></td>
      <td><Check checked={x.active} onChange={(v) => setX({ ...x, active: v })} label="" /></td>
      <td className="nowrap">
        {dirty && <button className="btn btn-primary btn-sm" onClick={() => onSave({ full_name: x.full_name, role: x.role, broker_id: x.role === 'broker' ? x.broker_id : null, loa_split_pct: x.loa_split_pct, active: isMe ? true : x.active })}>Save</button>}
        {!dirty && !isMe && onResetMfa && x.role !== 'pending' && <button className="link-btn small" onClick={onResetMfa}>Reset 2FA</button>}
      </td>
    </tr>
  );
}

function GeneralSettings({ settings, onSave }: { settings: { stale_days: number; docs_template: string[] }; onSave: (p: { stale_days?: number; docs_template?: string[] }) => Promise<void> }) {
  const [stale, setStale] = useState<number | null>(settings.stale_days);
  const [docs, setDocs] = useState(settings.docs_template.join('\n'));
  useEffect(() => { setStale(settings.stale_days); setDocs(settings.docs_template.join('\n')); }, [settings.stale_days, settings.docs_template.join('\n')]); // eslint-disable-line react-hooks/exhaustive-deps
  const dirty = stale !== settings.stale_days || docs !== settings.docs_template.join('\n');
  return (
    <section className="card">
      <div className="card-head"><h3>Defaults</h3></div>
      <div className="grid2">
        <label className="field"><span className="field-label">Flag a deal as stale after (days without activity)</span>
          <NumInput value={stale} onChange={setStale} suffix="days" /></label>
        <label className="field"><span className="field-label">Docs checklist (one per line, applies to every deal)</span>
          <textarea rows={8} value={docs} onChange={(e) => setDocs(e.target.value)} /></label>
      </div>
      {dirty && <div className="right"><button className="btn btn-primary" onClick={() => onSave({ stale_days: Math.max(1, Math.round(stale ?? 5)), docs_template: docs.split('\n').map((s) => s.trim()).filter(Boolean) })}>Save defaults</button></div>}
    </section>
  );
}

function SecuritySettings({ settings, demo, onSave }: { settings: AppSettings; demo: boolean; onSave: (p: Partial<AppSettings>) => Promise<void> }) {
  const [staff, setStaff] = useState(settings.require_staff_mfa !== false);
  const [brokers, setBrokers] = useState(settings.require_broker_mfa === true);
  const [idle, setIdle] = useState<number | null>(settings.idle_minutes ?? 60);
  const key = JSON.stringify([settings.require_staff_mfa, settings.require_broker_mfa, settings.idle_minutes]);
  useEffect(() => { setStaff(settings.require_staff_mfa !== false); setBrokers(settings.require_broker_mfa === true); setIdle(settings.idle_minutes ?? 60); }, [key]); // eslint-disable-line react-hooks/exhaustive-deps
  const dirty = staff !== (settings.require_staff_mfa !== false) || brokers !== (settings.require_broker_mfa === true) || idle !== (settings.idle_minutes ?? 60);
  const idleOk = idle != null && idle >= 5 && idle <= 720;
  return (
    <section className="card">
      <div className="card-head"><h3>Security</h3></div>
      <div className="security-grid">
        <Check checked={staff} onChange={setStaff} label={<span><strong>Require two-factor for admins and LOAs</strong><br /><span className="muted small">Recommended. The FTC Safeguards Rule expects MFA on systems with customer information.</span></span>} />
        <Check checked={brokers} onChange={setBrokers} label={<span><strong>Require two-factor for broker logins</strong><br /><span className="muted small">Brokers can always turn it on for themselves under My account.</span></span>} />
        <label className="field idle-field"><span className="field-label">Sign people out after this many idle minutes</span>
          <NumInput value={idle} onChange={(v) => setIdle(v == null ? null : Math.round(v))} suffix="min" />
          {!idleOk && <span className="field-hint text-bad">Between 5 and 720 minutes</span>}
        </label>
      </div>
      {!staff && settings.require_staff_mfa !== false && <div className="banner banner-warn">Turning this off lets staff into borrower data with just an email link. Only do this temporarily.</div>}
      {demo && <p className="muted small">Two-factor and idle sign-out only run on the live site.</p>}
      {dirty && <div className="right"><button className="btn btn-primary" disabled={!idleOk} onClick={() => onSave({ require_staff_mfa: staff, require_broker_mfa: brokers, idle_minutes: idle! })}>Save security settings</button></div>}
    </section>
  );
}
