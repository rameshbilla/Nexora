-- Nexora · 0001 · extensions, helper functions, profiles
-- All user-owned tables reference profiles(id) = auth.users(id).

create extension if not exists pgcrypto with schema extensions;
create extension if not exists pg_trgm with schema extensions;

-- Keeps updated_at current on every UPDATE.
create or replace function public.set_updated_at()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  new.updated_at := now();
  return new;
end;
$$;

-- profiles -------------------------------------------------------------------
create table public.profiles (
  id uuid primary key references auth.users (id) on delete cascade,
  full_name text not null default '' check (char_length(full_name) <= 80),
  email text not null default '',
  avatar_path text,
  plan text not null default 'free' check (plan in ('free', 'premium')),
  locale text not null default 'en-IN',
  timezone text not null default 'Asia/Kolkata',
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create trigger profiles_updated_at before update on public.profiles
  for each row execute function public.set_updated_at();

-- Create the profile when a user signs up.
create or replace function public.handle_new_user()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  insert into public.profiles (id, full_name, email)
  values (new.id, coalesce(new.raw_user_meta_data ->> 'full_name', ''), coalesce(new.email, ''));
  return new;
end;
$$;

create trigger on_auth_user_created
  after insert on auth.users
  for each row execute function public.handle_new_user();

-- Users may change their name/avatar but never their plan (set only by billing, server-side).
create or replace function public.protect_profile_columns()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  -- PostgREST runs client requests as role `authenticated`; server code uses service_role.
  if current_user in ('authenticated', 'anon') then
    new.plan := old.plan;
    new.email := old.email;
    new.id := old.id;
  end if;
  return new;
end;
$$;

create trigger profiles_protect before update on public.profiles
  for each row execute function public.protect_profile_columns();

-- Generic guard: a child row's user_id must equal its parent's user_id.
-- Usage: trigger ... execute function public.enforce_parent_owner('bills', 'bill_id')
create or replace function public.enforce_parent_owner()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  parent_table text := tg_argv[0];
  fk_column text := tg_argv[1];
  parent_id uuid;
  parent_owner uuid;
begin
  execute format('select ($1).%I', fk_column) into parent_id using new;
  if parent_id is null then
    return new;
  end if;
  execute format('select user_id from public.%I where id = $1', parent_table) into parent_owner using parent_id;
  if parent_owner is null or parent_owner <> new.user_id then
    raise exception 'parent % not owned by user', parent_table using errcode = '42501';
  end if;
  return new;
end;
$$;
