-- Trip Expenses: access control, calculation and integrity tests (pgTAP).
-- Run with: supabase test db
-- Users: A = Rahul (trip admin), B = Amit (invited member), C = outsider. Priya and Kiran are guests.
begin;
create extension if not exists pgtap with schema extensions;
select plan(43);

insert into auth.users (id, email, raw_user_meta_data) values
  ('a0000000-0000-4000-8000-00000000000a', 'rahul@test.invalid', '{"full_name":"Rahul"}'),
  ('b0000000-0000-4000-8000-00000000000b', 'amit@test.invalid', '{"full_name":"Amit"}'),
  ('c0000000-0000-4000-8000-00000000000c', 'outsider@test.invalid', '{"full_name":"Chris"}');

create temp table ids (k text primary key, v uuid);
grant all on ids to authenticated;

-- ---- As A: create the trip and members -------------------------------------------------
set local role authenticated;
set local request.jwt.claim.sub = 'a0000000-0000-4000-8000-00000000000a';

insert into public.trips (id, name, destination, start_date, end_date)
values ('70000000-0000-4000-8000-000000000001', 'Goa Friends Trip', 'Goa', current_date, current_date + 4);
select is((select role from public.trip_members where trip_id = '70000000-0000-4000-8000-000000000001' and user_id = 'a0000000-0000-4000-8000-00000000000a'), 'admin', 'creator becomes trip admin');

insert into ids select 'rahul', id from public.trip_members where user_id = 'a0000000-0000-4000-8000-00000000000a';
insert into ids select 'amit', (public.trip_save_member('{"trip_id":"70000000-0000-4000-8000-000000000001","display_name":"Amit","email":"AMIT@test.invalid","invite":true}') ->> 'id')::uuid;
insert into ids select 'priya', (public.trip_save_member('{"trip_id":"70000000-0000-4000-8000-000000000001","display_name":"Priya","role":"guest"}') ->> 'id')::uuid;
insert into ids select 'kiran', (public.trip_save_member('{"trip_id":"70000000-0000-4000-8000-000000000001","display_name":"Kiran","role":"guest"}') ->> 'id')::uuid;
select is((select status from public.trip_members where id = (select v from ids where k = 'amit')), 'invited', 'invited member waits for acceptance');
select is((select count(*)::int from public.trip_members where trip_id = '70000000-0000-4000-8000-000000000001'), 4, 'four members');

-- ---- As B: accept the invitation -----------------------------------------------------------
set local request.jwt.claim.sub = 'b0000000-0000-4000-8000-00000000000b';
select is((select count(*)::int from public.trips), 0, 'invitee cannot read the trip before accepting');
select is((select count(*)::int from public.trip_my_invitations()), 1, 'invitee sees the invitation (email matched case-insensitively)');
select is((public.trip_respond_invitation((select invitation_id from public.trip_my_invitations()), true) ->> 'accepted'), 'true', 'invitation accepted');
select is((select count(*)::int from public.trips), 1, 'member can read the trip after accepting');
select is((select count(*)::int from public.notifications where title = 'Trip invitation'), 1, 'invitee received an in-app invitation notification');

-- ---- As A: expenses (Goa example: 16,000 shared by 4) -------------------------------------
set local request.jwt.claim.sub = 'a0000000-0000-4000-8000-00000000000a';
create temp table e (k text, payload jsonb);
grant all on e to authenticated;
insert into e
select 'hotel', jsonb_build_object('trip_id', '70000000-0000-4000-8000-000000000001', 'id', '7e000000-0000-4000-8000-000000000001', 'idempotency_key', '1d000000-0000-4000-8000-000000000001',
  'title', 'Hotel', 'category', 'accommodation', 'spent_at', now(), 'currency', 'INR', 'amount', 1000000, 'fx_rate', '1', 'amount_base', 1000000, 'split_method', 'equal',
  'payers', jsonb_build_array(jsonb_build_object('member_id', r.v, 'amount', 1000000, 'amount_base', 1000000, 'status', 'paid', 'paid_at', now(), 'method', 'upi')),
  'splits', (select jsonb_agg(jsonb_build_object('member_id', v, 'share_base', 250000)) from ids))
from ids r where r.k = 'rahul';
insert into e
select 'food', jsonb_build_object('trip_id', '70000000-0000-4000-8000-000000000001', 'id', '7e000000-0000-4000-8000-000000000002', 'idempotency_key', '1d000000-0000-4000-8000-000000000002',
  'title', 'Dinner', 'category', 'food', 'spent_at', now(), 'currency', 'INR', 'amount', 200000, 'fx_rate', '1', 'amount_base', 200000, 'split_method', 'equal',
  'payers', jsonb_build_array(jsonb_build_object('member_id', r.v, 'amount', 200000, 'amount_base', 200000, 'status', 'paid', 'paid_at', now(), 'method', 'cash')),
  'splits', (select jsonb_agg(jsonb_build_object('member_id', v, 'share_base', 50000)) from ids))
from ids r where r.k = 'amit';
insert into e
select 'cab', jsonb_build_object('trip_id', '70000000-0000-4000-8000-000000000001', 'id', '7e000000-0000-4000-8000-000000000003', 'idempotency_key', '1d000000-0000-4000-8000-000000000003',
  'title', 'Cab', 'category', 'transport', 'spent_at', now(), 'currency', 'INR', 'amount', 400000, 'fx_rate', '1', 'amount_base', 400000, 'split_method', 'equal',
  'payers', jsonb_build_array(jsonb_build_object('member_id', r.v, 'amount', 400000, 'amount_base', 400000, 'status', 'paid', 'paid_at', now(), 'method', 'card')),
  'splits', (select jsonb_agg(jsonb_build_object('member_id', v, 'share_base', 100000)) from ids))
from ids r where r.k = 'priya';

select lives_ok($$ select public.trip_save_expense(payload) from e where k = 'hotel' $$, 'admin adds an expense');
select lives_ok($$ select public.trip_save_expense(payload) from e where k = 'food' $$, 'expense paid by another member');
select lives_ok($$ select public.trip_save_expense(payload) from e where k = 'cab' $$, 'expense paid by a guest');
select is((public.trip_save_expense((select payload from e where k = 'hotel')) ->> 'replayed'), 'true', 'duplicate submission is replayed, not re-applied');
select is((select count(*)::int from public.trip_expenses where trip_id = '70000000-0000-4000-8000-000000000001'), 3, 'still three expenses after a duplicate submission');

select is((select net from public.trip_balances('70000000-0000-4000-8000-000000000001') where member_id = (select v from ids where k = 'rahul')), 600000::bigint, 'Rahul should receive 6,000');
select is((select net from public.trip_balances('70000000-0000-4000-8000-000000000001') where member_id = (select v from ids where k = 'amit')), -200000::bigint, 'Amit owes 2,000');
select is((select net from public.trip_balances('70000000-0000-4000-8000-000000000001') where member_id = (select v from ids where k = 'priya')), 0::bigint, 'Priya is even');
select is((select net from public.trip_balances('70000000-0000-4000-8000-000000000001') where member_id = (select v from ids where k = 'kiran')), -400000::bigint, 'Kiran owes 4,000');
select is((select sum(net)::bigint from public.trip_balances('70000000-0000-4000-8000-000000000001')), 0::bigint, 'balances total zero');

-- Validation
select throws_ok($$ select public.trip_save_expense((select payload || '{"id":"7e000000-0000-4000-8000-0000000000ff","idempotency_key":"1d000000-0000-4000-8000-0000000000ff","amount":999999}' from e where k = 'hotel')) $$,
  'PT422', null, 'payers that do not add up are rejected');
select throws_ok($$ select public.trip_save_expense((select payload || jsonb_build_object('id','7e000000-0000-4000-8000-0000000000fe','idempotency_key','1d000000-0000-4000-8000-0000000000fe','splits',
  (select jsonb_agg(jsonb_build_object('member_id', v, 'share_base', 250001)) from ids)) from e where k = 'hotel')) $$,
  'PT422', null, 'shares that do not add up are rejected');
select throws_ok($$ select public.trip_save_expense((select payload || '{"id":"7e000000-0000-4000-8000-0000000000fd","idempotency_key":"1d000000-0000-4000-8000-0000000000fd","currency":"USD","fx_rate":"83.25","amount":12012,"amount_base":1000000}' from e where k = 'hotel')) $$,
  'PT422', null, 'a converted amount that does not match the rate is rejected');
select is(public.trip_convert(10000, 83.25, 'USD', 'INR'), 832500::bigint, 'server conversion matches the app engine');
select is(public.trip_convert(5, 0.5, 'USD', 'INR'), 2::bigint, 'server rounds half to even');
select throws_ok($$ insert into public.trip_expenses (trip_id, title, spent_at, currency, amount, amount_base, split_method, idempotency_key, created_by)
  values ('70000000-0000-4000-8000-000000000001', 'x', now(), 'INR', 1, 1, 'equal', gen_random_uuid(), 'a0000000-0000-4000-8000-00000000000a') $$,
  '42501', null, 'expenses cannot be written directly, only through the checked function');

-- Edits: optimistic concurrency and audit
select throws_ok($$ select public.trip_save_expense((select payload || '{"idempotency_key":"1d000000-0000-4000-8000-0000000000aa","base_version":7,"title":"Hotel stay"}' from e where k = 'hotel')) $$,
  'PT409', null, 'stale edit is rejected as a conflict');
select is((public.trip_save_expense((select payload || '{"idempotency_key":"1d000000-0000-4000-8000-0000000000ab","base_version":1,"title":"Hotel stay"}' from e where k = 'hotel')) ->> 'version'), '2', 'edit with the current version succeeds');
select is((select before ->> 'title' from public.trip_activity_logs where action = 'expense_updated' order by id desc limit 1), 'Hotel', 'edit history keeps the previous values');

-- ---- As C (outsider) -----------------------------------------------------------------------
set local request.jwt.claim.sub = 'c0000000-0000-4000-8000-00000000000c';
select is((select count(*)::int from public.trips), 0, 'outsider sees no trips');
select is((select count(*)::int from public.trip_expenses), 0, 'outsider sees no expenses');
select is((select count(*)::int from public.trip_balances('70000000-0000-4000-8000-000000000001')), 0, 'outsider gets no balances');
select throws_ok($$ select public.trip_save_expense((select payload || '{"id":"7e000000-0000-4000-8000-0000000000c1","idempotency_key":"1d000000-0000-4000-8000-0000000000c1"}' from e where k = 'food')) $$,
  'PT403', null, 'outsider cannot add expenses');
select is(public.trip_folder_member('70000000-0000-4000-8000-000000000001/receipt.jpg'), false, 'outsider cannot reach trip receipts in storage');

-- ---- As B (member, not admin) ----------------------------------------------------------------
set local request.jwt.claim.sub = 'b0000000-0000-4000-8000-00000000000b';
select throws_ok($$ select public.trip_delete_expense('7e000000-0000-4000-8000-000000000001', null, gen_random_uuid()) $$, 'PT403', null, 'members cannot delete other people''s expenses');
select throws_ok($$ select public.trip_save_member('{"trip_id":"70000000-0000-4000-8000-000000000001","display_name":"Sneaky"}') $$, 'PT403', null, 'only admins manage members');

-- Settlement recorded by the payer stays pending until the receiver confirms.
select is((public.trip_record_settlement(jsonb_build_object('trip_id','70000000-0000-4000-8000-000000000001','idempotency_key','5e000000-0000-4000-8000-000000000001',
  'from_member_id',(select v from ids where k='amit'),'to_member_id',(select v from ids where k='rahul'),'amount',200000,'amount_base',200000,'currency','INR','method','upi','paid_at',now())) ->> 'status'), 'pending',
  'a payer-recorded settlement waits for confirmation');
select is((select net from public.trip_balances('70000000-0000-4000-8000-000000000001') where member_id = (select v from ids where k = 'amit')), -200000::bigint, 'pending settlement does not change balances');

-- ---- As A: confirm, settle the guest, archive ---------------------------------------------
set local request.jwt.claim.sub = 'a0000000-0000-4000-8000-00000000000a';
select is((public.trip_set_settlement_status((select id from public.trip_settlements where idempotency_key = '5e000000-0000-4000-8000-000000000001'), 'completed') ->> 'status'), 'completed', 'receiver confirms the settlement');
select lives_ok($$ select public.trip_record_settlement(jsonb_build_object('trip_id','70000000-0000-4000-8000-000000000001','idempotency_key','5e000000-0000-4000-8000-000000000002',
  'from_member_id',(select v from ids where k='kiran'),'to_member_id',(select v from ids where k='rahul'),'amount',400000,'amount_base',400000,'currency','INR','method','cash','paid_at',now())) $$, 'receiver records a guest''s cash payment');
select is((select count(*)::int from public.trip_balances('70000000-0000-4000-8000-000000000001') where net <> 0), 0, 'everyone is settled');
select throws_ok($$ select public.trip_set_settlement_status((select id from public.trip_settlements where idempotency_key = '5e000000-0000-4000-8000-000000000001'), 'cancelled') $$,
  'PT403', null, 'completed settlements cannot be edited, only reversed');

select is((public.trip_remove_member((select v from ids where k = 'kiran')) ->> 'removed'), 'soft', 'member with history is kept as removed');
select is((select net from public.trip_balances('70000000-0000-4000-8000-000000000001') where member_id = (select v from ids where k = 'kiran')), 0::bigint, 'removed member keeps their history in balances');

update public.trips set status = 'archived' where id = '70000000-0000-4000-8000-000000000001';
select throws_ok($$ select public.trip_save_expense((select payload || '{"id":"7e000000-0000-4000-8000-0000000000a9","idempotency_key":"1d000000-0000-4000-8000-0000000000a9"}' from e where k = 'food')) $$,
  'PT409', null, 'archived trips are read-only');

select * from finish();
rollback;
