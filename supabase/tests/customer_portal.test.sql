-- Customer portal: isolation between customers, owner-only management, invitations, suspension,
-- receipts and reminders (pgTAP). Run with: supabase test db
-- O owns the rentals and loans. T is a tenant, B a borrower, C both, X an ordinary user,
-- P another portal owner.
begin;
create extension if not exists pgtap with schema extensions;
select plan(97);

insert into auth.users (id, email, encrypted_password, raw_app_meta_data, raw_user_meta_data) values
  ('00000000-0000-4000-8000-00000000000a', 'o@test.invalid', '', '{"role":"super_admin"}', '{"full_name":"Owner"}'),
  ('00000000-0000-4000-8000-00000000000b', 'p@test.invalid', '', '{}', '{"full_name":"Other owner"}'),
  ('00000000-0000-4000-8000-00000000000c', 'x@test.invalid', '', '{}', '{"full_name":"X"}'),
  ('00000000-0000-4000-8000-000000000001', 'tenant.t@users.nexora.app', extensions.crypt('TenantPass1', extensions.gen_salt('bf', 4)), '{}', '{"full_name":"T"}'),
  ('00000000-0000-4000-8000-000000000002', 'borrower.b@users.nexora.app', '', '{}', '{"full_name":"B"}'),
  ('00000000-0000-4000-8000-000000000003', 'both.c@users.nexora.app', '', '{}', '{"full_name":"C"}');

-- The owner's records.
insert into public.rental_properties (id, user_id, property_name, address, city) values ('10000000-0000-4000-8000-000000000001', '00000000-0000-4000-8000-00000000000a', 'Sai Nilayam', '1 Main Rd', 'Hyderabad');
insert into public.rental_units (id, user_id, property_id, unit_code) values
  ('20000000-0000-4000-8000-000000000001', '00000000-0000-4000-8000-00000000000a', '10000000-0000-4000-8000-000000000001', 'F1'),
  ('20000000-0000-4000-8000-000000000002', '00000000-0000-4000-8000-00000000000a', '10000000-0000-4000-8000-000000000001', 'F2');
insert into public.rental_tenants (id, user_id, full_name, mobile_number, notes, id_proof_last4) values
  ('30000000-0000-4000-8000-000000000001', '00000000-0000-4000-8000-00000000000a', 'Tenant T', '9000000001', 'PRIVATE-NOTE', '1234'),
  ('30000000-0000-4000-8000-000000000003', '00000000-0000-4000-8000-00000000000a', 'Both C', '9000000003', '', ''),
  ('30000000-0000-4000-8000-000000000004', '00000000-0000-4000-8000-00000000000a', 'CoTenant Z', '9000000004', '', '');
insert into public.rental_agreements (id, user_id, unit_id, monthly_rent, start_date, deposit_amount, deposit_received, notes) values
  ('40000000-0000-4000-8000-000000000001', '00000000-0000-4000-8000-00000000000a', '20000000-0000-4000-8000-000000000001', 1000000, current_date - 60, 2000000, 1500000, 'PRIVATE-NOTE'),
  ('40000000-0000-4000-8000-000000000002', '00000000-0000-4000-8000-00000000000a', '20000000-0000-4000-8000-000000000002', 800000, current_date - 60, 0, 0, '');
insert into public.rental_agreement_tenants (user_id, agreement_id, tenant_id, occupancy_start, is_primary) values
  ('00000000-0000-4000-8000-00000000000a', '40000000-0000-4000-8000-000000000001', '30000000-0000-4000-8000-000000000001', current_date - 60, true),
  ('00000000-0000-4000-8000-00000000000a', '40000000-0000-4000-8000-000000000001', '30000000-0000-4000-8000-000000000004', current_date - 60, false),
  ('00000000-0000-4000-8000-00000000000a', '40000000-0000-4000-8000-000000000002', '30000000-0000-4000-8000-000000000003', current_date - 60, true);
insert into public.rental_rent_dues (id, user_id, agreement_id, period_key, period_start, period_end, due_date, rent_amount) values
  ('50000000-0000-4000-8000-000000000000', '00000000-0000-4000-8000-00000000000a', '40000000-0000-4000-8000-000000000001', 'k0', current_date - 130, current_date - 101, current_date - 130, 999),
  ('50000000-0000-4000-8000-000000000001', '00000000-0000-4000-8000-00000000000a', '40000000-0000-4000-8000-000000000001', 'k1', current_date - 60, current_date - 31, current_date - 60, 1000000),
  ('50000000-0000-4000-8000-000000000002', '00000000-0000-4000-8000-00000000000a', '40000000-0000-4000-8000-000000000001', 'k2', current_date - 30, current_date - 1, current_date - 30, 1000000),
  ('50000000-0000-4000-8000-000000000003', '00000000-0000-4000-8000-00000000000a', '40000000-0000-4000-8000-000000000002', 'k3', current_date - 30, current_date - 1, current_date - 30, 800000);
insert into public.lending_records (id, user_id, kind, person_name, principal, rate_bps, start_date, notes) values
  ('60000000-0000-4000-8000-000000000001', '00000000-0000-4000-8000-00000000000a', 'lent', 'Borrower B', 5000000, 200, current_date - 90, 'PRIVATE-NOTE'),
  ('60000000-0000-4000-8000-000000000002', '00000000-0000-4000-8000-00000000000a', 'lent', 'Both C', 7000000, 150, current_date - 90, ''),
  ('60000000-0000-4000-8000-000000000003', '00000000-0000-4000-8000-00000000000a', 'borrowed', 'My bank', 9000000, 100, current_date - 90, '');

create function pg_temp.act_as(u uuid) returns void language plpgsql as $$
begin
  perform set_config('request.jwt.claim.sub', coalesce(u::text, ''), true);
end $$;
create temp table t (k text primary key, v text);
grant all on t to authenticated, service_role;

-- ---- Owner manages customers ------------------------------------------------------------------
set local role authenticated;
select pg_temp.act_as('00000000-0000-4000-8000-00000000000a');
select ok(public.is_portal_owner(), 'the super admin is a portal owner');
insert into t select 'T', public.customer_save('{"full_name":"Tenant T","mobile":"+919000000001","username":"Tenant.T1","roles":["tenant"],"tenant_id":"30000000-0000-4000-8000-000000000001","notes":"owner only"}');
insert into t select 'B', public.customer_save('{"full_name":"Borrower B","mobile":"+919000000002","username":"borrower.b1","roles":["borrower"],"loan_ids":["60000000-0000-4000-8000-000000000001"]}');
insert into t select 'C', public.customer_save('{"full_name":"Both C","mobile":"+919000000003","username":"both.c1","roles":["tenant","borrower"],"tenant_id":"30000000-0000-4000-8000-000000000003","loan_ids":["60000000-0000-4000-8000-000000000002"]}');
select is((select string_agg(customer_code, ',' order by customer_code) from public.customer_profiles), 'NX-0001,NX-0002,NX-0003', 'customer ids are made one by one');
select is((select username || ' ' || status from public.customer_profiles where id = (select v::uuid from t where k = 'T')), 'tenant.t1 invited', 'a new customer is only invited');
select throws_ok($$select public.customer_save('{"full_name":"Dup","mobile":"+919000000001","username":"dup.one","roles":["borrower"]}')$$, 'PT409', null, 'the same person cannot get a second profile (mobile)');
select throws_ok($$select public.customer_save('{"full_name":"Dup","mobile":"+919000000009","username":"dup.two","roles":["tenant"],"tenant_id":"30000000-0000-4000-8000-000000000001"}')$$, 'PT409', null, 'a tenant record belongs to one customer');
select throws_ok($$select public.customer_save('{"full_name":"Dup","mobile":"+919000000009","username":"dup.two","roles":["borrower"],"loan_ids":["60000000-0000-4000-8000-000000000001"]}')$$, 'PT409', null, 'a loan belongs to one customer');
select throws_ok($$select public.customer_save('{"full_name":"Dup","mobile":"+919000000009","username":"tenant.t1","roles":["tenant"]}')$$, 'PT409', null, 'usernames are unique');
select throws_ok($$select public.customer_save('{"full_name":"Dup","mobile":"+919000000009","username":"tenant.t","roles":["tenant"]}')$$, 'PT409', null, 'a username used by another Nexora account is refused');
select throws_ok($$select public.customer_save('{"full_name":"Dup","mobile":"+919000000009","username":"dup.two","roles":["borrower"],"loan_ids":["60000000-0000-4000-8000-000000000003"]}')$$, 'PT422', null, 'money the owner borrowed cannot be shown to a customer');
select throws_ok($$select public.customer_save('{"full_name":"Dup","mobile":"+919000000009","username":"dup.two","roles":["admin"]}')$$, 'PT422', null, 'only tenant and borrower roles exist');
select throws_ok($$insert into public.customer_profiles (user_id, customer_code, full_name, mobile, username, roles) values (auth.uid(), 'ZZ', 'z', '+919000000010', 'zzz', '{tenant}')$$, '42501', null, 'even the owner cannot write the table directly');

insert into t select 'inviteT', public.customer_invite((select v::uuid from t where k = 'T')) ->> 'code';
insert into t select 'inviteT2', public.customer_invite((select v::uuid from t where k = 'T')) ->> 'code';
insert into t select 'inviteB', public.customer_invite((select v::uuid from t where k = 'B')) ->> 'code';
insert into t select 'inviteC', public.customer_invite((select v::uuid from t where k = 'C')) ->> 'code';
select ok((select v ~ '^[2-9A-HJ-NP-Z]{16}$' from t where k = 'inviteT'), 'the code has 16 easy characters');
select throws_ok($$select * from public.customer_invitations$$, '42501', null, 'invitation rows (hashes) cannot be read');

-- ---- Ordinary users and other owners get nothing ----------------------------------------------
select pg_temp.act_as('00000000-0000-4000-8000-00000000000c');
select ok(not public.is_portal_owner(), 'an ordinary user is not a portal owner');
select throws_ok($$select public.customers_overview()$$, 'PT403', null, 'an ordinary user cannot list customers');
select throws_ok($$select public.customer_save('{"full_name":"Q","mobile":"+919000000009","username":"qqq","roles":["tenant"]}')$$, 'PT403', null, 'an ordinary user cannot add customers');
select is(public.portal_owner_ids(), '{}'::uuid[], 'the list of owners is empty for everyone but the super admin');
select throws_ok($$select public.portal_owner_set(auth.uid(), true)$$, 'PT403', null, 'nobody can make themselves an owner');
select is(public.portal_data(), '[]'::jsonb, 'a user who is not a customer gets an empty portal');
select throws_ok($$select public.customer_invite_claim('x')$$, '42501', null, 'activation functions are server-only');
select throws_ok($$select public.portal_customer_json((select v::uuid from t where k = 'T'))$$, '42501', null, 'the data builder is server-only');
select throws_ok($$select public.customer_status_apply('00000000-0000-4000-8000-00000000000a', (select v::uuid from t where k = 'T'), 'suspended', 'x')$$, '42501', null, 'the status change is server-only');
select pg_temp.act_as('00000000-0000-4000-8000-00000000000a');
select lives_ok($$select public.portal_owner_set('00000000-0000-4000-8000-00000000000b', true)$$, 'the super admin can allow another owner');
select ok('00000000-0000-4000-8000-00000000000b' = any (public.portal_owner_ids()), 'and sees who is allowed');
select pg_temp.act_as('00000000-0000-4000-8000-00000000000b');
select ok(public.is_portal_owner(), 'the other owner may manage customers');
select is(public.customers_overview(), '[]'::jsonb, 'and sees none of the first owner''s customers');
select is((select count(*)::int from public.customer_profiles), 0, 'nor through the table');
select throws_ok($$select public.customer_view((select v::uuid from t where k = 'T'))$$, 'PT404', null, 'nor through the preview');
select throws_ok($$select public.customer_invite((select v::uuid from t where k = 'T'))$$, 'PT404', null, 'and cannot make a link for them');
select throws_ok($$select public.customer_save('{"full_name":"Steal","mobile":"+919000000009","username":"steal","roles":["tenant"],"tenant_id":"30000000-0000-4000-8000-000000000001"}')$$, 'PT422', null, 'nor link the first owner''s tenant');

-- ---- Activation -------------------------------------------------------------------------------
reset role; set local role service_role;
select pg_temp.act_as(null);
select is(public.customer_invite_inspect((select v from t where k = 'inviteT')), null, 'a newer link replaces the older one');
select is(public.customer_invite_inspect((select lower(regexp_replace(v, '(.{4})', '\1-', 'g')) from t where k = 'inviteT2')) ->> 'username', 'tenant.t1', 'the code works in lower case and with dashes');
select is(public.customer_invite_inspect('WRONGCODEWRONGCO'), null, 'a wrong code shows nothing');
insert into t select 'claimT', public.customer_invite_claim((select v from t where k = 'inviteT2')) ->> 'invite_id';
select is(public.customer_invite_claim((select v from t where k = 'inviteT2')), null, 'a code works once');
select lives_ok($$select public.customer_invite_finish((select v::uuid from t where k = 'claimT'), '00000000-0000-4000-8000-000000000001')$$, 'the tenant is activated');
insert into t select 'claimC', public.customer_invite_claim((select v from t where k = 'inviteC')) ->> 'invite_id';
select public.customer_invite_finish((select v::uuid from t where k = 'claimC'), '00000000-0000-4000-8000-000000000003');
reset role;
update public.customer_invitations set expires_at = now() - interval '1 minute' where customer_id = (select v::uuid from t where k = 'B');
set local role service_role;
select is(public.customer_invite_inspect((select v from t where k = 'inviteB')), null, 'an expired link shows nothing');
select is(public.customer_invite_claim((select v from t where k = 'inviteB')), null, 'and cannot be used');
reset role; set local role authenticated;
select pg_temp.act_as('00000000-0000-4000-8000-00000000000a');
insert into t select 'inviteB2', public.customer_invite((select v::uuid from t where k = 'B')) ->> 'code';
select throws_ok($$select public.customer_accept_invite((select v from t where k = 'inviteB2'))$$, 'PT409', null, 'the owner cannot take their own invitation');
select pg_temp.act_as('00000000-0000-4000-8000-000000000002');
select lives_ok($$select public.customer_accept_invite((select v from t where k = 'inviteB2'))$$, 'an existing Nexora user joins with their own account');
select throws_ok($$select public.customer_accept_invite((select v from t where k = 'inviteB2'))$$, 'PT404', null, 'that code is used too');

-- ---- What each customer sees ------------------------------------------------------------------
reset role;
insert into public.rental_payments (id, user_id, agreement_id, tenant_id, payment_date, amount, payment_mode, txn_reference, notes) values
  ('70000000-0000-4000-8000-000000000001', '00000000-0000-4000-8000-00000000000a', '40000000-0000-4000-8000-000000000001', '30000000-0000-4000-8000-000000000001', current_date - 1, 1400000, 'upi', 'UPI-T-1', 'PRIVATE-NOTE'),
  ('70000000-0000-4000-8000-000000000002', '00000000-0000-4000-8000-00000000000a', '40000000-0000-4000-8000-000000000001', '30000000-0000-4000-8000-000000000004', current_date, 100000, 'cash', 'COTENANT-REF', ''),
  ('70000000-0000-4000-8000-000000000003', '00000000-0000-4000-8000-00000000000a', '40000000-0000-4000-8000-000000000002', null, current_date, 300000, 'cash', '', '');
insert into public.rental_payment_allocations (user_id, payment_id, due_id, amount) values
  ('00000000-0000-4000-8000-00000000000a', '70000000-0000-4000-8000-000000000001', '50000000-0000-4000-8000-000000000001', 1000000),
  ('00000000-0000-4000-8000-00000000000a', '70000000-0000-4000-8000-000000000001', '50000000-0000-4000-8000-000000000002', 400000),
  ('00000000-0000-4000-8000-00000000000a', '70000000-0000-4000-8000-000000000002', '50000000-0000-4000-8000-000000000002', 100000),
  ('00000000-0000-4000-8000-00000000000a', '70000000-0000-4000-8000-000000000003', '50000000-0000-4000-8000-000000000003', 300000);
insert into public.rental_payments (id, user_id, agreement_id, tenant_id, payment_date, amount, payment_mode, entry_type, txn_reference, verification) values
  ('70000000-0000-4000-8000-000000000004', '00000000-0000-4000-8000-00000000000a', '40000000-0000-4000-8000-000000000001', '30000000-0000-4000-8000-000000000001', current_date, 200000, 'upi', 'reference', 'UPI-T-2', 'unverified');
insert into public.lending_payments (id, user_id, record_id, paid_on, amount, principal_part, interest_part, principal_after, interest_pending_after, reference) values
  ('80000000-0000-4000-8000-000000000001', '00000000-0000-4000-8000-00000000000a', '60000000-0000-4000-8000-000000000001', current_date, 1100000, 1000000, 100000, 4000000, 200000, 'NEFT-B-1'),
  ('80000000-0000-4000-8000-000000000002', '00000000-0000-4000-8000-00000000000a', '60000000-0000-4000-8000-000000000002', current_date, 500000, 0, 500000, 7000000, 0, '');

set local role authenticated;
select pg_temp.act_as('00000000-0000-4000-8000-000000000001');
insert into t select 'dataT', public.portal_data();
select is((select jsonb_array_length(v::jsonb) from t where k = 'dataT'), 1, 'the tenant sees one profile');
select is((select jsonb_array_length(v::jsonb #> '{0,agreements}') from t where k = 'dataT'), 1, 'with their one agreement');
select is((select v::jsonb #> '{0,loans}' from t where k = 'dataT'), '[]'::jsonb, 'and no loans');
select ok((select v not like '%PRIVATE-NOTE%' and v not like '%owner only%' and v not like '%1234%' from t where k = 'dataT'), 'the owner''s notes and ID details are not sent');
select ok((select v not like '%COTENANT-REF%' and v not like '%CoTenant%' from t where k = 'dataT'), 'a co-tenant''s name and payment are not sent');
select is((select (v::jsonb #>> '{0,agreements,0,dues,1,paid}')::int from t where k = 'dataT'), 500000, 'but the month''s paid total counts it');
select is((select jsonb_array_length(v::jsonb #> '{0,agreements,0,dues}') from t where k = 'dataT'), 2, 'months before they moved in are not sent');
select is((select count(*)::int from public.rental_payments) + (select count(*)::int from public.rental_rent_dues) + (select count(*)::int from public.rental_tenants) + (select count(*)::int from public.lending_records) + (select count(*)::int from public.customer_profiles) + (select count(*)::int from public.payment_receipts), 0, 'no owner table can be read directly');
update public.rental_payments set amount = 1; update public.rental_agreements set monthly_rent = 1; update public.lending_records set rate_bps = 0;
select throws_ok($$insert into public.rental_payments (user_id, agreement_id, payment_date, amount) values ('00000000-0000-4000-8000-00000000000a', '40000000-0000-4000-8000-000000000001', current_date, 5)$$, '42501', null, 'a customer cannot add a payment for the owner');
select throws_ok($$insert into public.rental_payments (agreement_id, payment_date, amount) values ('40000000-0000-4000-8000-000000000001', current_date, 5)$$, '23503', null, 'nor hang one of their own on the owner''s agreement');
select throws_ok($$select public.customers_overview()$$, 'PT403', null, 'a customer cannot open customer management');
select throws_ok($$select public.customer_view((select v::uuid from t where k = 'C'))$$, 'PT403', null, 'nor preview another customer');
select pg_temp.act_as('00000000-0000-4000-8000-000000000002');
insert into t select 'dataB', public.portal_data();
select is((select concat(jsonb_array_length(v::jsonb #> '{0,agreements}'), jsonb_array_length(v::jsonb #> '{0,loans}'), v::jsonb #>> '{0,loans,0,record,id}') from t where k = 'dataB'), '0160000000-0000-4000-8000-000000000001', 'the borrower sees only their own loan');
select ok((select v not like '%person_name%' and v not like '%PRIVATE%' from t where k = 'dataB'), 'without the owner''s notes');
select pg_temp.act_as('00000000-0000-4000-8000-000000000003');
select is((select concat(jsonb_array_length(d #> '{0,agreements}'), jsonb_array_length(d #> '{0,loans}')) from (select public.portal_data() d) x), '11', 'the combined customer sees both with one account');
reset role;
select is((select concat(sum(amount)) from public.rental_payments) || (select min(monthly_rent) from public.rental_agreements) || (select min(rate_bps) from public.lending_records), '2000000' || '800000' || '100', 'the customers'' changes changed nothing');

-- ---- Receipts ---------------------------------------------------------------------------------
set local role authenticated;
select pg_temp.act_as('00000000-0000-4000-8000-000000000001');
insert into t select 'rT', public.portal_receipt('rent', '70000000-0000-4000-8000-000000000001');
select ok((select v::jsonb ->> 'receipt_no' ~ '^NXR-20[0-9]{2}-[0-9]{6}$' from t where k = 'rT'), 'the receipt has a number');
select is((select v::jsonb #>> '{snapshot,previous_pending}' from t where k = 'rT'), '2000999', 'pending before the payment');
select is((select v::jsonb #>> '{snapshot,remaining}' from t where k = 'rT'), '600999', 'pending after a part payment');
select is((select jsonb_array_length(v::jsonb #> '{snapshot,periods}') from t where k = 'rT'), 2, 'the two months it covers are listed');
select is(public.portal_receipt('rent', '70000000-0000-4000-8000-000000000001') ->> 'receipt_no', (select v::jsonb ->> 'receipt_no' from t where k = 'rT'), 'asking again gives the same receipt');
select ok((select v not like '%PRIVATE-NOTE%' from t where k = 'rT'), 'payment notes stay private by default');
select throws_ok($$select public.portal_receipt('rent', '70000000-0000-4000-8000-000000000004')$$, 'PT409', null, 'no receipt for an unverified payment');
select throws_ok($$select public.portal_receipt('rent', '70000000-0000-4000-8000-000000000003')$$, 'PT404', null, 'no receipt of another tenant');
select throws_ok($$select public.portal_receipt('rent', '70000000-0000-4000-8000-000000000002')$$, 'PT404', null, 'nor of a co-tenant');
select throws_ok($$select public.portal_receipt('loan', '80000000-0000-4000-8000-000000000001')$$, 'PT404', null, 'nor of a borrower');
select pg_temp.act_as('00000000-0000-4000-8000-000000000003');
select is(public.portal_receipt('rent', '70000000-0000-4000-8000-000000000003') #>> '{snapshot,remaining}', '500000', 'an unnamed payment belongs to the primary tenant');
select pg_temp.act_as('00000000-0000-4000-8000-000000000002');
select is(public.portal_receipt('loan', '80000000-0000-4000-8000-000000000001') #>> '{snapshot,principal_after}', '4000000', 'the loan receipt shows the principal left');
select throws_ok($$select public.portal_receipt('loan', '80000000-0000-4000-8000-000000000002')$$, 'PT404', null, 'another borrower''s loan receipt is refused');
select pg_temp.act_as('00000000-0000-4000-8000-00000000000c');
select throws_ok($$select public.portal_receipt('rent', '70000000-0000-4000-8000-000000000001')$$, 'PT404', null, 'a stranger gets no receipt');
select pg_temp.act_as('00000000-0000-4000-8000-00000000000a');
update public.rental_payment_allocations set reversed_at = now() where payment_id = '70000000-0000-4000-8000-000000000001' and amount = 400000;
select isnt(public.portal_receipt('rent', '70000000-0000-4000-8000-000000000001') ->> 'receipt_no', (select v::jsonb ->> 'receipt_no' from t where k = 'rT'), 'changed balances give a new number');
update public.rental_payments set status = 'reversed', reversed_at = now() where id = '70000000-0000-4000-8000-000000000001';
select is((select string_agg(status, ',' order by receipt_no) from public.payment_receipts where payment_id = '70000000-0000-4000-8000-000000000001'), 'replaced,void', 'old receipts are kept and marked');
select throws_ok($$select public.portal_receipt('rent', '70000000-0000-4000-8000-000000000001')$$, 'PT409', null, 'a reversed payment has no valid receipt');
update public.lending_payments set deleted_at = now() where id = '80000000-0000-4000-8000-000000000001';
select is((select status from public.payment_receipts where kind = 'loan'), 'void', 'a removed loan payment voids its receipt');
reset role;
select is((select count(distinct receipt_no) = count(*) from public.payment_receipts), true, 'receipt numbers never repeat');

-- ---- Notices ----------------------------------------------------------------------------------
select is((select string_agg(kind, ',' order by kind) from public.customer_notices where customer_id = (select v::uuid from t where k = 'T')), 'payment_received,payment_reversed', 'the tenant is told about the payment and its reversal, and not about the unverified one');
set local role service_role;
select ok(public.portal_notice((select v::uuid from t where k = 'T'), 'rent_due', 'k:1', 'Rent due today', '', '/portal/rent'), 'a reminder goes out');
select ok(not public.portal_notice((select v::uuid from t where k = 'T'), 'rent_due', 'k:1', 'Rent due today', '', '/portal/rent'), 'but never twice');
select ok(public.portal_job_claim() and not public.portal_job_claim(), 'the job cannot be run again right away');
reset role; set local role authenticated;
select pg_temp.act_as('00000000-0000-4000-8000-000000000001');
select public.portal_set_prefs(false, true, true);
reset role; set local role service_role;
select ok(not public.portal_notice((select v::uuid from t where k = 'T'), 'rent_due', 'k:2', 'x', '', ''), 'a customer can switch rent reminders off');
-- Dues made by the job: once per period, with the open advance put towards them.
reset role;
insert into public.rental_payments (user_id, agreement_id, tenant_id, payment_date, amount) values ('00000000-0000-4000-8000-00000000000a', '40000000-0000-4000-8000-000000000002', null, current_date, 700000);
set local role service_role;
select is(public.portal_dues_add('40000000-0000-4000-8000-000000000002', jsonb_build_array(jsonb_build_object('start', current_date, 'end', current_date + 29, 'due', current_date, 'rent', 800000, 'partial', false))), 1, 'the job adds a missing month');
select is(public.portal_dues_add('40000000-0000-4000-8000-000000000002', jsonb_build_array(jsonb_build_object('start', current_date, 'end', current_date + 29, 'due', current_date, 'rent', 800000, 'partial', false))), 0, 'once');
reset role;
select is((select sum(amount)::int from public.rental_payment_allocations x join public.rental_rent_dues d on d.id = x.due_id where d.agreement_id = '40000000-0000-4000-8000-000000000002'), 1000000, 'and uses the advance, oldest month first');

-- ---- Suspension -------------------------------------------------------------------------------
set local role service_role;
select is(public.customer_status_apply('00000000-0000-4000-8000-00000000000a', (select v::uuid from t where k = 'T'), 'suspended', 'Rent not paid') ->> 'auth_user_id', '00000000-0000-4000-8000-000000000001', 'suspending names the sign-in to block');
select is(public.customer_status_apply('00000000-0000-4000-8000-00000000000a', (select v::uuid from t where k = 'B'), 'suspended', '') ->> 'auth_user_id', null, 'someone''s own Nexora account is not blocked');
select is(public.customer_blocked_reason('tenant.t@users.nexora.app', 'TenantPass1') ->> 'reason', 'Rent not paid', 'the reason is told with the right password');
select is(public.customer_blocked_reason('tenant.t@users.nexora.app', 'wrong'), null, 'and never without it');
select throws_ok($$select public.customer_status_apply('00000000-0000-4000-8000-00000000000b', (select v::uuid from t where k = 'T'), 'active', '')$$, 'PT404', null, 'another owner cannot change it');
reset role; set local role authenticated;
select pg_temp.act_as('00000000-0000-4000-8000-000000000001');
select throws_ok($$select public.portal_request_check()$$, 'PT403', null, 'a suspended customer''s next request is refused');
select is(public.portal_data(), '[]'::jsonb, 'and the portal is empty');
select throws_ok($$select public.portal_receipt('rent', '70000000-0000-4000-8000-000000000001')$$, 'PT404', null, 'and receipts are closed');
select is((select count(*)::int from public.notifications), 0, 'live updates are closed too');
select pg_temp.act_as('00000000-0000-4000-8000-000000000002');
select lives_ok($$select public.portal_request_check()$$, 'the linked account still works');
select is(public.portal_data(), '[]'::jsonb, 'without the portal');
reset role; set local role service_role;
select public.customer_status_apply('00000000-0000-4000-8000-00000000000a', (select v::uuid from t where k = 'T'), 'active', '');
reset role; set local role authenticated;
select pg_temp.act_as('00000000-0000-4000-8000-000000000001');
select is(jsonb_array_length(public.portal_data()), 1, 'reactivated: everything is back');
reset role;
delete from auth.users where id = '00000000-0000-4000-8000-000000000001';
select is((select status from public.customer_profiles where id = (select v::uuid from t where k = 'T')), 'deactivated', 'a customer who deletes their account closes the profile');
select is((select count(*)::int from public.rental_payments where tenant_id = '30000000-0000-4000-8000-000000000001'), 2, 'the owner''s records stay');
select * from finish();
rollback;
