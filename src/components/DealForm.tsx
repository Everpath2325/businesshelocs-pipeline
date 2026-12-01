import { useStore } from '../lib/store';
import { FICO_BANDS, LOAN_TYPES } from '../lib/constants';
import { cltv, computeComp, lenderFitsPurpose } from '../lib/comp';
import { money, pct } from '../lib/format';
import type { Deal } from '../lib/types';
import { Field, NumInput, Select, TextInput } from './ui';

export function DealForm({ value, onChange, compact = false }: { value: Partial<Deal>; onChange: (patch: Partial<Deal>) => void; compact?: boolean }) {
  const { lenders, brokers, profiles, isAdmin, me } = useStore();
  const set = <K extends keyof Deal>(k: K) => (v: Deal[K]) => onChange({ [k]: v } as Partial<Deal>);
  const lender = lenders.find((l) => l.id === value.lender_id);
  const c = cltv(value as Deal);

  return (
    <div className="form-sections">
      <section>
        <h4>Borrower</h4>
        <div className="grid3">
          <Field label="Borrower name *"><TextInput value={value.borrower_name} onChange={set('borrower_name') as any} autoFocus={!compact} /></Field>
          <Field label="Business name"><TextInput value={value.business_name} onChange={set('business_name')} /></Field>
          <Field label="FICO band">
            <Select value={value.fico_band as string} onChange={set('fico_band')} placeholder="—" options={FICO_BANDS.map((f) => ({ value: f, label: f }))} />
          </Field>
          <Field label="Co-borrower"><TextInput value={value.co_borrower_name} onChange={set('co_borrower_name')} /></Field>
          <Field label="Phone"><TextInput value={value.borrower_phone} onChange={set('borrower_phone')} type="tel" /></Field>
          <Field label="Email"><TextInput value={value.borrower_email} onChange={set('borrower_email')} type="email" /></Field>
        </div>
      </section>

      <section>
        <h4>Routing</h4>
        <div className="grid3">
          <Field label="Referring broker">
            <Select value={value.broker_id} onChange={set('broker_id')} placeholder="Direct / no broker"
              options={brokers.filter((b) => b.active || b.id === value.broker_id).map((b) => ({ value: b.id, label: b.company }))} />
          </Field>
          <Field label="Lender / program" hint={!lenderFitsPurpose(lender, value.purpose) ? `${lender?.name} is ${lender?.allowed_purpose}-purpose only` : undefined}>
            <Select value={value.lender_id} onChange={(v) => {
                const l = lenders.find((x) => x.id === v);
                // Business-only / consumer-only lenders decide the purpose.
                onChange({ lender_id: v, ...(l && l.allowed_purpose !== 'any' ? { purpose: l.allowed_purpose } : {}) });
              }} placeholder="Not selected"
              options={lenders.filter((l) => l.active || l.id === value.lender_id).map((l) => ({ value: l.id, label: l.name }))} />
          </Field>
          <Field label="Loan type">
            <Select value={value.loan_type as string} onChange={set('loan_type')} placeholder="—" options={LOAN_TYPES.map((t) => ({ value: t, label: t }))} />
          </Field>
          <Field label="Loan purpose" hint={value.purpose === 'consumer' && value.broker_id ? 'Consumer-purpose: broker earns no referral comp' : !value.purpose ? 'Usually set by selecting an offer' : undefined}>
            <Select value={value.purpose} onChange={(v) => {
                // Switching purpose on a single-purpose lender swaps to that purpose's lender (e.g. Figure ⇄ Lit Financial).
                if (v && lender && !lenderFitsPurpose(lender, v)) {
                  const swap = lenders.find((l) => l.active && l.allowed_purpose === v);
                  if (swap) { onChange({ purpose: v, lender_id: swap.id }); return; }
                }
                onChange({ purpose: v });
              }} placeholder="Not set yet"
              options={[{ value: 'business', label: 'Business purpose' }, { value: 'consumer', label: 'Consumer purpose' }]} />
          </Field>
          <Field label="Occupancy">
            <Select value={value.occupancy} onChange={(v) => v && onChange({ occupancy: v })}
              options={[{ value: 'primary', label: 'Primary residence' }, { value: 'second', label: 'Second home' }, { value: 'investment', label: 'Investment' }]} />
          </Field>
          <Field label="Assigned LOA">
            <Select value={value.loa_id} onChange={set('loa_id')} placeholder="Unassigned" disabled={!isAdmin}
              options={profiles.filter((p) => p.active || p.id === value.loa_id).map((p) => ({ value: p.id, label: (p.full_name || p.email || 'User') + (p.id === me?.id ? ' (me)' : '') }))} />
          </Field>
        </div>
      </section>

      <section>
        <h4>Property & loan</h4>
        <div className="grid3">
          <Field label="Home address — street (borrower's residence, not business)" span={2}><TextInput value={value.property_address} onChange={set('property_address')} /></Field>
          <Field label="City"><TextInput value={value.property_city} onChange={set('property_city')} /></Field>
          <Field label="State"><TextInput value={value.property_state} onChange={set('property_state')} maxLength={2} /></Field>
          <Field label="ZIP"><TextInput value={value.property_zip} onChange={set('property_zip')} maxLength={10} /></Field>
          <Field label="Est. property value"><NumInput prefix="$" value={value.property_value} onChange={set('property_value')} /></Field>
          <Field label="Existing liens"><NumInput prefix="$" value={value.existing_liens} onChange={set('existing_liens')} /></Field>
          <Field label="Requested line"><NumInput prefix="$" value={value.requested_amount} onChange={set('requested_amount')} /></Field>
          <Field label="Approved line"><NumInput prefix="$" value={value.approved_amount} onChange={set('approved_amount')} /></Field>
          <Field label="Initial draw"><NumInput prefix="$" value={value.initial_draw} onChange={set('initial_draw')} /></Field>
          <Field label="Rate"><NumInput suffix="%" value={value.rate} onChange={set('rate')} /></Field>
          <Field label="CLTV (calculated)"><div className={`readout ${c != null && c > 85 ? 'readout-warn' : ''}`}>{pct(c, 1)}</div></Field>
        </div>
      </section>

      <section>
        <h4>Status</h4>
        <div className="grid3">
          <Field label="Next action" span={2}><TextInput value={value.next_action} onChange={set('next_action')} placeholder="e.g. Collect mortgage statement" /></Field>
          <Field label="Due"><TextInput type="date" value={value.next_action_due} onChange={set('next_action_due')} /></Field>
          <Field label="Lender loan #"><TextInput value={value.lender_loan_number} onChange={set('lender_loan_number')} /></Field>
          <Field label="Expected close"><TextInput type="date" value={value.expected_close} onChange={set('expected_close')} /></Field>
          <Field label="Funded date"><TextInput type="date" value={value.funded_date} onChange={set('funded_date')} /></Field>
          <Field label="Purpose of funds" span={3}><TextInput value={value.purpose_of_funds} onChange={set('purpose_of_funds')} placeholder="e.g. Equipment, working capital, pay off MCA" /></Field>
          {value.broker_notes != null && value.source === 'broker_portal' && (
            <Field label="Notes from broker (read-only)" span={3}><div className="readout readout-plain">{value.broker_notes}</div></Field>
          )}
          <Field label="Internal notes" span={3}>
            <textarea rows={3} value={value.notes ?? ''} onChange={(e) => onChange({ notes: e.target.value || null })} />
          </Field>
        </div>
      </section>

      {isAdmin && !compact && lender && (
        <CompPreview value={value} />
      )}
    </div>
  );
}

function CompPreview({ value }: { value: Partial<Deal> }) {
  const { lenders, profiles } = useStore();
  const lender = lenders.find((l) => l.id === value.lender_id);
  const loa = profiles.find((p) => p.id === value.loa_id);
  const c = computeComp({ docs: {}, ...value } as Deal, lender, loa);
  return (
    <div className="comp-preview">
      <div><span>Expected gross</span><strong>{lender?.manual_comp ? 'Enter on Comp tab' : money(c.gross)}</strong>{c.bps != null && <em>{c.bps} bps</em>}</div>
      <div><span>Broker share</span><strong>{money(c.broker)}</strong><em>{c.brokerReason}</em></div>
      <div><span>Your net</span><strong>{money(c.net)}</strong></div>
    </div>
  );
}
