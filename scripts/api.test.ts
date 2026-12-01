// Tests for the Vercel API functions with a fake Supabase admin client and a fake email API.
import invite from '../api/invite';
import adminApi from '../api/admin';
import notify from '../api/notify';
import extract from '../api/extract';

let fails = 0;
const ok = (name: string, cond: boolean, got?: unknown) => { if (!cond) fails++; console.log(`${cond ? 'PASS' : 'FAIL'}  ${name}${cond ? '' : `  (got ${JSON.stringify(got)})`}`); };

// ---------- fake Supabase ----------
type Row = Record<string, any>;
function fakeDb(tables: Record<string, Row[]>, users: Record<string, { id: string; email: string }>) {
  const factors: Record<string, { id: string }[]> = { 'u-loa': [{ id: 'f1' }, { id: 'f2' }] };
  const invited: string[] = [];
  const from = (t: string) => {
    const filters: ((r: Row) => boolean)[] = [];
    let upsertRow: Row | null = null;
    const q: any = {
      select: () => q,
      eq: (c: string, v: any) => { filters.push((r) => r[c] === v); return q; },
      ilike: (c: string, v: string) => { filters.push((r) => String(r[c] ?? '').toLowerCase() === v.toLowerCase()); return q; },
      upsert: (row: Row) => { upsertRow = row; return q; },
      rows: () => (tables[t] ?? []).filter((r) => filters.every((f) => f(r))),
      maybeSingle: async () => ({ data: q.rows()[0] ?? null, error: null }),
      single: async () => {
        if (upsertRow) {
          const list = tables[t] ?? (tables[t] = []);
          const i = list.findIndex((r) => r.id === upsertRow!.id);
          if (i >= 0) list[i] = { ...list[i], ...upsertRow }; else list.push({ ...upsertRow });
          return { data: list.find((r) => r.id === upsertRow!.id), error: null };
        }
        const r = q.rows()[0];
        return r ? { data: r, error: null } : { data: null, error: { message: 'not found' } };
      },
      then: (resolve: any) => resolve({ data: q.rows(), error: null }),
    };
    return q;
  };
  return {
    invited, factors,
    client: {
      from,
      auth: {
        getUser: async (token: string) => (users[token] ? { data: { user: users[token] }, error: null } : { data: { user: null }, error: { message: 'bad token' } }),
        admin: {
          inviteUserByEmail: async (email: string) => {
            if ((tables.profiles ?? []).some((p) => p.email === email)) return { data: { user: null }, error: { message: 'already registered' } };
            invited.push(email);
            const id = `u-new-${invited.length}`;
            tables.profiles.push({ id, email, role: 'pending', active: true });
            return { data: { user: { id, email } }, error: null };
          },
          mfa: {
            listFactors: async ({ userId }: { userId: string }) => ({ data: { factors: factors[userId] ?? [] }, error: null }),
            deleteFactor: async ({ id, userId }: { id: string; userId: string }) => { factors[userId] = (factors[userId] ?? []).filter((f) => f.id !== id); return { data: { id }, error: null }; },
          },
        },
      },
    },
  };
}
const jwt = (aal: string) => `x.${Buffer.from(JSON.stringify({ aal })).toString('base64url')}.y`;
const ADMIN2 = jwt('aal2'), ADMIN1 = jwt('aal1'), LOA = jwt('aal2') + 'loa';

function res() {
  const r: any = { statusCode: 0, body: null };
  r.status = (c: number) => { r.statusCode = c; return r; };
  r.json = (b: any) => { r.body = b; return r; };
  return r;
}
const call = async (h: any, body: any, headers: Record<string, string> = {}) => { const r = res(); await h({ method: 'POST', body, headers }, r); return r; };

// fake email API
const sent: { to: string[]; subject: string; text: string }[] = [];
(globalThis as any).fetch = async (url: string, init: any) => {
  if (String(url).startsWith('https://api.resend.com')) { const b = JSON.parse(init.body); sent.push({ to: b.to, subject: b.subject, text: b.text }); return { ok: true, text: async () => '' }; }
  throw new Error('unexpected fetch ' + url);
};

async function main() {
  const tables: Record<string, Row[]> = {
    profiles: [
      { id: 'u-admin', email: 'admin@x.com', role: 'admin', active: true, email_notifications: true },
      { id: 'u-admin2', email: 'admin2@x.com', role: 'admin', active: true, email_notifications: false },
      { id: 'u-loa', email: 'loa@x.com', role: 'loa', active: true, email_notifications: true },
      { id: 'u-b1', email: 'dana@broker.com', role: 'broker', broker_id: 'b1', active: true, email_notifications: true, full_name: 'Dana Cole' },
      { id: 'u-b1off', email: 'off@broker.com', role: 'broker', broker_id: 'b1', active: false, email_notifications: true },
      { id: 'u-b2', email: 'other@broker2.com', role: 'broker', broker_id: 'b2', active: true, email_notifications: true },
    ],
    brokers: [{ id: 'b1', company: 'Summit Ridge' }, { id: 'b2', company: 'Other Co' }],
    app_settings: [{ id: 1, require_staff_mfa: true }],
    deals: [
      { id: 'd1', source: 'broker_portal', broker_id: 'b1', borrower_name: 'Jane Q Doe', loa_id: 'u-loa' },
      { id: 'd2', source: 'internal', broker_id: null, borrower_name: 'Internal Person', loa_id: null },
      { id: 'd3', source: 'broker_portal', broker_id: 'b1', borrower_name: 'Unassigned Guy', loa_id: null },
    ],
    activities: [
      { id: 'a1', deal_id: 'd1', user_id: 'u-loa', type: 'stage', body: 'Status: Underwriting', visibility: 'broker' },
      { id: 'a2', deal_id: 'd1', user_id: 'u-b1', type: 'note', body: 'SSN is 123-45-6789 call me', visibility: 'broker' },
      { id: 'a3', deal_id: 'd1', user_id: 'u-loa', type: 'note', body: 'internal', visibility: 'internal' },
      { id: 'a4', deal_id: 'd1', user_id: 'u-b1', type: 'system', body: 'Submitted through the broker portal', visibility: 'broker' },
      { id: 'a5', deal_id: 'd3', user_id: 'u-b1', type: 'note', body: 'hello', visibility: 'broker' },
      { id: 'a6', deal_id: 'd1', user_id: 'u-admin', type: 'note', body: 'Approved at $150K for 12 Maple Ln', visibility: 'broker' },
    ],
  };
  const fake = fakeDb(tables, { [ADMIN2]: { id: 'u-admin', email: 'admin@x.com' }, [ADMIN1]: { id: 'u-admin', email: 'admin@x.com' }, [LOA]: { id: 'u-loa', email: 'loa@x.com' } });
  (globalThis as any).__BH_TEST_ADMIN_CLIENT__ = fake.client;
  process.env.SITE_URL = 'https://app.businesshelocs.com';

  // ---- invite ----
  let r = await call(invite, { email: 'new@x.com', role: 'loa' });
  ok('invite: no token -> 401', r.statusCode === 401, r);
  r = await call(invite, { email: 'new@x.com', role: 'loa' }, { authorization: `Bearer ${LOA}` });
  ok('invite: LOA caller -> 403', r.statusCode === 403, r);
  r = await call(invite, { email: 'new@x.com', role: 'loa' }, { authorization: `Bearer ${ADMIN1}` });
  ok('invite: admin without 2FA -> 403', r.statusCode === 403 && /Two-factor/.test(r.body.error), r.body);
  r = await call(invite, { email: 'nope', role: 'loa' }, { authorization: `Bearer ${ADMIN2}` });
  ok('invite: bad email -> 400', r.statusCode === 400, r.body);
  r = await call(invite, { email: 'b@x.com', role: 'broker' }, { authorization: `Bearer ${ADMIN2}` });
  ok('invite: broker without company -> 400', r.statusCode === 400, r.body);
  r = await call(invite, { email: 'b@x.com', role: 'broker', broker_id: 'zzz' }, { authorization: `Bearer ${ADMIN2}` });
  ok('invite: unknown broker company -> 400', r.statusCode === 400, r.body);
  r = await call(invite, { email: 'New.LOA@x.com', full_name: 'New Loa', role: 'loa' }, { authorization: `Bearer ${ADMIN2}` });
  ok('invite: new LOA ok', r.statusCode === 200 && r.body.profile.role === 'loa' && r.body.existed === false, r.body);
  ok('invite: email lower-cased', fake.invited.includes('new.loa@x.com'), fake.invited);
  r = await call(invite, { email: 'broker@x.com', role: 'broker', broker_id: 'b1' }, { authorization: `Bearer ${ADMIN2}` });
  ok('invite: broker linked to company', r.statusCode === 200 && r.body.profile.broker_id === 'b1' && r.body.profile.role === 'broker', r.body);
  r = await call(invite, { email: 'loa@x.com', role: 'admin' }, { authorization: `Bearer ${ADMIN2}` });
  ok('invite: existing user -> role updated', r.statusCode === 200 && r.body.existed === true && tables.profiles.find((p) => p.id === 'u-loa')!.role === 'admin', r.body);
  tables.profiles.find((p) => p.id === 'u-loa')!.role = 'loa';
  r = await call(invite, { email: 'admin@x.com', role: 'loa' }, { authorization: `Bearer ${ADMIN2}` });
  ok('invite: cannot demote yourself', r.statusCode === 400, r.body);
  ok('invite: GET rejected', (await (async () => { const x = res(); await invite({ method: 'GET', headers: {} }, x); return x.statusCode; })()) === 405);

  // ---- admin reset_mfa ----
  r = await call(adminApi, { action: 'reset_mfa', user_id: '00000000-0000-0000-0000-000000000000' }, { authorization: `Bearer ${LOA}` });
  ok('reset_mfa: LOA caller -> 403', r.statusCode === 403, r.body);
  r = await call(adminApi, { action: 'nope' }, { authorization: `Bearer ${ADMIN2}` });
  ok('admin: unknown action -> 400', r.statusCode === 400, r.body);
  tables.profiles.push({ id: '11111111-1111-1111-1111-111111111111', email: 'phone@x.com', role: 'loa', active: true });
  fake.factors['11111111-1111-1111-1111-111111111111'] = [{ id: 'fa' }, { id: 'fb' }];
  r = await call(adminApi, { action: 'reset_mfa', user_id: '11111111-1111-1111-1111-111111111111' }, { authorization: `Bearer ${ADMIN2}` });
  ok('reset_mfa: removes all factors', r.statusCode === 200 && r.body.removed === 2 && fake.factors['11111111-1111-1111-1111-111111111111'].length === 0, r.body);

  // ---- notify ----
  process.env.NOTIFY_WEBHOOK_SECRET = 'topsecret';
  r = await call(notify, { table: 'deals', id: 'd1' }, { 'x-webhook-secret': 'wrong' });
  ok('notify: bad secret -> 401', r.statusCode === 401);
  r = await call(notify, { table: 'deals', id: 'd1' }, { 'x-webhook-secret': 'topsecret' });
  ok('notify: no email config -> skipped, no crash', r.statusCode === 200 && /not configured/.test(r.body.skipped), r.body);
  process.env.RESEND_API_KEY = 're_test'; process.env.NOTIFY_FROM = 'Business HELOCs <pipeline@businesshelocs.com>';

  sent.length = 0;
  r = await call(notify, { table: 'deals', id: 'd1' }, { 'x-webhook-secret': 'topsecret' });
  ok('new portal deal -> active admins who want alerts', r.body.sent === 1 && sent[0].to[0] === 'admin@x.com', { body: r.body, sent });
  ok('new deal email has no borrower name', !sent[0].text.includes('Jane') && sent[0].text.includes('Summit Ridge'), sent[0].text);
  ok('new deal email links to the deal', sent[0].text.includes('https://app.businesshelocs.com/?deal=d1'), sent[0].text);

  sent.length = 0;
  r = await call(notify, { table: 'deals', id: 'd2' }, { 'x-webhook-secret': 'topsecret' });
  ok('internal deal -> no email', sent.length === 0 && r.body.skipped, r.body);

  sent.length = 0;
  await call(notify, { table: 'activities', id: 'a1' }, { 'x-webhook-secret': 'topsecret' });
  // b1 has: dana (active), off@ (inactive), broker@x.com (invited above). b2's user must never get it.
  ok('status update -> only active users of that broker', JSON.stringify(sent.map((m) => m.to[0]).sort()) === JSON.stringify(['broker@x.com', 'dana@broker.com']), sent.map((m) => m.to));
  ok('status email shows status + short name', sent[0].subject === 'Jane D.: Underwriting' && sent[0].text.includes('/deal/d1'), sent[0]);

  sent.length = 0;
  await call(notify, { table: 'activities', id: 'a6' }, { 'x-webhook-secret': 'topsecret' });
  ok('shared note -> broker users, without the note text', sent.length === 2 && sent.every((m) => !m.text.includes('150K') && !m.text.includes('Maple')), sent);

  sent.length = 0;
  await call(notify, { table: 'activities', id: 'a2' }, { 'x-webhook-secret': 'topsecret' });
  ok('broker message -> assigned LOA', sent.length === 1 && sent[0].to[0] === 'loa@x.com', sent);
  ok('broker message email never includes message body', !sent[0].text.includes('6789'), sent[0].text);

  sent.length = 0;
  await call(notify, { table: 'activities', id: 'a5' }, { 'x-webhook-secret': 'topsecret' });
  ok('broker message on unassigned deal -> admins', sent.length === 1 && sent[0].to[0] === 'admin@x.com', sent);

  sent.length = 0;
  await call(notify, { table: 'activities', id: 'a3' }, { 'x-webhook-secret': 'topsecret' });
  await call(notify, { table: 'activities', id: 'a4' }, { 'x-webhook-secret': 'topsecret' });
  ok('internal note + broker system event -> no email', sent.length === 0, sent);

  r = await call(notify, { table: 'payments', id: 'x' }, { 'x-webhook-secret': 'topsecret' });
  ok('notify: unknown table -> 400', r.statusCode === 400);

  // ---- extract placeholder ----
  r = res(); extract({ method: 'POST' }, r);
  ok('extract placeholder answers 501', r.statusCode === 501);

  console.log(fails ? `\n${fails} FAILED` : '\nAll API checks passed');
  process.exit(fails ? 1 : 0);
}
main();
