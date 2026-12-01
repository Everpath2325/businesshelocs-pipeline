# Launch checklist — app.businesshelocs.com

Work top to bottom. Each step has a ✅ check so you know it worked before moving on. Plan on about an hour, plus DNS wait time.

You'll need: your Vercel login, access to wherever businesshelocs.com's DNS is managed, and a phone with an authenticator app (Google Authenticator, Microsoft Authenticator, 1Password or Authy).

---

## 1. Supabase project — `businesshelocs-pipeline` (aqbhuigevcvakwhiufhy)

**Already done and verified (Dec 1):** the database is fully set up and tested on your live project, including tables, security rules, two-factor enforcement, the private `applications` file bucket, email-alert triggers, and table permissions. Only `mmorrow@litfinancial.com` is allowed to become the first admin. Nobody else can, even if they manage to sign up.

You still need to click these in the Supabase dashboard (they can't be set from the database):

1. **Plan.** Put the project on **Pro** before real borrower data goes in. Free projects pause after a week of low activity and don't keep downloadable daily backups.
2. **Authentication → Sign In / Providers:** Email **on**, and turn **"Allow new users to sign up" OFF**. ⚠️ It's currently ON.
3. **Authentication → URL Configuration:**
   - Site URL: `https://app.businesshelocs.com`
   - Redirect URLs: `https://app.businesshelocs.com` and `http://localhost:5173`
4. **Authentication → Multi-Factor:** confirm **TOTP (authenticator app)** is enabled. It's on by default.
5. **Project Settings → API Keys:** copy the **secret** key (`sb_secret_…`) or the legacy **service_role** key for step 3. Keep it secret. You don't need to copy the public keys; they're filled in below.

## 2. Email sending (Resend)

Supabase's sign-in emails and the app's alerts both need a real sender. Resend can do both.

1. Create an account at https://resend.com → **Domains → Add domain** → `businesshelocs.com`.
2. Add the DNS records Resend shows you (SPF/DKIM) at your DNS provider. Wait for **Verified**.
3. **API Keys → Create** with sending access. Copy it.
4. In Supabase, go to **Authentication → Emails → SMTP Settings** and turn on custom SMTP:
   - Host `smtp.resend.com`, port `465`, username `resend`, password = the Resend API key
   - Sender email `pipeline@businesshelocs.com`, sender name `Business HELOCs`
   - (Google Workspace or Microsoft 365 SMTP also works if you'd rather use that.)
   - ✅ This is required. Without it, invites and sign-in links to anyone except you won't arrive.

## 3. Vercel

1. Push this folder to a **private** GitHub repo. In Vercel go to **Add New → Project** and import it. Framework: Vite, detected automatically.
2. **Settings → Environment Variables** (Production + Preview):

| Name | Value |
|---|---|
| `VITE_SUPABASE_URL` | `https://aqbhuigevcvakwhiufhy.supabase.co` |
| `VITE_SUPABASE_ANON_KEY` | `sb_publishable_tAw9nBuKxP9JH38bp2YpgA_QssUHuXZ` (public by design) |
| `SUPABASE_SERVICE_ROLE_KEY` | the secret / service_role key from step 1.5 (server-only, never share) |
| `SITE_URL` | `https://app.businesshelocs.com` |
| `RESEND_API_KEY` | Resend API key |
| `NOTIFY_FROM` | `Business HELOCs <pipeline@businesshelocs.com>` |
| `NOTIFY_WEBHOOK_SECRET` | the secret Claude gave you in chat. It's already saved on the database side, so the two must match exactly |
| `VITE_APP_READER_ENABLED` | `false` |

3. **Deploy.**
   - ✅ Open the `*.vercel.app` URL and you see the **Sign in** page. If you see "Almost there… missing its Supabase keys," the two `VITE_` variables are missing; add them and redeploy.

## 4. Domain

1. Vercel project → **Settings → Domains** → add `app.businesshelocs.com`.
2. At your DNS provider, add the record Vercel shows (usually a CNAME named `app` pointing to `cname.vercel-dns.com`).
   - ✅ Vercel shows **Valid Configuration**, and https://app.businesshelocs.com loads the sign-in page with a padlock.

## 5. Email alerts — already wired on the database side

The database is already set to ping `https://app.businesshelocs.com/api/notify` with the secret Claude gave you. Just make sure `NOTIFY_WEBHOOK_SECRET` in Vercel matches it exactly. Until the site is live, pings fail quietly and nothing breaks. To change the secret later, run this in the SQL Editor and update Vercel to match:

```sql
update private.app_config set value = 'NEW-SECRET' where key = 'notify_secret';
```

## 6. Your admin account

1. Supabase → **Authentication → Users → Invite user** → `mmorrow@litfinancial.com`. That address is pre-approved as the first admin; anyone else who signs in starts as Pending.
2. Open the invite email and click the link.
3. The app asks you to **set up two-factor**. Scan the QR code, enter the 6-digit code.
   - ✅ You land on the Dashboard with an empty pipeline, and Settings is in the sidebar.
4. **Settings → Lenders:** confirm Figure 400 bps (business only, broker 50%), Lit Financial 125 bps (consumer only), Aven and NiftyDoor 125 bps.
5. **Settings → Security:** leave "Require two-factor for admins and LOAs" on. Decide whether brokers must use it too. Set idle minutes (60 is the default).

## 7. Load your data

1. **Brokers → + Add broker** for each MCA shop. Tick agreement / W-9 when you have them.
2. **Settings → Import existing deals → Download template.** Fill it in or use your own sheet, save as CSV, upload, review the preview, then **Import**.
   - ✅ Deals appear on the Pipeline. Funded ones show locked comp on their Comp tab.
3. For funded deals where you've already been paid, record the payments on each deal's **Comp & ledger** tab.

## 8. Team and partners

- **LOAs:** Settings → Team → **Invite** (name, email, role LOA). They click the email link, set up two-factor, and see only deals assigned to them.
- **Brokers:** Brokers → open the company → **Portal logins → Invite**.

---

## 9. Smoke test (about 15 minutes, before inviting brokers)

Use a second email you control (a Gmail works) as a fake broker. Use a private/incognito window for it.

| # | Do this | You should see |
|---|---|---|
| 1 | Brokers → add **"Test Broker Co"** → Portal logins → invite your second email | "Invite sent." The email arrives within a minute or two (check spam) |
| 2 | In the incognito window, click the invite link | Broker dashboard for Test Broker Co, with zero deals |
| 3 | Broker: **Submit a deal**. Name "Test Borrower", attach any PDF, submit | Deal page with the "Received" step highlighted |
| 4 | Your inbox | "New deal submitted by Test Broker Co" email. Its button opens the deal |
| 5 | You: Dashboard → **New & unassigned** → assign yourself | Unassigned tag disappears |
| 6 | You: Docs & application → **Open** the PDF | The file opens in a new tab |
| 7 | You: Offers → add a Figure offer and a Lit Financial offer → **Select** Figure | Deal shows Business · Figure. Comp tab shows 400 bps and a 50% broker split |
| 8 | You: change stage to **Underwriting** | Broker's inbox gets "Test B.: Underwriting." The broker portal shows the new status |
| 9 | You: Activity → write "test note" → tick **Share with broker** → Post | Broker sees the note in Updates and gets an email that doesn't include the note text |
| 10 | Broker: send a message on the deal | You get "Message from Test Broker Co." The dashboard flags **Broker message** |
| 11 | Broker: try opening `https://app.businesshelocs.com/commissions` | It stays in the broker portal. No comp anywhere |
| 12 | You: Brokers → Test Broker Co → **Disable** the login. Broker refreshes | "Access disabled" |
| 13 | You: delete the test deal (Overview → Delete deal) and mark Test Broker Co inactive (Brokers → edit → uncheck Active) | Gone from the pipeline and the broker list |

If any row doesn't match, stop and fix it before inviting real brokers. The most common causes are SMTP not set (step 2), the redirect URL missing (step 1.5), the alert secret mismatched (steps 3 and 5), or DNS not verified.

---

## After launch
- **Lost phone:** Settings → Team (or Brokers → Portal logins) → **Reset 2FA**. They set it up again at their next sign-in.
- **Someone leaves:** uncheck **Active** (staff) or **Disable** (broker login). Access stops right away.
- **Retention:** decide how long you keep application files after funding or decline, delete them on the deal's Docs tab, and write that into your information security program.
- **Backups:** Supabase Pro keeps daily backups under Database → Backups.
- **Updating the app later:** push to GitHub and Vercel redeploys. If `schema.sql` changed, re-run it in the SQL Editor; it's safe to re-run.
