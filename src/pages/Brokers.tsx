import { useMemo, useState } from 'react';
import { useDealDrawer } from '../components/Layout';
import { Check, Empty, Field, Modal, StageBadge, TextInput } from '../components/ui';
import { ledgerStatus, lineAmount } from '../lib/comp';
import { DEAD_STAGES, FUNDED_STAGES, isActiveStage } from '../lib/constants';
import { compact, downloadCsv, fmtDate, money } from '../lib/format';
import { useStore } from '../lib/store';
import type { Broker } from '../lib/types';

export function Brokers() {
  const { brokers, deals, lenders, isAdmin, compOf, paymentsOf } = useStore();
  const eligible = lenders.filter((l) => l.active && l.broker_eligible && l.broker_split_pct > 0).map((l) => `${l.name} ${l.broker_split_pct}%`).join(', ') || 'none';
  const [editing, setEditing] = useState<Partial<Broker> | null>(null);
  const [showInactive, setShowInactive] = useState(false);

  const rows = useMemo(() => brokers
    .filter((b) => showInactive || b.active)
    .map((b) => {
      const xs = deals.filter((d) => d.broker_id === b.id);
      const funded = xs.filter((d) => FUNDED_STAGES.has(d.stage));
      const decided = xs.filter((d) => FUNDED_STAGES.has(d.stage) || DEAD_STAGES.has(d.stage));
      let owed = 0, paid = 0;
      funded.forEach((d) => { const l = ledgerStatus(compOf(d), paymentsOf(d.id)); owed += l.owedToBroker; paid += l.brokerPaid; });
      const last = xs.map((d) => d.created_at).sort().pop();
      return {
        b, sent: xs.length, active: xs.filter((d) => isActiveStage(d.stage)).length, funded: funded.length,
        fundedAmt: funded.reduce((a, d) => a + lineAmount(d), 0),
        pull: decided.length ? (funded.length / decided.length) * 100 : null, owed, paid, last,
      };
    })
    .sort((a, b) => b.sent - a.sent || a.b.company.localeCompare(b.b.company)), [brokers, deals, showInactive, compOf, paymentsOf]);

  const exportCsv = () => downloadCsv('brokers.csv', [
    ['Company', 'Contact', 'Email', 'Phone', 'Agreement', 'W-9', 'Deals sent', 'Active', 'Funded', 'Pull-through %', 'Funded volume', ...(isAdmin ? ['Paid to date', 'Owed'] : []), 'Last deal'],
    ...rows.map((r) => [r.b.company, r.b.contact_name, r.b.email, r.b.phone, r.b.agreement_on_file ? 'Yes' : 'No', r.b.w9_on_file ? 'Yes' : 'No',
      r.sent, r.active, r.funded, r.pull == null ? '' : r.pull.toFixed(0), r.fundedAmt, ...(isAdmin ? [r.paid, r.owed] : []), r.last?.slice(0, 10) ?? '']),
  ]);

  return (
    <div>
      <div className="page-head">
        <div><h1>Brokers</h1><p className="muted">MCA shops and referral partners sending you deals</p></div>
        <div className="row-gap">
          <button className="btn" onClick={exportCsv}>Export CSV</button>
          {isAdmin && <button className="btn btn-primary" onClick={() => setEditing({ company: '', active: true, agreement_on_file: false, w9_on_file: false })}>+ Add broker</button>}
        </div>
      </div>
      <div className="toolbar"><label className="check"><input type="checkbox" checked={showInactive} onChange={(e) => setShowInactive(e.target.checked)} /><span>Show inactive</span></label></div>

      <div className="card table-card">
        {rows.length === 0 ? <Empty>No brokers yet. Add the MCA shops that send you deals.</Empty> : (
          <table className="table">
            <thead><tr>
              <th>Broker</th><th>Paperwork</th><th className="num">Sent</th><th className="num">Active</th><th className="num">Funded</th><th className="num">Pull-thru</th><th className="num">Funded $</th>
              {isAdmin && <><th className="num">Paid</th><th className="num">Owed</th></>}<th>Last deal</th>
            </tr></thead>
            <tbody>
              {rows.map((r) => (
                <tr key={r.b.id} className="clickable" onClick={() => setEditing(r.b)}>
                  <td><strong>{r.b.company}</strong>{!r.b.active && <span className="tag">inactive</span>}<div className="muted small">{[r.b.contact_name, r.b.phone].filter(Boolean).join(' · ')}</div></td>
                  <td>
                    <span className={`tag ${r.b.agreement_on_file ? 'tag-good' : 'tag-warn'}`}>Agreement {r.b.agreement_on_file ? '✓' : '✗'}</span>{' '}
                    <span className={`tag ${r.b.w9_on_file ? 'tag-good' : 'tag-warn'}`}>W-9 {r.b.w9_on_file ? '✓' : '✗'}</span>
                  </td>
                  <td className="num">{r.sent}</td><td className="num">{r.active}</td><td className="num">{r.funded}</td>
                  <td className="num">{r.pull == null ? '—' : `${r.pull.toFixed(0)}%`}</td>
                  <td className="num">{compact(r.fundedAmt)}</td>
                  {isAdmin && <><td className="num">{money(r.paid)}</td><td className={`num ${r.owed > 0 ? 'text-bad' : ''}`}>{money(r.owed)}</td></>}
                  <td className="muted small">{r.last ? fmtDate(r.last) : '—'}</td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </div>
      <p className="muted small">Referral comp is only calculated on business-purpose deals with a lender set to pay broker splits (currently: {eligible}). Consumer-purpose deals always show $0 to the broker.</p>

      {editing && <BrokerModal broker={editing} onClose={() => setEditing(null)} />}
    </div>
  );
}

function BrokerModal({ broker, onClose }: { broker: Partial<Broker>; onClose: () => void }) {
  const { isAdmin, saveBroker, deals, compOf, notify } = useStore();
  const drawer = useDealDrawer();
  const [b, setB] = useState<Partial<Broker>>(broker);
  const set = <K extends keyof Broker>(k: K) => (v: Broker[K]) => setB((x) => ({ ...x, [k]: v }));
  const theirDeals = broker.id ? deals.filter((d) => d.broker_id === broker.id).sort((a, b) => b.created_at.localeCompare(a.created_at)) : [];

  const save = async () => {
    if (!b.company?.trim()) { notify('Company name is required'); return; }
    await saveBroker({ ...b, company: b.company.trim() });
    notify('Broker saved');
    onClose();
  };

  return (
    <Modal title={broker.id ? broker.company! : 'Add broker'} onClose={onClose} width={720}
      footer={isAdmin ? <><button className="btn" onClick={onClose}>Cancel</button><button className="btn btn-primary" onClick={save}>Save</button></> : undefined}>
      <fieldset disabled={!isAdmin} className="plain">
        <div className="grid3">
          <Field label="Company *" span={2}><TextInput value={b.company} onChange={set('company') as any} autoFocus={!broker.id} /></Field>
          <Field label="Contact"><TextInput value={b.contact_name} onChange={set('contact_name')} /></Field>
          <Field label="Email"><TextInput type="email" value={b.email} onChange={set('email')} /></Field>
          <Field label="Phone"><TextInput type="tel" value={b.phone} onChange={set('phone')} /></Field>
          <Field label="Status"><Check checked={!!b.active} onChange={set('active')} label="Active" /></Field>
          <Field label="Paperwork" span={3}>
            <div className="row-gap">
              <Check checked={!!b.agreement_on_file} onChange={set('agreement_on_file')} label="Signed referral agreement on file" />
              <Check checked={!!b.w9_on_file} onChange={set('w9_on_file')} label="W-9 on file" />
            </div>
          </Field>
          <Field label="Notes" span={3}><textarea rows={3} value={b.notes ?? ''} onChange={(e) => set('notes')(e.target.value || null)} /></Field>
        </div>
      </fieldset>

      {broker.id && isAdmin && <PortalUsers brokerId={broker.id} company={broker.company!} />}

      {broker.id && (
        <>
          <h4 className="mt">Deals from {broker.company} ({theirDeals.length})</h4>
          {theirDeals.length === 0 ? <p className="muted">None yet.</p> : (
            <table className="table compact-table">
              <thead><tr><th>Borrower</th><th>Stage</th><th className="num">Line</th>{isAdmin && <th className="num">Broker share</th>}<th>Received</th></tr></thead>
              <tbody>{theirDeals.map((d) => (
                <tr key={d.id} className="clickable" onClick={() => { onClose(); drawer.open(d.id); }}>
                  <td>{d.borrower_name}{d.purpose === 'consumer' && <span className="muted small"> · consumer</span>}</td>
                  <td><StageBadge stage={d.stage} /></td>
                  <td className="num">{money(lineAmount(d))}</td>
                  {isAdmin && <td className="num">{money(compOf(d).broker)}</td>}
                  <td className="muted small">{fmtDate(d.created_at)}</td>
                </tr>
              ))}</tbody>
            </table>
          )}
        </>
      )}
    </Modal>
  );
}

function PortalUsers({ brokerId, company }: { brokerId: string; company: string }) {
  const { profiles, invite, updateProfile, demo, resetMfa, ask } = useStore();
  const users = profiles.filter((p) => p.role === 'broker' && p.broker_id === brokerId);
  const [name, setName] = useState('');
  const [email, setEmail] = useState('');
  const [busy, setBusy] = useState(false);
  return (
    <div className="portal-users">
      <h4 className="mt">Portal logins</h4>
      <p className="muted small">People at {company} who can sign in to submit deals and check status. They only ever see this company’s deals — never comp, offers, or your internal notes.</p>
      {users.length > 0 && (
        <table className="table compact-table">
          <tbody>{users.map((u) => (
            <tr key={u.id}>
              <td><strong>{u.full_name}</strong><div className="muted small">{u.email}</div></td>
              <td>{u.active ? <span className="tag tag-good">Active</span> : <span className="tag">Disabled</span>}</td>
              <td className="num nowrap">
                {!demo && u.active && <button className="link-btn small" style={{ marginRight: 12 }} onClick={async () => { if (await ask(`Reset two-factor for ${u.full_name ?? u.email}?`, { confirmLabel: 'Reset two-factor', danger: true })) await resetMfa(u.id, u.full_name ?? u.email ?? 'user'); }}>Reset 2FA</button>}
                <button className="link-btn small" onClick={() => updateProfile(u.id, { active: !u.active })}>{u.active ? 'Disable' : 'Re-enable'}</button>
              </td>
            </tr>
          ))}</tbody>
        </table>
      )}
      <div className="invite-row">
        <input placeholder="Name" value={name} onChange={(e) => setName(e.target.value)} />
        <input placeholder="Email" type="email" value={email} onChange={(e) => setEmail(e.target.value)} />
        <button className="btn" disabled={busy || !/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email)} onClick={async () => {
          setBusy(true);
          try { await invite({ email: email.trim(), full_name: name.trim() || null, role: 'broker', broker_id: brokerId }); setName(''); setEmail(''); } finally { setBusy(false); }
        }}>{busy ? 'Sending…' : 'Invite'}</button>
      </div>
      {demo && <p className="muted small">Demo: the invite is simulated — the new login appears in the “Viewing as” switcher.</p>}
    </div>
  );
}
