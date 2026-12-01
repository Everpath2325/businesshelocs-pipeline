/**
 * POST /api/notify   { table: 'deals' | 'activities', id }
 * Called by the database (see the "Email alerts" section of schema.sql) with
 * header x-webhook-secret. Looks up the event with the service key and emails:
 *   - new broker-portal deal      -> active admins
 *   - broker's message on a deal  -> assigned LOA (or admins if unassigned)
 *   - update shared with broker   -> that broker company's portal users
 * Emails carry no amounts, addresses or notes — just who/what and a sign-in link.
 *
 * Vercel env (server-only): SUPABASE_SERVICE_ROLE_KEY, VITE_SUPABASE_URL,
 *   NOTIFY_WEBHOOK_SECRET, RESEND_API_KEY, NOTIFY_FROM, SITE_URL
 */
import { adminClient, emailLayout, readBody, secretMatches, sendEmails, shortName, siteUrl } from './_lib/server.js';

type Recipient = { email: string | null; email_notifications: boolean | null; active: boolean | null };
const emailsOf = (rows: Recipient[] | null | undefined) =>
  (rows ?? []).filter((r) => r.active && r.email_notifications !== false && r.email).map((r) => r.email as string);

export default async function handler(req: any, res: any) {
  if (req.method !== 'POST') return res.status(405).json({ error: 'POST only' });
  if (!secretMatches(req.headers?.['x-webhook-secret'], process.env.NOTIFY_WEBHOOK_SECRET)) {
    return res.status(401).json({ error: 'Bad secret' });
  }
  const admin = adminClient();
  if (!admin) return res.status(500).json({ error: 'Server is missing SUPABASE_SERVICE_ROLE_KEY' });

  const { table, id } = readBody(req);
  if (!['deals', 'activities'].includes(table) || typeof id !== 'string') return res.status(400).json({ error: 'Bad payload' });
  const base = siteUrl();

  const admins = async () => {
    const { data } = await admin.from('profiles').select('email, email_notifications, active').eq('role', 'admin');
    return emailsOf(data as Recipient[]);
  };

  if (table === 'deals') {
    const { data: deal } = await admin.from('deals').select('id, source, broker_id').eq('id', id).maybeSingle();
    if (!deal || deal.source !== 'broker_portal') return res.status(200).json({ skipped: 'not a portal deal' });
    const { data: broker } = await admin.from('brokers').select('company').eq('id', deal.broker_id).maybeSingle();
    const company = broker?.company ?? 'A broker';
    const { text, html } = emailLayout(
      `New deal from ${company}`,
      [`${company} just submitted a new deal through the broker portal. It's waiting in your New & unassigned list.`],
      'Review and assign', `${base}/?deal=${deal.id}`,
    );
    const result = await sendEmails(await admins(), `New deal submitted by ${company}`, text, html);
    return res.status(200).json(result);
  }

  // activities
  const { data: act } = await admin.from('activities').select('id, deal_id, user_id, type, body, visibility').eq('id', id).maybeSingle();
  if (!act || act.visibility !== 'broker') return res.status(200).json({ skipped: 'not shared with broker' });
  const { data: deal } = await admin.from('deals').select('id, borrower_name, broker_id, loa_id').eq('id', act.deal_id).maybeSingle();
  if (!deal || !deal.broker_id) return res.status(200).json({ skipped: 'deal has no broker' });
  const { data: author } = act.user_id
    ? await admin.from('profiles').select('role, full_name').eq('id', act.user_id).maybeSingle()
    : { data: null as { role: string; full_name: string | null } | null };
  const { data: broker } = await admin.from('brokers').select('company').eq('id', deal.broker_id).maybeSingle();
  const company = broker?.company ?? 'your broker';
  const who = shortName(deal.borrower_name);

  if (author?.role === 'broker') {
    if (act.type !== 'note') return res.status(200).json({ skipped: 'broker system event (covered by new-deal alert)' });
    let to: string[] = [];
    if (deal.loa_id) {
      const { data: loa } = await admin.from('profiles').select('email, email_notifications, active').eq('id', deal.loa_id);
      to = emailsOf(loa as Recipient[]);
    }
    if (!to.length) to = await admins();
    const { text, html } = emailLayout(
      `New message from ${company}`,
      [`${author.full_name ?? 'The broker'} at ${company} sent a message about ${who}'s deal.`],
      'Read it', `${base}/?deal=${deal.id}&tab=activity`,
    );
    return res.status(200).json(await sendEmails(to, `Message from ${company} about ${who}`, text, html));
  }

  // Staff (or system) update shared with the broker.
  const { data: brokerUsers } = await admin.from('profiles').select('email, email_notifications, active').eq('role', 'broker').eq('broker_id', deal.broker_id);
  const statusLine = act.type === 'stage' && /^Status: /.test(act.body) ? act.body.replace(/^Status: /, '') : null;
  const { text, html } = emailLayout(
    statusLine ? `${who}'s deal: ${statusLine}` : `New update on ${who}'s deal`,
    [statusLine ? `The status of ${who}'s deal changed to “${statusLine}”.` : `The Business HELOCs team posted an update on ${who}'s deal.`],
    'View in the portal', `${base}/deal/${deal.id}`,
  );
  return res.status(200).json(await sendEmails(emailsOf(brokerUsers as Recipient[]), statusLine ? `${who}: ${statusLine}` : `Update on ${who}'s deal`, text, html));
}
