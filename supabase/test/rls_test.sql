-- Local permission tests. Run on a scratch DB after supabase_stub.sql + schema.sql:
--   psql -d <db> -f supabase/test/rls_test.sql
-- Prints PASS/FAIL per check and a summary line.
\set ON_ERROR_STOP 1
\pset tuples_only on
\pset format unaligned
set client_min_messages = warning;

create temp table _results (name text, ok boolean);
grant all on _results to authenticated;
create function pg_temp.check(n text, c boolean) returns void language sql as $$ insert into _results values (n, coalesce(c, false)) $$;
create function pg_temp.as_user(uid text, aal text default 'aal2') returns void language plpgsql as $$
begin
  perform set_config('request.jwt.claim.sub', uid, false);
  perform set_config('request.jwt.claims', json_build_object('sub', uid, 'aal', aal, 'role', 'authenticated')::text, false);
  execute 'set role authenticated';
end $$;
create function pg_temp.rows(q text) returns int language plpgsql as $$
declare n int; begin execute q; get diagnostics n = row_count; return n; end $$;
create function pg_temp.fails(q text) returns boolean language plpgsql as $$
begin execute q; return false; exception when others then return true; end $$;

-- ---------- first-admin bootstrap ----------
insert into auth.users (id, email) values ('00000000-0000-0000-0000-0000000000e1','stranger@x.com');
select pg_temp.check('without a pre-approved email nobody becomes admin', (select role from profiles where email='stranger@x.com') = 'pending');
insert into private.app_config values ('bootstrap_admin_email', 'Admin@X.com');
insert into auth.users (id, email) values ('00000000-0000-0000-0000-0000000000e2','someone-else@x.com');
select pg_temp.check('a different email still gets pending', (select role from profiles where email='someone-else@x.com') = 'pending');
delete from auth.users where id in ('00000000-0000-0000-0000-0000000000e1','00000000-0000-0000-0000-0000000000e2');
delete from profiles where id in ('00000000-0000-0000-0000-0000000000e1','00000000-0000-0000-0000-0000000000e2');

-- ---------- fixtures (as postgres) ----------
insert into auth.users (id, email) values
 ('00000000-0000-0000-0000-00000000000a','admin@x.com'),
 ('00000000-0000-0000-0000-0000000000a1','loa1@x.com'),
 ('00000000-0000-0000-0000-0000000000a2','loa2@x.com'),
 ('00000000-0000-0000-0000-0000000000b1','broker1@x.com'),
 ('00000000-0000-0000-0000-0000000000b2','broker2@x.com'),
 ('00000000-0000-0000-0000-0000000000ff','pending@x.com');
insert into brokers (id, company) values ('10000000-0000-0000-0000-000000000001','Broker One'),('10000000-0000-0000-0000-000000000002','Broker Two');
update profiles set role='loa' where email like 'loa%';
update profiles set role='broker', broker_id='10000000-0000-0000-0000-000000000001' where email='broker1@x.com';
update profiles set role='broker', broker_id='10000000-0000-0000-0000-000000000002' where email='broker2@x.com';
insert into deals (id, borrower_name, broker_id, loa_id, notes, purpose) values
 ('20000000-0000-0000-0000-000000000001','B1 deal LOA1','10000000-0000-0000-0000-000000000001','00000000-0000-0000-0000-0000000000a1','internal note','business'),
 ('20000000-0000-0000-0000-000000000002','B2 deal LOA2','10000000-0000-0000-0000-000000000002','00000000-0000-0000-0000-0000000000a2',null,null),
 ('20000000-0000-0000-0000-000000000003','Direct deal',null,null,null,null);
insert into activities (deal_id, type, body, visibility) values
 ('20000000-0000-0000-0000-000000000001','system','INTERNAL comp locked $4000','internal'),
 ('20000000-0000-0000-0000-000000000001','stage','Status: Underwriting','broker');
insert into payments (deal_id, kind, amount) values ('20000000-0000-0000-0000-000000000001','lender_received',4000);
insert into offers (deal_id, status, line_amount, purpose) values ('20000000-0000-0000-0000-000000000001','offered',100000,'business');
insert into deal_files (deal_id, storage_path, file_name) values ('20000000-0000-0000-0000-000000000001','00000000-0000-0000-0000-0000000000b1/app.pdf','app.pdf');
insert into storage.objects (bucket_id, name) values ('applications','00000000-0000-0000-0000-0000000000b1/app.pdf'),('applications','00000000-0000-0000-0000-0000000000b2/other.pdf');

select pg_temp.check('pre-approved email became admin (case-insensitive)', (select role from profiles where email='admin@x.com') = 'admin');
select pg_temp.check('later users start pending', (select role from profiles where email='pending@x.com') = 'pending');
select pg_temp.check('default: staff 2FA required', (select require_staff_mfa from app_settings) = true);
select pg_temp.check('default: broker 2FA optional', (select require_broker_mfa from app_settings) = false);

-- ---------- ADMIN ----------
select pg_temp.as_user('00000000-0000-0000-0000-00000000000a', 'aal2');
select pg_temp.check('admin aal2 sees all deals', (select count(*) from deals) = 3);
select pg_temp.check('admin aal2 sees payments', (select count(*) from payments) = 1);
select pg_temp.check('admin aal2 sees all profiles', (select count(*) from profiles) = 6);
reset role;
select pg_temp.as_user('00000000-0000-0000-0000-00000000000a', 'aal1');
select pg_temp.check('admin WITHOUT 2FA sees no deals', (select count(*) from deals) = 0);
select pg_temp.check('admin WITHOUT 2FA sees no payments', (select count(*) from payments) = 0);
select pg_temp.check('admin WITHOUT 2FA sees only own profile', (select count(*) from profiles) = 1);
select pg_temp.check('admin WITHOUT 2FA can read settings', (select count(*) from app_settings) = 1);
select pg_temp.check('admin WITHOUT 2FA cannot change settings', pg_temp.rows('update app_settings set require_staff_mfa = false') = 0);
select pg_temp.check('admin WITHOUT 2FA cannot read storage', (select count(*) from storage.objects) = 0);
reset role;

-- ---------- LOA1 ----------
select pg_temp.as_user('00000000-0000-0000-0000-0000000000a1');
select pg_temp.check('loa sees only assigned deal', (select count(*) from deals) = 1 and (select borrower_name from deals limit 1) = 'B1 deal LOA1');
select pg_temp.check('loa sees offers on own deal', (select count(*) from offers) = 1);
select pg_temp.check('loa sees no payments', (select count(*) from payments) = 0);
select pg_temp.check('loa reads application on own deal', (select count(*) from storage.objects) = 1);
select pg_temp.check('loa gets nothing from broker view', (select count(*) from broker_deals()) = 0);
select pg_temp.check('loa cannot create deal for another loa', pg_temp.fails($q$insert into deals (borrower_name, loa_id) values ('x','00000000-0000-0000-0000-0000000000a2')$q$));
select pg_temp.check('loa cannot change own role', pg_temp.rows($q$update profiles set role='admin' where id = auth.uid()$q$) = 0);
reset role;
select pg_temp.as_user('00000000-0000-0000-0000-0000000000a1', 'aal1');
select pg_temp.check('loa WITHOUT 2FA sees nothing', (select count(*) from deals) = 0 and (select count(*) from offers) = 0);
reset role;

-- ---------- BROKER1 (2FA optional by default) ----------
select pg_temp.as_user('00000000-0000-0000-0000-0000000000b1', 'aal1');
select pg_temp.check('broker: no direct deals access', (select count(*) from deals) = 0);
select pg_temp.check('broker view: only own company', (select string_agg(borrower_name, ',') from broker_deals()) = 'B1 deal LOA1');
select pg_temp.check('broker view has no purpose/notes/comp columns',
  pg_get_function_result('public.broker_deals'::regproc) !~ '(purpose|[^_]notes|locked_bps|loa_id|comp_bps_override|manual_gross)');
select pg_temp.check('broker activity: only shared lines', (select string_agg(body, '|') from broker_activity()) = 'Status: Underwriting');
select pg_temp.check('broker: no payments/offers/lenders', (select count(*) from payments) + (select count(*) from offers) + (select count(*) from lenders) = 0);
select pg_temp.check('broker: only own profile', (select count(*) from profiles) = 1);
select pg_temp.check('broker: only own company', (select string_agg(company, ',') from brokers) = 'Broker One');
select pg_temp.check('broker: storage own folder only', (select count(*) from storage.objects) = 1);
select pg_temp.check('broker cannot insert deals directly', pg_temp.fails($q$insert into deals (borrower_name, loa_id) values ('x','00000000-0000-0000-0000-0000000000b1')$q$));
select pg_temp.check('broker cannot promote self', pg_temp.rows($q$update profiles set role='admin' where id = auth.uid()$q$) = 0);
select update_my_prefs('Dana Broker', false);
select pg_temp.check('broker can update own name/alerts', (select full_name || '/' || email_notifications from profiles where id = auth.uid()) = 'Dana Broker/false');
select pg_temp.check('prefs rpc did not change role', (select role from profiles where id = auth.uid()) = 'broker');
select submit_broker_deal('{"borrower_name":"New Borrower","requested_amount":"150000","purpose":"business","property_address":"1 Home St"}'::jsonb, '00000000-0000-0000-0000-0000000000b1/new.pdf', 'new.pdf');
select pg_temp.check('broker submit lands in own view', (select count(*) from broker_deals() where borrower_name='New Borrower') = 1);
select pg_temp.check('submit with someone else''s file path fails', pg_temp.fails($q$select submit_broker_deal('{"borrower_name":"x"}'::jsonb, '00000000-0000-0000-0000-0000000000b2/x.pdf', 'x.pdf')$q$));
select pg_temp.check('message on another broker''s deal fails', pg_temp.fails($q$select broker_add_message('20000000-0000-0000-0000-000000000002', 'hi')$q$));
select broker_add_message('20000000-0000-0000-0000-000000000001', 'Borrower sent updated statement');
select pg_temp.check('broker message shows as You', (select count(*) from broker_activity() where author='You' and body like 'Borrower sent%') = 1);
select pg_temp.check('broker upload own folder ok', not pg_temp.fails($q$insert into storage.objects (bucket_id, name) values ('applications','00000000-0000-0000-0000-0000000000b1/ok.pdf')$q$));
select pg_temp.check('broker upload other folder blocked', pg_temp.fails($q$insert into storage.objects (bucket_id, name) values ('applications','00000000-0000-0000-0000-0000000000b2/nope.pdf')$q$));
reset role;

select pg_temp.check('broker purpose ignored on submit', (select purpose from deals where borrower_name='New Borrower') is null);
select pg_temp.check('submitted deal unassigned, linked to Broker One, has file',
  (select loa_id is null and broker_id = '10000000-0000-0000-0000-000000000001' and stage = 'received' and source = 'broker_portal'
          and (select count(*) from deal_files f where f.deal_id = d.id) = 1 from deals d where borrower_name='New Borrower'));

-- ---------- BROKER2 ----------
select pg_temp.as_user('00000000-0000-0000-0000-0000000000b2', 'aal1');
select pg_temp.check('broker2 sees only their deal', (select string_agg(borrower_name, ',') from broker_deals()) = 'B2 deal LOA2');
select pg_temp.check('broker2 sees no broker1 activity', (select count(*) from broker_activity()) = 0);
reset role;

-- ---------- broker 2FA switched on ----------
update app_settings set require_broker_mfa = true;
select pg_temp.as_user('00000000-0000-0000-0000-0000000000b1', 'aal1');
select pg_temp.check('broker WITHOUT 2FA (required) sees nothing', (select count(*) from broker_deals()) = 0 and (select count(*) from brokers) = 0);
select pg_temp.check('broker WITHOUT 2FA (required) cannot submit', pg_temp.fails($q$select submit_broker_deal('{"borrower_name":"x"}'::jsonb)$q$));
reset role;
select pg_temp.as_user('00000000-0000-0000-0000-0000000000b1', 'aal2');
select pg_temp.check('broker WITH 2FA (required) sees own deals', (select count(*) from broker_deals()) = 2);
reset role;
update app_settings set require_broker_mfa = false;

-- ---------- optional 2FA: once a broker turns it on, it's enforced for them ----------
insert into auth.mfa_factors (user_id, status) values ('00000000-0000-0000-0000-0000000000b1', 'verified');
select pg_temp.as_user('00000000-0000-0000-0000-0000000000b1', 'aal1');
select pg_temp.check('broker who set up 2FA gets nothing on an aal1 session', (select count(*) from broker_deals()) = 0);
reset role;
select pg_temp.as_user('00000000-0000-0000-0000-0000000000b1', 'aal2');
select pg_temp.check('broker who set up 2FA sees deals after verifying', (select count(*) from broker_deals()) = 2);
reset role;
select pg_temp.as_user('00000000-0000-0000-0000-0000000000b2', 'aal1');
select pg_temp.check('broker without 2FA unaffected (optional)', (select count(*) from broker_deals()) = 1);
reset role;
delete from auth.mfa_factors;

-- ---------- staff 2FA switched off ----------
update app_settings set require_staff_mfa = false;
select pg_temp.as_user('00000000-0000-0000-0000-00000000000a', 'aal1');
select pg_temp.check('admin aal1 sees deals when staff 2FA is off', (select count(*) from deals) = 4);
reset role;
insert into auth.mfa_factors (user_id, status) values ('00000000-0000-0000-0000-00000000000a', 'verified');
select pg_temp.as_user('00000000-0000-0000-0000-00000000000a', 'aal1');
select pg_temp.check('...but not if that admin has set up 2FA', (select count(*) from deals) = 0);
reset role;
delete from auth.mfa_factors;
update app_settings set require_staff_mfa = true;

-- ---------- PENDING ----------
select pg_temp.as_user('00000000-0000-0000-0000-0000000000ff', 'aal2');
select pg_temp.check('pending sees nothing', (select count(*) from deals) + (select count(*) from broker_deals()) + (select count(*) from brokers) = 0);
select pg_temp.check('pending cannot submit', pg_temp.fails($q$select submit_broker_deal('{"borrower_name":"x"}'::jsonb)$q$));
reset role;

-- ---------- email alert pings ----------
delete from net._calls;
insert into deals (borrower_name, source) values ('No config yet', 'broker_portal');
select pg_temp.check('no ping without config', (select count(*) from net._calls) = 0);
insert into private.app_config values ('notify_url','https://example.test/api/notify'),('notify_secret','s3cret');
insert into auth.users (id, email) values ('00000000-0000-0000-0000-0000000000e3','admin@x.com.evil');
select pg_temp.check('look-alike email does not become admin', (select role from profiles where email='admin@x.com.evil') = 'pending');
insert into deals (borrower_name, source) values ('Portal deal', 'broker_portal');
insert into deals (borrower_name, source) values ('Internal deal', 'internal');
insert into activities (deal_id, type, body, visibility) values ('20000000-0000-0000-0000-000000000001','note','internal only','internal');
insert into activities (deal_id, type, body, visibility) values ('20000000-0000-0000-0000-000000000001','note','shared','broker');
select pg_temp.check('ping for portal deal + shared activity only', (select count(*) from net._calls) = 2);
select pg_temp.check('ping carries only table + id', (select bool_and((body - 'table' - 'id') = '{}'::jsonb) from net._calls));
select pg_temp.check('ping has secret header', (select bool_and(headers->>'x-webhook-secret' = 's3cret') from net._calls));
select pg_temp.check('ping tables', (select string_agg(body->>'table', ',' order by id) from net._calls) = 'deals,activities');
-- triggers still fire for a normal signed-in user (not just the database owner)
delete from net._calls;
select pg_temp.as_user('00000000-0000-0000-0000-00000000000a', 'aal2');
insert into deals (borrower_name, source, loa_id) values ('Admin portal-sourced', 'broker_portal', null);
insert into activities (deal_id, user_id, type, body, visibility) values ('20000000-0000-0000-0000-000000000001', '00000000-0000-0000-0000-00000000000a', 'note', 'shared by admin', 'broker');
update deals set notes = 'touched' where id = '20000000-0000-0000-0000-000000000003';
reset role;
select pg_temp.check('alert triggers fire for signed-in users', (select count(*) from net._calls) = 2);
select pg_temp.check('updated_at trigger fires for signed-in users', (select updated_at > created_at from deals where id = '20000000-0000-0000-0000-000000000003'));
-- a failing ping must never block the insert
create or replace function net.http_post(url text, body jsonb default '{}'::jsonb, params jsonb default '{}'::jsonb, headers jsonb default '{}'::jsonb, timeout_milliseconds int default 5000) returns bigint language plpgsql as $$ begin raise exception 'network down'; end $$;
select pg_temp.check('insert survives a failing ping', not pg_temp.fails($q$insert into deals (borrower_name, source) values ('Still saves','broker_portal')$q$));
select pg_temp.check('private config not readable by app users', (select has_schema_privilege('authenticated', 'private', 'USAGE')) = false);

-- ---------- API surface ----------
select pg_temp.check('anon cannot call broker functions', not has_function_privilege('anon', 'public.broker_deals()', 'EXECUTE') and not has_function_privilege('anon', 'public.submit_broker_deal(jsonb,text,text)', 'EXECUTE'));
select pg_temp.check('anon cannot call access helpers', not has_function_privilege('anon', 'app_auth.is_admin()', 'EXECUTE') and not has_schema_privilege('anon', 'app_auth', 'USAGE'));
select pg_temp.check('old public helpers removed', not exists (select 1 from pg_proc p join pg_namespace n on n.oid = p.pronamespace where n.nspname = 'public' and p.proname in ('is_admin','is_loa','is_staff','my_role','my_broker_id','loa_owns_deal','staff_mfa_ok','broker_mfa_ok','has_verified_factor','session_aal2')));
select pg_temp.check('no views left in public', not exists (select 1 from information_schema.views where table_schema = 'public'));
select pg_temp.check('app users cannot read alert config', not has_table_privilege('authenticated', 'private.app_config', 'SELECT') and not has_table_privilege('anon', 'private.app_config', 'SELECT'));
select pg_temp.check('app users cannot fire alert pings directly', not has_function_privilege('authenticated', 'private.send_notify_ping(text,uuid)', 'EXECUTE'));
select pg_temp.check('handle_new_user not callable by app users', not has_function_privilege('authenticated', 'public.handle_new_user()', 'EXECUTE') and not has_function_privilege('anon', 'public.handle_new_user()', 'EXECUTE'));

select pg_temp.check('anon has no table privileges', not has_table_privilege('anon', 'public.deals', 'SELECT') and not has_table_privilege('anon', 'public.profiles', 'SELECT'));
select pg_temp.check('service role can read/write (for invites + alerts)', has_table_privilege('service_role', 'public.profiles', 'UPDATE') and has_table_privilege('service_role', 'public.deals', 'SELECT') and has_table_privilege('service_role', 'public.activities', 'SELECT'));
select pg_temp.check('signed-in users cannot insert/delete profiles directly', not has_table_privilege('authenticated', 'public.profiles', 'INSERT') and not has_table_privilege('authenticated', 'public.profiles', 'DELETE'));

select pg_temp.check('signed-in users cannot TRUNCATE/TRIGGER/REFERENCE', not has_table_privilege('authenticated', 'public.deals', 'TRUNCATE') and not has_table_privilege('authenticated', 'public.deals', 'TRIGGER') and not has_table_privilege('authenticated', 'public.payments', 'REFERENCES'));

-- ---------- summary ----------
select (case when ok then 'PASS  ' else 'FAIL  ' end) || name from _results;
select format('%s passed, %s failed', count(*) filter (where ok), count(*) filter (where not ok)) from _results;
