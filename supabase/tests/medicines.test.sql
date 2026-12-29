-- Medicine Manager: user isolation, ownership, verification and integrity (pgTAP).
-- Run with: supabase test db
-- Users: A owns the records, B is another user.
begin;
create extension if not exists pgtap with schema extensions;
select plan(37);

insert into auth.users (id, email, raw_user_meta_data) values
  ('a0000000-0000-4000-8000-0000000000a1', 'med-a@test.invalid', '{"full_name":"A"}'),
  ('b0000000-0000-4000-8000-0000000000b1', 'med-b@test.invalid', '{"full_name":"B"}');

-- ---- As A ---------------------------------------------------------------------------------
set local role authenticated;
set local request.jwt.claim.sub = 'a0000000-0000-4000-8000-0000000000a1';

select is((select count(*)::int from public.medicine_categories where user_id is null), 11, 'eleven built-in categories');
insert into public.medicine_categories (id, category_name) values ('ca000000-0000-4000-8000-000000000001', 'Eye Care');
select throws_ok($$insert into public.medicine_categories (category_name) values ('eye care')$$, '23505', null, 'category names are unique per user');
select throws_ok($$insert into public.medicine_categories (user_id, category_name) values (null, 'Shared')$$, '42501', null, 'nobody can add a built-in category');
update public.medicine_categories set category_name = 'Hacked' where user_id is null;
select is((select count(*)::int from public.medicine_categories where category_name = 'Hacked'), 0, 'built-in categories cannot be changed');

insert into public.vault_persons (id, display_name) values ('fa000000-0000-4000-8000-000000000001', 'Amma');
insert into public.medicine_master (id, medicine_name, category_id) values ('ea000000-0000-4000-8000-000000000001', 'Testamol', '6d656400-0000-4000-8000-000000000001');
select is((select verification_status || prescription_required || otc_status from public.medicine_master), 'unverifiedunknownunknown', 'a new record is unverified and claims nothing');
select throws_ok($$insert into public.medicine_master (medicine_name) values ('  ')$$, '23514', null, 'a name is required');
select throws_ok($$insert into public.medicine_master (medicine_name, min_age, max_age) values ('x', 12, 5)$$, '23514', null, 'maximum age cannot be below the minimum');
select throws_ok($$insert into public.medicine_master (medicine_name, drug_schedule) values ('x', 'H')$$, '23514', null, 'Schedule H must be prescription only');
select throws_ok($$insert into public.medicine_master (medicine_name, drug_schedule, prescription_required, otc_status) values ('x', 'H1', 'yes', 'otc')$$, '23514', null, 'Schedule H1 cannot be OTC');
select lives_ok($$insert into public.medicine_master (medicine_name, drug_schedule, prescription_required, otc_status) values ('Rxol', 'X', 'yes', 'not_otc')$$, 'a scheduled medicine saves as prescription only');

-- Verification.
select throws_ok($$update public.medicine_master set verification_status = 'verified', last_verified_at = now() where medicine_name = 'Testamol'$$, '23514', null, 'verified needs a checked source');
select throws_ok($$insert into public.medicine_sources (medicine_id, source_type, source_name, verification_status, verified_date, reviewer) values ('ea000000-0000-4000-8000-000000000001', 'other', 'A friend', 'verified', current_date, 'A')$$, '23514', null, 'an untrusted source cannot verify');
select throws_ok($$insert into public.medicine_sources (medicine_id, source_type, source_name, verification_status) values ('ea000000-0000-4000-8000-000000000001', 'label', 'Leaflet', 'verified')$$, '23514', null, 'a check needs a date and a reviewer');
select throws_ok($$insert into public.medicine_sources (medicine_id, source_name, source_url) values ('ea000000-0000-4000-8000-000000000001', 'x', 'javascript:alert(1)')$$, '23514', null, 'only web links are accepted');
insert into public.medicine_sources (id, medicine_id, source_type, source_name, verification_status, verified_date, reviewer)
values ('5a000000-0000-4000-8000-000000000001', 'ea000000-0000-4000-8000-000000000001', 'label', 'Leaflet', 'verified', current_date, 'A');
select lives_ok($$update public.medicine_master set verification_status = 'verified', last_verified_at = now() where medicine_name = 'Testamol'$$, 'verified with a checked source');
update public.medicine_master set personal_notes = 'blue box' where medicine_name = 'Testamol';
select is((select verification_status from public.medicine_master where medicine_name = 'Testamol'), 'verified', 'a note does not undo the check');
update public.medicine_master set uses = 'Changed' where medicine_name = 'Testamol';
select is((select verification_status from public.medicine_master where medicine_name = 'Testamol'), 'needs_recheck', 'a changed fact asks for a new check');
delete from public.medicine_sources where id = '5a000000-0000-4000-8000-000000000001';
select is((select verification_status from public.medicine_master where medicine_name = 'Testamol'), 'unverified', 'removing the last checked source removes the mark');

-- Cabinet and reminders.
insert into public.user_medicine_inventory (id, medicine_id, expiry_date, family_member_id)
values ('da000000-0000-4000-8000-000000000001', 'ea000000-0000-4000-8000-000000000001', current_date + 40, 'fa000000-0000-4000-8000-000000000001');
select throws_ok($$insert into public.user_medicine_inventory (medicine_id, quantity) values ('ea000000-0000-4000-8000-000000000001', -1)$$, '23514', null, 'quantity cannot be negative');
insert into public.medicine_reminders (inventory_id, reminder_date) values ('da000000-0000-4000-8000-000000000001', current_date + 10);
select throws_ok($$insert into public.medicine_reminders (inventory_id, reminder_date) values ('da000000-0000-4000-8000-000000000001', current_date + 10)$$, '23505', null, 'one reminder per day');

-- ---- As B: sees and changes nothing of A ------------------------------------------------------
set local request.jwt.claim.sub = 'b0000000-0000-4000-8000-0000000000b1';
select is((select count(*)::int from public.medicine_master), 0, 'B cannot read medicines');
select is((select count(*)::int from public.medicine_sources), 0, 'B cannot read sources');
select is((select count(*)::int from public.user_medicine_inventory), 0, 'B cannot read the cabinet');
select is((select count(*)::int from public.medicine_reminders), 0, 'B cannot read reminders');
select is((select count(*)::int from public.medicine_categories), 11, 'B sees only built-in categories');
update public.medicine_master set medicine_name = 'Hacked';
delete from public.user_medicine_inventory;
select throws_ok($$insert into public.medicine_master (user_id, medicine_name) values ('a0000000-0000-4000-8000-0000000000a1', 'x')$$, '42501', null, 'B cannot add a record for A');
select throws_ok($$insert into public.user_medicine_inventory (medicine_id) values ('ea000000-0000-4000-8000-000000000001')$$, '23503', null, 'B cannot stock A''s medicine');
select throws_ok($$insert into public.medicine_master (medicine_name, category_id) values ('x', 'ca000000-0000-4000-8000-000000000001')$$, '23503', null, 'B cannot use A''s category');
select throws_ok($$insert into public.medicine_reminders (inventory_id, reminder_date) values ('da000000-0000-4000-8000-000000000001', current_date)$$, '23503', null, 'B cannot remind on A''s pack');
insert into public.medicine_master (id, medicine_name) values ('eb000000-0000-4000-8000-000000000001', 'B med');
select throws_ok($$insert into public.user_medicine_inventory (medicine_id, family_member_id) values ('eb000000-0000-4000-8000-000000000001', 'fa000000-0000-4000-8000-000000000001')$$, '23503', null, 'B cannot assign A''s family member');

-- ---- Not signed in ---------------------------------------------------------------------------
set local role anon;
select throws_ok($$select 1 from public.medicine_master$$, '42501', null, 'signed-out visitors have no access');

-- ---- As A again: B changed nothing; deleting cascades --------------------------------------------
set local role authenticated;
set local request.jwt.claim.sub = 'a0000000-0000-4000-8000-0000000000a1';
select is((select count(*)::int from public.medicine_master where medicine_name = 'Hacked'), 0, 'B changed nothing');
select is((select count(*)::int from public.user_medicine_inventory), 1, 'B deleted nothing');
delete from public.vault_persons where id = 'fa000000-0000-4000-8000-000000000001';
select is((select count(*)::int from public.user_medicine_inventory where family_member_id is null), 1, 'removing a person keeps the pack');
delete from public.medicine_master where id = 'ea000000-0000-4000-8000-000000000001';
select is((select count(*)::int from public.user_medicine_inventory) + (select count(*)::int from public.medicine_reminders), 0, 'deleting a medicine deletes its packs and reminders');
delete from public.medicine_categories where id = 'ca000000-0000-4000-8000-000000000001';
select is((select count(*)::int from public.medicine_categories), 11, 'own category deleted');

reset role;
select is((select route from public.app_features where key = 'medicines'), '/medicines', 'the admin switch exists');

select * from finish();
rollback;
