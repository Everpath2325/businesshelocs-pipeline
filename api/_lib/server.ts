/**
 * Shared server helpers for the Vercel functions in /api.
 * (Files under api/_lib are not deployed as routes.)
 */
import { createClient, type SupabaseClient } from '@supabase/supabase-js';
import { timingSafeEqual } from 'node:crypto';

export const siteUrl = () => (process.env.SITE_URL || 'https://app.businesshelocs.com').replace(/\/+$/, '');

export function adminClient(): SupabaseClient | null {
  const injected = (globalThis as any).__BH_TEST_ADMIN_CLIENT__; // test hook only
  if (injected) return injected as SupabaseClient;
  const url = process.env.SUPABASE_URL || process.env.VITE_SUPABASE_URL;
  const key = process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!url || !key) return null;
  return createClient(url, key, { auth: { persistSession: false, autoRefreshToken: false } });
}

export function readBody(req: any): Record<string, any> {
  if (!req.body) return {};
  if (typeof req.body === 'string') {
    try { return JSON.parse(req.body); } catch { return {}; }
  }
  return req.body;
}

/** Decodes the (already verified) JWT payload to read the session's assurance level. */
export function tokenAal(token: string): string {
  try {
    const part = token.split('.')[1];
    const json = Buffer.from(part.replace(/-/g, '+').replace(/_/g, '/'), 'base64').toString('utf8');
    return JSON.parse(json).aal ?? 'aal1';
  } catch { return 'aal1'; }
}

export interface Caller { id: string; email: string | null; role: string; active: boolean; aal: string }

/**
 * Verifies the caller's Supabase session and, if 2FA is required for staff,
 * that this session has passed it. Returns an error tuple for the response.
 */
export async function requireAdmin(admin: SupabaseClient, req: any): Promise<{ caller?: Caller; status?: number; error?: string }> {
  const token = String(req.headers?.authorization || '').replace(/^Bearer\s+/i, '');
  if (!token) return { status: 401, error: 'Not signed in' };
  const { data: who, error } = await admin.auth.getUser(token);
  if (error || !who?.user) return { status: 401, error: 'Session expired — sign in again' };
  const { data: prof } = await admin.from('profiles').select('role, active, email').eq('id', who.user.id).single();
  if (!prof || prof.role !== 'admin' || !prof.active) return { status: 403, error: 'Admins only' };
  const aal = tokenAal(token);
  const { data: settings } = await admin.from('app_settings').select('require_staff_mfa').eq('id', 1).maybeSingle();
  if ((settings?.require_staff_mfa ?? true) && aal !== 'aal2') return { status: 403, error: 'Two-factor verification required' };
  return { caller: { id: who.user.id, email: prof.email ?? null, role: prof.role, active: prof.active, aal } };
}

export function secretMatches(given: unknown, expected: string | undefined): boolean {
  if (!expected || typeof given !== 'string') return false;
  const a = Buffer.from(given), b = Buffer.from(expected);
  return a.length === b.length && timingSafeEqual(a, b);
}

export const isEmail = (v: string) => /^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(v);

export interface EmailResult { sent: number; skipped?: string; errors?: string[] }

/** Sends one email per recipient through Resend (recipients never see each other). */
export async function sendEmails(to: string[], subject: string, text: string, html: string): Promise<EmailResult> {
  const key = process.env.RESEND_API_KEY;
  const from = process.env.NOTIFY_FROM;
  if (!key || !from) return { sent: 0, skipped: 'Email not configured (RESEND_API_KEY / NOTIFY_FROM)' };
  const unique = [...new Set(to.filter((e) => e && isEmail(e)).map((e) => e.toLowerCase()))];
  let sent = 0;
  const errors: string[] = [];
  for (const addr of unique) {
    try {
      const res = await fetch('https://api.resend.com/emails', {
        method: 'POST',
        headers: { Authorization: `Bearer ${key}`, 'Content-Type': 'application/json' },
        body: JSON.stringify({ from, to: [addr], subject, text, html }),
      });
      if (res.ok) sent++;
      else errors.push(`${addr}: ${res.status} ${(await res.text()).slice(0, 200)}`);
    } catch (e: any) {
      errors.push(`${addr}: ${e?.message ?? e}`);
    }
  }
  return errors.length ? { sent, errors } : { sent };
}

export const escapeHtml = (s: string) =>
  s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;').replace(/'/g, '&#39;');

/** "Jane Doe" -> "Jane D." — keeps emails low on personal detail. */
export const shortName = (full: string | null | undefined) => {
  const parts = String(full ?? '').trim().split(/\s+/).filter(Boolean);
  if (!parts.length) return 'a borrower';
  return parts.length === 1 ? parts[0] : `${parts[0]} ${parts[parts.length - 1][0].toUpperCase()}.`;
};

export function emailLayout(heading: string, lines: string[], ctaLabel: string, ctaUrl: string) {
  const text = [heading, '', ...lines, '', `${ctaLabel}: ${ctaUrl}`, '', '— Business HELOCs pipeline. You can turn these alerts off under My account.'].join('\n');
  const html = `<!doctype html><html><body style="margin:0;background:#f5f7f6;font-family:Arial,Helvetica,sans-serif;color:#12201f">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0"><tr><td align="center" style="padding:28px 12px">
<table role="presentation" width="100%" style="max-width:520px;background:#ffffff;border:1px solid #e3e8e7;border-radius:12px" cellpadding="0" cellspacing="0">
<tr><td style="padding:18px 24px;background:#0f3d3e;border-radius:12px 12px 0 0;color:#ffffff;font-weight:bold">Business HELOCs</td></tr>
<tr><td style="padding:24px">
<h1 style="font-size:18px;margin:0 0 12px">${escapeHtml(heading)}</h1>
${lines.map((l) => `<p style="font-size:15px;line-height:1.5;margin:0 0 10px">${escapeHtml(l)}</p>`).join('')}
<p style="margin:20px 0 4px"><a href="${escapeHtml(ctaUrl)}" style="display:inline-block;background:#0f3d3e;color:#ffffff;text-decoration:none;padding:10px 18px;border-radius:7px;font-weight:bold">${escapeHtml(ctaLabel)}</a></p>
</td></tr>
<tr><td style="padding:14px 24px;border-top:1px solid #eef2f1;font-size:12px;color:#6b7877">You can turn these alerts off under My account.</td></tr>
</table></td></tr></table></body></html>`;
  return { text, html };
}
