# Business HELOCs — Pipeline Manager

This is the deal tracker and broker portal for HELOC deals referred by MCA brokers. For every deal it tracks the stage, who sent it, who's working it, each lender's offer, what you'll earn, what's been paid, and what you owe the broker.

Built with React + Vite. Supabase handles the database, sign-in and file storage, and Vercel hosts it at **app.businesshelocs.com**.

**To go live, follow `LAUNCH_CHECKLIST.md` step by step.** This README explains how the app works.

Live Supabase project: `businesshelocs-pipeline` (ref `aqbhuigevcvakwhiufhy`). Its database already matches `supabase/schema.sql`.

---

## What's in it

| Area | What it does |
|---|---|
| **Dashboard** | Shows active pipeline $, expected net, funded MTD/YTD, owed to you, and owed to brokers. Includes a **New & unassigned** inbox with one-click LOA assignment and a **Needs attention** list (broker messages, overdue next steps, stale deals), plus a broker leaderboard and comp by month |
| **Pipeline** | Drag-and-drop board across 11 stages plus On hold / Declined / Withdrawn, with a list view, filters, search and CSV export |
| **Deal drawer** | Tabs for Overview · Offers · Comp & ledger · Docs & application · Activity (where you can "Share with broker") |
| **Offers** | Unlimited lender offers per deal. Each offer is marked business or consumer purpose and shows the broker split and your net. **Selecting** an offer sets the deal's purpose, lender, line and rate |
| **Brokers** | Paperwork status, deals sent, pull-through, funded volume, paid vs. owed, and portal logins (invite, disable, reset 2FA) |
| **Broker portal** | Brokers get a dashboard (in process, approved, funded, pull-through, days to fund, stage breakdown, needs-a-look, latest updates), My deals as a list or board, a progress tracker, messaging, and **Submit a deal** (application file + borrower name). They see loan amounts only, never comp or purpose |
| **Commissions** | Funded deals by period showing gross / received / broker share / broker paid / net. Filters for "awaiting lender comp" and "broker payout due", plus a forecast and CSV export |
| **Settings** | Comp rules per lender, team roles and invites, LOA splits, **security** (2FA requirements, idle sign-out), **CSV import** of an existing pipeline, stale threshold and docs checklist |
| **My account** | Everyone can change their display name, turn email alerts on or off, and set up or move two-factor |

### Comp rules (pre-loaded)

| Lender | Handles | Your comp | Broker split |
|---|---|---|---|
| Figure | business purpose only | 400 bps | 50% of your gross |
| Lit Financial (Figure white label) | consumer purpose only | 125 bps | none |
| Aven | both | 125 bps | none |
| NiftyDoor | both | 125 bps | none |
| One-off (DSCR / Refi / Other) | both | manual $ per deal | none |

- **Purpose is decided on the offer, never by the broker.** Picking Figure sets business and picking Lit Financial sets consumer. Switching a deal's purpose swaps between Figure and Lit Financial automatically.
- Until purpose is set, a deal shows **Purpose TBD** and the broker split is held at $0. Consumer deals never pay a broker split.
- Comp = line amount × bps (approved line if there is one, otherwise requested). **It locks when the deal moves to Funded.**
- The LOA split is built in but set to 0. You can turn it on per person.

### Who sees what (enforced by the database, not just the screens)

| | Admin | LOA | Broker | Pending |
|---|---|---|---|---|
| Deals | all | assigned to them | only their company's, through a restricted view | — |
| Offers | ✓ | their deals | — | — |
| Comp & ledger | ✓ | — | — | — |
| Activity | ✓ | their deals | only lines you share, plus automatic status changes with no dollar amounts | — |
| Application files | all | their deals | files they uploaded | — |
| Settings, lenders, other brokers | ✓ | — | — | — |

**Table permissions are granted explicitly** (newer Supabase projects grant nothing by default), anonymous visitors get no access to anything, and the access-check helpers live in a schema the API doesn't expose.

**Two-factor is enforced in the database too.** When it's required, a session that hasn't passed 2FA gets no deals, files or comp, even if someone calls the API directly. Anyone who has set up 2FA must use it, even where it's optional.

---

## Security

- **Sign-in:** invite-only, using an emailed one-time link. Only the email saved as `bootstrap_admin_email` in `private.app_config` can become the first admin; everyone else starts as Pending. Unknown emails get the same "check your email" screen, so the login page doesn't reveal who has access.
- **Two-factor (authenticator app):** required for admins and LOAs by default, optional for brokers. Both can be changed in Settings → Security. Admins can reset someone's 2FA if they lose their phone.
- **Idle sign-out:** after 60 minutes by default, configurable from 5 to 720. It's shared across tabs.
- **Files:** private bucket, links that expire after 2 minutes, per-role access. Admins can permanently delete an application file.
- **Browser protections** (`vercel.json`): content security policy, HSTS, no framing, nosniff, strict referrer, camera/mic/location disabled.
- **No SSN, DOB or account-number fields** in deal records. The application reader guardrails strip those patterns too.
- **Audit trail:** every stage change, purpose/lender/broker change, offer, payment, file upload/delete and import is written to the deal's activity log.

## Email alerts (optional, recommended)

| Event | Who gets an email |
|---|---|
| Broker submits a deal in the portal | Admins |
| Broker sends a message on a deal | Assigned LOA (admins if unassigned) |
| You share an update or change the status of a broker's deal | That broker company's portal users |

Emails contain no amounts, addresses or message text, just who/what (borrower as "Jane D.") and a sign-in link that opens the right deal. How it works: a database trigger pings `/api/notify` with only the row ID, and the function looks up the details and sends through Resend. If email isn't configured, nothing breaks; alerts are simply skipped. Each person can turn alerts off under My account.

## Application intake: guardrails now, reader later

Brokers upload the application (PDF or photo, up to 25 MB) with at least the borrower's name. The reader that would pre-fill the form is **off on purpose**. Everything around it is already built and tested (`src/lib/applicationReader.ts`, `scripts/reader.test.ts`): the home-address-only rule, stripping of sensitive numbers, the pre-fill review form and the placeholder endpoint. To turn it on later, implement `api/extract.ts` (steps are in the file header), add the reader's key in Vercel, and set `VITE_APP_READER_ENABLED=true`.

## Importing your current pipeline

Go to Settings → Import existing deals → **Download template** (or use your own sheet; common column names like "Client", "Status" and "Referred By" are recognized). Save it as CSV and upload it. You'll see a preview with every problem listed per row: unknown lender, bad date, Figure marked consumer, and so on. Rows with problems are skipped. Likely duplicates are skipped by default, and new broker names can be created for you. Funded rows get their comp locked at import. Payment history isn't imported; record received comp on each deal afterwards.

## Creating deals from MISMO files

Click **Upload MISMO** in the top bar and drop in one or more MISMO XML exports from your LOS (MISMO 3.4/ULAD, or legacy 2.3). Files are read in the browser (`src/lib/mismo.ts`). Each file shows what was pulled: borrower and co-borrower, contact info, the business name (self-employed employer), the subject property (home) address, occupancy, value, existing liens on that property, requested line, FICO band (middle score), and the lender loan number. You must say who referred each deal before anything is saved: pick an existing broker, add a new one on the spot (admins only), or choose "No broker". If the file's loan origination company matches a broker, that broker is preselected. Possible duplicates are flagged. Purpose and lender stay blank until you set them from the offers. The original file is saved privately with the deal.

MISMO data runs through the same `extractToDealFields()` rules as the application reader. SSNs, birth dates and bank details are never read, and the business address is only used to warn when it matches the home address. Fannie Mae 3.2 (.fnm) files aren't MISMO and are rejected with a message.

Figure exports have their own layout, and it's handled: the borrower is tagged "Cosigner", the business is an LLC on title, occupancy comes from the subject address label ("Investment property"), a first-lien HELOC means $0 existing liens, and the initial draw and note rate are carried onto the deal. Your own company, listed as the lender/originator, is never suggested as a broker. A scrubbed copy of that layout is the test fixture `scripts/fixtures/figure_mismo34.xml`.

---

## Developing

```bash
npm install
npm run dev        # http://localhost:5173 — demo mode with sample data (no .env needed)
npm test           # comp rules, reader guardrails, CSV import, API functions
npm run build      # type-check + production build
./scripts/db-test.sh   # database permission tests (needs a local Postgres 16+)
```
In demo mode, the sidebar's **Viewing as** switcher lets you see the app as an admin, an LOA, or a broker (Dana Cole). Two-factor and idle sign-out are simulated as off in demo mode.

### Project layout
```
supabase/schema.sql            tables, roles, 2FA enforcement, broker view + functions, storage, email-alert triggers (safe to re-run)
supabase/test/                 local Postgres stand-ins + 76-check permission test
api/invite.ts                  admin-only invites (LOAs, admins, broker users)
api/admin.ts                   admin-only 2FA reset
api/notify.ts                  email alerts (called by the database)
api/extract.ts                 application-reader placeholder (501 until built)
api/_lib/server.ts             shared server helpers
src/lib/comp.ts                commission math                     scripts/comp.test.ts
src/lib/applicationReader.ts   reader contract + home-address rule  scripts/reader.test.ts
src/lib/importCsv.ts           CSV import parser/mapper             scripts/import.test.ts
src/lib/store.tsx              data loading, refresh, 2FA gate, idle sign-out, actions, audit log
src/lib/backend.ts             Supabase vs. demo storage
src/pages/ · src/components/   screens
```

## Roadmap
- Application reader (guardrails above)
- Automatic deletion of application files N days after funding or decline (deletion is manual for now)
- Optional: show brokers their estimated referral fee on eligible deals
- Optional: pull deal status from the Figure Partner API
