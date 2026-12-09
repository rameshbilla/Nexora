-- Nexora · 0020 · Personal Vault: personal information and an index of the user's documents.
--
-- NO FILES ARE STORED HERE. Documents stay where the user keeps them (phone storage, gallery,
-- Google Drive, OneDrive...). The database holds only metadata and a description of where each
-- file is:
--   * device  – a file on one phone. The Android content URI is kept ONLY on that phone (in its
--               Keystore-encrypted storage, keyed by this row's id). Here we keep the phone's
--               install id, provider and file name, so other devices can say "on your Pixel 8".
--   * cloud   – a provider link the user saved (Drive / OneDrive / Dropbox ...). Opens anywhere
--               the user is signed in to that provider; access stays with the provider.
--   * web     – any other https link.
-- Removing a reference never deletes the original file.

-- ---------------------------------------------------------------- people (self + family)

create table if not exists public.vault_persons (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null default auth.uid() references public.profiles (id) on delete cascade,
  display_name text not null check (char_length(display_name) between 1 and 80),
  relationship text not null default 'self' check (relationship in ('self', 'spouse', 'child', 'parent', 'sibling', 'grandparent', 'other')),
  full_name text not null default '' check (char_length(full_name) <= 120),
  date_of_birth date,
  gender text not null default '' check (gender in ('', 'female', 'male', 'other', 'undisclosed')),
  blood_group text not null default '' check (blood_group in ('', 'A+', 'A-', 'B+', 'B-', 'AB+', 'AB-', 'O+', 'O-')),
  email text not null default '' check (char_length(email) <= 120),
  phone text not null default '' check (char_length(phone) <= 20),
  permanent_address text not null default '' check (char_length(permanent_address) <= 300),
  current_address text not null default '' check (char_length(current_address) <= 300),
  emergency_name text not null default '' check (char_length(emergency_name) <= 80),
  emergency_phone text not null default '' check (char_length(emergency_phone) <= 20),
  nationality text not null default '' check (char_length(nationality) <= 40),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  deleted_at timestamptz
);
create index if not exists vault_persons_user on public.vault_persons (user_id) where deleted_at is null;
-- One "Self" per user.
create unique index if not exists vault_persons_one_self on public.vault_persons (user_id) where relationship = 'self' and deleted_at is null;

-- ---------------------------------------------------------------- user-made categories (folders) and tags

create table if not exists public.vault_categories (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null default auth.uid() references public.profiles (id) on delete cascade,
  name text not null check (char_length(name) between 1 and 40),
  icon text not null default 'folder-outline' check (icon ~ '^[a-z0-9-]{1,40}$'),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  deleted_at timestamptz
);
create index if not exists vault_categories_user on public.vault_categories (user_id) where deleted_at is null;
create unique index if not exists vault_categories_name on public.vault_categories (user_id, lower(name)) where deleted_at is null;

create table if not exists public.vault_tags (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null default auth.uid() references public.profiles (id) on delete cascade,
  name text not null check (char_length(name) between 1 and 30),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  deleted_at timestamptz
);
create unique index if not exists vault_tags_name on public.vault_tags (user_id, lower(name)) where deleted_at is null;

-- ---------------------------------------------------------------- groups: a property, vehicle, qualification...

create table if not exists public.vault_entities (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null default auth.uid() references public.profiles (id) on delete cascade,
  entity_type text not null check (entity_type in ('property', 'vehicle', 'qualification', 'other')),
  title text not null check (char_length(title) between 1 and 100),
  person_id uuid references public.vault_persons (id) on delete set null,
  -- Type-specific fields (address, registration number, institution...). Small, flat, text/number values.
  details jsonb not null default '{}'::jsonb check (jsonb_typeof(details) = 'object' and pg_column_size(details) <= 4096),
  notes text not null default '' check (char_length(notes) <= 1000),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  deleted_at timestamptz
);
create index if not exists vault_entities_user on public.vault_entities (user_id, entity_type) where deleted_at is null;

-- ---------------------------------------------------------------- documents (index records)

create table if not exists public.vault_documents (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null default auth.uid() references public.profiles (id) on delete cascade,
  category text not null check (category in ('identity', 'education', 'property', 'vehicle', 'financial', 'other')),
  doc_type text not null default 'other' check (doc_type ~ '^[a-z0-9_]{1,40}$'),
  custom_category_id uuid references public.vault_categories (id) on delete set null,
  person_id uuid references public.vault_persons (id) on delete set null,
  entity_id uuid references public.vault_entities (id) on delete set null,
  title text not null check (char_length(title) between 1 and 100),
  description text not null default '' check (char_length(description) <= 500),
  -- Only the last 4 characters of an ID / account number are ever stored.
  number_last4 text check (number_last4 is null or number_last4 ~ '^[A-Za-z0-9]{1,4}$'),
  issuing_authority text not null default '' check (char_length(issuing_authority) <= 100),
  issue_date date,
  expiry_date date,
  -- Renews every N months (licence, PUC, rental...): used for "renew again" reminders.
  renewal_months int check (renewal_months is null or renewal_months between 1 and 240),
  notes text not null default '' check (char_length(notes) <= 1000),
  is_favourite boolean not null default false,
  is_important boolean not null default false,
  reminders_on boolean not null default true,
  reminder_days int[] not null default '{90,60,30,15,7,1,0}'
    check (cardinality(reminder_days) <= 12 and 0 <= all (reminder_days) and 366 >= all (reminder_days)),
  last_accessed_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  deleted_at timestamptz,
  check (expiry_date is null or issue_date is null or expiry_date >= issue_date)
);
create index if not exists vault_documents_user on public.vault_documents (user_id, category) where deleted_at is null;
create index if not exists vault_documents_expiry on public.vault_documents (user_id, expiry_date) where deleted_at is null and expiry_date is not null;
create index if not exists vault_documents_entity on public.vault_documents (entity_id) where deleted_at is null;
create index if not exists vault_documents_person on public.vault_documents (person_id) where deleted_at is null;

-- Where each file of a document lives (a document can have several: front / back, pages...).
create table if not exists public.vault_document_sources (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null default auth.uid() references public.profiles (id) on delete cascade,
  document_id uuid not null references public.vault_documents (id) on delete cascade,
  source_type text not null check (source_type in ('device', 'cloud', 'web')),
  provider text not null check (provider in ('gallery', 'files', 'downloads', 'camera', 'google_drive', 'onedrive', 'dropbox', 'other_provider', 'web')),
  label text not null default '' check (char_length(label) <= 60),
  -- device: which phone holds the reference (random install id, never a hardware id).
  device_id text check (device_id is null or device_id ~ '^[A-Za-z0-9-]{8,64}$'),
  device_label text not null default '' check (char_length(device_label) <= 60),
  -- cloud / web: the link the user saved, https only.
  web_url text check (web_url is null or (web_url ~ '^https://' and char_length(web_url) <= 1000)),
  provider_file_id text check (provider_file_id is null or provider_file_id ~ '^[A-Za-z0-9_-]{5,200}$'),
  file_name text not null default '' check (char_length(file_name) <= 200),
  mime_type text not null default '' check (char_length(mime_type) <= 100),
  size_bytes bigint check (size_bytes is null or size_bytes >= 0),
  permission_status text not null default 'not_verified'
    check (permission_status in ('available', 'permission_required', 'unavailable', 'provider_disconnected', 'invalid', 'not_verified')),
  last_verified_at timestamptz,
  last_accessed_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  deleted_at timestamptz,
  check ((source_type = 'device' and device_id is not null and web_url is null)
      or (source_type in ('cloud', 'web') and web_url is not null and device_id is null))
);
create index if not exists vault_sources_document on public.vault_document_sources (document_id) where deleted_at is null;
create index if not exists vault_sources_user on public.vault_document_sources (user_id) where deleted_at is null;

create table if not exists public.vault_document_tags (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null default auth.uid() references public.profiles (id) on delete cascade,
  document_id uuid not null references public.vault_documents (id) on delete cascade,
  tag_id uuid not null references public.vault_tags (id) on delete cascade,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  deleted_at timestamptz
);
create unique index if not exists vault_document_tags_once on public.vault_document_tags (document_id, tag_id) where deleted_at is null;
create index if not exists vault_document_tags_user on public.vault_document_tags (user_id) where deleted_at is null;

-- ---------------------------------------------------------------- ownership of references

-- Every id a row points at must belong to the same user (RLS checks only the row's own user_id).
create or replace function public.vault_refs_owned()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  r jsonb := to_jsonb(new);
  pairs text[][] := array[
    array['person_id', 'vault_persons'], array['entity_id', 'vault_entities'], array['custom_category_id', 'vault_categories'],
    array['document_id', 'vault_documents'], array['tag_id', 'vault_tags']
  ];
  p text[];
  ok boolean;
begin
  foreach p slice 1 in array pairs loop
    if r ? p[1] and r ->> p[1] is not null then
      execute format('select exists (select 1 from public.%I where id = $1 and user_id = $2)', p[2]) into ok using (r ->> p[1])::uuid, new.user_id;
      if not ok then
        raise exception 'Referenced record not found.' using errcode = '23503';
      end if;
    end if;
  end loop;
  return new;
end;
$$;

do $$
declare t text;
begin
  foreach t in array array['vault_persons', 'vault_categories', 'vault_tags', 'vault_entities', 'vault_documents', 'vault_document_sources', 'vault_document_tags'] loop
    execute format('create trigger %I before update on public.%I for each row execute function public.set_updated_at()', t || '_updated_at', t);
    execute format('alter table public.%I enable row level security', t);
    execute format('create policy %I on public.%I for select to authenticated using ((select auth.uid()) = user_id)', t || '_select', t);
    execute format('create policy %I on public.%I for insert to authenticated with check ((select auth.uid()) = user_id)', t || '_insert', t);
    execute format('create policy %I on public.%I for update to authenticated using ((select auth.uid()) = user_id) with check ((select auth.uid()) = user_id)', t || '_update', t);
    execute format('create policy %I on public.%I for delete to authenticated using ((select auth.uid()) = user_id)', t || '_delete', t);
    execute format('grant select, insert, update, delete on public.%I to authenticated', t);
    if t in ('vault_entities', 'vault_documents', 'vault_document_sources', 'vault_document_tags') then
      execute format('create trigger %I before insert or update on public.%I for each row execute function public.vault_refs_owned()', t || '_owned', t);
    end if;
  end loop;
end $$;

-- Expiry reminders use the same reminders flow (phone notifications built from these rows).
alter table public.reminders drop constraint if exists reminders_entity_type_check;
alter table public.reminders add constraint reminders_entity_type_check
  check (entity_type in ('bill', 'emi', 'policy', 'subscription', 'personal', 'warranty', 'vault'));
