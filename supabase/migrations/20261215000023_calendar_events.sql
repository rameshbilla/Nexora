-- Nexora · 0023 · Calendar events: birthdays, anniversaries, family / personal / office events.
--
-- * Additive only: no existing table, row or reminder is changed or removed.
-- * `calendar_events` holds one row per event or recurring series (the rule, not copies), so
--   past years' birthdays and anniversaries are always worked out again from the rule and
--   never disappear. Nothing is deleted automatically, whatever the date or status.
-- * `calendar_event_exceptions` holds what happened to one occurrence (done, missed, cancelled,
--   moved or edited), at most one row per event and original date (no duplicates).
-- * "This and future" edits end the old series the day before and start a new row that
--   points at it (`series_id`), so earlier occurrences keep their original details.
-- * Every change is written to `finance_audit` (the shared change history from 0022), and
--   photos / attachments reuse `finance_attachments` + `documents`.

create table if not exists public.calendar_events (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null default auth.uid() references public.profiles (id) on delete cascade,
  category text not null check (category in (
    'birthday', 'anniversary', 'wedding', 'engagement', 'family', 'personal', 'office',
    'festival', 'holiday', 'travel', 'medical', 'school', 'other')),
  title text not null default '' check (char_length(title) <= 120),
  start_date date not null,
  end_date date,
  all_day boolean not null default true,
  start_time text check (start_time ~ '^([01][0-9]|2[0-3]):[0-5][0-9]$'),
  end_time text check (end_time ~ '^([01][0-9]|2[0-3]):[0-5][0-9]$'),
  description text not null default '' check (char_length(description) <= 4000),
  location text not null default '' check (char_length(location) <= 200),
  contact_name text not null default '' check (char_length(contact_name) <= 80),
  contact_phone text check (contact_phone ~ '^\+?[0-9]{6,15}$'),
  notes text not null default '' check (char_length(notes) <= 4000),
  -- Birthday: the person; anniversary: the couple.
  person_name text not null default '' check (char_length(person_name) <= 80),
  person2_name text not null default '' check (char_length(person2_name) <= 80),
  relationship text not null default '' check (char_length(relationship) <= 40),
  -- False when only the day and month of a birthday are known (no age shown).
  year_known boolean not null default true,
  recurrence text not null default 'none' check (recurrence in ('none', 'daily', 'weekly', 'monthly', 'yearly')),
  repeat_interval int not null default 1 check (repeat_interval between 1 and 365),
  repeat_weekdays int[] not null default '{}' check (repeat_weekdays <@ array[0, 1, 2, 3, 4, 5, 6]),
  repeat_until date,
  repeat_count int check (repeat_count between 1 and 5000),
  -- Status of a one-time event set by the user (upcoming / past are worked out from the date).
  status text check (status in ('completed', 'missed', 'cancelled')),
  reminders_on boolean not null default true,
  remind_days int[] not null default '{0,1}' check (remind_days <@ array[0, 1, 2, 3, 4, 5, 6, 7, 10, 14, 15, 30]),
  remind_time text not null default '09:00' check (remind_time ~ '^([01][0-9]|2[0-3]):[0-5][0-9]$'),
  series_id uuid references public.calendar_events (id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  deleted_at timestamptz,
  check (end_date is null or end_date >= start_date),
  check (repeat_until is null or repeat_until >= start_date),
  check (category <> 'birthday' or person_name <> ''),
  check (title <> '' or person_name <> '')
);
create index if not exists calendar_events_user on public.calendar_events (user_id, start_date) where deleted_at is null;
create index if not exists calendar_events_category on public.calendar_events (user_id, category) where deleted_at is null;

create table if not exists public.calendar_event_exceptions (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null default auth.uid() references public.profiles (id) on delete cascade,
  event_id uuid not null references public.calendar_events (id) on delete cascade,
  occurrence_date date not null,
  status text check (status in ('completed', 'missed', 'cancelled')),
  moved_to date,
  title text check (char_length(title) <= 120),
  start_time text check (start_time ~ '^([01][0-9]|2[0-3]):[0-5][0-9]$'),
  end_time text check (end_time ~ '^([01][0-9]|2[0-3]):[0-5][0-9]$'),
  location text check (char_length(location) <= 200),
  notes text check (char_length(notes) <= 4000),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  deleted_at timestamptz
);
create unique index if not exists calendar_event_exceptions_once on public.calendar_event_exceptions (event_id, occurrence_date) where deleted_at is null;
create index if not exists calendar_event_exceptions_user on public.calendar_event_exceptions (user_id, occurrence_date) where deleted_at is null;

-- ---------------------------------------------------------------- attachments (photo, files)

alter table public.finance_attachments drop constraint if exists finance_attachments_entity_type_check;
alter table public.finance_attachments add constraint finance_attachments_entity_type_check check (entity_type in (
  'transaction', 'chit_fund', 'chit_installment', 'lending_record', 'lending_payment', 'interest_entry', 'calendar_event'));

-- Same checks as 0022, plus the two calendar tables and calendar attachments.
create or replace function public.finance_refs_owned()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  r jsonb := to_jsonb(new);
  ok boolean := true;
begin
  case tg_table_name
    when 'chit_installments' then
      ok := exists (select 1 from public.chit_funds c where c.id = new.chit_id and c.user_id = new.user_id);
    when 'lending_rate_changes', 'lending_payments' then
      ok := exists (select 1 from public.lending_records l where l.id = (r ->> 'record_id')::uuid and l.user_id = new.user_id);
    when 'bank_interest_entries' then
      ok := exists (select 1 from public.interest_accounts a where a.id = new.account_id and a.user_id = new.user_id);
    when 'interest_accounts' then
      ok := new.bank_account_id is null or exists (select 1 from public.bank_accounts b where b.id = new.bank_account_id and b.user_id = new.user_id);
    when 'calendar_events' then
      ok := (r ->> 'series_id') is null or exists (select 1 from public.calendar_events e where e.id = (r ->> 'series_id')::uuid and e.user_id = new.user_id);
    when 'calendar_event_exceptions' then
      ok := exists (select 1 from public.calendar_events e where e.id = (r ->> 'event_id')::uuid and e.user_id = new.user_id);
    when 'finance_attachments' then
      ok := exists (select 1 from public.documents d where d.id = new.document_id and d.user_id = new.user_id)
        and case new.entity_type
          when 'transaction' then exists (select 1 from public.transactions x where x.id = new.entity_id and x.user_id = new.user_id)
          when 'chit_fund' then exists (select 1 from public.chit_funds x where x.id = new.entity_id and x.user_id = new.user_id)
          when 'chit_installment' then exists (select 1 from public.chit_installments x where x.id = new.entity_id and x.user_id = new.user_id)
          when 'lending_record' then exists (select 1 from public.lending_records x where x.id = new.entity_id and x.user_id = new.user_id)
          when 'lending_payment' then exists (select 1 from public.lending_payments x where x.id = new.entity_id and x.user_id = new.user_id)
          when 'interest_entry' then exists (select 1 from public.bank_interest_entries x where x.id = new.entity_id and x.user_id = new.user_id)
          when 'calendar_event' then exists (select 1 from public.calendar_events x where x.id = new.entity_id and x.user_id = new.user_id)
          else false
        end;
    else
      ok := true;
  end case;
  if not ok then
    raise exception 'Record not found.' using errcode = '23503';
  end if;
  return new;
end;
$$;

-- ---------------------------------------------------------------- triggers, RLS, grants

do $$
declare t text;
begin
  foreach t in array array['calendar_events', 'calendar_event_exceptions'] loop
    execute format('create trigger %I before update on public.%I for each row execute function public.set_updated_at()', t || '_updated_at', t);
    execute format('alter table public.%I enable row level security', t);
    execute format('create policy %I on public.%I for select to authenticated using ((select auth.uid()) = user_id)', t || '_select', t);
    execute format('create policy %I on public.%I for insert to authenticated with check ((select auth.uid()) = user_id)', t || '_insert', t);
    execute format('create policy %I on public.%I for update to authenticated using ((select auth.uid()) = user_id) with check ((select auth.uid()) = user_id)', t || '_update', t);
    execute format('create policy %I on public.%I for delete to authenticated using ((select auth.uid()) = user_id)', t || '_delete', t);
    execute format('grant select, insert, update, delete on public.%I to authenticated', t);
    execute format('create trigger %I before insert or update on public.%I for each row execute function public.finance_refs_owned()', t || '_owned', t);
    execute format('create trigger %I after insert or update or delete on public.%I for each row execute function public.finance_audit_log()', t || '_audit', t);
  end loop;
end $$;

create trigger calendar_events_attachments_cleanup after delete on public.calendar_events for each row execute function public.finance_attachments_cleanup('calendar_event');
