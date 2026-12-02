-- Nexora · 0015 · Net worth: assets and liabilities the user enters
--
-- Bank balances (from SMS), card dues, loans and savings goals are already known. Things the
-- app cannot see (fixed deposits, mutual funds, gold, property, money lent or borrowed) are
-- entered here and added to the net worth screen.

create table if not exists public.net_worth_items (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null default auth.uid() references public.profiles (id) on delete cascade,
  kind text not null check (kind in ('asset', 'liability')),
  category text not null check (category in ('fd', 'mutual_fund', 'stocks', 'gold', 'property', 'pf', 'cash', 'lent', 'vehicle', 'borrowed', 'other')),
  name text not null check (char_length(name) between 1 and 60),
  value bigint not null check (value >= 0),
  note text not null default '' check (char_length(note) <= 200),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  deleted_at timestamptz
);
create index if not exists net_worth_items_user on public.net_worth_items (user_id) where deleted_at is null;

create trigger net_worth_items_updated_at before update on public.net_worth_items
  for each row execute function public.set_updated_at();

alter table public.net_worth_items enable row level security;
create policy net_worth_items_select on public.net_worth_items for select to authenticated using ((select auth.uid()) = user_id);
create policy net_worth_items_insert on public.net_worth_items for insert to authenticated with check ((select auth.uid()) = user_id);
create policy net_worth_items_update on public.net_worth_items for update to authenticated using ((select auth.uid()) = user_id) with check ((select auth.uid()) = user_id);
create policy net_worth_items_delete on public.net_worth_items for delete to authenticated using ((select auth.uid()) = user_id);

grant select, insert, update, delete on public.net_worth_items to authenticated;
