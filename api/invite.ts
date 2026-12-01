/**
 * POST /api/invite  { email, full_name?, role: 'loa' | 'broker' | 'admin', broker_id? }
 * Admin-only (and 2FA-verified when staff 2FA is required). Sends a Supabase
 * invite email and sets the new user's role (and broker company, for broker
 * users). If the person already has an account, it just updates their role.
 *
 * Vercel env (server-only): SUPABASE_SERVICE_ROLE_KEY, VITE_SUPABASE_URL, SITE_URL
 */
import { adminClient, isEmail, readBody, requireAdmin, siteUrl } from './_lib/server.js';

export default async function handler(req: any, res: any) {
  if (req.method !== 'POST') return res.status(405).json({ error: 'POST only' });
  const admin = adminClient();
  if (!admin) return res.status(500).json({ error: 'Server is missing SUPABASE_SERVICE_ROLE_KEY. Add it in Vercel and redeploy.' });

  const auth = await requireAdmin(admin, req);
  if (!auth.caller) return res.status(auth.status!).json({ error: auth.error });

  const body = readBody(req);
  const email = String(body.email || '').trim().toLowerCase();
  const fullName = body.full_name ? String(body.full_name).trim().slice(0, 120) : null;
  const role = String(body.role || '');
  const brokerId = body.broker_id ? String(body.broker_id) : null;
  if (!isEmail(email)) return res.status(400).json({ error: 'Enter a valid email' });
  if (!['loa', 'broker', 'admin'].includes(role)) return res.status(400).json({ error: 'Invalid role' });
  if (role === 'broker') {
    if (!brokerId) return res.status(400).json({ error: 'Pick the broker company for this user' });
    const { data: b } = await admin.from('brokers').select('id').eq('id', brokerId).maybeSingle();
    if (!b) return res.status(400).json({ error: 'Broker company not found' });
  }

  // Invite, or find the existing account.
  let userId: string | null = null;
  let existed = false;
  const { data: inv, error: invErr } = await admin.auth.admin.inviteUserByEmail(email, {
    data: fullName ? { full_name: fullName } : undefined,
    redirectTo: siteUrl(),
  });
  if (inv?.user) {
    userId = inv.user.id;
  } else {
    const { data: existing } = await admin.from('profiles').select('id').ilike('email', email).maybeSingle();
    if (!existing) return res.status(400).json({ error: invErr?.message || 'Could not invite this email' });
    userId = existing.id;
    existed = true;
  }
  if (userId === auth.caller.id && role !== 'admin') return res.status(400).json({ error: 'You can’t change your own role' });

  // Set role / broker link. (The signup trigger creates the row as 'pending'.)
  const patch: Record<string, unknown> = { role, broker_id: role === 'broker' ? brokerId : null, active: true, email };
  if (fullName) patch.full_name = fullName;
  const { data: profile, error: upErr } = await admin.from('profiles').upsert({ id: userId, ...patch }, { onConflict: 'id' }).select().single();
  if (upErr) return res.status(500).json({ error: upErr.message });

  return res.status(200).json({ profile, existed });
}
