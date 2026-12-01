/**
 * POST /api/admin  { action: 'reset_mfa', user_id }
 * Admin-only. Removes a user's two-factor factors (e.g. lost phone) so they
 * can set it up again at their next sign-in.
 *
 * Vercel env (server-only): SUPABASE_SERVICE_ROLE_KEY, VITE_SUPABASE_URL
 */
import { adminClient, readBody, requireAdmin } from './_lib/server.js';

export default async function handler(req: any, res: any) {
  if (req.method !== 'POST') return res.status(405).json({ error: 'POST only' });
  const admin = adminClient();
  if (!admin) return res.status(500).json({ error: 'Server is missing SUPABASE_SERVICE_ROLE_KEY. Add it in Vercel and redeploy.' });

  const auth = await requireAdmin(admin, req);
  if (!auth.caller) return res.status(auth.status!).json({ error: auth.error });

  const body = readBody(req);
  if (body.action !== 'reset_mfa') return res.status(400).json({ error: 'Unknown action' });
  const userId = String(body.user_id || '');
  if (!/^[0-9a-f-]{36}$/i.test(userId)) return res.status(400).json({ error: 'Invalid user' });
  if (userId === auth.caller.id) return res.status(400).json({ error: 'Use My account to change your own two-factor' });

  const { data: target } = await admin.from('profiles').select('id').eq('id', userId).maybeSingle();
  if (!target) return res.status(404).json({ error: 'User not found' });

  const { data: list, error: listErr } = await admin.auth.admin.mfa.listFactors({ userId });
  if (listErr) return res.status(500).json({ error: listErr.message });
  let removed = 0;
  for (const f of list?.factors ?? []) {
    const { error } = await admin.auth.admin.mfa.deleteFactor({ id: f.id, userId });
    if (error) return res.status(500).json({ error: error.message, removed });
    removed++;
  }
  return res.status(200).json({ removed });
}
