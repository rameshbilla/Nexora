-- Nexora · 0019 · Warranties: products, extra cover (extended warranty / AMC), documents,
-- service history and claims.
--
-- Files reuse the private document vault: `documents` rows point at objects in a new private
-- bucket `warranty-documents` (path `{user_id}/{uuid}.{ext}`, like every other bucket), and
-- `warranty_documents` links them to a product. Reminders are built on the phone from each
-- product's `reminder_days` with a stable dedupe key, so the same reminder is never scheduled twice.

-- ---------------------------------------------------------------- storage

insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types) values
  ('warranty-documents', 'warranty-documents', false, 15728640, array['application/pdf', 'image/jpeg', 'image/png', 'image/webp'])
on conflict (id) do nothing;

create policy "warranty owner read" on storage.objects for select to authenticated
  using (bucket_id = 'warranty-documents' and (storage.foldername(name))[1] = (select auth.uid())::text);
create policy "warranty owner insert" on storage.objects for insert to authenticated
  with check (bucket_id = 'warranty-documents' and (storage.foldername(name))[1] = (select auth.uid())::text);
create policy "warranty owner delete" on storage.objects for delete to authenticated
  using (bucket_id = 'warranty-documents' and (storage.foldername(name))[1] = (select auth.uid())::text);

-- The vault accepts the new bucket and WEBP photos.
alter table public.documents drop constraint if exists documents_bucket_check;
alter table public.documents add constraint documents_bucket_check
  check (bucket in ('policy-documents', 'bills-and-receipts', 'bank-statements', 'personal-documents', 'warranty-documents'));
alter table public.documents drop constraint if exists documents_mime_type_check;
alter table public.documents add constraint documents_mime_type_check
  check (mime_type in ('application/pdf', 'image/jpeg', 'image/png', 'image/webp', 'text/csv'));

-- Warranty reminders use the same reminders table and notification flow.
alter table public.reminders drop constraint if exists reminders_entity_type_check;
alter table public.reminders add constraint reminders_entity_type_check
  check (entity_type in ('bill', 'emi', 'policy', 'subscription', 'personal', 'warranty'));

-- ---------------------------------------------------------------- products

create table if not exists public.warranty_products (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null default auth.uid() references public.profiles (id) on delete cascade,
  name text not null check (char_length(name) between 1 and 100),
  brand text not null default '' check (char_length(brand) <= 60),
  model_number text not null default '' check (char_length(model_number) <= 60),
  serial_number text not null default '' check (char_length(serial_number) <= 80),
  category text not null default 'other'
    check (category in ('mobile', 'computer', 'tv_audio', 'appliance', 'kitchen', 'camera', 'wearable', 'vehicle', 'furniture', 'tools', 'other')),
  purchase_date date,
  purchase_price bigint check (purchase_price is null or purchase_price >= 0),
  seller_name text not null default '' check (char_length(seller_name) <= 100),
  seller_contact text not null default '' check (char_length(seller_contact) <= 120),
  invoice_number text not null default '' check (char_length(invoice_number) <= 60),
  warranty_provider text not null default '' check (char_length(warranty_provider) <= 100),
  warranty_type text not null default 'manufacturer' check (warranty_type in ('manufacturer', 'extended', 'seller', 'amc', 'guarantee', 'other')),
  warranty_start date,
  warranty_months int check (warranty_months is null or warranty_months between 0 and 600),
  warranty_expiry date,
  coverage text not null default '' check (char_length(coverage) <= 1000),
  support_phone text not null default '' check (char_length(support_phone) <= 40),
  support_email text not null default '' check (char_length(support_email) <= 120),
  support_url text not null default '' check (char_length(support_url) <= 300),
  notes text not null default '' check (char_length(notes) <= 1000),
  -- Days before expiry to remind (0 = on the expiry date).
  reminder_days int[] not null default '{90,60,30,15,7,1,0}'
    check (cardinality(reminder_days) <= 12 and 0 <= all (reminder_days) and 366 >= all (reminder_days)),
  reminders_on boolean not null default true,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  deleted_at timestamptz,
  check (warranty_expiry is null or warranty_start is null or warranty_expiry >= warranty_start),
  check (warranty_start is null or purchase_date is null or warranty_start >= purchase_date - 31)
);
create index if not exists warranty_products_user on public.warranty_products (user_id) where deleted_at is null;
create index if not exists warranty_products_expiry on public.warranty_products (user_id, warranty_expiry) where deleted_at is null;

-- Extra cover bought later for the same product (extended warranty, AMC, protection plan).
create table if not exists public.warranty_coverages (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null default auth.uid() references public.profiles (id) on delete cascade,
  product_id uuid not null references public.warranty_products (id) on delete cascade,
  provider text not null check (char_length(provider) between 1 and 100),
  cover_type text not null default 'extended' check (cover_type in ('extended', 'amc', 'protection', 'other')),
  plan_number text not null default '' check (char_length(plan_number) <= 60),
  start_date date not null,
  expiry_date date not null,
  cost bigint check (cost is null or cost >= 0),
  coverage text not null default '' check (char_length(coverage) <= 1000),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  deleted_at timestamptz,
  check (expiry_date >= start_date)
);
create index if not exists warranty_coverages_product on public.warranty_coverages (product_id) where deleted_at is null;
create index if not exists warranty_coverages_user on public.warranty_coverages (user_id) where deleted_at is null;

-- Files attached to a product (the file itself is a `documents` row in the private vault).
create table if not exists public.warranty_documents (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null default auth.uid() references public.profiles (id) on delete cascade,
  product_id uuid not null references public.warranty_products (id) on delete cascade,
  document_id uuid not null references public.documents (id) on delete cascade,
  doc_role text not null default 'other'
    check (doc_role in ('invoice', 'warranty_card', 'guarantee_card', 'extended_warranty', 'receipt', 'service_receipt', 'amc', 'manual', 'other')),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  deleted_at timestamptz
);
create index if not exists warranty_documents_product on public.warranty_documents (product_id) where deleted_at is null;
create index if not exists warranty_documents_user on public.warranty_documents (user_id) where deleted_at is null;
create unique index if not exists warranty_documents_once on public.warranty_documents (product_id, document_id) where deleted_at is null;

create table if not exists public.warranty_service_history (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null default auth.uid() references public.profiles (id) on delete cascade,
  product_id uuid not null references public.warranty_products (id) on delete cascade,
  service_date date not null,
  description text not null check (char_length(description) between 1 and 500),
  service_center text not null default '' check (char_length(service_center) <= 100),
  cost bigint not null default 0 check (cost >= 0),
  under_warranty boolean not null default true,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  deleted_at timestamptz
);
create index if not exists warranty_service_product on public.warranty_service_history (product_id) where deleted_at is null;
create index if not exists warranty_service_user on public.warranty_service_history (user_id) where deleted_at is null;

create table if not exists public.warranty_claims (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null default auth.uid() references public.profiles (id) on delete cascade,
  product_id uuid not null references public.warranty_products (id) on delete cascade,
  claim_date date not null,
  issue text not null check (char_length(issue) between 1 and 500),
  claim_number text not null default '' check (char_length(claim_number) <= 60),
  status text not null default 'open' check (status in ('open', 'in_progress', 'approved', 'rejected', 'closed')),
  resolution text not null default '' check (char_length(resolution) <= 500),
  resolved_on date,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  deleted_at timestamptz,
  check (resolved_on is null or resolved_on >= claim_date)
);
create index if not exists warranty_claims_product on public.warranty_claims (product_id) where deleted_at is null;
create index if not exists warranty_claims_user on public.warranty_claims (user_id) where deleted_at is null;

-- ---------------------------------------------------------------- ownership checks

-- Child rows must belong to a product (and document) of the same user. RLS alone checks only
-- user_id, so without this a user could attach their row to another user's product id.
create or replace function public.warranty_child_owned()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if not exists (select 1 from public.warranty_products p where p.id = new.product_id and p.user_id = new.user_id) then
    raise exception 'Product not found.' using errcode = '23503';
  end if;
  -- Nested IF: plpgsql does not short-circuit AND, and only warranty_documents has document_id.
  if tg_table_name = 'warranty_documents' then
    if not exists (select 1 from public.documents d where d.id = (to_jsonb(new) ->> 'document_id')::uuid and d.user_id = new.user_id) then
      raise exception 'Document not found.' using errcode = '23503';
    end if;
  end if;
  return new;
end;
$$;

do $$
declare t text;
begin
  foreach t in array array['warranty_products', 'warranty_coverages', 'warranty_documents', 'warranty_service_history', 'warranty_claims'] loop
    execute format('create trigger %I before update on public.%I for each row execute function public.set_updated_at()', t || '_updated_at', t);
    execute format('alter table public.%I enable row level security', t);
    execute format('create policy %I on public.%I for select to authenticated using ((select auth.uid()) = user_id)', t || '_select', t);
    execute format('create policy %I on public.%I for insert to authenticated with check ((select auth.uid()) = user_id)', t || '_insert', t);
    execute format('create policy %I on public.%I for update to authenticated using ((select auth.uid()) = user_id) with check ((select auth.uid()) = user_id)', t || '_update', t);
    execute format('create policy %I on public.%I for delete to authenticated using ((select auth.uid()) = user_id)', t || '_delete', t);
    execute format('grant select, insert, update, delete on public.%I to authenticated', t);
    if t <> 'warranty_products' then
      execute format('create trigger %I before insert or update on public.%I for each row execute function public.warranty_child_owned()', t || '_owned', t);
    end if;
  end loop;
end $$;

-- ---------------------------------------------------------------- AI

insert into public.ai_task_config (task, model, effort, max_tokens, auto_accept_threshold, daily_free_limit) values
  ('extract-warranty', 'claude-opus-5-5', 'medium', 4096, 1.01, 20) -- > 1.0: always reviewed by the user
on conflict (task) do nothing;
