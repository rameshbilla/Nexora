-- Notes: CRUD and cross-user isolation (pgTAP). Run with: supabase test db
begin;
create extension if not exists pgtap with schema extensions;
select plan(18);

insert into auth.users (id, email, raw_user_meta_data) values
  ('31111111-1111-4111-8111-111111111111', 'na@test.invalid', '{"full_name":"Notes A"}'),
  ('32222222-2222-4222-8222-222222222222', 'nb@test.invalid', '{"full_name":"Notes B"}');

set local role authenticated;
set local request.jwt.claim.role = 'authenticated';

-- ---------------------------------------------------------------- user A: CRUD

set local request.jwt.claim.sub = '31111111-1111-4111-8111-111111111111';

insert into public.note_folders (id, kind, name, color) values
  ('a1000000-0000-4000-8000-000000000001', 'folder', 'Work', 'blue'),
  ('a1000000-0000-4000-8000-000000000002', 'category', 'Ideas', 'green');
insert into public.notes (id, title, content, folder_id, category_id, tags) values
  ('a2000000-0000-4000-8000-000000000001', 'Plan', '<p>Hello</p>', 'a1000000-0000-4000-8000-000000000001', 'a1000000-0000-4000-8000-000000000002', '{work}');

select is((select count(*)::int from public.notes), 1, 'A creates and reads a note');
select is((select user_id from public.notes limit 1), '31111111-1111-4111-8111-111111111111'::uuid, 'user_id defaults to auth.uid()');

update public.notes set title = 'Plan B', is_pinned = true where id = 'a2000000-0000-4000-8000-000000000001';
select is((select title from public.notes where id = 'a2000000-0000-4000-8000-000000000001'), 'Plan B', 'A updates own note');

select throws_ok(
  $$ insert into public.note_folders (kind, name) values ('folder', ' work ') $$,
  '23505', null, 'folder names are unique per user, ignoring case and spaces'
);
select lives_ok(
  $$ insert into public.note_folders (kind, name) values ('category', 'Work') $$,
  'a category may share a folder''s name'
);
select throws_ok(
  $$ insert into public.notes (folder_id) values ('a1000000-0000-4000-8000-000000000002') $$,
  '23503', null, 'a category id cannot be used as a folder'
);
select throws_ok(
  $$ insert into public.notes (title) values (repeat('x', 201)) $$,
  '23514', null, 'title length is limited'
);
select throws_ok(
  $$ insert into public.notes (tags) values (array[repeat('t', 31)]) $$,
  '23514', null, 'tag length is limited'
);
select throws_ok(
  $$ insert into public.notes (color) values ('pink') $$,
  '23514', null, 'colour must be a known one'
);

-- ---------------------------------------------------------------- user B: isolation

set local request.jwt.claim.sub = '32222222-2222-4222-8222-222222222222';

select is((select count(*)::int from public.notes), 0, 'B cannot see A notes');
select is((select count(*)::int from public.note_folders), 0, 'B cannot see A folders');

update public.notes set title = 'hacked' where id = 'a2000000-0000-4000-8000-000000000001';
delete from public.notes where id = 'a2000000-0000-4000-8000-000000000001';

select throws_ok(
  $$ insert into public.notes (user_id, title) values ('31111111-1111-4111-8111-111111111111', 'planted') $$,
  '42501', null, 'B cannot create a note as A'
);
select throws_ok(
  $$ insert into public.notes (title, folder_id) values ('mine', 'a1000000-0000-4000-8000-000000000001') $$,
  '23503', null, 'B cannot file a note in A''s folder'
);

insert into public.notes (id, title) values ('b2000000-0000-4000-8000-000000000001', 'B note');
select throws_ok(
  $$ insert into public.note_attachments (note_id, document_id) values ('a2000000-0000-4000-8000-000000000001', gen_random_uuid()) $$,
  '23503', null, 'B cannot attach to A''s note'
);

-- ---------------------------------------------------------------- back to A: nothing changed

set local request.jwt.claim.sub = '31111111-1111-4111-8111-111111111111';

select is((select title from public.notes where id = 'a2000000-0000-4000-8000-000000000001'), 'Plan B', 'B could not change A note');
select is((select count(*)::int from public.notes where id = 'b2000000-0000-4000-8000-000000000001'), 0, 'A cannot see B note');

-- Deleting a folder keeps its notes.
delete from public.note_folders where id = 'a1000000-0000-4000-8000-000000000001';
select is((select folder_id::text from public.notes where id = 'a2000000-0000-4000-8000-000000000001'), null::text, 'deleting a folder keeps the note, without the folder');

delete from public.notes where id = 'a2000000-0000-4000-8000-000000000001';
select is((select count(*)::int from public.notes), 0, 'A deletes own note for good');

select * from finish();
rollback;
