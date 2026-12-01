// Run: npm test  — sanity checks for the comp rules.
import { computeComp, ledgerStatus, lockValues } from '../src/lib/comp';
import { buildSeed } from '../src/lib/seed';
import type { Deal, Lender, Profile } from '../src/lib/types';

const seed = buildSeed();
const L = (id: string) => (seed.lenders as Lender[]).find((l) => l.id === id)!;
const base = (seed.deals as Deal[])[0];
const deal = (p: Partial<Deal>): Deal => ({ ...base, locked_bps: null, locked_broker_pct: null, locked_loa_pct: null, comp_bps_override: null, manual_gross_comp: null, approved_amount: null, ...p });
const loa0: Profile = { id: 'x', email: null, full_name: 'x', role: 'loa', loa_split_pct: 0, active: true, broker_id: null };

let fails = 0;
const eq = (name: string, got: number, want: number) => {
  const ok = Math.abs(got - want) < 0.005;
  if (!ok) fails++;
  console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}: ${got}${ok ? '' : ` (want ${want})`}`);
};

// Figure business, broker → 400 bps, 50/50
let c = computeComp(deal({ lender_id: 'l-figure', purpose: 'business', broker_id: 'b1', requested_amount: 150000 }), L('l-figure'), loa0);
eq('Figure biz gross', c.gross, 6000); eq('Figure biz broker', c.broker, 3000); eq('Figure biz net', c.net, 3000);

// Figure business, direct (no broker) → 400 bps, keep all
c = computeComp(deal({ lender_id: 'l-figure', purpose: 'business', broker_id: null, requested_amount: 150000 }), L('l-figure'), loa0);
eq('Figure biz direct net', c.net, 6000);

// Consumer goes through Lit Financial (Figure white label) → 125 bps, broker 0
c = computeComp(deal({ lender_id: 'l-lit', purpose: 'consumer', broker_id: 'b1', requested_amount: 150000 }), L('l-lit'), loa0);
eq('Lit consumer gross', c.gross, 1875); eq('Lit consumer broker', c.broker, 0);

// Purpose not set yet (broker-portal deal before an offer is selected) → no broker split
c = computeComp(deal({ lender_id: 'l-figure', purpose: null, broker_id: 'b1', requested_amount: 150000 }), L('l-figure'), loa0);
eq('Purpose unset: broker held at 0', c.broker, 0);

// Aven business with broker → 125 bps, broker 0
c = computeComp(deal({ lender_id: 'l-aven', purpose: 'business', broker_id: 'b1', requested_amount: 100000 }), L('l-aven'), loa0);
eq('Aven biz gross', c.gross, 1250); eq('Aven biz broker', c.broker, 0);

// NiftyDoor consumer → 125 bps
c = computeComp(deal({ lender_id: 'l-nifty', purpose: 'consumer', requested_amount: 80000 }), L('l-nifty'), loa0);
eq('NiftyDoor gross', c.gross, 1000);

// Approved amount takes priority over requested
c = computeComp(deal({ lender_id: 'l-figure', purpose: 'business', broker_id: 'b1', requested_amount: 100000, approved_amount: 90000 }), L('l-figure'), loa0);
eq('Uses approved line', c.gross, 3600);

// One-off manual
c = computeComp(deal({ lender_id: 'l-oneoff', manual_gross_comp: 4250, requested_amount: 255000 }), L('l-oneoff'), loa0);
eq('One-off manual gross', c.gross, 4250); eq('One-off broker', c.broker, 0);

// LOA split 20% of net after broker
c = computeComp(deal({ lender_id: 'l-figure', purpose: 'business', broker_id: 'b1', requested_amount: 150000 }), L('l-figure'), { ...loa0, loa_split_pct: 20 });
eq('LOA split', c.loa, 600); eq('Net after LOA', c.net, 2400);

// Locking: later rule change doesn't alter a funded deal
const d = deal({ lender_id: 'l-figure', purpose: 'business', broker_id: 'b1', requested_amount: 150000 });
const locked = { ...d, ...lockValues(d, L('l-figure'), loa0) };
c = computeComp(locked, { ...L('l-figure'), default_bps: 300, broker_split_pct: 40 }, loa0);
eq('Locked gross survives rule change', c.gross, 6000); eq('Locked broker survives rule change', c.broker, 3000);

// Switching a locked deal to consumer zeroes broker regardless
c = computeComp({ ...locked, purpose: 'consumer' }, L('l-figure'), loa0);
eq('Consumer overrides locked broker split', c.broker, 0);

// Ledger
c = computeComp(deal({ lender_id: 'l-figure', purpose: 'business', broker_id: 'b1', requested_amount: 90000 }), L('l-figure'), loa0);
const led = ledgerStatus(c, [{ id: '1', deal_id: 'x', kind: 'lender_received', amount: 3600, paid_on: '2026-11-01', method: null, reference: null, notes: null, created_by: null, created_at: '' }]);
eq('Ledger owed to me', led.owedToMe, 0); eq('Ledger owed to broker', led.owedToBroker, 1800);

console.log(fails ? `\n${fails} FAILED` : '\nAll comp checks passed');
process.exit(fails ? 1 : 0);
