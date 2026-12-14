-- Nexora · 0021 · Notes: rich-text notes with folders, categories, tags, colours, reminders and
-- file attachments.
--
-- * `content` is HTML that the app sanitises with an allow-list before saving and again before
--   showing it (see src/app/shared/domain/notes.ts). The server only bounds its size.
-- * Trash is `trashed_at` (the note is still listed, under Trash). `deleted_at` keeps its meaning
--   everywhere else in the app: a row the app no longer lists. "Delete forever" is a hard delete.
-- * Attachments reuse the private document vault: `documents` rows point at objects in the new
--   private bucket `note-attachments` (path `{user_id}/{uuid}.{ext}`), and `note_attachments`
--   links them to a note.
-- * Reminders are scheduled on the phone from `reminder_at`; nothing is stored in `reminders`.

-- ---------------------------------------------------------------- storage

insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types) values
  ('note-attachments', 'note-attachments', false, 15728640, array['application/pdf', 'image/jpeg', 'image/png', 'image/webp'])
on conflict (id) do nothing;

create policy "note owner read" on storage.objects for select to authenticated
  using (bucket_id = 'note-attachments' and (storage.foldername(name))[1] = (select auth.uid())::text);
create policy "note owner insert" on storage.objects for insert to authenticated
  with check (bucket_id = 'note-attachments' and (storage.foldername(name))[1] = (select auth.uid())::text);
create policy "note owner delete" on storage.objects for delete to authenticated
  using (bucket_id = 'note-attachments' and (storage.foldername(name))[1] = (select auth.uid())::text);

alter table public.documents drop constraint if exists documents_bucket_check;
alter table public.documents add constraint documents_bucket_check
  check (bucket in ('policy-documents', 'bills-and-receipts', 'bank-statements', 'personal-documents', 'warranty-documents', 'note-attachments'));

-- ---------------------------------------------------------------- folders and categories

-- One table for both: a note can sit in one folder and have one category.
create table if not exists public.note_folders (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null default auth.uid() references public.profiles (id) on delete cascade,
  kind text not null default 'folder' check (kind in ('folder', 'category')),
  name text not null check (char_length(btrim(name)) between 1 and 40),
  color text not null default 'violet' check (color in ('blue', 'green', 'orange', 'red', 'violet', 'amber', 'teal')),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  deleted_at timestamptz
);
create index if not exists note_folders_user on public.note_folders (user_id, kind) where deleted_at is null;
create unique index if not exists note_folders_name on public.note_folders (user_id, kind, lower(btrim(name))) where deleted_at is null;

-- ---------------------------------------------------------------- notes

create table if not exists public.notes (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null default auth.uid() references public.profiles (id) on delete cascade,
  title text not null default '' check (char_length(title) <= 200),
  -- Sanitised HTML (about 200 KB of text at most).
  content text not null default '' check (char_length(content) <= 200000),
  folder_id uuid references public.note_folders (id) on delete set null,
  category_id uuid references public.note_folders (id) on delete set null,
  tags text[] not null default '{}'
    check (cardinality(tags) <= 20 and array_position(tags, null) is null),
  color text not null default 'default'
    check (color in ('default', 'blue', 'green', 'orange', 'red', 'violet', 'amber', 'teal')),
  is_pinned boolean not null default false,
  is_favorite boolean not null default false,
  is_archived boolean not null default false,
  trashed_at timestamptz,
  reminder_at timestamptz,
  last_viewed_at timestamptz,
  -- When the title or text last changed ("Last modified"). `updated_at` also moves for pin,
  -- view and other state changes, so it is not shown to the user.
  edited_at timestamptz not null default now(),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  deleted_at timestamptz
);
create index if not exists notes_user_edited on public.notes (user_id, edited_at desc) where deleted_at is null;
create index if not exists notes_reminder on public.notes (user_id, reminder_at) where deleted_at is null and reminder_at is not null;

-- Each tag: 1–30 characters.
create or replace function public.note_tags_valid(tags text[])
returns boolean
language sql
immutable
set search_path = ''
as $$
  select coalesce(bool_and(char_length(btrim(t)) between 1 and 30), true) from unnest(tags) as t;
$$;
alter table public.notes add constraint notes_tags_valid check (public.note_tags_valid(tags));

-- Files attached to a note (the file itself is a `documents` row in the private vault).
create table if not exists public.note_attachments (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null default auth.uid() references public.profiles (id) on delete cascade,
  note_id uuid not null references public.notes (id) on delete cascade,
  document_id uuid not null references public.documents (id) on delete cascade,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  deleted_at timestamptz
);
create index if not exists note_attachments_note on public.note_attachments (note_id) where deleted_at is null;
create index if not exists note_attachments_user on public.note_attachments (user_id) where deleted_at is null;
create unique index if not exists note_attachments_once on public.note_attachments (note_id, document_id) where deleted_at is null;

-- ---------------------------------------------------------------- ownership of references

-- RLS checks only the row's own user_id. Every id a row points at must belong to the same user,
-- and a folder id must name a folder (a category id a category).
create or replace function public.note_refs_owned()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare r jsonb := to_jsonb(new);
begin
  if tg_table_name = 'notes' then
    if new.folder_id is not null and not exists (select 1 from public.note_folders f where f.id = new.folder_id and f.user_id = new.user_id and f.kind = 'folder') then
      raise exception 'Folder not found.' using errcode = '23503';
    end if;
    if new.category_id is not null and not exists (select 1 from public.note_folders f where f.id = new.category_id and f.user_id = new.user_id and f.kind = 'category') then
      raise exception 'Category not found.' using errcode = '23503';
    end if;
  else
    if not exists (select 1 from public.notes n where n.id = (r ->> 'note_id')::uuid and n.user_id = new.user_id) then
      raise exception 'Note not found.' using errcode = '23503';
    end if;
    if not exists (select 1 from public.documents d where d.id = (r ->> 'document_id')::uuid and d.user_id = new.user_id) then
      raise exception 'Document not found.' using errcode = '23503';
    end if;
  end if;
  return new;
end;
$$;

do $$
declare t text;
begin
  foreach t in array array['note_folders', 'notes', 'note_attachments'] loop
    execute format('create trigger %I before update on public.%I for each row execute function public.set_updated_at()', t || '_updated_at', t);
    execute format('alter table public.%I enable row level security', t);
    execute format('create policy %I on public.%I for select to authenticated using ((select auth.uid()) = user_id)', t || '_select', t);
    execute format('create policy %I on public.%I for insert to authenticated with check ((select auth.uid()) = user_id)', t || '_insert', t);
    execute format('create policy %I on public.%I for update to authenticated using ((select auth.uid()) = user_id) with check ((select auth.uid()) = user_id)', t || '_update', t);
    execute format('create policy %I on public.%I for delete to authenticated using ((select auth.uid()) = user_id)', t || '_delete', t);
    execute format('grant select, insert, update, delete on public.%I to authenticated', t);
    if t <> 'note_folders' then
      execute format('create trigger %I before insert or update on public.%I for each row execute function public.note_refs_owned()', t || '_owned', t);
    end if;
  end loop;
end $$;
