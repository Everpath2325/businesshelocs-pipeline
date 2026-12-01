/**
 * CSV import of an existing pipeline. Pure functions (no React) so they can be tested.
 */
import { lenderFitsPurpose } from './comp';
import { ALL_STAGES, FICO_BANDS } from './constants';
import type { Broker, Deal, Lender, Profile } from './types';

export const TEMPLATE_HEADERS = [
  'Borrower Name', 'Business Name', 'Co-Borrower', 'Phone', 'Email',
  'Home Address', 'City', 'State', 'ZIP', 'Occupancy',
  'Home Value', 'Existing Liens', 'Requested Amount', 'Approved Amount', 'Initial Draw', 'Rate', 'FICO',
  'Lender', 'Loan Type', 'Loan Purpose', 'Broker', 'LOA', 'Stage',
  'Next Action', 'Next Action Due', 'Expected Close', 'Funded Date', 'Lender Loan #', 'Purpose of Funds', 'Notes',
];
export const TEMPLATE_EXAMPLE = [
  'Jane Sample', 'Sample Bakery LLC', '', '(555) 555-0100', 'jane@example.com',
  '123 Example St', 'Northville', 'MI', '48167', 'Primary',
  '550000', '200000', '150000', '', '', '', '740-759',
  'Figure', 'HELOC', 'Business', 'Summit Ridge Funding', '', 'Processing',
  'Collect mortgage statement', '2026-12-05', '', '', '', 'Equipment', 'Example row — delete before importing',
];

/** RFC 4180-ish parser: quotes, escaped quotes, commas/newlines inside quotes, CRLF, BOM. */
export function parseCsv(text: string): string[][] {
  const src = text.replace(/^﻿/, '');
  const rows: string[][] = [];
  let row: string[] = [];
  let cell = '';
  let inQ = false;
  for (let i = 0; i < src.length; i++) {
    const ch = src[i];
    if (inQ) {
      if (ch === '"') {
        if (src[i + 1] === '"') { cell += '"'; i++; } else inQ = false;
      } else cell += ch;
      continue;
    }
    if (ch === '"') inQ = true;
    else if (ch === ',') { row.push(cell); cell = ''; }
    else if (ch === '\n' || ch === '\r') {
      if (ch === '\r' && src[i + 1] === '\n') i++;
      row.push(cell); rows.push(row); row = []; cell = '';
    } else cell += ch;
  }
  if (cell !== '' || row.length) { row.push(cell); rows.push(row); }
  return rows.filter((r) => r.some((c) => c.trim() !== ''));
}

const norm = (s: string) => s.toLowerCase().replace(/[^a-z0-9#]/g, '');

type Key = keyof Deal | 'lender' | 'broker' | 'loa';
const ALIASES: Record<string, Key> = {};
const alias = (key: Key, ...names: string[]) => names.forEach((n) => { ALIASES[norm(n)] = key; });
alias('borrower_name', 'Borrower Name', 'Borrower', 'Name', 'Client', 'Client Name', 'Full Name');
alias('business_name', 'Business Name', 'Business', 'Company', 'DBA');
alias('co_borrower_name', 'Co-Borrower', 'Co Borrower', 'CoBorrower');
alias('borrower_phone', 'Phone', 'Phone Number', 'Mobile', 'Cell');
alias('borrower_email', 'Email', 'Email Address', 'E-mail');
alias('property_address', 'Home Address', 'Address', 'Street', 'Property Address', 'Street Address');
alias('property_city', 'City');
alias('property_state', 'State', 'ST');
alias('property_zip', 'ZIP', 'Zip Code', 'Postal Code');
alias('occupancy', 'Occupancy');
alias('property_value', 'Home Value', 'Property Value', 'Value', 'Est Value', 'Estimated Value', 'AVM');
alias('existing_liens', 'Existing Liens', 'Liens', 'Mortgage Balance', 'Mortgage', '1st Mortgage', 'Loan Balance');
alias('requested_amount', 'Requested Amount', 'Requested', 'Amount Requested', 'Loan Amount', 'Amount', 'Line Amount');
alias('approved_amount', 'Approved Amount', 'Approved', 'Approved Line');
alias('initial_draw', 'Initial Draw', 'Draw');
alias('rate', 'Rate', 'Interest Rate', 'APR');
alias('fico_band', 'FICO', 'Credit Score', 'Credit', 'Score');
alias('lender', 'Lender', 'Lender / Program', 'Program');
alias('loan_type', 'Loan Type', 'Product');
alias('purpose', 'Loan Purpose', 'Purpose', 'Business or Consumer');
alias('broker', 'Broker', 'Referral', 'Referral Partner', 'Source', 'ISO', 'Referred By');
alias('loa', 'LOA', 'Assigned To', 'Processor', 'Loan Officer Assistant');
alias('stage', 'Stage', 'Status');
alias('next_action', 'Next Action', 'Next Step', 'To Do');
alias('next_action_due', 'Next Action Due', 'Due', 'Due Date', 'Follow Up');
alias('expected_close', 'Expected Close', 'Est Close', 'Closing Date');
alias('funded_date', 'Funded Date', 'Funded', 'Fund Date');
alias('lender_loan_number', 'Lender Loan #', 'Loan #', 'Loan Number', 'Application #');
alias('purpose_of_funds', 'Purpose of Funds', 'Use of Funds');
alias('notes', 'Notes', 'Comments');

const STAGE_SYNONYMS: Record<string, string> = {
  new: 'received', lead: 'received', submitted: 'received', intake: 'received',
  prequal: 'prequal', prequalified: 'prequal', review: 'prequal', inreview: 'prequal',
  app: 'app_submitted', application: 'app_submitted', applicationsubmitted: 'app_submitted', appsent: 'app_submitted',
  uw: 'underwriting', conditional: 'underwriting', conditionalapproval: 'underwriting',
  appraisal: 'valuation_title', title: 'valuation_title', valuation: 'valuation_title',
  ctc: 'clear_to_close', approved: 'clear_to_close', cleartoclose: 'clear_to_close',
  closing: 'closing_scheduled', scheduled: 'closing_scheduled',
  paid: 'comp_received', compreceived: 'comp_received', complete: 'closed', completed: 'closed', paidout: 'closed',
  hold: 'on_hold', onhold: 'on_hold', paused: 'on_hold',
  denied: 'declined', decline: 'declined', dead: 'withdrawn', lost: 'withdrawn', cancelled: 'withdrawn', canceled: 'withdrawn',
};

export function matchStage(v: string): string | null {
  const n = norm(v);
  if (!n) return 'received';
  const byKey = ALL_STAGES.find((s) => norm(s.key) === n || norm(s.label) === n);
  return byKey?.key ?? STAGE_SYNONYMS[n] ?? null;
}

export function parseMoney(v: string): number | null | 'bad' {
  const t = v.trim();
  if (!t) return null;
  const k = /^\$?\s*([\d,.]+)\s*[kK]$/.exec(t);
  if (k) { const n = Number(k[1].replace(/,/g, '')) * 1000; return isFinite(n) ? Math.round(n) : 'bad'; }
  const n = Number(t.replace(/[$,\s]/g, ''));
  return isFinite(n) && n >= 0 ? n : 'bad';
}

export function parseDate(v: string): string | null | 'bad' {
  const t = v.trim();
  if (!t) return null;
  let y: number, m: number, d: number;
  let mt = /^(\d{4})-(\d{1,2})-(\d{1,2})$/.exec(t);
  if (mt) { y = +mt[1]; m = +mt[2]; d = +mt[3]; }
  else if ((mt = /^(\d{1,2})[/-](\d{1,2})[/-](\d{2}|\d{4})$/.exec(t))) { m = +mt[1]; d = +mt[2]; y = +mt[3]; if (y < 100) y += 2000; }
  else return 'bad';
  const dt = new Date(Date.UTC(y, m - 1, d));
  if (dt.getUTCFullYear() !== y || dt.getUTCMonth() !== m - 1 || dt.getUTCDate() !== d) return 'bad';
  return `${y}-${String(m).padStart(2, '0')}-${String(d).padStart(2, '0')}`;
}

function parseFico(v: string): string | null {
  const t = v.trim();
  if (!t) return null;
  const band = FICO_BANDS.find((b) => norm(b) === norm(t.replace(/-/g, '–')) || norm(b) === norm(t));
  if (band) return band;
  const n = Number(t);
  if (isFinite(n) && n >= 300 && n <= 850) {
    if (n >= 780) return '780+';
    const lo = Math.floor((n - 640) / 20) * 20 + 640;
    return n < 640 ? '<640' : FICO_BANDS.find((b) => b.startsWith(String(lo))) ?? null;
  }
  return t; // keep whatever they wrote
}

export interface ImportContext { lenders: Lender[]; brokers: Broker[]; profiles: Profile[]; existing: Deal[] }
export interface ImportRow {
  line: number;                  // spreadsheet row number (header = 1)
  deal: Partial<Deal>;
  errors: string[];
  warnings: string[];
  newBroker: string | null;      // broker name not found (created if the user opts in)
  duplicate: boolean;
}
export interface ImportResult { rows: ImportRow[]; unknownHeaders: string[]; mappedHeaders: Record<string, string> }

export function mapCsv(table: string[][], ctx: ImportContext): ImportResult {
  if (!table.length) return { rows: [], unknownHeaders: [], mappedHeaders: {} };
  const headers = table[0].map((h) => h.trim());
  const keys = headers.map((h) => ALIASES[norm(h)] ?? null);
  const unknownHeaders = headers.filter((h, i) => h && !keys[i]);
  const mappedHeaders = Object.fromEntries(headers.map((h, i) => [h, keys[i] ?? '']).filter(([, k]) => k));
  const existingKey = new Set(ctx.existing.map((d) => `${norm(d.borrower_name)}|${norm(d.property_address ?? '')}`));

  const rows = table.slice(1).map((cells, idx): ImportRow => {
    const get = (k: Key) => { const i = keys.indexOf(k); return i >= 0 ? (cells[i] ?? '').trim() : ''; };
    const errors: string[] = [];
    const warnings: string[] = [];
    const deal: Partial<Deal> = { docs: {} };
    let newBroker: string | null = null;

    const name = get('borrower_name');
    if (!name) errors.push('Borrower name is missing');
    deal.borrower_name = name;
    const text: (keyof Deal)[] = ['business_name', 'co_borrower_name', 'borrower_phone', 'property_address', 'property_city', 'property_zip', 'loan_type', 'next_action', 'lender_loan_number', 'purpose_of_funds', 'notes'];
    text.forEach((k) => { const v = get(k as Key); if (v) (deal as any)[k] = v; });
    const email = get('borrower_email');
    if (email) { if (/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email)) deal.borrower_email = email; else warnings.push(`Email “${email}” looks wrong — skipped`); }
    const st = get('property_state');
    if (st) deal.property_state = st.slice(0, 2).toUpperCase();

    const occ = norm(get('occupancy'));
    deal.occupancy = occ.startsWith('inv') ? 'investment' : occ.startsWith('sec') || occ.startsWith('vac') ? 'second' : 'primary';

    (['property_value', 'existing_liens', 'requested_amount', 'approved_amount', 'initial_draw'] as const).forEach((k) => {
      const raw = get(k); const v = parseMoney(raw);
      if (v === 'bad') errors.push(`“${raw}” isn’t a dollar amount (${k.replace(/_/g, ' ')})`); else if (v != null) deal[k] = v;
    });
    const rateRaw = get('rate');
    if (rateRaw) { const r = Number(rateRaw.replace(/[%\s]/g, '')); if (isFinite(r) && r > 0 && r < 30) deal.rate = r; else errors.push(`“${rateRaw}” isn’t a rate`); }
    const fico = parseFico(get('fico_band')); if (fico) deal.fico_band = fico;

    (['next_action_due', 'expected_close', 'funded_date'] as const).forEach((k) => {
      const raw = get(k); const v = parseDate(raw);
      if (v === 'bad') errors.push(`“${raw}” isn’t a date (use YYYY-MM-DD or MM/DD/YYYY)`); else if (v) deal[k] = v;
    });

    const stageRaw = get('stage');
    const stage = matchStage(stageRaw);
    if (!stage) errors.push(`Unknown stage “${stageRaw}”`); else deal.stage = stage;

    const purposeRaw = norm(get('purpose'));
    if (purposeRaw) {
      if (['business', 'biz', 'b', 'commercial', 'businesspurpose'].includes(purposeRaw)) deal.purpose = 'business';
      else if (['consumer', 'personal', 'c', 'consumerpurpose'].includes(purposeRaw)) deal.purpose = 'consumer';
      else errors.push(`Loan purpose “${get('purpose')}” should be Business or Consumer`);
    } else deal.purpose = null;

    const lenderRaw = get('lender');
    if (lenderRaw) {
      const n = norm(lenderRaw);
      const exact = ctx.lenders.find((l) => norm(l.name) === n);
      const loose = n.length >= 3 ? ctx.lenders.filter((l) => norm(l.name).startsWith(n) || n.startsWith(norm(l.name))) : [];
      const lender = exact ?? (loose.length === 1 ? loose[0] : undefined);
      if (!lender) errors.push(loose.length > 1 ? `Lender “${lenderRaw}” matches more than one lender — use the exact name` : `Unknown lender “${lenderRaw}” (add it in Settings first)`);
      else {
        deal.lender_id = lender.id;
        if (!deal.purpose && lender.allowed_purpose !== 'any') deal.purpose = lender.allowed_purpose;
        if (!lenderFitsPurpose(lender, deal.purpose)) errors.push(`${lender.name} only does ${lender.allowed_purpose}-purpose loans, but this row says ${deal.purpose}`);
        if (lender.manual_comp) warnings.push('One-off lender: enter the comp $ on the deal after import');
      }
    }

    const brokerRaw = get('broker');
    if (brokerRaw && !/^(direct|none|n\/a|-)$/i.test(brokerRaw)) {
      const n = norm(brokerRaw);
      const b = ctx.brokers.find((x) => norm(x.company) === n) ?? ctx.brokers.find((x) => norm(x.company).includes(n) || n.includes(norm(x.company)));
      if (b) deal.broker_id = b.id; else newBroker = brokerRaw;
    }

    const loaRaw = get('loa');
    if (loaRaw) {
      const n = norm(loaRaw);
      const p = ctx.profiles.find((x) => (x.role === 'admin' || x.role === 'loa') && (norm(x.full_name ?? '') === n || norm(x.email ?? '') === n || norm((x.full_name ?? '').split(' ')[0]) === n));
      if (p) deal.loa_id = p.id; else warnings.push(`No team member called “${loaRaw}” — left unassigned`);
    }

    if (deal.stage && ['funded', 'comp_received', 'closed'].includes(deal.stage) && !deal.funded_date) warnings.push('Funded with no funded date — today’s date will be used');
    const duplicate = !!name && existingKey.has(`${norm(name)}|${norm(deal.property_address ?? '')}`);
    if (duplicate) warnings.push('Looks like a deal you already have');
    return { line: idx + 2, deal, errors, warnings, newBroker, duplicate };
  });

  return { rows, unknownHeaders, mappedHeaders };
}
