-- Nexora · 0033 · Smart Links: saved references to Google Drive files, Gmail emails, SMS and
-- WhatsApp messages, websites and other documents, with categories, tags, favourites, pins,
-- a Home "Quick access" row and optional expiry reminders.
--
-- * Only references are stored (URL, ids, a short text the user pasted). No file is copied.
-- * Expiry reminders are scheduled on the phone from `expiry_date` + `reminder_days` (the same
--   way Personal Vault expiry dates are); nothing is written to `reminders`.
-- * Renewing keeps the earlier expiry dates in `expiry_history`, so past dates are never lost.
-- * Purely additive: no existing table or row is changed.

-- ---------------------------------------------------------------- categories

create table if not exists public.smart_link_categories (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null default auth.uid() references public.profiles (id) on delete cascade,
  name text not null check (char_length(btrim(name)) between 1 and 40),
  icon text not null default 'folder-outline' check (icon ~ '^[a-z0-9-]{1,40}$'),
  color text not null default 'blue' check (color in ('blue', 'green', 'orange', 'red', 'violet', 'amber', 'teal')),
  sort_order int not null default 100,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  -- A removed category stays readable so links that keep it still show its name.
  deleted_at timestamptz
);
create index if not exists smart_link_categories_user on public.smart_link_categories (user_id) where deleted_at is null;
create unique index if not exists smart_link_categories_name on public.smart_link_categories (user_id, lower(btrim(name))) where deleted_at is null;

-- ---------------------------------------------------------------- links

create table if not exists public.smart_links (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null default auth.uid() references public.profiles (id) on delete cascade,
  title text not null check (char_length(btrim(title)) between 1 and 200),
  source_type text not null check (source_type in ('drive', 'gmail', 'sms', 'whatsapp', 'website', 'document')),
  -- http(s) only; the app validates and normalises it before saving.
  original_url text check (original_url is null or (char_length(original_url) <= 2000 and original_url ~* '^https?://')),
  -- Drive file / folder id, Gmail message id...
  external_reference_id text check (external_reference_id is null or char_length(external_reference_id) <= 200),
  mime_type text check (mime_type is null or char_length(mime_type) <= 120),
  description text not null default '' check (char_length(description) <= 2000),
  category_id uuid references public.smart_link_categories (id) on delete set null,
  tags text[] not null default '{}' check (cardinality(tags) <= 20 and array_position(tags, null) is null),
  sender_name text check (sender_name is null or char_length(sender_name) <= 200),
  contact_name text check (contact_name is null or char_length(contact_name) <= 200),
  -- SMS / WhatsApp text the user pasted (never OTPs: the app refuses those).
  message_content text check (message_content is null or char_length(message_content) <= 5000),
  notes text not null default '' check (char_length(notes) <= 2000),
  icon text check (icon is null or icon ~ '^[a-z0-9-]{1,40}$'),
  document_date date,
  expiry_date date,
  reminder_days int[] not null default '{30,7,1}' check (cardinality(reminder_days) <= 6),
  reminders_on boolean not null default true,
  expiry_history date[] not null default '{}',
  is_favorite boolean not null default false,
  is_important boolean not null default false,
  is_pinned boolean not null default false,
  -- Position in Home → My Quick Access; null when not shown there.
  quick_access_order int,
  last_accessed_at timestamptz,
  access_count int not null default 0 check (access_count >= 0),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  deleted_at timestamptz
);
create index if not exists smart_links_user_created on public.smart_links (user_id, created_at desc) where deleted_at is null;
create index if not exists smart_links_user_accessed on public.smart_links (user_id, last_accessed_at desc) where deleted_at is null and last_accessed_at is not null;
create index if not exists smart_links_expiry on public.smart_links (user_id, expiry_date) where deleted_at is null and expiry_date is not null;
create index if not exists smart_links_category on public.smart_links (category_id) where deleted_at is null;
-- The same URL is saved once per source.
create unique index if not exists smart_links_url_once on public.smart_links (user_id, source_type, original_url) where deleted_at is null and original_url is not null;

-- Each tag: 1–30 characters (same rule as notes).
alter table public.smart_links drop constraint if exists smart_links_tags_valid;
alter table public.smart_links add constraint smart_links_tags_valid check (public.note_tags_valid(tags));

-- ---------------------------------------------------------------- ownership of references

create or replace function public.smart_link_refs_owned()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if new.category_id is not null and not exists (select 1 from public.smart_link_categories c where c.id = new.category_id and c.user_id = new.user_id) then
    raise exception 'Category not found.' using errcode = '23503';
  end if;
  return new;
end;
$$;

do $$
declare t text;
begin
  foreach t in array array['smart_link_categories', 'smart_links'] loop
    execute format('drop trigger if exists %I on public.%I', t || '_updated_at', t);
    execute format('create trigger %I before update on public.%I for each row execute function public.set_updated_at()', t || '_updated_at', t);
    execute format('alter table public.%I enable row level security', t);
    execute format('drop policy if exists %I on public.%I', t || '_select', t);
    execute format('drop policy if exists %I on public.%I', t || '_insert', t);
    execute format('drop policy if exists %I on public.%I', t || '_update', t);
    execute format('drop policy if exists %I on public.%I', t || '_delete', t);
    execute format('create policy %I on public.%I for select to authenticated using ((select auth.uid()) = user_id)', t || '_select', t);
    execute format('create policy %I on public.%I for insert to authenticated with check ((select auth.uid()) = user_id)', t || '_insert', t);
    execute format('create policy %I on public.%I for update to authenticated using ((select auth.uid()) = user_id) with check ((select auth.uid()) = user_id)', t || '_update', t);
    execute format('create policy %I on public.%I for delete to authenticated using ((select auth.uid()) = user_id)', t || '_delete', t);
    execute format('grant select, insert, update, delete on public.%I to authenticated', t);
  end loop;
end $$;

drop trigger if exists smart_links_owned on public.smart_links;
create trigger smart_links_owned before insert or update on public.smart_links
  for each row execute function public.smart_link_refs_owned();

-- ---------------------------------------------------------------- admin switch

insert into public.app_features (key, name, description, route, sort_order) values
  ('smart_links', 'Smart Links', 'Saved Drive files, emails, messages and websites', '/links', 65)
on conflict (key) do nothing;
