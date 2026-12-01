import { useEffect, useMemo, useState } from 'react';
import { useStore } from '../lib/store';
import { ALL_STAGES, FUNDED_STAGES, stageDef } from '../lib/constants';
import { cltv, ledgerStatus, lenderFitsPurpose } from '../lib/comp';
import { daysSince, fmtDate, fmtDateTime, money, money2, pct, today } from '../lib/format';
import type { ActivityType, Deal, PaymentKind } from '../lib/types';
import { DealForm } from './DealForm';
import { OffersTab } from './OffersTab';
import { ACCEPT_ATTR } from '../lib/applicationReader';
import { Check, Field, NumInput, PurposeBadge, Select, TextInput } from './ui';

type Tab = 'overview' | 'offers' | 'comp' | 'docs' | 'activity';

export function DealDrawer({ dealId, onClose, initialTab }: { dealId: string; onClose: () => void; initialTab?: Tab }) {
  const store = useStore();
  const { deals, isAdmin, settings, moveStage, updateDeal, deleteDeal, lenderOf, brokerOf, loaOf, compOf, ask, offersOf, filesOf, profiles } = store;
  const deal = deals.find((d) => d.id === dealId);
  const [tab, setTab] = useState<Tab>(initialTab ?? 'overview');
  const [draft, setDraft] = useState<Partial<Deal>>({});
  const dirty = Object.keys(draft).length > 0;

  useEffect(() => { setDraft({}); setTab(initialTab ?? 'overview'); }, [dealId, initialTab]);
  useEffect(() => {
    const k = (e: KeyboardEvent) => e.key === 'Escape' && !dirty && !store.pendingAsk && !document.querySelector('.overlay') && onClose();
    window.addEventListener('keydown', k);
    return () => window.removeEventListener('keydown', k);
  }, [dirty, onClose]);

  if (!deal) {
    return (
      <div className="drawer-wrap" onMouseDown={(e) => e.target === e.currentTarget && onClose()}>
        <aside className="drawer"><div className="drawer-head"><h2>Deal not found</h2><button className="icon-btn" onClick={onClose}>×</button></div>
          <div className="drawer-body"><p className="muted">It may have been deleted, or it isn’t assigned to you.</p></div></aside>
      </div>
    );
  }

  const merged = { ...deal, ...draft } as Deal;
  const lender = lenderOf(deal);
  const broker = brokerOf(deal);
  const loa = loaOf(deal);
  const comp = compOf(deal);
  const stale = !FUNDED_STAGES.has(deal.stage) && stageDef(deal.stage).group === 'active' && daysSince(deal.last_activity_at) >= settings.stale_days;
  const c = cltv(deal);

  const save = async () => { await updateDeal(deal.id, draft); setDraft({}); store.notify('Deal saved'); };
  const tryClose = async () => { if (dirty && !(await ask('Discard unsaved changes?', { confirmLabel: 'Discard', danger: true }))) return; onClose(); };

  return (
    <div className="drawer-wrap" onMouseDown={(e) => e.target === e.currentTarget && tryClose()}>
      <aside className="drawer" aria-label={`Deal: ${deal.borrower_name}`}>
        <div className="drawer-head">
          <div className="drawer-title">
            <h2>{deal.borrower_name}</h2>
            <div className="drawer-sub">
              {deal.business_name && <span>{deal.business_name}</span>}
              <PurposeBadge purpose={deal.purpose} />
              <span>{lender?.name ?? 'No lender'}</span>
              <span>{broker ? `via ${broker.company}` : 'Direct'}</span>
              {loa ? <span>LOA: {loa.full_name}</span> : <span className="tag tag-warn">Unassigned</span>}
              {deal.source === 'broker_portal' && <span className="tag tag-portal">Broker portal</span>}
              {filesOf(deal.id).length > 0 && <button className="link-btn small" onClick={() => setTab('docs')}>📎 Application</button>}
            </div>
          </div>
          <button className="icon-btn" onClick={tryClose} aria-label="Close">×</button>
        </div>

        <div className="drawer-stats">
          <div><span>Stage</span>
            <select className="stage-select" style={{ ['--c' as string]: stageDef(deal.stage).color }} value={deal.stage} onChange={(e) => moveStage(deal.id, e.target.value)}>
              {ALL_STAGES.map((s) => <option key={s.key} value={s.key}>{s.label}</option>)}
            </select>
          </div>
          <div><span>Line</span><strong>{money(deal.approved_amount ?? deal.requested_amount)}</strong>{!deal.approved_amount && deal.requested_amount ? <em>requested</em> : null}</div>
          <div><span>CLTV</span><strong className={c != null && c > 85 ? 'text-warn' : ''}>{pct(c, 1)}</strong></div>
          {isAdmin && <div><span>Your net</span><strong>{money(comp.net)}</strong><em>gross {money(comp.gross)}</em></div>}
          <div><span>Last activity</span><strong className={stale ? 'text-bad' : ''}>{daysSince(deal.last_activity_at) === 0 ? 'Today' : `${daysSince(deal.last_activity_at)}d ago`}</strong></div>
        </div>

        {deal.purpose === 'consumer' && deal.broker_id && (
          <div className="banner banner-info">Consumer-purpose deal referred by a broker — no referral comp will be calculated or owed.</div>
        )}
        {lender && !lenderFitsPurpose(lender, deal.purpose) && (
          <div className="banner banner-bad">{lender.name} only does {lender.allowed_purpose}-purpose loans, but this deal is marked {deal.purpose}. Change the lender or the purpose.</div>
        )}
        {stale && <div className="banner banner-warn">No activity in {daysSince(deal.last_activity_at)} days.</div>}
        {isAdmin && !deal.loa_id && (
          <div className="banner banner-info row-gap">
            <span>{deal.source === 'broker_portal' ? 'New from the broker portal — ' : ''}assign an LOA:</span>
            <select className="inline-select" value="" onChange={(e) => e.target.value && updateDeal(deal.id, { loa_id: e.target.value })}>
              <option value="">Choose…</option>
              {profiles.filter((p) => p.active && (p.role === 'admin' || p.role === 'loa')).map((p) => <option key={p.id} value={p.id}>{p.full_name}</option>)}
            </select>
          </div>
        )}

        <nav className="tabs">
          {(['overview', 'offers', ...(isAdmin ? ['comp'] : []), 'docs', 'activity'] as Tab[]).map((t) => (
            <button key={t} className={tab === t ? 'active' : ''} onClick={() => setTab(t)}>
              {t === 'overview' ? 'Overview' : t === 'offers' ? `Offers${offersOf(deal.id).length ? ` (${offersOf(deal.id).length})` : ''}` : t === 'comp' ? 'Comp & ledger' : t === 'docs' ? 'Docs & application' : 'Activity'}
            </button>
          ))}
        </nav>

        <div className="drawer-body">
          {tab === 'overview' && (
            <>
              {deal.source === 'broker_portal' && deal.broker_id && !FUNDED_STAGES.has(deal.stage) && (
                <div className="banner banner-info" style={{ marginTop: 0, marginBottom: 14 }}>{deal.purpose ? <>Submitted by the broker. Loan purpose is <strong>{deal.purpose}</strong> (from the selected offer). It decides whether the broker earns a referral split.</> : <>Submitted by the broker. <strong>Loan purpose isn’t set yet.</strong> Add offers and mark each one business or consumer. Selecting an offer sets the deal’s purpose and lender.</>}</div>
              )}
              <DealForm value={merged} onChange={(p) => setDraft((d) => ({ ...d, ...p }))} compact />
              {isAdmin && (
                <div className="danger-zone">
                  <button className="btn btn-danger-ghost" onClick={async () => {
                    if (await ask(`Delete ${deal.borrower_name}'s deal, its activity and ledger entries? This can't be undone.`, { confirmLabel: 'Delete deal', danger: true })) { await deleteDeal(deal.id); onClose(); }
                  }}>Delete deal</button>
                </div>
              )}
            </>
          )}
          {tab === 'offers' && <OffersTab deal={deal} />}
          {tab === 'comp' && isAdmin && <CompTab deal={deal} />}
          {tab === 'docs' && <DocsTab deal={deal} />}
          {tab === 'activity' && <ActivityTab dealId={deal.id} hasBroker={!!deal.broker_id} />}
        </div>

        {dirty && tab === 'overview' && (
          <div className="drawer-foot">
            <span className="muted">Unsaved changes</span>
            <button className="btn" onClick={() => setDraft({})}>Discard</button>
            <button className="btn btn-primary" onClick={save}>Save changes</button>
          </div>
        )}
      </aside>
    </div>
  );
}

// ---------------------------------------------------------------- Comp tab
function CompTab({ deal }: { deal: Deal }) {
  const { compOf, lenderOf, brokerOf, paymentsOf, updateDeal, relockComp, addPayment, deletePayment, ask } = useStore();
  const comp = compOf(deal);
  const lender = lenderOf(deal);
  const broker = brokerOf(deal);
  const pays = paymentsOf(deal.id).sort((a, b) => a.paid_on.localeCompare(b.paid_on));
  const led = ledgerStatus(comp, pays);
  const funded = FUNDED_STAGES.has(deal.stage);

  const [kind, setKind] = useState<PaymentKind>(led.owedToMe <= 0.009 && led.owedToBroker > 0.009 ? 'broker_paid' : 'lender_received');
  const suggested = kind === 'lender_received' ? led.owedToMe : kind === 'broker_paid' ? led.owedToBroker : led.owedToLoa;
  const [amount, setAmount] = useState<number | null>(suggested || null);
  const [paidOn, setPaidOn] = useState<string | null>(today());
  const [method, setMethod] = useState<string | null>('ACH');
  const [reference, setReference] = useState<string | null>(null);
  useEffect(() => { setAmount(suggested || null); }, [kind, suggested]);

  const sourceLabel = {
    locked: 'locked at funding', override: 'deal override', business: `${lender?.name} business-purpose rate`,
    default: `${lender?.name} standard rate`, manual: 'manual amount', none: 'no lender selected',
  }[comp.bpsSource];

  const brokerWarn = broker && comp.broker > 0 && (!broker.w9_on_file || !broker.agreement_on_file);

  return (
    <div className="comp-tab">
      <div className="comp-calc">
        <div className="calc-row"><span>Line amount</span><strong>{money(comp.baseAmount)}</strong><em>{deal.approved_amount ? 'approved' : 'requested'}</em></div>
        <div className="calc-row"><span>× Comp rate</span><strong>{comp.bps != null ? `${comp.bps} bps` : '—'}</strong><em>{sourceLabel}</em></div>
        <div className="calc-row total"><span>= Expected gross</span><strong>{money2(comp.gross)}</strong></div>
        <div className="calc-row"><span>− Broker share</span><strong>{money2(comp.broker)}</strong><em>{comp.brokerReason}</em></div>
        {comp.loaPct > 0 && <div className="calc-row"><span>− LOA split ({comp.loaPct}%)</span><strong>{money2(comp.loa)}</strong></div>}
        <div className="calc-row total net"><span>= Your net</span><strong>{money2(comp.net)}</strong></div>
      </div>

      <div className="grid3 comp-overrides">
        {lender?.manual_comp || deal.manual_gross_comp != null ? (
          <Field label="Gross comp ($, manual)" hint="One-off deals: enter what you'll be paid">
            <NumInput prefix="$" value={deal.manual_gross_comp} onChange={(v) => updateDeal(deal.id, { manual_gross_comp: v })} />
          </Field>
        ) : (
          <Field label="Bps override" hint={comp.locked ? 'Locked — re-lock to apply' : 'Blank = use lender rule'}>
            <NumInput suffix="bps" value={deal.comp_bps_override} onChange={(v) => updateDeal(deal.id, { comp_bps_override: v })} />
          </Field>
        )}
        <Field label="Comp status">
          <div className="readout">{comp.locked ? '🔒 Locked at funding' : funded ? 'Funded (not locked)' : 'Live — follows lender rules'}</div>
        </Field>
        <Field label=" ">
          {comp.locked
            ? <button className="btn" onClick={async () => (await ask('Recalculate and re-lock comp using the current lender rules and this deal’s fields?', { confirmLabel: 'Re-lock' })) && relockComp(deal.id)}>Re-lock with current rules</button>
            : !lender?.manual_comp && deal.manual_gross_comp == null
              ? <button className="btn btn-ghost" onClick={() => updateDeal(deal.id, { manual_gross_comp: comp.gross })}>Switch to manual $</button>
              : deal.manual_gross_comp != null && !lender?.manual_comp
                ? <button className="btn btn-ghost" onClick={() => updateDeal(deal.id, { manual_gross_comp: null })}>Back to bps rule</button>
                : <span />}
        </Field>
      </div>

      <h4>Ledger</h4>
      <div className="ledger-summary">
        <div><span>Received from lender</span><strong>{money2(led.received)}</strong><em>{led.owedToMe > 0 ? `${money2(led.owedToMe)} outstanding` : comp.gross > 0 ? 'paid in full' : ''}</em></div>
        <div><span>Paid to broker</span><strong>{money2(led.brokerPaid)}</strong><em>{comp.broker > 0 ? (led.owedToBroker > 0 ? `${money2(led.owedToBroker)} owed` : 'paid in full') : 'n/a'}</em></div>
        {comp.loaPct > 0 && <div><span>Paid to LOA</span><strong>{money2(led.loaPaid)}</strong><em>{led.owedToLoa > 0 ? `${money2(led.owedToLoa)} owed` : 'paid'}</em></div>}
      </div>
      {brokerWarn && (
        <div className="banner banner-warn">
          {broker!.company} is missing {[!broker!.agreement_on_file && 'a signed referral agreement', !broker!.w9_on_file && 'a W-9'].filter(Boolean).join(' and ')} — collect before paying.
        </div>
      )}

      {pays.length > 0 && (
        <table className="table compact-table">
          <thead><tr><th>Date</th><th>Type</th><th className="num">Amount</th><th>Method</th><th>Ref</th><th /></tr></thead>
          <tbody>
            {pays.map((p) => (
              <tr key={p.id}>
                <td>{fmtDate(p.paid_on)}</td>
                <td>{p.kind === 'lender_received' ? 'Received from lender' : p.kind === 'broker_paid' ? 'Paid broker' : 'Paid LOA'}</td>
                <td className={`num ${p.kind === 'lender_received' ? 'text-good' : ''}`}>{p.kind === 'lender_received' ? '+' : '−'}{money2(p.amount)}</td>
                <td>{p.method ?? '—'}</td>
                <td>{p.reference ?? '—'}</td>
                <td><button className="link-btn" onClick={async () => (await ask('Remove this ledger entry?', { confirmLabel: 'Remove', danger: true })) && deletePayment(p.id)}>Remove</button></td>
              </tr>
            ))}
          </tbody>
        </table>
      )}

      <div className="add-payment">
        <Field label="Record">
          <Select value={kind} onChange={(v) => v && setKind(v)} options={[
            { value: 'lender_received', label: 'Comp received from lender' },
            ...(comp.broker > 0 || led.brokerPaid > 0 ? [{ value: 'broker_paid' as PaymentKind, label: 'Payment to broker' }] : []),
            ...(comp.loaPct > 0 ? [{ value: 'loa_paid' as PaymentKind, label: 'Payment to LOA' }] : []),
          ]} />
        </Field>
        <Field label="Amount"><NumInput prefix="$" value={amount} onChange={setAmount} /></Field>
        <Field label="Date"><TextInput type="date" value={paidOn} onChange={setPaidOn} /></Field>
        <Field label="Method"><Select value={method} onChange={setMethod} options={['ACH', 'Wire', 'Check', 'Zelle', 'Other'].map((m) => ({ value: m, label: m }))} /></Field>
        <Field label="Reference"><TextInput value={reference} onChange={setReference} placeholder="Stmt #, check #" /></Field>
        <button className="btn btn-primary" disabled={!amount || !paidOn} onClick={async () => {
          await addPayment({ deal_id: deal.id, kind, amount: amount!, paid_on: paidOn!, method, reference });
          setReference(null);
        }}>Add</button>
      </div>
      {!funded && <p className="muted small">Comp is calculated live until the deal moves to Funded, then it’s locked so later rate changes don’t rewrite history.</p>}
    </div>
  );
}

// ---------------------------------------------------------------- Docs tab
function DocsTab({ deal }: { deal: Deal }) {
  const { settings, updateDeal, filesOf, attachFile, openFile, profiles, isAdmin, deleteFile, ask } = useStore();
  const files = filesOf(deal.id);
  const [uploading, setUploading] = useState(false);
  const [extra, setExtra] = useState('');
  const items = useMemo(() => Array.from(new Set([...settings.docs_template, ...Object.keys(deal.docs ?? {})])), [settings.docs_template, deal.docs]);
  const done = items.filter((i) => deal.docs?.[i]).length;
  const toggle = (k: string, v: boolean) => updateDeal(deal.id, { docs: { ...(deal.docs ?? {}), [k]: v } });
  return (
    <div>
      <h4>Application</h4>
      <div className="file-list">
        {files.length === 0 && <p className="muted small">No application on file yet.</p>}
        {files.map((f) => (
          <div key={f.id} className="file-row">
            <span className="file-icon">📄</span>
            <div><strong>{f.file_name}</strong><div className="muted small">Uploaded {fmtDateTime(f.created_at)}{f.uploaded_by ? ` by ${profiles.find((p) => p.id === f.uploaded_by)?.full_name ?? 'broker'}` : ''}</div></div>
            <div className="row-gap">
              <button className="btn btn-sm" onClick={() => openFile(f.storage_path)}>Open</button>
              {isAdmin && <button className="btn btn-sm btn-danger-ghost" onClick={async () => { if (await ask(`Permanently delete ${f.file_name}? This removes the file from storage and can’t be undone.`, { confirmLabel: 'Delete file', danger: true })) await deleteFile(f.id); }}>Delete</button>}
            </div>
          </div>
        ))}
        <label className={`btn btn-sm upload-btn ${uploading ? 'disabled' : ''}`}>
          {uploading ? 'Uploading…' : '+ Upload application'}
          <input type="file" accept={ACCEPT_ATTR} hidden disabled={uploading} onChange={async (e) => {
            const f = e.target.files?.[0]; e.target.value = '';
            if (!f) return;
            setUploading(true);
            try { await attachFile(deal.id, f); } finally { setUploading(false); }
          }} />
        </label>
      </div>
      <p className="muted small">Applications are stored in a private bucket. Links expire after two minutes; only admins, the assigned LOA and the submitting broker can open them.</p>

      <h4 className="mt">Checklist</h4>
      <div className="progress"><div style={{ width: `${items.length ? (done / items.length) * 100 : 0}%` }} /></div>
      <p className="muted small">{done} of {items.length} collected</p>
      <div className="checklist">
        {items.map((i) => <Check key={i} checked={!!deal.docs?.[i]} onChange={(v) => toggle(i, v)} label={i} />)}
      </div>
      <div className="inline-add">
        <input placeholder="Add a doc for this deal…" value={extra} onChange={(e) => setExtra(e.target.value)}
          onKeyDown={(e) => { if (e.key === 'Enter' && extra.trim()) { toggle(extra.trim(), false); setExtra(''); } }} />
        <button className="btn" disabled={!extra.trim()} onClick={() => { toggle(extra.trim(), false); setExtra(''); }}>Add</button>
      </div>
      <p className="muted small">Track what’s collected here. Keep supporting docs (IDs, statements, credit) in the lender portal — this app stores only the application itself.</p>
    </div>
  );
}

// ---------------------------------------------------------------- Activity tab
function ActivityTab({ dealId, hasBroker }: { dealId: string; hasBroker: boolean }) {
  const { activitiesOf, addActivity, profiles } = useStore();
  const [type, setType] = useState<ActivityType>('note');
  const [body, setBody] = useState('');
  const [share, setShare] = useState(false);
  const list = activitiesOf(dealId);
  const who = (id: string | null) => {
    const p = profiles.find((x) => x.id === id);
    return p ? `${p.full_name}${p.role === 'broker' ? ' (broker)' : ''}` : 'System';
  };
  const submit = async () => { if (!body.trim()) return; await addActivity(dealId, type, body.trim(), share && hasBroker ? 'broker' : 'internal'); setBody(''); setShare(false); };
  return (
    <div>
      <div className="activity-compose">
        <div className="seg">
          {(['note', 'call', 'email'] as ActivityType[]).map((t) => (
            <button key={t} className={type === t ? 'active' : ''} onClick={() => setType(t)}>{t[0].toUpperCase() + t.slice(1)}</button>
          ))}
        </div>
        <textarea rows={3} value={body} placeholder={type === 'call' ? 'Call summary…' : type === 'email' ? 'Email summary…' : 'Add a note…'}
          onChange={(e) => setBody(e.target.value)} onKeyDown={(e) => { if (e.key === 'Enter' && (e.metaKey || e.ctrlKey)) submit(); }} />
        <div className="compose-foot">
          {hasBroker ? <Check checked={share} onChange={setShare} label="Share with broker (they’ll see this in their portal)" /> : <span />}
          <button className="btn btn-primary" disabled={!body.trim()} onClick={submit}>{share && hasBroker ? 'Post & share' : `Log ${type}`}</button>
        </div>
      </div>
      <ol className="timeline">
        {list.map((a) => (
          <li key={a.id} className={`tl-${a.type}`}>
            <div className="tl-dot" />
            <div className="tl-body">
              <div className="tl-meta"><strong>{a.type === 'system' && !a.user_id ? 'System' : who(a.user_id)}</strong> · {a.type} · {fmtDateTime(a.created_at)}{a.visibility === 'broker' && <span className="tag tag-portal">Visible to broker</span>}</div>
              <div className="tl-text">{a.body}</div>
            </div>
          </li>
        ))}
      </ol>
    </div>
  );
}
