-- Daily Tasks: to-dos with priority, category, due date / time, repeats and reminders.
--
-- * A repeating task is one row whose due_date moves to the next occurrence when it is ticked
--   off; every tick is kept in task_completions, so the history is never lost.
-- * A one-time task gets completed_at (and a task_completions row) when it is done.
-- * Deleting a task is a soft delete; its completions stay for the history and reports.
-- * New tables only: nothing existing is changed.

create table if not exists public.tasks (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null default auth.uid() references public.profiles (id) on delete cascade,
  title text not null check (char_length(btrim(title)) between 1 and 200),
  notes text not null default '' check (char_length(notes) <= 2000),
  priority text not null default 'medium' check (priority in ('low', 'medium', 'high')),
  category text not null default 'personal'
    check (category in ('personal', 'work', 'home', 'shopping', 'health', 'finance', 'study', 'family', 'other')),
  -- Null: no date ("Someday").
  due_date date,
  due_time text check (due_time is null or due_time ~ '^([01][0-9]|2[0-3]):[0-5][0-9]$'),
  recurrence text not null default 'none' check (recurrence in ('none', 'daily', 'weekly', 'monthly', 'yearly')),
  repeat_interval int not null default 1 check (repeat_interval between 1 and 365),
  repeat_weekdays int[] not null default '{}' check (repeat_weekdays <@ array[0, 1, 2, 3, 4, 5, 6]),
  -- First date of the repeat rule (monthly / yearly keep its day of the month).
  repeat_start date,
  repeat_until date,
  reminders_on boolean not null default true,
  -- Minutes before the due time to remind (0 = at the due time; 09:00 when no time is set).
  remind_before_min int not null default 0 check (remind_before_min in (0, 5, 10, 15, 30, 60, 120, 1440)),
  completed_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  deleted_at timestamptz,
  check (recurrence = 'none' or (due_date is not null and repeat_start is not null)),
  check (repeat_until is null or repeat_start is null or repeat_until >= repeat_start),
  check (due_time is null or due_date is not null)
);
create index if not exists tasks_user_due on public.tasks (user_id, due_date) where deleted_at is null and completed_at is null;
create index if not exists tasks_user_created on public.tasks (user_id, created_at desc) where deleted_at is null;

create table if not exists public.task_completions (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null default auth.uid() references public.profiles (id) on delete cascade,
  task_id uuid not null references public.tasks (id) on delete cascade,
  -- The occurrence that was done (the task's due date at the time; null for an undated task).
  occurrence_date date,
  -- The title when it was done, so the history reads right after the task is renamed.
  title text not null check (char_length(title) between 1 and 200),
  completed_at timestamptz not null default now(),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  deleted_at timestamptz
);
create index if not exists task_completions_user on public.task_completions (user_id, completed_at desc) where deleted_at is null;
create index if not exists task_completions_task on public.task_completions (task_id) where deleted_at is null;
create unique index if not exists task_completions_once on public.task_completions (task_id, occurrence_date)
  where deleted_at is null and occurrence_date is not null;

-- A completion must point at the same user's task.
create or replace function public.task_completion_owned()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if not exists (select 1 from public.tasks t where t.id = new.task_id and t.user_id = new.user_id) then
    raise exception 'Task not found.' using errcode = '23503';
  end if;
  return new;
end;
$$;

do $$
declare t text;
begin
  foreach t in array array['tasks', 'task_completions'] loop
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

drop trigger if exists task_completions_owned on public.task_completions;
create trigger task_completions_owned before insert or update on public.task_completions
  for each row execute function public.task_completion_owned();

insert into public.app_features (key, name, description, route, sort_order) values
  ('tasks', 'Tasks', 'Daily to-dos with priorities, repeats and reminders', '/tasks', 15)
on conflict (key) do nothing;
