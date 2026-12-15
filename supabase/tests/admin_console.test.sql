-- Admin Console database tests (pgTAP). Run with: supabase test db
-- App users can never reach admin data; the audit log cannot be changed; admin writes are audited;
-- user-facing support / deletion tables only expose the caller's own rows.
begin;
create extension if not exists pgtap with schema extensions;
select plan(27);

insert into auth.users (id, email, raw_user_meta_data) values
  ('31111111-1111-4111-8111-111111111111', 'admin-test-a@test.invalid', '{"full_name":"Admin Test A"}'),
  ('32222222-2222-4222-8222-222222222222', 'admin-test-b@test.invalid', '{"full_name":"Admin Test B"}');

-- ------------------------------------------------------------------ app users: no admin access
set local role authenticated;
set local request.jwt.claim.sub = '31111111-1111-4111-8111-111111111111';
set local request.jwt.claim.role = 'authenticated';

select throws_ok($$ select count(*) from public.admin_accounts $$, '42501', null, 'users cannot read admin accounts');
select throws_ok($$ select count(*) from public.admin_sessions $$, '42501', null, 'users cannot read admin sessions');
select throws_ok($$ select count(*) from public.admin_audit_logs $$, '42501', null, 'users cannot read the admin audit log');
select throws_ok($$ select count(*) from public.app_settings $$, '42501', null, 'users cannot read settings directly');
select throws_ok($$ select public.admin_dashboard() $$, '42501', null, 'users cannot call admin functions');
select throws_ok($$ select public.admin_mutate('update', 'app_features', 'money', '{"enabled":false}', '{"action":"x"}') $$, '42501', null, 'users cannot call admin_mutate');
select throws_ok($$ select public.admin_bootstrap_invite('x@y.z', 'X') $$, '42501', null, 'users cannot bootstrap an admin');
select ok((public.get_app_config() -> 'features') is not null, 'users can read app config');

-- Support ticket: workflow fields are forced, whatever the app sends.
insert into public.support_tickets (subject, description, status, priority, assigned_to)
values ('Cannot sync', 'details', 'resolved', 'urgent', null);
select is((select status from public.support_tickets limit 1), 'open', 'new ticket from the app is always open');
select is((select priority from public.support_tickets limit 1), 'normal', 'priority is set by staff, not the user');
select throws_ok($$ update public.support_tickets set status = 'closed' $$, '42501', null, 'users cannot update tickets');

-- Deletion request: forced to pending, subject hash filled in.
insert into public.account_deletion_requests (reason, status) values ('Leaving', 'completed');
select is((select status from public.account_deletion_requests limit 1), 'pending', 'deletion request starts pending');
select ok((select subject_hash is not null from public.account_deletion_requests limit 1), 'deletion request carries a pseudonymous subject hash');

-- Support access grant longer than 7 days is refused.
select throws_ok($$ insert into public.support_access_grants (expires_at) values (now() + interval '30 days') $$, '23514', null, 'support access is capped at 7 days');

-- Dashboard layout: own row only.
insert into public.user_dashboard_prefs (hidden, item_order) values ('{chits}', '{money,notes}');
select is((select hidden from public.user_dashboard_prefs), '{chits}'::text[], 'user saves own dashboard layout');
select public.save_dashboard_prefs('{notes}', '{notes,money}');
select is((select item_order from public.user_dashboard_prefs), '{notes,money}'::text[], 'save_dashboard_prefs updates the same row');

-- User B sees none of A's support or deletion rows.
set local request.jwt.claim.sub = '32222222-2222-4222-8222-222222222222';
select is((select count(*)::int from public.support_tickets), 0, 'B cannot see A''s tickets');
select is((select count(*)::int from public.account_deletion_requests), 0, 'B cannot see A''s deletion requests');
select is((select count(*)::int from public.user_dashboard_prefs), 0, 'B cannot see A''s dashboard layout');

reset role;

-- --------------------------------------------------------------- admin writes are audited
select public.admin_mutate('update', 'app_features', 'money', '{"enabled": false}',
  '{"action": "feature.update", "admin_email": "ops@test.invalid"}');
select is((select enabled from public.app_features where key = 'money'), false, 'admin_mutate changes the row');
select is(
  (select (before ->> 'enabled') || '>' || (after ->> 'enabled') from public.admin_audit_logs where action = 'feature.update' order by seq desc limit 1),
  'true>false',
  'the audit record holds the previous and new values');

-- Secrets never reach the audit trail.
select public.admin_mutate('insert', 'admin_accounts', null,
  '{"email": "x@test.invalid", "role": "admin", "password_hash": "pbkdf2-sha256$600000$a$b"}', '{"action": "admin.invite"}');
select ok((select not (after ? 'password_hash') from public.admin_audit_logs where action = 'admin.invite' order by seq desc limit 1), 'password hash is redacted from the audit log');

select throws_ok($$ select public.admin_mutate('update', 'transactions', gen_random_uuid()::text, '{"amount": 1}', '{"action":"x"}') $$,
  '42501', null, 'admin_mutate refuses tables outside its allow-list');

-- ------------------------------------------------------------------ audit log is append-only
select throws_ok($$ update public.admin_audit_logs set action = 'nothing' $$, '42501', null, 'audit rows cannot be updated');
select throws_ok($$ delete from public.admin_audit_logs $$, '42501', null, 'audit rows cannot be deleted');
select is((public.admin_audit_verify() ->> 'ok')::boolean, true, 'audit hash chain verifies');

-- ---------------------------------------------------- default categories mirror to built-ins
select public.admin_mutate('insert', 'default_categories', null,
  '{"domain": "expense", "key": "pet_care", "name": "Pet care", "icon": "paw-outline", "color": "teal"}', '{"action": "category.create"}');
select is((select count(*)::int from public.transaction_categories where user_id is null and name = 'Pet care'), 1,
  'a new default expense category appears as a built-in category');

select * from finish();
rollback;
