-- Credit card EMIs: a card purchase (or any amount) paid back in monthly instalments on the card bill.
--
-- * The app works out the schedule (reducing balance) from principal, rate and tenure; emi_amount
--   is stored so it can match the bank's figure exactly.
-- * When transaction_id points at the card spend that was converted, that spend stops counting in
--   full in the card's payable; each instalment counts once its date is reached. The principal
--   not yet billed still blocks the card's limit.
-- * closed_on: the EMI was closed early (foreclosed); the balance is billed on that date.
-- * New table only: nothing existing is changed.

create table if not exists public.card_emis (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null default auth.uid() references public.profiles (id) on delete cascade,
  card_id uuid not null references public.bank_accounts (id) on delete cascade,
  transaction_id uuid references public.transactions (id) on delete set null,
  title text not null check (char_length(btrim(title)) between 1 and 120),
  principal bigint not null check (principal > 0),
  -- Annual rate in basis points: 15% = 1500. 0 for no-cost EMI.
  interest_rate_bps int not null default 0 check (interest_rate_bps between 0 and 6000),
  tenure_months int not null check (tenure_months between 1 and 84),
  emi_amount bigint not null check (emi_amount > 0),
  -- Processing fee and its GST, billed with the first instalment.
  processing_fee bigint not null default 0 check (processing_fee >= 0),
  first_emi_date date not null,
  closed_on date,
  notes text not null default '' check (char_length(notes) <= 500),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  deleted_at timestamptz,
  check (closed_on is null or closed_on >= first_emi_date - 62)
);
create index if not exists card_emis_user_card on public.card_emis (user_id, card_id) where deleted_at is null;

-- The card (and the converted spend, if any) must be the same user's.
create or replace function public.card_emi_owned()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if not exists (select 1 from public.bank_accounts a where a.id = new.card_id and a.user_id = new.user_id) then
    raise exception 'Card not found.' using errcode = '23503';
  end if;
  if new.transaction_id is not null
     and not exists (select 1 from public.transactions t where t.id = new.transaction_id and t.user_id = new.user_id) then
    raise exception 'Transaction not found.' using errcode = '23503';
  end if;
  return new;
end;
$$;

drop trigger if exists card_emis_owned on public.card_emis;
create trigger card_emis_owned before insert or update on public.card_emis
  for each row execute function public.card_emi_owned();

do $$
declare t text := 'card_emis';
begin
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
end $$;
