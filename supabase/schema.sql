-- =====================================================================
-- Business HELOCs Pipeline — Supabase schema (v5: broker portal, offers,
-- application intake, two-factor enforcement, email alerts, hardened API)
--
-- Run in Supabase: SQL Editor -> New query -> paste -> Run.
-- Safe to re-run: it creates what's missing and refreshes rules/functions.
--
-- Roles
--   admin   : everything
--   loa     : deals assigned to them; no comp ledger
--   broker  : only deals their broker company submitted, through two
--             locked-down functions (no comp, offers, or internal notes)
--   pending : signed in but not yet approved — sees nothing
-- Nobody becomes admin automatically except the one email saved as
-- 'bootstrap_admin_email' in private.app_config (see the end of this file).
-- Everyone else starts as pending until an admin invites/approves them.
-- =====================================================================

create extension if not exists pgcrypto;

-- ---------- Referral partners (MCA brokers) ---------------------------
create table if not exists public.brokers (
  id                 uuid primary key default gen_random_uuid(),
  company            text not null,
  contact_name       text,
  email              text,
  phone              text,
  agreement_on_file  boolean not null default false,
  w9_on_file         boolean not null default false,
  notes              text,
  active             boolean not null default true,
  created_at         timestamptz not null default now()
);

-- ---------- App settings ----------------------------------------------
create table if not exists public.app_settings (
  id             int primary key default 1 check (id = 1),
  stale_days     int not null default 5,
  docs_template  jsonb not null default '["Signed application","Borrower ID","Mortgage statement","Homeowners insurance","Income verification (Plaid / bank statements)","Business docs (Articles / EIN letter)","Signed broker referral / disclosure","Title / valuation","Closing docs signed"]'::jsonb
);
insert into public.app_settings (id) values (1) on conflict (id) do nothing;
alter table public.app_settings add column if not exists require_staff_mfa  boolean not null default true;   -- admins + LOAs must use 2FA
alter table public.app_settings add column if not exists require_broker_mfa boolean not null default false;  -- brokers must use 2FA
alter table public.app_settings add column if not exists idle_minutes       int not null default 60;          -- auto sign-out after inactivity
alter table public.app_settings drop constraint if exists app_settings_idle_check;
alter table public.app_settings add constraint app_settings_idle_check check (idle_minutes between 5 and 720);

-- ---------- Users -----------------------------------------------------
create table if not exists public.profiles (
  id             uuid primary key references auth.users(id) on delete cascade,
  email          text,
  full_name      text,
  role           text not null default 'pending',
  loa_split_pct  numeric not null default 0,   -- % of net (after broker) paid to this LOA; 0 = none
  active         boolean not null default true,
  created_at     timestamptz not null default now()
);
alter table public.profiles add column if not exists broker_id uuid references public.brokers(id) on delete set null;
alter table public.profiles add column if not exists email_notifications boolean not null default true;
alter table public.profiles alter column role set default 'pending';
alter table public.profiles drop constraint if exists profiles_role_check;
alter table public.profiles add constraint profiles_role_check check (role in ('admin','loa','broker','pending'));

-- Access-control helpers live in their own schema, which the Data API does not
-- expose, so they can't be called as /rpc endpoints. Only policies use them.
create schema if not exists app_auth;
revoke all on schema app_auth from public;
grant usage on schema app_auth to authenticated, service_role;

-- Two-factor helpers. A session that has passed 2FA carries aal = 'aal2' in its JWT.
create or replace function app_auth.session_aal2() returns boolean
language sql stable set search_path = '' as $$
  select coalesce(auth.jwt()->>'aal', 'aal1') = 'aal2';
$$;
-- Anyone who has set up two-factor must use it, even where it's optional.
create or replace function app_auth.has_verified_factor() returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (select 1 from auth.mfa_factors f where f.user_id = auth.uid() and f.status::text = 'verified');
$$;
create or replace function app_auth.staff_mfa_ok() returns boolean
language sql stable security definer set search_path = '' as $$
  select app_auth.session_aal2()
      or (not coalesce((select require_staff_mfa from public.app_settings where id = 1), true) and not app_auth.has_verified_factor());
$$;
create or replace function app_auth.broker_mfa_ok() returns boolean
language sql stable security definer set search_path = '' as $$
  select app_auth.session_aal2()
      or (not coalesce((select require_broker_mfa from public.app_settings where id = 1), false) and not app_auth.has_verified_factor());
$$;

-- Role helpers (security definer so policies can call them without recursion).
-- my_role() is the raw role; the is_*/my_broker_id helpers below also require
-- 2FA when it's switched on, so an unverified session gets no data at all.
create or replace function app_auth.my_role() returns text
language sql stable security definer set search_path = '' as $$
  select role from public.profiles where id = auth.uid() and active;
$$;
create or replace function app_auth.is_admin() returns boolean
language sql stable security definer set search_path = '' as $$
  select coalesce(app_auth.my_role() = 'admin', false) and app_auth.staff_mfa_ok();
$$;
create or replace function app_auth.is_loa() returns boolean
language sql stable security definer set search_path = '' as $$
  select coalesce(app_auth.my_role() = 'loa', false) and app_auth.staff_mfa_ok();
$$;
create or replace function app_auth.is_staff() returns boolean
language sql stable security definer set search_path = '' as $$
  select coalesce(app_auth.my_role() in ('admin','loa'), false) and app_auth.staff_mfa_ok();
$$;
create or replace function app_auth.my_broker_id() returns uuid
language sql stable security definer set search_path = '' as $$
  select broker_id from public.profiles
  where id = auth.uid() and active and role = 'broker' and app_auth.broker_mfa_ok();
$$;

-- Lets anyone update their own display name and email-alert preference (nothing else).
create or replace function public.update_my_prefs(p_full_name text, p_email_notifications boolean)
returns void language plpgsql security definer set search_path = public as $$
begin
  if auth.uid() is null then raise exception 'Not signed in'; end if;
  update public.profiles
     set full_name = coalesce(nullif(trim(p_full_name), ''), full_name),
         email_notifications = coalesce(p_email_notifications, email_notifications)
   where id = auth.uid();
end $$;
revoke all on function public.update_my_prefs(text, boolean) from public, anon;
grant execute on function public.update_my_prefs(text, boolean) to authenticated;

create or replace function public.handle_new_user() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  insert into public.profiles (id, email, full_name, role)
  values (
    new.id,
    new.email,
    coalesce(new.raw_user_meta_data->>'full_name', split_part(new.email, '@', 1)),
    -- Only the pre-approved email (private.app_config 'bootstrap_admin_email') can become the
    -- first admin, and only while no admin exists. Everyone else starts as pending.
    case when not exists (select 1 from public.profiles where role = 'admin')
          and lower(new.email) = lower((select c.value from private.app_config c where c.key = 'bootstrap_admin_email'))
         then 'admin' else 'pending' end
  )
  on conflict (id) do nothing;
  return new;
end $$;
revoke all on function public.handle_new_user() from public, anon, authenticated;
do $$ begin
  if exists (select 1 from pg_roles where rolname = 'supabase_auth_admin') then
    execute 'grant execute on function public.handle_new_user() to supabase_auth_admin';
  end if;
end $$;
drop trigger if exists on_auth_user_created on auth.users;
create trigger on_auth_user_created after insert on auth.users
  for each row execute function public.handle_new_user();

-- ---------- Lenders & comp rules -------------------------------------
create table if not exists public.lenders (
  id                uuid primary key default gen_random_uuid(),
  name              text not null,
  default_bps       numeric not null default 0,
  business_bps      numeric,
  broker_eligible   boolean not null default false,
  broker_split_pct  numeric not null default 0,
  manual_comp       boolean not null default false,
  active            boolean not null default true,
  sort_order        int not null default 0,
  created_at        timestamptz not null default now()
);
-- Which loan purpose a lender/program handles: business, consumer, or any.
alter table public.lenders add column if not exists allowed_purpose text not null default 'any';
alter table public.lenders drop constraint if exists lenders_allowed_purpose_check;
alter table public.lenders add constraint lenders_allowed_purpose_check check (allowed_purpose in ('any','business','consumer'));

insert into public.lenders (name, default_bps, business_bps, broker_eligible, broker_split_pct, manual_comp, sort_order, allowed_purpose)
select * from (values
  ('Figure',                         400::numeric, null::numeric, true,  50::numeric, false, 1, 'business'),
  ('Lit Financial', 125,      null,          false, 0,           false, 2, 'consumer'),
  ('Aven',                           125,          null,          false, 0,           false, 3, 'any'),
  ('NiftyDoor',                      125,          null,          false, 0,           false, 4, 'any'),
  ('One-off (DSCR / Refi / Other)',  0,            null,          false, 0,           true,  5, 'any')
) v
where not exists (select 1 from public.lenders);

-- Upgrade from v1/v2 lender setup: Figure becomes business-only (400 bps);
-- consumer Figure deals go through Lit Financial's white label (125 bps).
update public.lenders set allowed_purpose = 'business', default_bps = 400, business_bps = null
  where name = 'Figure' and allowed_purpose = 'any' and default_bps = 125 and business_bps = 400;
insert into public.lenders (name, default_bps, business_bps, broker_eligible, broker_split_pct, manual_comp, sort_order, allowed_purpose)
select 'Lit Financial', 125, null, false, 0, false, 2, 'consumer'
where not exists (select 1 from public.lenders where name ilike 'Lit Financial%');

-- ---------- Deals -----------------------------------------------------
-- No SSN / DOB / account-number fields by design. The original
-- application (if uploaded) lives in the private `applications` bucket.
create table if not exists public.deals (
  id                  uuid primary key default gen_random_uuid(),
  created_at          timestamptz not null default now(),
  updated_at          timestamptz not null default now(),
  created_by          uuid references public.profiles(id) on delete set null,
  borrower_name       text not null,
  borrower_email      text,
  borrower_phone      text,
  business_name       text,
  property_address    text,
  property_city       text,
  property_state      text,
  property_zip        text,
  occupancy           text not null default 'primary' check (occupancy in ('primary','second','investment')),
  purpose             text check (purpose in ('business','consumer')),  -- null = not decided yet (set from the selected offer)
  property_value      numeric,
  existing_liens      numeric,
  fico_band           text,
  requested_amount    numeric,
  approved_amount     numeric,
  initial_draw        numeric,
  rate                numeric,
  lender_id           uuid references public.lenders(id) on delete set null,
  loan_type           text,
  lender_loan_number  text,
  broker_id           uuid references public.brokers(id) on delete set null,
  loa_id              uuid references public.profiles(id) on delete set null,
  stage               text not null default 'received',
  next_action         text,
  next_action_due     date,
  expected_close      date,
  funded_date         date,
  comp_bps_override   numeric,
  manual_gross_comp   numeric,
  locked_bps          numeric,
  locked_broker_pct   numeric,
  locked_loa_pct      numeric,
  docs                jsonb not null default '{}'::jsonb,
  notes               text,
  last_activity_at    timestamptz not null default now()
);
alter table public.deals add column if not exists source              text not null default 'internal';
alter table public.deals add column if not exists submitted_by        uuid references public.profiles(id) on delete set null;
alter table public.deals add column if not exists co_borrower_name    text;
alter table public.deals add column if not exists purpose_of_funds    text;
alter table public.deals alter column purpose drop not null;
alter table public.deals alter column purpose drop default;
alter table public.deals add column if not exists broker_notes        text;
alter table public.deals add column if not exists selected_offer_id   uuid;
alter table public.deals add column if not exists application_extract jsonb;
create index if not exists deals_stage_idx  on public.deals(stage);
create index if not exists deals_broker_idx on public.deals(broker_id);
create index if not exists deals_loa_idx    on public.deals(loa_id);

create or replace function public.touch_updated_at() returns trigger language plpgsql set search_path = '' as $$
begin new.updated_at = now(); return new; end $$;
drop trigger if exists deals_touch on public.deals;
create trigger deals_touch before update on public.deals for each row execute function public.touch_updated_at();

-- ---------- Offers (multiple lenders per deal) ------------------------
create table if not exists public.offers (
  id            uuid primary key default gen_random_uuid(),
  deal_id       uuid not null references public.deals(id) on delete cascade,
  lender_id     uuid references public.lenders(id) on delete set null,
  status        text not null default 'pending' check (status in ('pending','offered','selected','declined','expired')),
  line_amount   numeric,
  initial_draw  numeric,
  rate          numeric,
  term_months   int,
  fees          numeric,
  lender_ref    text,
  expires_on    date,
  notes         text,
  created_by    uuid references public.profiles(id) on delete set null,
  created_at    timestamptz not null default now(),
  updated_at    timestamptz not null default now()
);
alter table public.offers add column if not exists purpose text;
alter table public.offers drop constraint if exists offers_purpose_check;
alter table public.offers add constraint offers_purpose_check check (purpose in ('business','consumer'));
create index if not exists offers_deal_idx on public.offers(deal_id);
drop trigger if exists offers_touch on public.offers;
create trigger offers_touch before update on public.offers for each row execute function public.touch_updated_at();

-- ---------- Activity log ----------------------------------------------
create table if not exists public.activities (
  id          uuid primary key default gen_random_uuid(),
  deal_id     uuid not null references public.deals(id) on delete cascade,
  user_id     uuid references public.profiles(id) on delete set null,
  type        text not null default 'note' check (type in ('note','call','email','stage','system')),
  body        text not null,
  created_at  timestamptz not null default now()
);
alter table public.activities add column if not exists visibility text not null default 'internal';
alter table public.activities drop constraint if exists activities_visibility_check;
alter table public.activities add constraint activities_visibility_check check (visibility in ('internal','broker'));
create index if not exists activities_deal_idx on public.activities(deal_id);

-- ---------- Files (applications) --------------------------------------
create table if not exists public.deal_files (
  id            uuid primary key default gen_random_uuid(),
  deal_id       uuid not null references public.deals(id) on delete cascade,
  storage_path  text not null,
  file_name     text not null,
  kind          text not null default 'application',
  uploaded_by   uuid references public.profiles(id) on delete set null,
  created_at    timestamptz not null default now()
);
create index if not exists deal_files_deal_idx on public.deal_files(deal_id);

insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('applications', 'applications', false, 26214400,
        array['application/pdf','image/jpeg','image/png','image/webp','image/heic','application/xml','text/xml'])
on conflict (id) do nothing;
-- Keep an existing bucket in step (XML = MISMO loan files attached to deals).
update storage.buckets
   set public = false,
       file_size_limit = 26214400,
       allowed_mime_types = array['application/pdf','image/jpeg','image/png','image/webp','image/heic','application/xml','text/xml']
 where id = 'applications';

-- ---------- Commission ledger -----------------------------------------
create table if not exists public.payments (
  id          uuid primary key default gen_random_uuid(),
  deal_id     uuid not null references public.deals(id) on delete cascade,
  kind        text not null check (kind in ('lender_received','broker_paid','loa_paid')),
  amount      numeric not null,
  paid_on     date not null default current_date,
  method      text,
  reference   text,
  notes       text,
  created_by  uuid references public.profiles(id) on delete set null,
  created_at  timestamptz not null default now()
);
create index if not exists payments_deal_idx on public.payments(deal_id);

-- (app settings are created near the top of this file)

-- =====================================================================
-- Broker portal: locked-down functions
-- (they run with owner rights and only ever return the caller's own company)
-- =====================================================================
drop view if exists public.broker_deals_v;
drop view if exists public.broker_activity_v;

create or replace function public.broker_deals()
returns table (
  id uuid, created_at timestamptz, updated_at timestamptz, borrower_name text, business_name text,
  property_city text, property_state text, requested_amount numeric, approved_amount numeric,
  stage text, source text, broker_notes text, funded_date date, last_activity_at timestamptz)
language sql stable security definer set search_path = '' as $$
  select d.id, d.created_at, d.updated_at, d.borrower_name, d.business_name,
         d.property_city, d.property_state, d.requested_amount, d.approved_amount,
         d.stage, d.source, d.broker_notes, d.funded_date, d.last_activity_at
  from public.deals d
  where d.broker_id is not null and d.broker_id = app_auth.my_broker_id()
  order by d.created_at desc;
$$;

create or replace function public.broker_activity()
returns table (id uuid, deal_id uuid, type text, body text, created_at timestamptz, author text)
language sql stable security definer set search_path = '' as $$
  select a.id, a.deal_id, a.type, a.body, a.created_at,
         case when a.user_id = auth.uid() then 'You'
              when p.role = 'broker' then coalesce(p.full_name, 'Your team')
              else 'Business HELOCs' end
  from public.activities a
  join public.deals d on d.id = a.deal_id
  left join public.profiles p on p.id = a.user_id
  where a.visibility = 'broker' and d.broker_id is not null and d.broker_id = app_auth.my_broker_id()
  order by a.created_at desc;
$$;

revoke all on function public.broker_deals() from public, anon;
revoke all on function public.broker_activity() from public, anon;
grant execute on function public.broker_deals() to authenticated;
grant execute on function public.broker_activity() to authenticated;

create or replace function public.submit_broker_deal(p jsonb, p_file_path text default null, p_file_name text default null)
returns uuid language plpgsql security definer set search_path = public as $$
declare
  v_broker uuid := app_auth.my_broker_id();
  v_id uuid;
  num text;
begin
  if v_broker is null then raise exception 'This account is not linked to a broker'; end if;
  if coalesce(trim(p->>'borrower_name'), '') = '' then raise exception 'Borrower name is required'; end if;

  insert into public.deals (
    borrower_name, borrower_email, borrower_phone, business_name, co_borrower_name,
    property_address, property_city, property_state, property_zip,
    occupancy, purpose, purpose_of_funds, property_value, existing_liens, fico_band,
    requested_amount, broker_notes, application_extract,
    broker_id, stage, source, loan_type, submitted_by, created_by
  ) values (
    trim(p->>'borrower_name'), nullif(p->>'borrower_email',''), nullif(p->>'borrower_phone',''),
    nullif(p->>'business_name',''), nullif(p->>'co_borrower_name',''),
    nullif(p->>'property_address',''), nullif(p->>'property_city',''), nullif(p->>'property_state',''), nullif(p->>'property_zip',''),
    case when p->>'occupancy' in ('primary','second','investment') then p->>'occupancy' else 'primary' end,
    null,  -- loan purpose is decided by the team on the offer, never by the broker
    nullif(p->>'purpose_of_funds',''),
    case when (p->>'property_value')   ~ '^[0-9]+(\.[0-9]+)?$' then (p->>'property_value')::numeric end,
    case when (p->>'existing_liens')   ~ '^[0-9]+(\.[0-9]+)?$' then (p->>'existing_liens')::numeric end,
    nullif(p->>'fico_band',''),
    case when (p->>'requested_amount') ~ '^[0-9]+(\.[0-9]+)?$' then (p->>'requested_amount')::numeric end,
    nullif(p->>'broker_notes',''), p->'application_extract',
    v_broker, 'received', 'broker_portal', 'HELOC', auth.uid(), auth.uid()
  ) returning id into v_id;

  if p_file_path is not null then
    if split_part(p_file_path, '/', 1) <> auth.uid()::text then raise exception 'Invalid file path'; end if;
    insert into public.deal_files (deal_id, storage_path, file_name, kind, uploaded_by)
    values (v_id, p_file_path, coalesce(nullif(p_file_name,''), 'application'), 'application', auth.uid());
  end if;

  insert into public.activities (deal_id, user_id, type, body, visibility)
  values (v_id, auth.uid(), 'system', 'Submitted through the broker portal', 'broker');
  return v_id;
end $$;

create or replace function public.broker_add_message(p_deal uuid, p_body text)
returns void language plpgsql security definer set search_path = public as $$
begin
  if app_auth.my_broker_id() is null then raise exception 'Not a broker account'; end if;
  if not exists (select 1 from public.deals where id = p_deal and broker_id = app_auth.my_broker_id()) then
    raise exception 'Deal not found';
  end if;
  if coalesce(trim(p_body), '') = '' then raise exception 'Message is empty'; end if;
  insert into public.activities (deal_id, user_id, type, body, visibility)
  values (p_deal, auth.uid(), 'note', trim(p_body), 'broker');
  update public.deals set last_activity_at = now() where id = p_deal;
end $$;

revoke all on function public.submit_broker_deal(jsonb, text, text) from public, anon;
revoke all on function public.broker_add_message(uuid, text) from public, anon;
grant execute on function public.submit_broker_deal(jsonb, text, text) to authenticated;
grant execute on function public.broker_add_message(uuid, text) to authenticated;

-- =====================================================================
-- Row Level Security
-- =====================================================================
alter table public.profiles     enable row level security;
alter table public.lenders      enable row level security;
alter table public.brokers      enable row level security;
alter table public.deals        enable row level security;
alter table public.offers       enable row level security;
alter table public.activities   enable row level security;
alter table public.deal_files   enable row level security;
alter table public.payments     enable row level security;
alter table public.app_settings enable row level security;

-- Table privileges. Newer Supabase projects don't grant these automatically, so
-- grant exactly what the app needs. Row Level Security (below) still decides
-- which rows each person can touch; anonymous visitors get nothing at all.
grant usage on schema public to authenticated, service_role;
revoke all on public.brokers, public.lenders, public.deals, public.offers, public.activities,
              public.deal_files, public.payments, public.profiles, public.app_settings from anon, authenticated;
grant select, insert, update, delete on public.brokers, public.lenders, public.deals, public.offers,
      public.activities, public.deal_files, public.payments to authenticated;
grant select, update on public.profiles, public.app_settings to authenticated;
grant all on public.brokers, public.lenders, public.deals, public.offers, public.activities,
      public.deal_files, public.payments, public.profiles, public.app_settings to service_role;
-- (Starting from "revoke all" means signed-in users never get TRUNCATE, which would skip row security.)
-- Trigger-only function; nobody needs to call it directly.
revoke all on function public.touch_updated_at() from public, anon, authenticated;

-- helper: is this deal assigned to the calling LOA?
create or replace function app_auth.loa_owns_deal(p_deal uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select app_auth.is_loa() and exists (select 1 from public.deals where id = p_deal and loa_id = (select auth.uid()));
$$;

-- profiles
drop policy if exists profiles_read  on public.profiles;
drop policy if exists profiles_admin on public.profiles;
create policy profiles_read  on public.profiles for select to authenticated using (app_auth.is_staff() or id = (select auth.uid()));
create policy profiles_admin on public.profiles for update to authenticated using (app_auth.is_admin()) with check (app_auth.is_admin());

-- lenders
drop policy if exists lenders_read  on public.lenders;
drop policy if exists lenders_write on public.lenders;
create policy lenders_read  on public.lenders for select to authenticated using (app_auth.is_staff());
drop policy if exists lenders_insert on public.lenders;
drop policy if exists lenders_update on public.lenders;
drop policy if exists lenders_delete on public.lenders;
create policy lenders_insert on public.lenders for insert to authenticated with check (app_auth.is_admin());
create policy lenders_update on public.lenders for update to authenticated using (app_auth.is_admin()) with check (app_auth.is_admin());
create policy lenders_delete on public.lenders for delete to authenticated using (app_auth.is_admin());

-- brokers (a broker user can read only their own company)
drop policy if exists brokers_read  on public.brokers;
drop policy if exists brokers_write on public.brokers;
create policy brokers_read  on public.brokers for select to authenticated using (app_auth.is_staff() or id = app_auth.my_broker_id());
drop policy if exists brokers_insert on public.brokers;
drop policy if exists brokers_update on public.brokers;
drop policy if exists brokers_delete on public.brokers;
create policy brokers_insert on public.brokers for insert to authenticated with check (app_auth.is_admin());
create policy brokers_update on public.brokers for update to authenticated using (app_auth.is_admin()) with check (app_auth.is_admin());
create policy brokers_delete on public.brokers for delete to authenticated using (app_auth.is_admin());

-- deals (brokers never touch this table directly — they use the functions above)
drop policy if exists deals_read   on public.deals;
drop policy if exists deals_insert on public.deals;
drop policy if exists deals_update on public.deals;
drop policy if exists deals_delete on public.deals;
create policy deals_read   on public.deals for select to authenticated using (app_auth.is_admin() or (app_auth.is_loa() and loa_id = (select auth.uid())));
create policy deals_insert on public.deals for insert to authenticated with check (app_auth.is_admin() or (app_auth.is_loa() and loa_id = (select auth.uid())));
create policy deals_update on public.deals for update to authenticated
  using (app_auth.is_admin() or (app_auth.is_loa() and loa_id = (select auth.uid())))
  with check (app_auth.is_admin() or (app_auth.is_loa() and loa_id = (select auth.uid())));
create policy deals_delete on public.deals for delete to authenticated using (app_auth.is_admin());

-- offers
drop policy if exists offers_rw on public.offers;
create policy offers_rw on public.offers for all to authenticated
  using (app_auth.is_admin() or app_auth.loa_owns_deal(deal_id))
  with check (app_auth.is_admin() or app_auth.loa_owns_deal(deal_id));

-- activities
drop policy if exists activities_read   on public.activities;
drop policy if exists activities_insert on public.activities;
drop policy if exists activities_delete on public.activities;
create policy activities_read   on public.activities for select to authenticated using (app_auth.is_admin() or app_auth.loa_owns_deal(deal_id));
create policy activities_insert on public.activities for insert to authenticated with check (user_id = (select auth.uid()) and (app_auth.is_admin() or app_auth.loa_owns_deal(deal_id)));
create policy activities_delete on public.activities for delete to authenticated using (app_auth.is_admin());

-- deal files
drop policy if exists files_read   on public.deal_files;
drop policy if exists files_insert on public.deal_files;
drop policy if exists files_delete on public.deal_files;
create policy files_read   on public.deal_files for select to authenticated using (app_auth.is_admin() or app_auth.loa_owns_deal(deal_id) or (uploaded_by = (select auth.uid()) and app_auth.my_broker_id() is not null));
create policy files_insert on public.deal_files for insert to authenticated with check (uploaded_by = (select auth.uid()) and (app_auth.is_admin() or app_auth.loa_owns_deal(deal_id)));
create policy files_delete on public.deal_files for delete to authenticated using (app_auth.is_admin());

-- payments (admin only)
drop policy if exists payments_admin on public.payments;
create policy payments_admin on public.payments for all to authenticated using (app_auth.is_admin()) with check (app_auth.is_admin());

-- settings
drop policy if exists settings_read  on public.app_settings;
drop policy if exists settings_write on public.app_settings;
create policy settings_read  on public.app_settings for select to authenticated using (true);
create policy settings_write on public.app_settings for update to authenticated using (app_auth.is_admin()) with check (app_auth.is_admin());

-- storage: applications bucket
--   upload: into your own folder (<your user id>/...), staff or broker only
--   read:   your own uploads; admin all; LOA for files on their deals
drop policy if exists apps_upload on storage.objects;
drop policy if exists apps_read   on storage.objects;
drop policy if exists apps_delete on storage.objects;
create policy apps_upload on storage.objects for insert to authenticated with check (
  bucket_id = 'applications'
  and (storage.foldername(name))[1] = (select auth.uid())::text
  and (app_auth.is_staff() or app_auth.my_broker_id() is not null));
create policy apps_read on storage.objects for select to authenticated using (
  bucket_id = 'applications' and (
    ((storage.foldername(name))[1] = (select auth.uid())::text and (app_auth.is_staff() or app_auth.my_broker_id() is not null))
    or app_auth.is_admin()
    or exists (select 1 from public.deal_files f where f.storage_path = objects.name and app_auth.loa_owns_deal(f.deal_id))));
create policy apps_delete on storage.objects for delete to authenticated using (bucket_id = 'applications' and app_auth.is_admin());


-- ---------- Helper grants --------------------------------------------
revoke all on all functions in schema app_auth from public, anon;
grant execute on all functions in schema app_auth to authenticated, service_role;

-- ---------- Indexes for foreign keys -----------------------------------
create index if not exists activities_user_idx      on public.activities(user_id);
create index if not exists deal_files_uploader_idx  on public.deal_files(uploaded_by);
create index if not exists deals_created_by_idx     on public.deals(created_by);
create index if not exists deals_lender_idx         on public.deals(lender_id);
create index if not exists deals_submitted_by_idx   on public.deals(submitted_by);
create index if not exists offers_created_by_idx    on public.offers(created_by);
create index if not exists offers_lender_idx        on public.offers(lender_id);
create index if not exists payments_created_by_idx  on public.payments(created_by);
create index if not exists profiles_broker_idx      on public.profiles(broker_id);

-- ---------- Remove helpers from earlier versions (they lived in public) ----
drop function if exists public.session_aal2();
drop function if exists public.has_verified_factor();
drop function if exists public.staff_mfa_ok();
drop function if exists public.broker_mfa_ok();
drop function if exists public.is_admin();
drop function if exists public.is_loa();
drop function if exists public.is_staff();
drop function if exists public.my_broker_id();
drop function if exists public.loa_owns_deal(uuid);
drop function if exists public.my_role();

-- =====================================================================
-- Email alerts (optional). Database inserts ping /api/notify, which looks
-- up the details with the service key and sends the email. Only the row id
-- is sent — no borrower data leaves the database in the ping.
-- Turn on by running (once, with your own secret):
--   insert into private.app_config (key, value) values
--     ('notify_url',    'https://app.businesshelocs.com/api/notify'),
--     ('notify_secret', '<same value as NOTIFY_WEBHOOK_SECRET in Vercel>')
--   on conflict (key) do update set value = excluded.value;
-- The first admin is set the same way (before that person signs in):
--   insert into private.app_config (key, value) values ('bootstrap_admin_email', 'you@yourdomain.com')
--   on conflict (key) do update set value = excluded.value;
-- =====================================================================
do $$ begin
  create extension if not exists pg_net with schema extensions;
exception when others then
  raise notice 'pg_net is not available here; email alerts stay off';
end $$;

create schema if not exists private;
revoke all on schema private from public;
do $$ begin
  execute 'revoke all on schema private from anon, authenticated';
exception when others then null;
end $$;
create table if not exists private.app_config (key text primary key, value text not null);
alter table private.app_config enable row level security;  -- no policies: only the owner (used by the functions below) can read it
do $$ begin
  execute 'revoke all on private.app_config from anon, authenticated';
exception when others then null;
end $$;

create or replace function private.send_notify_ping(p_table text, p_id uuid) returns void
language plpgsql security definer set search_path = public, private as $$
declare v_url text; v_secret text;
begin
  select value into v_url    from private.app_config where key = 'notify_url';
  select value into v_secret from private.app_config where key = 'notify_secret';
  if v_url is null or v_secret is null then return; end if;
  begin
    perform net.http_post(
      url := v_url,
      body := jsonb_build_object('table', p_table, 'id', p_id),
      headers := jsonb_build_object('Content-Type', 'application/json', 'x-webhook-secret', v_secret),
      timeout_milliseconds := 5000);
  exception when others then
    raise warning 'email alert ping failed: %', sqlerrm;  -- never block the insert
  end;
end $$;

create or replace function private.notify_deal_insert() returns trigger
language plpgsql security definer set search_path = public, private as $$
begin
  if new.source = 'broker_portal' then perform private.send_notify_ping('deals', new.id); end if;
  return new;
end $$;

create or replace function private.notify_activity_insert() returns trigger
language plpgsql security definer set search_path = public, private as $$
begin
  if new.visibility = 'broker' then perform private.send_notify_ping('activities', new.id); end if;
  return new;
end $$;

drop trigger if exists deals_notify on public.deals;
create trigger deals_notify after insert on public.deals
  for each row execute function private.notify_deal_insert();
drop trigger if exists activities_notify on public.activities;
create trigger activities_notify after insert on public.activities
  for each row execute function private.notify_activity_insert();

revoke all on all functions in schema private from public;
