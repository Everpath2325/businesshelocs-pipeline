import { createClient, type SupabaseClient } from '@supabase/supabase-js';
import type { Role, TableName, ViewName } from './types';
import { buildSeed } from './seed';

export interface InviteInput { email: string; full_name?: string | null; role: Exclude<Role, 'pending'>; broker_id?: string | null }

export interface MfaStatus {
  currentLevel: 'aal1' | 'aal2' | null;
  nextLevel: 'aal1' | 'aal2' | null;
  factorId: string | null;   // verified TOTP factor, if any
}
export interface MfaEnrollment { factorId: string; qrCode: string; secret: string; uri: string }

export interface Backend {
  mode: 'demo' | 'supabase';
  list<T>(table: TableName): Promise<T[]>;
  insert<T>(table: TableName, row: Partial<T>): Promise<T>;
  update<T>(table: TableName, id: string | number, patch: Partial<T>): Promise<T>;
  remove(table: TableName, id: string | number): Promise<void>;
  // broker portal
  listView<T>(view: ViewName): Promise<T[]>;
  submitBrokerDeal(payload: Record<string, unknown>, filePath: string | null, fileName: string | null): Promise<string>;
  brokerMessage(dealId: string, body: string): Promise<void>;
  // files
  upload(file: File): Promise<string>;              // returns storage path
  fileUrl(path: string): Promise<string | null>;    // short-lived link
  // team
  invite(input: InviteInput): Promise<{ existed: boolean }>;
  accessToken(): Promise<string | null>;
  resetMfa(userId: string): Promise<number>;
  deleteFile(fileId: string, path: string): Promise<void>;
  updateMyPrefs(fullName: string | null, emailNotifications: boolean | null): Promise<void>;
  // two-factor
  mfaStatus(): Promise<MfaStatus>;
  mfaEnroll(): Promise<MfaEnrollment>;
  mfaVerify(factorId: string, code: string): Promise<void>;
  mfaUnenroll(factorId: string): Promise<void>;
}

const URL_ = import.meta.env.VITE_SUPABASE_URL as string | undefined;
const KEY = import.meta.env.VITE_SUPABASE_ANON_KEY as string | undefined;
const FORCE_DEMO = (import.meta.env.VITE_FORCE_DEMO as string | undefined) === 'true';

// Demo mode: the single-file demo build, or local `npm run dev` without a .env.
// A production build with missing keys shows a setup screen instead of silently running on sample data.
export const isDemo = FORCE_DEMO || (import.meta.env.DEV && (!URL_ || !KEY));
export const configMissing = !isDemo && (!URL_ || !KEY);
export const supabase: SupabaseClient | null = isDemo || configMissing ? null : createClient(URL_!, KEY!);

const uuid = () =>
  typeof crypto !== 'undefined' && 'randomUUID' in crypto
    ? crypto.randomUUID()
    : 'xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx'.replace(/[xy]/g, (c) => {
        const r = (Math.random() * 16) | 0;
        return (c === 'x' ? r : (r & 0x3) | 0x8).toString(16);
      });

const safeName = (n: string) => n.replace(/[^a-zA-Z0-9._-]+/g, '_').slice(-80);

// ---------------------------------------------------------------- Supabase
class SupabaseBackend implements Backend {
  mode = 'supabase' as const;
  constructor(private sb: SupabaseClient) {}

  private async all<T>(from: string): Promise<T[]> {
    const out: T[] = [];
    const page = 1000;
    for (let i = 0; ; i += page) {
      const { data, error } = await this.sb.from(from).select('*').range(i, i + page - 1);
      if (error) throw error;
      out.push(...((data ?? []) as T[]));
      if (!data || data.length < page) break;
    }
    return out;
  }
  list<T>(table: TableName) { return this.all<T>(table); }
  // Broker data comes from two locked-down database functions (they only ever return the caller's own company).
  async listView<T>(view: ViewName): Promise<T[]> {
    const fn = view === 'broker_deals_v' ? 'broker_deals' : 'broker_activity';
    const out: T[] = [];
    const page = 1000;
    for (let i = 0; ; i += page) {
      const { data, error } = await this.sb.rpc(fn).range(i, i + page - 1);
      if (error) throw error;
      out.push(...((data ?? []) as T[]));
      if (!data || (data as unknown[]).length < page) break;
    }
    return out;
  }

  async insert<T>(table: TableName, row: Partial<T>): Promise<T> {
    const { data, error } = await this.sb.from(table).insert(row as object).select().single();
    if (error) throw error;
    return data as T;
  }
  async update<T>(table: TableName, id: string | number, patch: Partial<T>): Promise<T> {
    const { data, error } = await this.sb.from(table).update(patch as object).eq('id', id).select().single();
    if (error) throw error;
    return data as T;
  }
  async remove(table: TableName, id: string | number): Promise<void> {
    const { error } = await this.sb.from(table).delete().eq('id', id);
    if (error) throw error;
  }
  async submitBrokerDeal(payload: Record<string, unknown>, filePath: string | null, fileName: string | null) {
    const { data, error } = await this.sb.rpc('submit_broker_deal', { p: payload, p_file_path: filePath, p_file_name: fileName });
    if (error) throw error;
    return data as string;
  }
  async brokerMessage(dealId: string, body: string) {
    const { error } = await this.sb.rpc('broker_add_message', { p_deal: dealId, p_body: body });
    if (error) throw error;
  }
  async upload(file: File) {
    const { data: u } = await this.sb.auth.getUser();
    if (!u.user) throw new Error('Not signed in');
    const path = `${u.user.id}/${uuid()}-${safeName(file.name)}`;
    const { error } = await this.sb.storage.from('applications').upload(path, file, { contentType: file.type || undefined, upsert: false });
    if (error) throw error;
    return path;
  }
  async fileUrl(path: string) {
    const { data, error } = await this.sb.storage.from('applications').createSignedUrl(path, 120);
    if (error) throw error;
    return data?.signedUrl ?? null;
  }
  async accessToken() {
    const { data } = await this.sb.auth.getSession();
    return data.session?.access_token ?? null;
  }
  private async api(path: string, body: unknown) {
    const token = await this.accessToken();
    const res = await fetch(path, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
      body: JSON.stringify(body),
    });
    const out = await res.json().catch(() => ({}));
    if (!res.ok) throw new Error(out.error ?? `Request failed (${res.status})`);
    return out;
  }
  async resetMfa(userId: string) {
    const out = await this.api('/api/admin', { action: 'reset_mfa', user_id: userId });
    return Number(out.removed ?? 0);
  }
  async deleteFile(fileId: string, path: string) {
    const { error: sErr } = await this.sb.storage.from('applications').remove([path]);
    if (sErr) throw sErr;
    await this.remove('deal_files', fileId);
  }
  async updateMyPrefs(fullName: string | null, emailNotifications: boolean | null) {
    const { error } = await this.sb.rpc('update_my_prefs', { p_full_name: fullName, p_email_notifications: emailNotifications });
    if (error) throw error;
  }
  async mfaStatus(): Promise<MfaStatus> {
    const [{ data: aal, error: e1 }, { data: factors, error: e2 }] = await Promise.all([
      this.sb.auth.mfa.getAuthenticatorAssuranceLevel(),
      this.sb.auth.mfa.listFactors(),
    ]);
    if (e1) throw e1;
    if (e2) throw e2;
    const verified = (factors?.totp ?? []).find((f) => f.status === 'verified');
    return { currentLevel: (aal?.currentLevel as MfaStatus['currentLevel']) ?? null, nextLevel: (aal?.nextLevel as MfaStatus['nextLevel']) ?? null, factorId: verified?.id ?? null };
  }
  async mfaEnroll(): Promise<MfaEnrollment> {
    // Clear out any half-finished enrollment first (Supabase allows only one unverified TOTP per name).
    const { data: list } = await this.sb.auth.mfa.listFactors();
    for (const f of list?.all ?? []) {
      if (f.factor_type === 'totp' && f.status !== 'verified') await this.sb.auth.mfa.unenroll({ factorId: f.id });
    }
    const { data, error } = await this.sb.auth.mfa.enroll({ factorType: 'totp', friendlyName: `Authenticator ${new Date().toISOString().slice(0, 10)}` });
    if (error) throw error;
    return { factorId: data.id, qrCode: data.totp.qr_code, secret: data.totp.secret, uri: data.totp.uri };
  }
  async mfaVerify(factorId: string, code: string) {
    const { error } = await this.sb.auth.mfa.challengeAndVerify({ factorId, code: code.replace(/\s+/g, '') });
    if (error) throw new Error(error.message.toLowerCase().includes('invalid') ? 'That code didn’t work — check the time on your phone and try the newest code.' : error.message);
  }
  async mfaUnenroll(factorId: string) {
    const { error } = await this.sb.auth.mfa.unenroll({ factorId });
    if (error) throw error;
    await this.sb.auth.refreshSession(); // pick up the lowered assurance level right away
  }
  async invite(input: InviteInput) {
    const token = await this.accessToken();
    const res = await fetch('/api/invite', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
      body: JSON.stringify(input),
    });
    const body = await res.json().catch(() => ({}));
    if (!res.ok) throw new Error(body.error ?? `Invite failed (${res.status})`);
    return { existed: !!body.existed };
  }
}

// ---------------------------------------------------------------- Demo (browser storage)
const STORE_KEY = 'bh-pipeline-demo-v5';
type DB = Record<TableName, any[]>;
const memory: { db: DB | null; user: string | null; blobs: Record<string, string> } = { db: null, user: null, blobs: {} };

function load(): DB {
  if (memory.db) return memory.db;
  try {
    const raw = localStorage.getItem(STORE_KEY);
    if (raw) return (memory.db = JSON.parse(raw));
  } catch { /* storage unavailable */ }
  memory.db = buildSeed();
  save();
  return memory.db;
}
function save() {
  try { localStorage.setItem(STORE_KEY, JSON.stringify(memory.db)); } catch { /* in-memory only */ }
}
export function resetDemo() { memory.db = buildSeed(); save(); }
export function setDemoBackendUser(id: string | null) { memory.user = id; }

const now = () => new Date().toISOString();
const DEFAULTS: Partial<Record<TableName, () => Record<string, unknown>>> = {
  deals: () => ({ created_at: now(), updated_at: now(), last_activity_at: now(), docs: {}, stage: 'received', occupancy: 'primary', purpose: null, source: 'internal' }),
  activities: () => ({ created_at: now(), type: 'note', visibility: 'internal' }),
  payments: () => ({ created_at: now() }),
  offers: () => ({ created_at: now(), updated_at: now(), status: 'pending' }),
  deal_files: () => ({ created_at: now(), kind: 'application' }),
  brokers: () => ({ created_at: now(), active: true, agreement_on_file: false, w9_on_file: false }),
  lenders: () => ({ created_at: now(), active: true, broker_eligible: false, broker_split_pct: 0, manual_comp: false, business_bps: null, allowed_purpose: 'any' }),
};

const BROKER_DEAL_COLS = ['id', 'created_at', 'updated_at', 'borrower_name', 'business_name', 'property_city', 'property_state', 'requested_amount', 'approved_amount', 'stage', 'source', 'broker_notes', 'funded_date', 'last_activity_at'];

class DemoBackend implements Backend {
  mode = 'demo' as const;
  private me() { return load().profiles.find((p: any) => p.id === memory.user); }

  async list<T>(table: TableName): Promise<T[]> { return structuredClone(load()[table] ?? []) as T[]; }
  async insert<T>(table: TableName, row: Partial<T>): Promise<T> {
    const db = load();
    const rec = { id: uuid(), ...(DEFAULTS[table]?.() ?? {}), ...row };
    db[table] = [...(db[table] ?? []), rec];
    save();
    return structuredClone(rec) as T;
  }
  async update<T>(table: TableName, id: string | number, patch: Partial<T>): Promise<T> {
    const db = load();
    let out: any;
    db[table] = db[table].map((r: any) => {
      if (r.id !== id) return r;
      out = { ...r, ...patch, ...(table === 'deals' || table === 'offers' ? { updated_at: now() } : {}) };
      return out;
    });
    if (!out) throw new Error('Record not found');
    save();
    return structuredClone(out) as T;
  }
  async remove(table: TableName, id: string | number): Promise<void> {
    const db = load();
    db[table] = db[table].filter((r: any) => r.id !== id);
    if (table === 'deals') for (const t of ['activities', 'payments', 'offers', 'deal_files'] as TableName[]) db[t] = db[t].filter((x: any) => x.deal_id !== id);
    save();
  }
  // Mirrors the database views: a broker sees only their company's deals and broker-visible updates.
  async listView<T>(view: ViewName): Promise<T[]> {
    const db = load();
    const me = this.me();
    if (!me || me.role !== 'broker' || !me.broker_id) return [];
    const mine = db.deals.filter((d: any) => d.broker_id === me.broker_id);
    if (view === 'broker_deals_v') return mine.map((d: any) => Object.fromEntries(BROKER_DEAL_COLS.map((c) => [c, d[c] ?? null]))) as T[];
    const ids = new Set(mine.map((d: any) => d.id));
    return db.activities.filter((a: any) => a.visibility === 'broker' && ids.has(a.deal_id)).map((a: any) => {
      const p = db.profiles.find((x: any) => x.id === a.user_id);
      return { id: a.id, deal_id: a.deal_id, type: a.type, body: a.body, created_at: a.created_at, author: a.user_id === me.id ? 'You' : p?.role === 'broker' ? p.full_name ?? 'Your team' : 'Business HELOCs' };
    }) as T[];
  }
  async submitBrokerDeal(p: Record<string, unknown>, filePath: string | null, fileName: string | null) {
    const me = this.me();
    if (!me || me.role !== 'broker' || !me.broker_id) throw new Error('This account is not linked to a broker');
    if (!String(p.borrower_name ?? '').trim()) throw new Error('Borrower name is required');
    const num = (v: unknown) => (v == null || v === '' ? null : Number(v));
    const deal = await this.insert<any>('deals', {
      borrower_name: String(p.borrower_name).trim(), borrower_email: p.borrower_email ?? null, borrower_phone: p.borrower_phone ?? null,
      business_name: p.business_name ?? null, co_borrower_name: p.co_borrower_name ?? null,
      property_address: p.property_address ?? null, property_city: p.property_city ?? null, property_state: p.property_state ?? null, property_zip: p.property_zip ?? null,
      occupancy: p.occupancy ?? 'primary', purpose: null, purpose_of_funds: p.purpose_of_funds ?? null,
      property_value: num(p.property_value), existing_liens: num(p.existing_liens), fico_band: p.fico_band ?? null, requested_amount: num(p.requested_amount),
      broker_notes: p.broker_notes ?? null, application_extract: p.application_extract ?? null,
      broker_id: me.broker_id, stage: 'received', source: 'broker_portal', loan_type: 'HELOC', submitted_by: me.id, created_by: me.id,
      lender_id: null, loa_id: null,
    });
    if (filePath) await this.insert('deal_files', { deal_id: deal.id, storage_path: filePath, file_name: fileName ?? 'application', uploaded_by: me.id });
    await this.insert('activities', { deal_id: deal.id, user_id: me.id, type: 'system', body: 'Submitted through the broker portal', visibility: 'broker' });
    return deal.id as string;
  }
  async brokerMessage(dealId: string, body: string) {
    const me = this.me();
    const d = load().deals.find((x: any) => x.id === dealId);
    if (!me || !d || d.broker_id !== me.broker_id) throw new Error('Deal not found');
    await this.insert('activities', { deal_id: dealId, user_id: me.id, type: 'note', body: body.trim(), visibility: 'broker' });
    await this.update('deals', dealId, { last_activity_at: now() } as any);
  }
  async upload(file: File) {
    const path = `${memory.user}/${uuid()}-${safeName(file.name)}`;
    try { memory.blobs[path] = URL.createObjectURL(file); } catch { /* ignore */ }
    return path;
  }
  async fileUrl(path: string) { return memory.blobs[path] ?? null; }
  async accessToken() { return null; }
  async resetMfa() { return 0; }
  async deleteFile(fileId: string, path: string) { delete memory.blobs[path]; await this.remove('deal_files', fileId); }
  async updateMyPrefs(fullName: string | null, emailNotifications: boolean | null) {
    const me = this.me();
    if (!me) return;
    await this.update('profiles', me.id, { ...(fullName ? { full_name: fullName } : {}), ...(emailNotifications != null ? { email_notifications: emailNotifications } : {}) } as any);
  }
  // Two-factor is simulated as already satisfied in demo mode.
  async mfaStatus(): Promise<MfaStatus> { return { currentLevel: 'aal2', nextLevel: 'aal2', factorId: 'demo-factor' }; }
  async mfaEnroll(): Promise<MfaEnrollment> { throw new Error('Two-factor setup runs on the live site only'); }
  async mfaVerify() { /* demo */ }
  async mfaUnenroll() { throw new Error('Two-factor runs on the live site only'); }
  async invite(input: InviteInput) {
    const db = load();
    const existing = db.profiles.find((p: any) => p.email?.toLowerCase() === input.email.toLowerCase());
    const patch = { role: input.role, broker_id: input.role === 'broker' ? input.broker_id ?? null : null, active: true, ...(input.full_name ? { full_name: input.full_name } : {}) };
    if (existing) { await this.update('profiles', existing.id, patch); return { existed: true }; }
    await this.insert('profiles', { email: input.email, full_name: input.full_name ?? input.email.split('@')[0], loa_split_pct: 0, ...patch });
    return { existed: false };
  }
}

export const backend: Backend = supabase ? new SupabaseBackend(supabase) : new DemoBackend();
