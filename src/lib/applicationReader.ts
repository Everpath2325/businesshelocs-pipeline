/**
 * Application reader — GUARDRAILS ONLY (reader not enabled yet).
 *
 * Today: brokers upload the application file and submit; the team keys in
 * the rest. When the reader is turned on later, it only has to:
 *   1. implement /api/extract (see api/extract.ts) to return `ApplicationExtract`
 *   2. set VITE_APP_READER_ENABLED=true in Vercel
 * Everything downstream — the pre-filled review form, the home-address-only
 * rule, stripping sensitive numbers, the audit trail on the deal — is
 * already wired through `extractToDealFields()` below.
 */
import type { Deal } from './types';

export const readerEnabled = (import.meta.env?.VITE_APP_READER_ENABLED as string | undefined) === 'true';

export const ACCEPTED_FILE_TYPES = ['application/pdf', 'image/jpeg', 'image/png', 'image/webp', 'image/heic'];
export const ACCEPT_ATTR = '.pdf,.jpg,.jpeg,.png,.webp,.heic';
export const MAX_FILE_BYTES = 25 * 1024 * 1024;

export interface ExtractedAddress {
  street: string | null;
  city: string | null;
  state: string | null;
  zip: string | null;
}

/**
 * The contract a reader must return. Addresses are typed by role so the
 * mapping can enforce "home address only". A reader may report the business
 * address (it's useful for catching mix-ups) but it is NEVER copied onto the deal.
 */
export interface ApplicationExtract {
  borrower_name: string | null;
  co_borrower_name: string | null;
  borrower_email: string | null;
  borrower_phone: string | null;
  business_name: string | null;
  home_address: ExtractedAddress | null;      // borrower's residence = HELOC property
  business_address?: ExtractedAddress | null; // read-only, never mapped
  occupancy: 'primary' | 'second' | 'investment' | null;
  property_value: number | null;
  existing_liens: number | null;
  requested_amount: number | null;
  credit_score: number | null;
  purpose_of_funds: string | null;
  purpose: 'business' | 'consumer' | null;
  /** Where on the form each value came from, e.g. { home_address: "Section 2 – Residence" } */
  sources?: Record<string, string>;
  /** Reader's own warnings, e.g. "Home and business address are identical" */
  warnings?: string[];
}

/** Instructions any future reader (Claude or otherwise) must follow. */
export const READER_RULES = [
  'Use ONLY the borrower\'s home / residence address (the property the HELOC is secured by) for home_address.',
  'NEVER put the business address, mailing address of the business, or a store/office location in home_address.',
  'If only a business address is present, return home_address as null and add a warning.',
  'Do NOT return SSNs, tax IDs/EINs, dates of birth, driver\'s license, or bank/account numbers anywhere.',
  'Return null for anything not clearly stated. Do not guess dollar amounts.',
  'purpose = "consumer" only if the funds are clearly for personal use; "business" if for the business; otherwise null.',
];

// --- sensitive-number scrubbing (defense in depth) ------------------------
const SSN = /\b\d{3}[- ]\d{2}[- ]\d{4}\b/g;
const EIN = /\b\d{2}-\d{7}\b/g;
const LONG_DIGITS = /\b\d{9,}\b/g; // account / routing numbers
const DOB = /\b(0?[1-9]|1[0-2])[/-](0?[1-9]|[12]\d|3[01])[/-](19|20)\d{2}\b/g;

export function scrub(v: string | null | undefined): string | null {
  if (v == null) return null;
  const out = v.replace(SSN, '[removed]').replace(EIN, '[removed]').replace(LONG_DIGITS, '[removed]').replace(DOB, '[removed]').trim();
  return out === '' ? null : out;
}

const sameAddress = (a?: ExtractedAddress | null, b?: ExtractedAddress | null) => {
  const norm = (x?: string | null) => (x ?? '').toLowerCase().replace(/[^a-z0-9]/g, '');
  return !!a?.street && !!b?.street && norm(a.street) === norm(b.street) && norm(a.zip) === norm(b.zip);
};

const scoreToBand = (s: number | null): string | null => {
  if (s == null || !isFinite(s)) return null;
  if (s >= 780) return '780+';
  if (s >= 760) return '760–779';
  if (s >= 740) return '740–759';
  if (s >= 720) return '720–739';
  if (s >= 700) return '700–719';
  if (s >= 680) return '680–699';
  if (s >= 660) return '660–679';
  if (s >= 640) return '640–659';
  return '<640';
};

const money = (v: unknown): number | null => {
  const n = typeof v === 'number' ? v : typeof v === 'string' ? Number(v.replace(/[$,\s]/g, '')) : NaN;
  return isFinite(n) && n > 0 ? Math.round(n) : null;
};

export interface MappedExtract {
  fields: Partial<Deal>;
  filledKeys: (keyof Deal)[];
  warnings: string[];
}

/**
 * Turns a reader result into deal fields. This is the single choke point
 * that enforces the rules above, regardless of what the reader returns.
 */
export function extractToDealFields(x: ApplicationExtract, opts: { purposeSetOnOffers?: boolean } = {}): MappedExtract {
  const warnings = [...(x.warnings ?? [])];
  const f: Partial<Deal> = {};

  f.borrower_name = scrub(x.borrower_name) ?? undefined;
  f.co_borrower_name = scrub(x.co_borrower_name);
  f.borrower_email = x.borrower_email?.includes('@') ? x.borrower_email.trim() : null;
  f.borrower_phone = x.borrower_phone ? x.borrower_phone.replace(/[^\d()+\-\s.]/g, '').trim() || null : null;
  f.business_name = scrub(x.business_name);

  // Home address only. Business address is never mapped.
  const home = x.home_address;
  if (home && sameAddress(home, x.business_address)) {
    warnings.push('Home address matches the business address on the application — confirm it is the borrower\'s residence.');
  }
  if (home?.street) {
    f.property_address = scrub(home.street);
    f.property_city = home.city?.trim() || null;
    f.property_state = home.state ? home.state.trim().slice(0, 2).toUpperCase() : null;
    f.property_zip = home.zip ? home.zip.replace(/[^\d-]/g, '').slice(0, 10) : null;
  } else {
    warnings.push('No home address found — enter the borrower\'s residence manually.');
  }

  f.occupancy = x.occupancy ?? 'primary';
  f.property_value = money(x.property_value);
  // $0 is a real answer for liens (free and clear / first-lien HELOC), unlike the other amounts.
  f.existing_liens = x.existing_liens === 0 ? 0 : money(x.existing_liens);
  f.requested_amount = money(x.requested_amount);
  f.fico_band = scoreToBand(x.credit_score);
  f.purpose_of_funds = scrub(x.purpose_of_funds);
  if (x.purpose) f.purpose = x.purpose;
  else if (!opts.purposeSetOnOffers) warnings.push('Loan purpose unclear — confirm business vs. consumer (this decides broker comp).');

  const filledKeys = (Object.keys(f) as (keyof Deal)[]).filter((k) => f[k] != null && f[k] !== '');
  // Keep only non-null values so we never blank out what the user already typed.
  const fields = Object.fromEntries(Object.entries(f).filter(([, v]) => v != null && v !== '')) as Partial<Deal>;
  return { fields, filledKeys, warnings };
}

export type ReadResult =
  | { ok: true; extract: ApplicationExtract }
  | { ok: false; reason: 'disabled' | 'error'; message: string };

/**
 * Client entry point. Calls the server reader for a file already uploaded
 * to private storage. Returns `disabled` until the reader is turned on.
 */
export async function readApplication(storagePath: string, accessToken: string | null): Promise<ReadResult> {
  if (!readerEnabled) return { ok: false, reason: 'disabled', message: 'Automatic application reading isn’t turned on yet.' };
  try {
    const res = await fetch('/api/extract', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', ...(accessToken ? { Authorization: `Bearer ${accessToken}` } : {}) },
      body: JSON.stringify({ storage_path: storagePath }),
    });
    const body = await res.json().catch(() => ({}));
    if (res.status === 501) return { ok: false, reason: 'disabled', message: body.error ?? 'Reader not enabled.' };
    if (!res.ok) return { ok: false, reason: 'error', message: body.error ?? `Reader failed (${res.status})` };
    return { ok: true, extract: body.extract as ApplicationExtract };
  } catch (e: any) {
    return { ok: false, reason: 'error', message: e?.message ?? String(e) };
  }
}
