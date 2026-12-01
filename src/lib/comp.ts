import type { Deal, Lender, Payment, Profile } from './types';

export interface CompBreakdown {
  baseAmount: number;        // line amount used for comp
  bps: number | null;        // effective bps (null when manual)
  bpsSource: 'locked' | 'override' | 'business' | 'default' | 'manual' | 'none';
  gross: number;
  brokerPct: number;
  brokerEligible: boolean;
  brokerReason: string;      // human-readable reason for broker share / no share
  broker: number;
  loaPct: number;
  loa: number;
  net: number;
  locked: boolean;
}

const n = (v: number | null | undefined) => (typeof v === 'number' && isFinite(v) ? v : 0);

/** The line amount comp is calculated on: approved line once known, otherwise requested. */
export const lineAmount = (d: Pick<Deal, 'approved_amount' | 'requested_amount'>) =>
  n(d.approved_amount) || n(d.requested_amount);

/** Bps the deal would get from its lender right now (ignores lock/override). */
export function ruleBps(d: Pick<Deal, 'purpose'>, lender: Lender | undefined): number | null {
  if (!lender || lender.manual_comp) return null;
  if (d.purpose === 'business' && lender.business_bps != null) return n(lender.business_bps);
  return n(lender.default_bps);
}

/** Broker split % the rules allow for this deal right now (ignores lock). */
export function ruleBrokerPct(d: Pick<Deal, 'purpose' | 'broker_id'>, lender: Lender | undefined): { pct: number; reason: string } {
  if (!d.broker_id) return { pct: 0, reason: 'No referring broker' };
  if (!lender) return { pct: 0, reason: 'No lender selected' };
  if (!lender.broker_eligible || n(lender.broker_split_pct) <= 0)
    return { pct: 0, reason: `${lender.name} deals pay no broker referral comp` };
  if (d.purpose == null)
    return { pct: 0, reason: 'Loan purpose not set yet — broker split pending' };
  if (d.purpose !== 'business')
    return { pct: 0, reason: 'Consumer-purpose — no broker referral comp' };
  return { pct: n(lender.broker_split_pct), reason: `${lender.name} business-purpose: ${n(lender.broker_split_pct)}% split` };
}

export function computeComp(d: Deal, lender: Lender | undefined, loaProfile: Profile | undefined): CompBreakdown {
  const baseAmount = lineAmount(d);
  const locked = d.locked_bps != null || d.locked_broker_pct != null;

  // --- gross ---
  let bps: number | null = null;
  let bpsSource: CompBreakdown['bpsSource'] = 'none';
  let gross = 0;
  if (d.manual_gross_comp != null) {
    gross = n(d.manual_gross_comp);
    bpsSource = 'manual';
  } else if (d.locked_bps != null) {
    bps = n(d.locked_bps); bpsSource = 'locked';
  } else if (d.comp_bps_override != null) {
    bps = n(d.comp_bps_override); bpsSource = 'override';
  } else {
    const r = ruleBps(d, lender);
    if (r != null) {
      bps = r;
      bpsSource = d.purpose === 'business' && lender?.business_bps != null ? 'business' : 'default';
    } else if (lender?.manual_comp) {
      bpsSource = 'manual';
    }
  }
  if (bps != null) gross = (baseAmount * bps) / 10000;

  // --- broker --- (consumer-purpose is ALWAYS zero, even if a split was locked earlier)
  let brokerPct: number;
  let brokerReason: string;
  if (d.purpose !== 'business' && d.broker_id) {
    brokerPct = 0; brokerReason = d.purpose == null ? 'Loan purpose not set yet — broker split pending' : 'Consumer-purpose — no broker referral comp';
  } else if (d.locked_broker_pct != null) {
    brokerPct = d.broker_id ? n(d.locked_broker_pct) : 0;
    brokerReason = brokerPct > 0 ? `Locked at funding: ${brokerPct}% split` : (d.broker_id ? 'Locked at funding: no broker comp' : 'No referring broker');
  } else {
    const r = ruleBrokerPct(d, lender);
    brokerPct = r.pct; brokerReason = r.reason;
  }
  const broker = round2((gross * brokerPct) / 100);

  // --- LOA --- (% of what's left after the broker)
  const loaPct = d.locked_loa_pct != null ? n(d.locked_loa_pct) : n(loaProfile?.loa_split_pct);
  const loa = round2(((gross - broker) * loaPct) / 100);

  return {
    baseAmount, bps, bpsSource,
    gross: round2(gross),
    brokerPct, brokerEligible: brokerPct > 0, brokerReason, broker,
    loaPct, loa,
    net: round2(gross - broker - loa),
    locked,
  };
}

export interface LedgerStatus {
  received: number;
  brokerPaid: number;
  loaPaid: number;
  owedToMe: number;      // expected gross - received
  owedToBroker: number;  // broker share - paid (only once lender has paid, see brokerDue)
  brokerDue: number;     // broker share earned on comp actually received
  owedToLoa: number;
}

export function ledgerStatus(comp: CompBreakdown, payments: Payment[]): LedgerStatus {
  const sum = (k: Payment['kind']) => round2(payments.filter((p) => p.kind === k).reduce((a, p) => a + n(p.amount), 0));
  const received = sum('lender_received');
  const brokerPaid = sum('broker_paid');
  const loaPaid = sum('loa_paid');
  const owedToMe = Math.max(0, round2(comp.gross - received));
  const brokerDue = round2((received * comp.brokerPct) / 100);
  return {
    received, brokerPaid, loaPaid, owedToMe,
    brokerDue,
    owedToBroker: Math.max(0, round2(comp.broker - brokerPaid)),
    owedToLoa: Math.max(0, round2(comp.loa - loaPaid)),
  };
}

/** Values to snapshot when a deal funds, so later rule changes don't rewrite history. */
export function lockValues(d: Deal, lender: Lender | undefined, loa: Profile | undefined) {
  const c = computeComp({ ...d, locked_bps: null, locked_broker_pct: null, locked_loa_pct: null }, lender, loa);
  return {
    locked_bps: c.bps,
    locked_broker_pct: c.brokerPct,
    locked_loa_pct: c.loaPct,
  };
}

export const round2 = (v: number) => Math.round(v * 100) / 100;

export const cltv = (d: Pick<Deal, 'property_value' | 'existing_liens' | 'requested_amount' | 'approved_amount'>) => {
  const v = n(d.property_value);
  if (!v) return null;
  return ((n(d.existing_liens) + lineAmount(d)) / v) * 100;
};

/** Does this lender handle this purpose? (null purpose = undecided, always ok) */
export const lenderFitsPurpose = (lender: Pick<Lender, 'allowed_purpose'> | undefined, purpose: string | null | undefined) =>
  !lender || !purpose || lender.allowed_purpose === 'any' || lender.allowed_purpose === purpose;
