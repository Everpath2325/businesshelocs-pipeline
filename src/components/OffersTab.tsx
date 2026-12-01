import { useState } from 'react';
import { computeComp, lenderFitsPurpose } from '../lib/comp';
import { OFFER_STATUSES } from '../lib/constants';
import { daysUntil, fmtDate, money } from '../lib/format';
import { useStore } from '../lib/store';
import type { Deal, Lender, Offer, OfferStatus, Purpose } from '../lib/types';
import { Empty, Field, NumInput, PurposeBadge, Select, TextInput } from './ui';

const blank = (dealId: string, purpose: Purpose, lenderId: string | null): Partial<Offer> => ({
  deal_id: dealId, lender_id: lenderId, purpose, status: 'offered', line_amount: null, initial_draw: null, rate: null,
  term_months: null, fees: null, lender_ref: null, expires_on: null, notes: null,
});

export function OffersTab({ deal }: { deal: Deal }) {
  const { offersOf, lenders, lenderOf, loaOf, isAdmin, saveOffer, deleteOffer, selectOffer, unselectOffer, ask } = useStore();
  const offers = offersOf(deal.id);
  const [editing, setEditing] = useState<Partial<Offer> | null>(null);

  // What you'd earn on each offer if it were selected (same rules as the deal).
  const compFor = (o: Offer) => computeComp(
    { ...deal, purpose: o.purpose ?? deal.purpose, lender_id: o.lender_id, approved_amount: o.line_amount, comp_bps_override: null, locked_bps: null, locked_broker_pct: null, locked_loa_pct: null },
    lenderOf(o), loaOf(deal),
  );
  const live = offers.filter((o) => o.status !== 'declined' && o.status !== 'expired');
  const bestNet = isAdmin && live.length > 1 ? Math.max(...live.map((o) => compFor(o).net)) : null;

  return (
    <div className="offers-tab">
      <div className="offers-head">
        <p className="muted small">Track every lender’s offer on this deal and mark each one <strong>business</strong> or <strong>consumer</strong> purpose. <strong>Select</strong> one to make it the deal’s purpose, lender, line amount and rate. Comp and any broker split follow the selected offer.</p>
        {!editing && <button className="btn btn-primary" onClick={() => {
          const purpose: Purpose = deal.purpose ?? 'business';
          const fits = lenders.filter((l) => l.active && lenderFitsPurpose(l, purpose));
          setEditing(blank(deal.id, purpose, (fits.find((l) => !offers.some((o) => o.lender_id === l.id)) ?? fits[0])?.id ?? null));
        }}>+ Add offer</button>}
      </div>

      {editing && <OfferForm offer={editing} onCancel={() => setEditing(null)} onSave={async (o) => { await saveOffer(o); setEditing(null); }} />}

      {offers.length === 0 && !editing ? <Empty>No offers yet. Add one for each lender you’ve submitted to.</Empty> : (
        <div className="offer-cards">
          {offers.map((o) => {
            const c = compFor(o);
            const selected = deal.selected_offer_id === o.id || o.status === 'selected';
            const expiring = o.expires_on && o.status !== 'declined' && o.status !== 'expired' ? daysUntil(o.expires_on) : null;
            const lender = lenderOf(o);
            return (
              <div key={o.id} className={`offer-card ${selected ? 'offer-selected' : ''} ${o.status === 'declined' || o.status === 'expired' ? 'offer-dead' : ''}`}>
                <div className="oc-head">
                  <div>
                    <strong>{lender?.name ?? 'Lender'}</strong>
                    <PurposeBadge purpose={o.purpose} />
                    <span className={`tag offer-${o.status}`}>{OFFER_STATUSES.find((s) => s.key === o.status)?.label}</span>
                    {bestNet != null && c.net === bestNet && !selected && <span className="tag tag-good">Best for you</span>}
                  </div>
                  <div className="oc-actions">
                    {selected
                      ? <button className="btn btn-sm" onClick={() => unselectOffer(o.id)}>Unselect</button>
                      : <button className="btn btn-sm btn-primary" disabled={o.status === 'declined' || o.status === 'expired' || !o.line_amount} title={!o.line_amount ? 'Add a line amount first' : ''} onClick={() => selectOffer(o.id)}>Select</button>}
                    <button className="btn btn-sm btn-ghost" onClick={() => setEditing(o)}>Edit</button>
                    <button className="btn btn-sm btn-ghost" onClick={async () => (await ask(`Remove the ${lender?.name ?? ''} offer?`, { confirmLabel: 'Remove', danger: true })) && deleteOffer(o.id)}>✕</button>
                  </div>
                </div>
                <div className="oc-grid">
                  <div><span>Line</span><strong>{money(o.line_amount)}</strong></div>
                  <div><span>Initial draw</span><strong>{money(o.initial_draw)}</strong></div>
                  <div><span>Rate</span><strong>{o.rate != null ? `${o.rate}%` : '—'}</strong></div>
                  <div><span>Term</span><strong>{o.term_months ? `${Math.round(o.term_months / 12 * 10) / 10} yr` : '—'}</strong></div>
                  <div><span>Orig. fee</span><strong>{o.fees != null ? `${o.fees}%` : '—'}</strong></div>
                  <div><span>Expires</span><strong className={expiring != null && expiring <= 3 ? 'text-warn' : ''}>{o.expires_on ? `${fmtDate(o.expires_on)}${expiring != null && expiring < 0 ? ' (past)' : ''}` : '—'}</strong></div>
                  {isAdmin && <>
                    <div><span>Broker split</span><strong className="small-strong">{c.brokerPct ? `${c.brokerPct}%` : 'None'}</strong></div>
                    <div><span>Your gross</span><strong>{lender?.manual_comp ? 'manual' : money(c.gross)}</strong>{c.bps != null && <em>{c.bps} bps</em>}</div>
                    <div><span>Broker share</span><strong>{money(c.broker)}</strong></div>
                    <div><span>Your net</span><strong className="text-good">{lender?.manual_comp ? '—' : money(c.net)}</strong></div>
                  </>}
                </div>
                {(o.notes || o.lender_ref) && <div className="oc-notes muted small">{o.lender_ref && <span>Ref {o.lender_ref}. </span>}{o.notes}</div>}
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}

const purposeNote = (l: Lender | undefined) =>
  !l ? undefined : l.allowed_purpose === 'business' ? 'Business-purpose only' : l.allowed_purpose === 'consumer' ? 'Consumer-purpose only' : undefined;

function OfferForm({ offer, onSave, onCancel }: { offer: Partial<Offer>; onSave: (o: Partial<Offer>) => Promise<void>; onCancel: () => void }) {
  const { lenders } = useStore();
  const [o, setO] = useState<Partial<Offer>>(offer);
  const set = <K extends keyof Offer>(k: K) => (v: Offer[K]) => setO((x) => ({ ...x, [k]: v }));
  const [saving, setSaving] = useState(false);
  return (
    <div className="offer-form">
      <div className="grid3">
        <Field label="Loan purpose" hint={o.purpose === 'consumer' ? 'Consumer: no broker referral split' : 'Business: broker split applies where the lender pays one'}>
          <Select value={o.purpose ?? null} onChange={(v) => {
            const purpose = (v ?? 'business') as Purpose;
            const current = lenders.find((l) => l.id === o.lender_id);
            const next = lenderFitsPurpose(current, purpose) ? o.lender_id : lenders.find((l) => l.active && lenderFitsPurpose(l, purpose))?.id ?? null;
            setO((x) => ({ ...x, purpose, lender_id: next }));
          }} options={[{ value: 'business', label: 'Business purpose' }, { value: 'consumer', label: 'Consumer purpose' }]} />
        </Field>
        <Field label="Lender" hint={purposeNote(lenders.find((l) => l.id === o.lender_id))}>
          <Select value={o.lender_id} onChange={(v) => {
            const l = lenders.find((x) => x.id === v);
            setO((x) => ({ ...x, lender_id: v, ...(l && l.allowed_purpose !== 'any' ? { purpose: l.allowed_purpose } : {}) }));
          }} options={lenders.filter((l) => (l.active && lenderFitsPurpose(l, o.purpose)) || l.id === o.lender_id).map((l) => ({ value: l.id, label: l.name }))} />
        </Field>
        <Field label="Status">
          <Select value={o.status as OfferStatus} onChange={(v) => v && set('status')(v)} options={OFFER_STATUSES.filter((s) => s.key !== 'selected' || o.status === 'selected').map((s) => ({ value: s.key as OfferStatus, label: s.label }))} />
        </Field>
        <Field label="Lender ref / loan #"><TextInput value={o.lender_ref} onChange={set('lender_ref')} /></Field>
        <Field label="Line amount"><NumInput prefix="$" value={o.line_amount} onChange={set('line_amount')} /></Field>
        <Field label="Initial draw"><NumInput prefix="$" value={o.initial_draw} onChange={set('initial_draw')} /></Field>
        <Field label="Rate"><NumInput suffix="%" value={o.rate} onChange={set('rate')} /></Field>
        <Field label="Term"><NumInput suffix="months" value={o.term_months} onChange={(v) => set('term_months')(v == null ? null : Math.round(v))} /></Field>
        <Field label="Origination fee"><NumInput suffix="%" value={o.fees} onChange={set('fees')} /></Field>
        <Field label="Offer expires"><TextInput type="date" value={o.expires_on} onChange={set('expires_on')} /></Field>
        <Field label="Notes" span={3}><TextInput value={o.notes} onChange={set('notes')} placeholder="Conditions, draw rules, anything worth comparing" /></Field>
      </div>
      <div className="right row-gap">
        <button className="btn" onClick={onCancel}>Cancel</button>
        <button className="btn btn-primary" disabled={!o.lender_id || saving} onClick={async () => { setSaving(true); try { await onSave(o); } finally { setSaving(false); } }}>{o.id ? 'Save offer' : 'Add offer'}</button>
      </div>
    </div>
  );
}
