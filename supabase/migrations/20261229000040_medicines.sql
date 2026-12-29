-- Nexora · 0040 · Medicine Manager: the user's own medicine records, categories, cabinet stock,
-- information sources and expiry reminders.
--
-- * Every record belongs to one user (owner-only RLS). Nexora ships NO medicine facts: the only
--   shared rows are the built-in category names (user_id null, read-only).
-- * A record starts "unverified". It can be "verified" only while it has a source of a trusted type
--   that the user checked it against, and changing a medical fact asks for a new check.
-- * Family members are the Personal Vault's people (vault_persons): no second family list.
-- * Photos reuse the private `personal-documents` bucket through a `documents` row.
-- * Purely additive: no existing table or row is changed.

-- ---------------------------------------------------------------- categories

create table if not exists public.medicine_categories (
  id uuid primary key default gen_random_uuid(),
  -- Null: a built-in category everyone can read and nobody can change.
  user_id uuid default auth.uid() references public.profiles (id) on delete cascade,
  category_name text not null check (char_length(btrim(category_name)) between 1 and 40),
  description text not null default '' check (char_length(description) <= 300),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  deleted_at timestamptz
);
create unique index if not exists medicine_categories_name on public.medicine_categories
  (coalesce(user_id, '00000000-0000-0000-0000-000000000000'::uuid), lower(btrim(category_name))) where deleted_at is null;

-- The ids are repeated in the app (shared/domain/medicines.ts) so the names also show offline.
insert into public.medicine_categories (id, user_id, category_name, description) values
  ('6d656400-0000-4000-8000-000000000001', null, 'Fever', ''),
  ('6d656400-0000-4000-8000-000000000002', null, 'Pain Relief', ''),
  ('6d656400-0000-4000-8000-000000000003', null, 'Cold and Cough', ''),
  ('6d656400-0000-4000-8000-000000000004', null, 'Allergy', ''),
  ('6d656400-0000-4000-8000-000000000005', null, 'Digestive Health', ''),
  ('6d656400-0000-4000-8000-000000000006', null, 'Skin Care', ''),
  ('6d656400-0000-4000-8000-000000000007', null, 'First Aid', ''),
  ('6d656400-0000-4000-8000-000000000008', null, 'Vitamins and Supplements', ''),
  ('6d656400-0000-4000-8000-000000000009', null, 'Antibiotics', ''),
  ('6d656400-0000-4000-8000-00000000000a', null, 'Prescription Medicines', ''),
  ('6d656400-0000-4000-8000-00000000000b', null, 'Other', '')
on conflict (id) do nothing;

-- ---------------------------------------------------------------- medicines

create table if not exists public.medicine_master (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null default auth.uid() references public.profiles (id) on delete cascade,
  medicine_name text not null check (char_length(btrim(medicine_name)) between 1 and 120),
  generic_name text not null default '' check (char_length(generic_name) <= 200),
  brand_name text not null default '' check (char_length(brand_name) <= 120),
  manufacturer text not null default '' check (char_length(manufacturer) <= 160),
  category_id uuid references public.medicine_categories (id) on delete set null,
  active_ingredients text not null default '' check (char_length(active_ingredients) <= 1000),
  strength text not null default '' check (char_length(strength) <= 80),
  dosage_form text not null default '' check (dosage_form in
    ('', 'tablet', 'capsule', 'syrup', 'suspension', 'drops', 'cream', 'ointment', 'gel', 'lotion', 'injection', 'inhaler', 'spray', 'powder', 'patch', 'suppository', 'other')),
  uses text not null default '' check (char_length(uses) <= 2000),
  age_restrictions text not null default '' check (char_length(age_restrictions) <= 500),
  -- Years; null = not recorded (never read as "suitable for every age").
  min_age numeric(5, 2) check (min_age is null or min_age between 0 and 120),
  max_age numeric(5, 2) check (max_age is null or max_age between 0 and 120),
  side_effects text not null default '' check (char_length(side_effects) <= 2000),
  contraindications text not null default '' check (char_length(contraindications) <= 2000),
  allergy_warnings text not null default '' check (char_length(allergy_warnings) <= 2000),
  pregnancy_warnings text not null default '' check (char_length(pregnancy_warnings) <= 2000),
  drug_interactions text not null default '' check (char_length(drug_interactions) <= 2000),
  -- 'unknown' is a real answer: missing information is shown as missing.
  prescription_required text not null default 'unknown' check (prescription_required in ('yes', 'no', 'unknown')),
  otc_status text not null default 'unknown' check (otc_status in ('otc', 'not_otc', 'unknown')),
  -- India (Drugs Rules, 1945): the schedule printed on the pack. H, H1 and X need a prescription.
  drug_schedule text not null default '' check (drug_schedule in ('', 'G', 'H', 'H1', 'X')),
  storage_instructions text not null default '' check (char_length(storage_instructions) <= 500),
  source_reference text not null default '' check (char_length(source_reference) <= 300),
  verification_status text not null default 'unverified' check (verification_status in ('unverified', 'verified', 'needs_recheck')),
  last_verified_at timestamptz,
  image_document_id uuid references public.documents (id) on delete set null,
  personal_notes text not null default '' check (char_length(personal_notes) <= 2000),
  archived_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  deleted_at timestamptz,
  check (min_age is null or max_age is null or max_age >= min_age),
  check (verification_status <> 'verified' or last_verified_at is not null),
  -- A scheduled medicine can never be saved as "no prescription needed" or OTC.
  check (drug_schedule not in ('H', 'H1', 'X') or (prescription_required = 'yes' and otc_status <> 'otc'))
);
create index if not exists medicine_master_user_created on public.medicine_master (user_id, created_at desc) where deleted_at is null;
create index if not exists medicine_master_user_name on public.medicine_master (user_id, lower(medicine_name)) where deleted_at is null;
create index if not exists medicine_master_category on public.medicine_master (category_id) where deleted_at is null;
create index if not exists medicine_master_image on public.medicine_master (image_document_id) where image_document_id is not null;

-- ---------------------------------------------------------------- where the information came from

create table if not exists public.medicine_sources (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null default auth.uid() references public.profiles (id) on delete cascade,
  medicine_id uuid not null references public.medicine_master (id) on delete cascade,
  source_type text not null default 'other' check (source_type in ('label', 'cdsco', 'government', 'manufacturer', 'reference', 'other')),
  source_name text not null check (char_length(btrim(source_name)) between 1 and 160),
  source_url text not null default '' check (source_url = '' or (char_length(source_url) <= 1000 and source_url ~* '^https?://')),
  verification_status text not null default 'unverified' check (verification_status in ('unverified', 'verified')),
  verified_date date,
  reviewer text not null default '' check (char_length(reviewer) <= 120),
  version text not null default '' check (char_length(version) <= 40),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  deleted_at timestamptz,
  -- "Other" sources (a friend, a forum) are kept for reference but never count as verification.
  check (verification_status <> 'verified' or (verified_date is not null and source_type <> 'other' and btrim(reviewer) <> ''))
);
create index if not exists medicine_sources_medicine on public.medicine_sources (medicine_id) where deleted_at is null;
create index if not exists medicine_sources_user on public.medicine_sources (user_id) where deleted_at is null;

-- ---------------------------------------------------------------- cabinet

create table if not exists public.user_medicine_inventory (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null default auth.uid() references public.profiles (id) on delete cascade,
  medicine_id uuid not null references public.medicine_master (id) on delete cascade,
  quantity numeric(10, 2) not null default 1 check (quantity >= 0),
  unit text not null default '' check (char_length(unit) <= 20),
  purchase_date date,
  expiry_date date,
  batch_number text not null default '' check (char_length(batch_number) <= 60),
  storage_location text not null default '' check (char_length(storage_location) <= 120),
  family_member_id uuid references public.vault_persons (id) on delete set null,
  personal_notes text not null default '' check (char_length(personal_notes) <= 1000),
  reminders_on boolean not null default true,
  -- Days before the expiry date to remind; medicine_reminders holds the dates made from them.
  reminder_days int[] not null default '{30,7,0}' check (cardinality(reminder_days) <= 6 and 0 <= all (reminder_days) and 365 >= all (reminder_days)),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  deleted_at timestamptz
);
create index if not exists medicine_inventory_user_expiry on public.user_medicine_inventory (user_id, expiry_date) where deleted_at is null;
create index if not exists medicine_inventory_medicine on public.user_medicine_inventory (medicine_id) where deleted_at is null;
create index if not exists medicine_inventory_member on public.user_medicine_inventory (family_member_id) where deleted_at is null and family_member_id is not null;

create table if not exists public.medicine_reminders (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null default auth.uid() references public.profiles (id) on delete cascade,
  inventory_id uuid not null references public.user_medicine_inventory (id) on delete cascade,
  reminder_type text not null default 'expiry' check (reminder_type in ('expiry', 'refill')),
  reminder_date date not null,
  notification_status text not null default 'scheduled' check (notification_status in ('scheduled', 'dismissed')),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  deleted_at timestamptz
);
create unique index if not exists medicine_reminders_once on public.medicine_reminders (inventory_id, reminder_type, reminder_date) where deleted_at is null;
create index if not exists medicine_reminders_user_date on public.medicine_reminders (user_id, reminder_date) where deleted_at is null;

-- ---------------------------------------------------------------- ownership of references

create or replace function public.medicine_refs_owned()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if tg_table_name = 'medicine_master' then
    if new.category_id is not null and not exists (
      select 1 from public.medicine_categories c where c.id = new.category_id and (c.user_id is null or c.user_id = new.user_id)) then
      raise exception 'Category not found.' using errcode = '23503';
    end if;
    if new.image_document_id is not null and not exists (
      select 1 from public.documents d where d.id = new.image_document_id and d.user_id = new.user_id) then
      raise exception 'Photo not found.' using errcode = '23503';
    end if;
  elsif tg_table_name = 'medicine_sources' then
    if not exists (select 1 from public.medicine_master m where m.id = new.medicine_id and m.user_id = new.user_id) then
      raise exception 'Medicine not found.' using errcode = '23503';
    end if;
  elsif tg_table_name = 'user_medicine_inventory' then
    if not exists (select 1 from public.medicine_master m where m.id = new.medicine_id and m.user_id = new.user_id) then
      raise exception 'Medicine not found.' using errcode = '23503';
    end if;
    if new.family_member_id is not null and not exists (
      select 1 from public.vault_persons p where p.id = new.family_member_id and p.user_id = new.user_id) then
      raise exception 'Family member not found.' using errcode = '23503';
    end if;
  elsif tg_table_name = 'medicine_reminders' then
    if not exists (select 1 from public.user_medicine_inventory i where i.id = new.inventory_id and i.user_id = new.user_id) then
      raise exception 'Cabinet item not found.' using errcode = '23503';
    end if;
  end if;
  return new;
end;
$$;

-- ---------------------------------------------------------------- verification cannot be faked

create or replace function public.medicine_verification_guard()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if tg_op = 'UPDATE' and new.verification_status = 'verified' and old.verification_status = 'verified'
     and new.last_verified_at is not distinct from old.last_verified_at
     and (new.medicine_name, new.generic_name, new.active_ingredients, new.strength, new.dosage_form, new.uses, new.age_restrictions, new.min_age, new.max_age,
          new.side_effects, new.contraindications, new.allergy_warnings, new.pregnancy_warnings, new.drug_interactions,
          new.prescription_required, new.otc_status, new.drug_schedule, new.storage_instructions)
         is distinct from
         (old.medicine_name, old.generic_name, old.active_ingredients, old.strength, old.dosage_form, old.uses, old.age_restrictions, old.min_age, old.max_age,
          old.side_effects, old.contraindications, old.allergy_warnings, old.pregnancy_warnings, old.drug_interactions,
          old.prescription_required, old.otc_status, old.drug_schedule, old.storage_instructions) then
    -- The facts changed after the check.
    new.verification_status := 'needs_recheck';
  end if;
  if new.verification_status = 'verified' and not exists (
    select 1 from public.medicine_sources s
    where s.medicine_id = new.id and s.user_id = new.user_id and s.verification_status = 'verified' and s.deleted_at is null) then
    raise exception 'Add the source you checked this medicine against first.' using errcode = '23514';
  end if;
  return new;
end;
$$;

-- Removing (or un-checking) the last checked source takes the "verified" mark away.
create or replace function public.medicine_source_removed()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  update public.medicine_master m
     set verification_status = 'unverified'
   where m.id = old.medicine_id
     and m.verification_status <> 'unverified'
     and not exists (
       select 1 from public.medicine_sources s
       where s.medicine_id = m.id and s.verification_status = 'verified' and s.deleted_at is null);
  return null;
end;
$$;

-- ---------------------------------------------------------------- triggers, RLS, grants

do $$
declare t text;
begin
  foreach t in array array['medicine_categories', 'medicine_master', 'medicine_sources', 'user_medicine_inventory', 'medicine_reminders'] loop
    execute format('drop trigger if exists %I on public.%I', t || '_updated_at', t);
    execute format('create trigger %I before update on public.%I for each row execute function public.set_updated_at()', t || '_updated_at', t);
    if t <> 'medicine_categories' then
      execute format('drop trigger if exists %I on public.%I', t || '_owned', t);
      execute format('create trigger %I before insert or update on public.%I for each row execute function public.medicine_refs_owned()', t || '_owned', t);
    end if;
    execute format('alter table public.%I enable row level security', t);
    execute format('drop policy if exists %I on public.%I', t || '_select', t);
    execute format('drop policy if exists %I on public.%I', t || '_insert', t);
    execute format('drop policy if exists %I on public.%I', t || '_update', t);
    execute format('drop policy if exists %I on public.%I', t || '_delete', t);
    execute format('create policy %I on public.%I for select to authenticated using (%s)', t || '_select', t,
      case when t = 'medicine_categories' then 'user_id is null or (select auth.uid()) = user_id' else '(select auth.uid()) = user_id' end);
    execute format('create policy %I on public.%I for insert to authenticated with check ((select auth.uid()) = user_id)', t || '_insert', t);
    execute format('create policy %I on public.%I for update to authenticated using ((select auth.uid()) = user_id) with check ((select auth.uid()) = user_id)', t || '_update', t);
    execute format('create policy %I on public.%I for delete to authenticated using ((select auth.uid()) = user_id)', t || '_delete', t);
    execute format('grant select, insert, update, delete on public.%I to authenticated', t);
  end loop;
end $$;

drop trigger if exists medicine_master_verified on public.medicine_master;
create trigger medicine_master_verified before insert or update on public.medicine_master
  for each row execute function public.medicine_verification_guard();

drop trigger if exists medicine_sources_removed on public.medicine_sources;
create trigger medicine_sources_removed after update or delete on public.medicine_sources
  for each row execute function public.medicine_source_removed();

-- ---------------------------------------------------------------- admin switch

insert into public.app_features (key, name, description, route, sort_order) values
  ('medicines', 'Medicine Manager', 'Saved medicines, cabinet, expiry reminders and search', '/medicines', 66)
on conflict (key) do nothing;
