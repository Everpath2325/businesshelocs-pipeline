import React, { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react';
import { backend, isDemo, resetDemo, setDemoBackendUser, supabase, type InviteInput, type MfaEnrollment } from './backend';
import { computeComp, lockValues, type CompBreakdown } from './comp';
import { FUNDED_STAGES, brokerStageLabel, stageDef } from './constants';
import { money, today } from './format';
import { DEMO_ADMIN_ID } from './seed';
import { isSafeReturnPath } from './safePath';
import type {
  Activity, ActivityType, AppSettings, Broker, BrokerActivity, BrokerDeal, Deal, DealFile, Lender, Offer, Payment, Profile, Visibility,
} from './types';

interface Data {
  deals: Deal[];
  brokers: Broker[];
  lenders: Lender[];
  profiles: Profile[];
  activities: Activity[];
  payments: Payment[];
  offers: Offer[];
  files: DealFile[];
  settings: AppSettings;
  // broker portal
  brokerDeals: BrokerDeal[];
  brokerActivities: BrokerActivity[];
}

const EMPTY: Data = {
  deals: [], brokers: [], lenders: [], profiles: [], activities: [], payments: [], offers: [], files: [],
  settings: { id: 1, stale_days: 5, docs_template: [] },
  brokerDeals: [], brokerActivities: [],
};

interface AskOpts { confirmLabel?: string; danger?: boolean }

/** Set when the signed-in user must pass (or set up) two-factor before seeing data. */
export type MfaGate = null | { mode: 'enroll' | 'challenge'; factorId: string | null; required: boolean };

/** Keeps object identity for rows that didn't change, so a background refresh doesn't disturb open forms. */
function stableRows<T extends { id: unknown }>(prev: T[], next: T[]): T[] {
  const byId = new Map(prev.map((r) => [r.id, r]));
  let same = prev.length === next.length;
  const out = next.map((r, i) => {
    const old = byId.get(r.id);
    const keep = old && JSON.stringify(old) === JSON.stringify(r) ? old : r;
    if (keep !== prev[i]) same = false;
    return keep;
  });
  return same ? prev : out;
}
function stableData(prev: Data, next: Data): Data {
  return {
    deals: stableRows(prev.deals, next.deals), brokers: stableRows(prev.brokers, next.brokers),
    lenders: stableRows(prev.lenders, next.lenders), profiles: stableRows(prev.profiles, next.profiles),
    activities: stableRows(prev.activities, next.activities), payments: stableRows(prev.payments, next.payments),
    offers: stableRows(prev.offers, next.offers), files: stableRows(prev.files, next.files),
    brokerDeals: stableRows(prev.brokerDeals, next.brokerDeals), brokerActivities: stableRows(prev.brokerActivities, next.brokerActivities),
    settings: JSON.stringify(prev.settings) === JSON.stringify(next.settings) ? prev.settings : next.settings,
  };
}

const RETURN_KEY = 'bh-return-to';
const IDLE_FLAG = 'bh-idle-signout';
const LAST_ACTIVE = 'bh-last-active';
const store = {
  get: (k: string, session = false) => { try { return (session ? sessionStorage : localStorage).getItem(k); } catch { return null; } },
  set: (k: string, v: string, session = false) => { try { (session ? sessionStorage : localStorage).setItem(k, v); } catch { /* ignore */ } },
  del: (k: string, session = false) => { try { (session ? sessionStorage : localStorage).removeItem(k); } catch { /* ignore */ } },
};
export const rememberReturnPath = () => {
  const p = window.location.pathname + window.location.search;
  if (p !== '/' && isSafeReturnPath(p)) store.set(RETURN_KEY, p);
};
export const takeIdleNotice = () => { const v = store.get(IDLE_FLAG, true); store.del(IDLE_FLAG, true); return v; };

interface Store extends Data {
  ready: boolean;
  error: string | null;
  me: Profile | null;
  isAdmin: boolean;
  isBroker: boolean;
  demo: boolean;
  authUserId: string | null;
  authChecked: boolean;
  // lookups
  lenderOf: (d: { lender_id: string | null }) => Lender | undefined;
  brokerOf: (d: Deal) => Broker | undefined;
  loaOf: (d: Deal) => Profile | undefined;
  compOf: (d: Deal) => CompBreakdown;
  paymentsOf: (dealId: string) => Payment[];
  activitiesOf: (dealId: string) => Activity[];
  offersOf: (dealId: string) => Offer[];
  filesOf: (dealId: string) => DealFile[];
  // deal actions
  createDeal: (d: Partial<Deal>, opts?: { brokerName?: string }) => Promise<Deal>;
  updateDeal: (id: string, patch: Partial<Deal>) => Promise<void>;
  moveStage: (id: string, stage: string) => Promise<void>;
  deleteDeal: (id: string) => Promise<void>;
  addActivity: (dealId: string, type: ActivityType, body: string, visibility?: Visibility) => Promise<void>;
  addPayment: (p: Partial<Payment>) => Promise<void>;
  deletePayment: (id: string) => Promise<void>;
  relockComp: (id: string) => Promise<void>;
  // offers
  saveOffer: (o: Partial<Offer>) => Promise<Offer>;
  deleteOffer: (id: string) => Promise<void>;
  selectOffer: (id: string) => Promise<void>;
  unselectOffer: (id: string) => Promise<void>;
  // files
  attachFile: (dealId: string, file: File) => Promise<void>;
  openFile: (path: string) => Promise<void>;
  // admin
  saveBroker: (b: Partial<Broker>) => Promise<Broker>;
  saveLender: (l: Partial<Lender>) => Promise<void>;
  updateProfile: (id: string, patch: Partial<Profile>) => Promise<void>;
  updateSettings: (patch: Partial<AppSettings>) => Promise<void>;
  invite: (input: InviteInput) => Promise<void>;
  // broker portal
  submitBrokerDeal: (payload: Record<string, unknown>, file: File | null, uploadedPath?: string | null) => Promise<string>;
  brokerMessage: (dealId: string, body: string) => Promise<void>;
  uploadFile: (file: File) => Promise<string>;
  // misc
  reload: (opts?: { silent?: boolean }) => Promise<void>;
  signOut: () => Promise<void>;
  setDemoUser: (id: string) => void;
  resetDemoData: () => Promise<void>;
  toast: string | null;
  notify: (msg: string) => void;
  ask: (message: string, opts?: AskOpts) => Promise<boolean>;
  pendingAsk: ({ message: string; resolve: (v: boolean) => void } & AskOpts) | null;
  accessToken: () => Promise<string | null>;
  // security & account
  mfaGate: MfaGate;
  mfaEnroll: () => Promise<MfaEnrollment>;
  mfaVerify: (factorId: string, code: string) => Promise<void>;
  mfaUnenroll: (factorId: string) => Promise<void>;
  mfaStatus: () => Promise<{ factorId: string | null; currentLevel: string | null }>;
  resetMfa: (userId: string, name: string) => Promise<void>;
  updateMyPrefs: (fullName: string | null, emailNotifications: boolean | null) => Promise<void>;
  deleteFile: (fileId: string) => Promise<void>;
  importDeals: (rows: Partial<Deal>[], onProgress?: (done: number) => void) => Promise<number>;
  lastSynced: number | null;
}

const Ctx = createContext<Store | null>(null);
export const useStore = () => {
  const s = useContext(Ctx);
  if (!s) throw new Error('useStore outside provider');
  return s;
};

const MAX_UPLOAD = 25 * 1024 * 1024;

export function StoreProvider({ children }: { children: React.ReactNode }) {
  const [data, setData] = useState<Data>(EMPTY);
  const [ready, setReady] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [authUserId, setAuthUserId] = useState<string | null>(isDemo ? DEMO_ADMIN_ID : null);
  const [authChecked, setAuthChecked] = useState(isDemo);
  const [toast, setToast] = useState<string | null>(null);
  const [pendingAsk, setPendingAsk] = useState<Store['pendingAsk']>(null);
  const [mfaGate, setMfaGate] = useState<MfaGate>(null);
  const [lastSynced, setLastSynced] = useState<number | null>(null);
  // Bumped on every change we make, so a background refresh that started earlier can't overwrite it.
  const mutationSeq = useRef(0);
  const inFlight = useRef(0);

  const notify = useCallback((msg: string) => {
    setToast(msg);
    window.setTimeout(() => setToast((t) => (t === msg ? null : t)), 3500);
  }, []);
  // In-app confirm dialog (browser confirm() is blocked in some embedded viewers).
  const ask = useCallback((message: string, opts?: AskOpts) =>
    new Promise<boolean>((resolve) => setPendingAsk({ message, ...opts, resolve: (v) => { setPendingAsk(null); resolve(v); } })), []);

  // ---- auth (Supabase only)
  useEffect(() => {
    if (!supabase) return;
    supabase.auth.getSession().then(({ data }) => {
      // Came back from a sign-in link: return to the page they originally opened (e.g. a deal from an email alert).
      const back = store.get(RETURN_KEY);
      if (data.session && isSafeReturnPath(back) && window.location.pathname === '/' && !window.location.search) {
        try { window.history.replaceState(null, '', back); } catch { /* never block sign-in over a bad saved path */ }
      }
      if (data.session) store.del(RETURN_KEY);
      setAuthUserId(data.session?.user.id ?? null); setAuthChecked(true);
    });
    const { data: sub } = supabase.auth.onAuthStateChange((_e, session) => { setAuthUserId(session?.user.id ?? null); setAuthChecked(true); });
    return () => sub.subscription.unsubscribe();
  }, []);

  const reload = useCallback(async (opts?: { silent?: boolean }) => {
    const silent = !!opts?.silent;
    const seqAtStart = mutationSeq.current;
    try {
      if (!silent) setError(null);
      if (isDemo) setDemoBackendUser(authUserId);
      // Profiles first: RLS returns everyone to staff, only your own row to others.
      const profiles = await backend.list<Profile>('profiles');
      const self = profiles.find((p) => p.id === authUserId);
      const role = self?.active ? self.role : 'pending';
      const settingsRows = await backend.list<AppSettings>('app_settings');
      const settings = settingsRows[0] ?? EMPTY.settings;
      let next: Data;

      // Two-factor: challenge anyone who has it set up; make staff (and brokers, if required) set it up.
      if (!isDemo && (role === 'admin' || role === 'loa' || role === 'broker')) {
        const st = await backend.mfaStatus();
        const required = role === 'broker' ? settings.require_broker_mfa === true : settings.require_staff_mfa !== false;
        if (st.currentLevel !== 'aal2') {
          const gate: MfaGate = st.factorId ? { mode: 'challenge', factorId: st.factorId, required } : required ? { mode: 'enroll', factorId: null, required } : null;
          if (gate) {
            setMfaGate(gate);
            setData({ ...EMPTY, profiles: self ? [self] : [], settings });
            setReady(true);
            return;
          }
        }
      }
      setMfaGate(null);

      if (role === 'broker') {
        const [brokerDeals, brokerActivities, brokers] = await Promise.all([
          backend.listView<BrokerDeal>('broker_deals_v'),
          backend.listView<BrokerActivity>('broker_activity_v'),
          backend.list<Broker>('brokers'),
        ]);
        next = { ...EMPTY, profiles: isDemo ? profiles : [self!], settings, brokerDeals, brokerActivities,
          brokers: isDemo ? brokers.filter((b) => b.id === self?.broker_id) : brokers };
      } else if (role === 'admin' || role === 'loa') {
        const [deals, brokers, lenders, activities, offers, files] = await Promise.all([
          backend.list<Deal>('deals'), backend.list<Broker>('brokers'), backend.list<Lender>('lenders'),
          backend.list<Activity>('activities'), backend.list<Offer>('offers'), backend.list<DealFile>('deal_files'),
        ]);
        let payments: Payment[] = [];
        if (role === 'admin') { try { payments = await backend.list<Payment>('payments'); } catch { payments = []; } }
        next = {
          ...EMPTY,
          deals: deals.map((d) => ({ ...d, docs: d.docs ?? {} })),
          brokers, lenders: lenders.sort((a, b) => a.sort_order - b.sort_order), profiles, activities, payments, offers, files, settings,
        };
      } else {
        next = { ...EMPTY, profiles: self ? [self] : [], settings };
      }
      if (silent && (inFlight.current > 0 || mutationSeq.current !== seqAtStart)) return; // something changed mid-refresh; the next tick will catch up
      setData((prev) => (silent ? stableData(prev, next) : next));
      setLastSynced(Date.now());
      setReady(true);
    } catch (e: any) {
      if (silent) return; // keep showing what we have; the next refresh will try again
      setError(e?.message ?? String(e));
      setReady(true);
    }
  }, [authUserId]);

  useEffect(() => { if (authUserId) { setReady(false); reload(); } }, [authUserId, reload]);

  // ---- background refresh: every minute while the tab is visible, and when you come back to it
  useEffect(() => {
    if (!ready || !authUserId || mfaGate) return;
    let last = Date.now();
    const tick = () => {
      if (document.visibilityState !== 'visible' || Date.now() - last < 20_000) return;
      last = Date.now();
      reload({ silent: true });
    };
    const id = window.setInterval(tick, 60_000);
    window.addEventListener('focus', tick);
    document.addEventListener('visibilitychange', tick);
    return () => { window.clearInterval(id); window.removeEventListener('focus', tick); document.removeEventListener('visibilitychange', tick); };
  }, [ready, authUserId, mfaGate, reload]);

  // ---- sign out after inactivity (shared across tabs)
  const idleMinutes = data.settings.idle_minutes ?? 60;
  useEffect(() => {
    if (isDemo || !supabase || !authUserId) return;
    let lastWrite = 0;
    const bump = () => {
      const now = Date.now();
      if (now - lastWrite > 15_000) { lastWrite = now; store.set(LAST_ACTIVE, String(now)); }
    };
    bump();
    const events = ['mousedown', 'keydown', 'scroll', 'touchstart', 'mousemove'];
    events.forEach((e) => window.addEventListener(e, bump, { passive: true }));
    const id = window.setInterval(async () => {
      const last = Number(store.get(LAST_ACTIVE) ?? Date.now());
      if (Date.now() - last > idleMinutes * 60_000) {
        store.set(IDLE_FLAG, String(idleMinutes), true);
        await supabase!.auth.signOut({ scope: 'local' });
      }
    }, 30_000);
    return () => { events.forEach((e) => window.removeEventListener(e, bump)); window.clearInterval(id); };
  }, [authUserId, idleMinutes]);

  const me = useMemo(() => data.profiles.find((p) => p.id === authUserId) ?? null, [data.profiles, authUserId]);
  const isAdmin = me?.role === 'admin' && me.active;
  const isBroker = me?.role === 'broker' && me.active;

  // ---- lookups
  const lenderOf = useCallback((d: { lender_id: string | null }) => data.lenders.find((l) => l.id === d.lender_id), [data.lenders]);
  const brokerOf = useCallback((d: Deal) => data.brokers.find((b) => b.id === d.broker_id), [data.brokers]);
  const loaOf = useCallback((d: Deal) => data.profiles.find((p) => p.id === d.loa_id), [data.profiles]);
  const compOf = useCallback((d: Deal) => computeComp(d, lenderOf(d), loaOf(d)), [lenderOf, loaOf]);
  const paymentsOf = useCallback((id: string) => data.payments.filter((p) => p.deal_id === id), [data.payments]);
  const offersOf = useCallback((id: string) => data.offers.filter((o) => o.deal_id === id).sort((a, b) => a.created_at.localeCompare(b.created_at)), [data.offers]);
  const filesOf = useCallback((id: string) => data.files.filter((f) => f.deal_id === id), [data.files]);
  const activitiesOf = useCallback(
    (id: string) => data.activities.filter((a) => a.deal_id === id).sort((a, b) => b.created_at.localeCompare(a.created_at)),
    [data.activities],
  );

  // Demo mode mirrors the database rules: LOAs only see their own deals.
  const visibleDeals = useMemo(
    () => (isDemo && me?.role === 'loa' ? data.deals.filter((d) => d.loa_id === me.id) : data.deals),
    [data.deals, me],
  );

  const wrap = useCallback(<A extends unknown[], R>(fn: (...a: A) => Promise<R>) => async (...a: A): Promise<R> => {
    mutationSeq.current++;
    inFlight.current++;
    try { return await fn(...a); } catch (e: any) { notify(`Error: ${e?.message ?? e}`); throw e; }
    finally { inFlight.current--; mutationSeq.current++; }
  }, [notify]);

  const logActivity = useCallback(async (dealId: string, type: ActivityType, body: string, visibility: Visibility = 'internal') => {
    mutationSeq.current++;
    const act = await backend.insert<Activity>('activities', { deal_id: dealId, user_id: authUserId, type, body, visibility });
    const now = new Date().toISOString();
    setData((s) => ({
      ...s,
      activities: [...s.activities, act],
      deals: s.deals.map((d) => (d.id === dealId ? { ...d, last_activity_at: now } : d)),
    }));
    await backend.update<Deal>('deals', dealId, { last_activity_at: now }).catch(() => undefined);
  }, [authUserId]);

  const replaceDeal = (d: Deal) => setData((s) => ({ ...s, deals: s.deals.map((x) => (x.id === d.id ? { ...d, docs: d.docs ?? {} } : x)) }));

  const createDeal = useCallback(wrap(async (d: Partial<Deal>, opts?: { brokerName?: string }) => {
    const rec = await backend.insert<Deal>('deals', { created_by: authUserId, ...d });
    setData((s) => ({ ...s, deals: [...s.deals, { ...rec, docs: rec.docs ?? {} }] }));
    // opts.brokerName covers a broker created moments ago (not in this render's list yet).
    const bName = rec.broker_id ? (opts?.brokerName ?? data.brokers.find((x) => x.id === rec.broker_id)?.company) : undefined;
    await logActivity(rec.id, 'system', `Deal created — source: ${bName ?? 'direct'}`);
    return rec;
  }), [authUserId, data.brokers, logActivity, wrap]);

  const updateDeal = useCallback(wrap(async (id: string, patchIn: Partial<Deal>) => {
    const before = data.deals.find((d) => d.id === id);
    if (!before) return;
    const patch = { ...patchIn };
    const after = { ...before, ...patch } as Deal;
    const notes: string[] = [];
    const lender = (lid: string | null) => data.lenders.find((l) => l.id === lid);
    const loa = (pid: string | null) => data.profiles.find((p) => p.id === pid);
    if (patch.purpose && patch.purpose !== before.purpose) notes.push(`Loan purpose changed: ${before.purpose} → ${patch.purpose}`);
    if ('lender_id' in patch && patch.lender_id !== before.lender_id) notes.push(`Lender changed: ${lender(before.lender_id)?.name ?? 'none'} → ${lender(patch.lender_id ?? null)?.name ?? 'none'}`);
    if ('broker_id' in patch && patch.broker_id !== before.broker_id) {
      const bn = (bid: string | null) => data.brokers.find((b) => b.id === bid)?.company ?? 'none';
      notes.push(`Referring broker changed: ${bn(before.broker_id)} → ${bn(patch.broker_id ?? null)}`);
    }
    if ('loa_id' in patch && patch.loa_id !== before.loa_id) notes.push(`Assigned to ${loa(patch.loa_id ?? null)?.full_name ?? 'unassigned'}`);
    // A funded (locked) deal whose purpose, lender or broker changes gets re-locked at the correct rate.
    const isLocked = before.locked_bps != null || before.locked_broker_pct != null;
    const ruleFieldChanged = (patch.purpose && patch.purpose !== before.purpose) || ('lender_id' in patch && patch.lender_id !== before.lender_id)
      || ('broker_id' in patch && patch.broker_id !== before.broker_id);
    if (isLocked && ruleFieldChanged) {
      const vals = lockValues(after, lender(after.lender_id), loa(after.loa_id));
      Object.assign(patch, vals);
      Object.assign(after, vals);
      notes.push(`Comp re-locked at ${vals.locked_bps ?? 'manual'} bps`);
    }
    if (notes.length || ('approved_amount' in patch && patch.approved_amount !== before.approved_amount)) {
      const c0 = computeComp(before, lender(before.lender_id), loa(before.loa_id));
      const c1 = computeComp(after, lender(after.lender_id), loa(after.loa_id));
      if (c0.broker !== c1.broker) notes.push(`Broker payout ${money(c0.broker)} → ${money(c1.broker)}`);
      if (c0.gross !== c1.gross && notes.length) notes.push(`Expected gross comp ${money(c0.gross)} → ${money(c1.gross)}`);
    }
    const rec = await backend.update<Deal>('deals', id, patch);
    replaceDeal(rec);
    if (notes.length) await logActivity(id, 'system', notes.join(' · '));
  }), [data.deals, data.lenders, data.profiles, data.brokers, logActivity, wrap]);

  const moveStage = useCallback(wrap(async (id: string, stage: string) => {
    const d = data.deals.find((x) => x.id === id);
    if (!d || d.stage === stage) return;
    const patch: Partial<Deal> = { stage };
    const goingFunded = FUNDED_STAGES.has(stage) && !FUNDED_STAGES.has(d.stage);
    const leavingFunded = !FUNDED_STAGES.has(stage) && FUNDED_STAGES.has(d.stage);
    if (goingFunded) {
      if (!d.funded_date) patch.funded_date = today();
      if (d.locked_bps == null && d.locked_broker_pct == null) {
        Object.assign(patch, lockValues(d, data.lenders.find((l) => l.id === d.lender_id), data.profiles.find((p) => p.id === d.loa_id)));
      }
    }
    if (leavingFunded) Object.assign(patch, { locked_bps: null, locked_broker_pct: null, locked_loa_pct: null, funded_date: null });
    const rec = await backend.update<Deal>('deals', id, patch);
    replaceDeal(rec);
    let body = `Moved ${stageDef(d.stage).label} → ${stageDef(stage).label}`;
    if (goingFunded) {
      const c = computeComp(rec, data.lenders.find((l) => l.id === rec.lender_id), data.profiles.find((p) => p.id === rec.loa_id));
      body += ` · Comp locked: gross ${money(c.gross)}${c.broker ? `, broker ${money(c.broker)}` : ''}`;
    }
    if (leavingFunded) body += ' · Comp unlocked';
    await logActivity(id, 'stage', body); // internal (may include $)
    // Separate, money-free status line the broker can see.
    if (d.broker_id && brokerStageLabel(stage) !== brokerStageLabel(d.stage)) {
      await logActivity(id, 'stage', `Status: ${brokerStageLabel(stage)}`, 'broker');
    }
  }), [data.deals, data.lenders, data.profiles, logActivity, wrap]);

  const relockComp = useCallback(wrap(async (id: string) => {
    const d = data.deals.find((x) => x.id === id);
    if (!d) return;
    const vals = lockValues(d, data.lenders.find((l) => l.id === d.lender_id), data.profiles.find((p) => p.id === d.loa_id));
    const rec = await backend.update<Deal>('deals', id, vals);
    replaceDeal(rec);
    await logActivity(id, 'system', `Comp re-locked with current rules (${vals.locked_bps ?? 'manual'} bps, broker ${vals.locked_broker_pct}%)`);
  }), [data.deals, data.lenders, data.profiles, logActivity, wrap]);

  const deleteDeal = useCallback(wrap(async (id: string) => {
    // Remove stored application files first so nothing is left behind in storage.
    for (const f of data.files.filter((x) => x.deal_id === id)) {
      await backend.deleteFile(f.id, f.storage_path).catch(() => undefined);
    }
    await backend.remove('deals', id);
    setData((s) => ({
      ...s,
      deals: s.deals.filter((d) => d.id !== id),
      activities: s.activities.filter((a) => a.deal_id !== id),
      payments: s.payments.filter((p) => p.deal_id !== id),
      offers: s.offers.filter((o) => o.deal_id !== id),
      files: s.files.filter((f) => f.deal_id !== id),
    }));
  }), [data.files, wrap]);

  const addActivity = useCallback(wrap(logActivity), [logActivity, wrap]);

  const addPayment = useCallback(wrap(async (p: Partial<Payment>) => {
    const rec = await backend.insert<Payment>('payments', { created_by: authUserId, ...p });
    setData((s) => ({ ...s, payments: [...s.payments, rec] }));
    const label = rec.kind === 'lender_received' ? 'Comp received from lender' : rec.kind === 'broker_paid' ? 'Broker paid' : 'LOA paid';
    await logActivity(rec.deal_id, 'system', `${label}: ${money(rec.amount)}${rec.method ? ` (${rec.method})` : ''}`);
  }), [authUserId, logActivity, wrap]);

  const deletePayment = useCallback(wrap(async (id: string) => {
    const p = data.payments.find((x) => x.id === id);
    await backend.remove('payments', id);
    setData((s) => ({ ...s, payments: s.payments.filter((x) => x.id !== id) }));
    if (p) await logActivity(p.deal_id, 'system', `Ledger entry removed: ${p.kind.replace('_', ' ')} ${money(p.amount)}`);
  }), [data.payments, logActivity, wrap]);

  // ---- offers
  const saveOffer = useCallback(wrap(async (o: Partial<Offer>) => {
    const lenderName = (lid: string | null | undefined) => data.lenders.find((l) => l.id === lid)?.name ?? 'Lender';
    if (o.id) {
      const { id, ...patch } = o;
      const rec = await backend.update<Offer>('offers', id, patch);
      setData((s) => ({ ...s, offers: s.offers.map((x) => (x.id === id ? rec : x)) }));
      // Keep the deal in sync if the selected offer's terms change.
      const deal = data.deals.find((d) => d.id === rec.deal_id);
      if (deal && deal.selected_offer_id === rec.id) {
        await updateDeal(deal.id, { ...(rec.purpose ? { purpose: rec.purpose } : {}), lender_id: rec.lender_id, approved_amount: rec.line_amount, initial_draw: rec.initial_draw, rate: rec.rate, ...(rec.lender_ref ? { lender_loan_number: rec.lender_ref } : {}) });
      }
      return rec;
    }
    const rec = await backend.insert<Offer>('offers', { created_by: authUserId, ...o });
    setData((s) => ({ ...s, offers: [...s.offers, rec] }));
    await logActivity(rec.deal_id, 'system', `Offer added: ${lenderName(rec.lender_id)}${rec.purpose ? ` (${rec.purpose})` : ''}${rec.line_amount ? ` ${money(rec.line_amount)}` : ''}${rec.rate ? ` @ ${rec.rate}%` : ''}`);
    return rec;
  }), [authUserId, data.lenders, data.deals, logActivity, wrap]);

  const deleteOffer = useCallback(wrap(async (id: string) => {
    const o = data.offers.find((x) => x.id === id);
    await backend.remove('offers', id);
    setData((s) => ({ ...s, offers: s.offers.filter((x) => x.id !== id) }));
    if (o) {
      const deal = data.deals.find((d) => d.id === o.deal_id);
      if (deal?.selected_offer_id === id) {
        const rec = await backend.update<Deal>('deals', deal.id, { selected_offer_id: null });
        replaceDeal(rec);
      }
      await logActivity(o.deal_id, 'system', `Offer removed: ${data.lenders.find((l) => l.id === o.lender_id)?.name ?? 'Lender'}`);
    }
  }), [data.offers, data.deals, data.lenders, logActivity, wrap]);

  const selectOffer = useCallback(wrap(async (id: string) => {
    const o = data.offers.find((x) => x.id === id);
    if (!o) return;
    const deal = data.deals.find((d) => d.id === o.deal_id);
    if (!deal) return;
    // Demote any other selected offer on this deal.
    for (const other of data.offers.filter((x) => x.deal_id === o.deal_id && x.id !== id && x.status === 'selected')) {
      const r = await backend.update<Offer>('offers', other.id, { status: 'offered' });
      setData((s) => ({ ...s, offers: s.offers.map((x) => (x.id === r.id ? r : x)) }));
    }
    const rec = await backend.update<Offer>('offers', id, { status: 'selected' });
    setData((s) => ({ ...s, offers: s.offers.map((x) => (x.id === id ? rec : x)) }));
    await updateDeal(deal.id, {
      selected_offer_id: id,
      ...(o.purpose ? { purpose: o.purpose } : {}),
      lender_id: o.lender_id,
      approved_amount: o.line_amount,
      initial_draw: o.initial_draw,
      rate: o.rate,
      ...(o.lender_ref ? { lender_loan_number: o.lender_ref } : {}),
    });
    await logActivity(deal.id, 'system', `Selected offer: ${data.lenders.find((l) => l.id === o.lender_id)?.name ?? 'Lender'} ${money(o.line_amount)}${o.purpose ? ` (${o.purpose} purpose)` : ''}`);
  }), [data.offers, data.deals, data.lenders, updateDeal, logActivity, wrap]);

  const unselectOffer = useCallback(wrap(async (id: string) => {
    const o = data.offers.find((x) => x.id === id);
    if (!o) return;
    const rec = await backend.update<Offer>('offers', id, { status: 'offered' });
    setData((s) => ({ ...s, offers: s.offers.map((x) => (x.id === id ? rec : x)) }));
    const d = await backend.update<Deal>('deals', o.deal_id, { selected_offer_id: null });
    replaceDeal(d);
  }), [data.offers, wrap]);

  // ---- files
  const uploadFile = useCallback(wrap(async (file: File) => {
    if (file.size > MAX_UPLOAD) throw new Error('File is larger than 25 MB');
    return backend.upload(file);
  }), [wrap]);

  const attachFile = useCallback(wrap(async (dealId: string, file: File) => {
    if (file.size > MAX_UPLOAD) throw new Error('File is larger than 25 MB');
    const path = await backend.upload(file);
    const rec = await backend.insert<DealFile>('deal_files', { deal_id: dealId, storage_path: path, file_name: file.name, kind: 'application', uploaded_by: authUserId });
    setData((s) => ({ ...s, files: [...s.files, rec] }));
    await logActivity(dealId, 'system', `Application uploaded: ${file.name}`);
  }), [authUserId, logActivity, wrap]);

  const openFile = useCallback(wrap(async (path: string) => {
    const url = await backend.fileUrl(path);
    if (!url) { notify(isDemo ? 'Sample file — nothing to open in demo mode' : 'File not available'); return; }
    window.open(url, '_blank', 'noopener');
  }), [notify, wrap]);

  // ---- admin
  const saveBroker = useCallback(wrap(async (b: Partial<Broker>) => {
    if (b.id) {
      const { id, ...patch } = b;
      const rec = await backend.update<Broker>('brokers', id, patch);
      setData((s) => ({ ...s, brokers: s.brokers.map((x) => (x.id === id ? rec : x)) }));
      return rec;
    }
    const rec = await backend.insert<Broker>('brokers', b);
    setData((s) => ({ ...s, brokers: [...s.brokers, rec] }));
    return rec;
  }), [wrap]);

  const saveLender = useCallback(wrap(async (l: Partial<Lender>) => {
    if (l.id) {
      const { id, ...patch } = l;
      const rec = await backend.update<Lender>('lenders', id, patch);
      setData((s) => ({ ...s, lenders: s.lenders.map((x) => (x.id === id ? rec : x)) }));
    } else {
      const rec = await backend.insert<Lender>('lenders', { sort_order: data.lenders.length + 1, ...l });
      setData((s) => ({ ...s, lenders: [...s.lenders, rec] }));
    }
  }), [data.lenders.length, wrap]);

  const updateProfile = useCallback(wrap(async (id: string, patch: Partial<Profile>) => {
    const rec = await backend.update<Profile>('profiles', id, patch);
    setData((s) => ({ ...s, profiles: s.profiles.map((x) => (x.id === id ? rec : x)) }));
  }), [wrap]);

  const updateSettings = useCallback(wrap(async (patch: Partial<AppSettings>) => {
    const rec = await backend.update<AppSettings>('app_settings', 1, patch);
    setData((s) => ({ ...s, settings: rec }));
  }), [wrap]);

  const invite = useCallback(wrap(async (input: InviteInput) => {
    const r = await backend.invite(input);
    const profiles = await backend.list<Profile>('profiles');
    setData((s) => ({ ...s, profiles }));
    notify(r.existed ? `${input.email} already had an account — role updated` : `Invite sent to ${input.email}`);
  }), [notify, wrap]);

  // ---- broker portal
  const submitBrokerDeal = useCallback(wrap(async (payload: Record<string, unknown>, file: File | null, uploadedPath?: string | null) => {
    let path = uploadedPath ?? null;
    if (file && !path) {
      if (file.size > MAX_UPLOAD) throw new Error('File is larger than 25 MB');
      path = await backend.upload(file);
    }
    const id = await backend.submitBrokerDeal(payload, path, file?.name ?? null);
    await reload();
    return id;
  }), [reload, wrap]);

  const brokerMessage = useCallback(wrap(async (dealId: string, body: string) => {
    await backend.brokerMessage(dealId, body);
    const brokerActivities = await backend.listView<BrokerActivity>('broker_activity_v');
    setData((s) => ({ ...s, brokerActivities }));
  }), [wrap]);

  // ---- security & account
  const mfaEnroll = useCallback(wrap(() => backend.mfaEnroll()), [wrap]);
  const mfaVerify = useCallback(async (factorId: string, code: string) => {
    await backend.mfaVerify(factorId, code); // throws a friendly message on a bad code
    setReady(false);
    await reload();
  }, [reload]);
  const mfaUnenroll = useCallback(wrap(async (factorId: string) => {
    await backend.mfaUnenroll(factorId);
    setReady(false);
    await reload();
  }), [reload, wrap]);
  const mfaStatus = useCallback(() => backend.mfaStatus(), []);
  const resetMfa = useCallback(wrap(async (userId: string, name: string) => {
    const n = await backend.resetMfa(userId);
    notify(n ? `Two-factor reset for ${name}. They’ll set it up again at next sign-in.` : `${name} didn’t have two-factor set up.`);
  }), [notify, wrap]);
  const updateMyPrefs = useCallback(wrap(async (fullName: string | null, emailNotifications: boolean | null) => {
    await backend.updateMyPrefs(fullName, emailNotifications);
    const profiles = await backend.list<Profile>('profiles');
    setData((s) => ({ ...s, profiles: s.profiles.map((p) => profiles.find((x) => x.id === p.id) ?? p) }));
    notify('Saved');
  }), [notify, wrap]);
  const deleteFile = useCallback(wrap(async (fileId: string) => {
    const f = data.files.find((x) => x.id === fileId);
    if (!f) return;
    await backend.deleteFile(f.id, f.storage_path);
    setData((s) => ({ ...s, files: s.files.filter((x) => x.id !== fileId) }));
    await logActivity(f.deal_id, 'system', `Application file deleted: ${f.file_name}`);
  }), [data.files, logActivity, wrap]);
  const importDeals = useCallback(wrap(async (rows: Partial<Deal>[], onProgress?: (done: number) => void) => {
    let done = 0;
    const created: Deal[] = [];
    const acts: Activity[] = [];
    for (const row of rows) {
      let r = { ...row };
      if (r.stage && FUNDED_STAGES.has(r.stage)) {
        if (!r.funded_date) r.funded_date = today();
        if (r.manual_gross_comp == null) {
          r = { ...r, ...lockValues({ ...(r as Deal), locked_bps: null, locked_broker_pct: null, locked_loa_pct: null }, data.lenders.find((l) => l.id === r.lender_id), data.profiles.find((p) => p.id === r.loa_id)) };
        }
      }
      const rec = await backend.insert<Deal>('deals', { created_by: authUserId, source: 'internal', ...r });
      created.push({ ...rec, docs: rec.docs ?? {} });
      acts.push(await backend.insert<Activity>('activities', { deal_id: rec.id, user_id: authUserId, type: 'system', body: 'Imported from CSV', visibility: 'internal' }));
      done++;
      onProgress?.(done);
    }
    setData((s) => ({ ...s, deals: [...s.deals, ...created], activities: [...s.activities, ...acts] }));
    return done;
  }), [authUserId, data.lenders, data.profiles, wrap]);

  const signOut = useCallback(async () => { if (supabase) await supabase.auth.signOut({ scope: 'local' }); }, []);
  const resetDemoData = useCallback(async () => { resetDemo(); await reload(); notify('Demo data reset'); }, [reload, notify]);

  const value: Store = {
    ...data,
    deals: visibleDeals,
    ready, error, me, isAdmin, isBroker, demo: isDemo, authUserId, authChecked,
    lenderOf, brokerOf, loaOf, compOf, paymentsOf, activitiesOf, offersOf, filesOf,
    createDeal, updateDeal, moveStage, deleteDeal, addActivity, addPayment, deletePayment, relockComp,
    saveOffer, deleteOffer, selectOffer, unselectOffer, attachFile, openFile,
    saveBroker, saveLender, updateProfile, updateSettings, invite,
    submitBrokerDeal, brokerMessage, uploadFile,
    reload, signOut,
    setDemoUser: (id) => setAuthUserId(id), resetDemoData,
    toast, notify, ask, pendingAsk, accessToken: () => backend.accessToken(),
    mfaGate, mfaEnroll, mfaVerify, mfaUnenroll, mfaStatus, resetMfa, updateMyPrefs, deleteFile, importDeals, lastSynced,
  };

  return <Ctx.Provider value={value}>{children}</Ctx.Provider>;
}
