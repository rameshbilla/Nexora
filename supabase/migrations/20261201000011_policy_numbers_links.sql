-- Nexora · 0011 · Full policy / loan numbers, premium term, and payment links
--
-- 1. Users can store the full policy number and loan account number. The app shows only the
--    last 4 characters; `policy_no_last4` / `account_last4` are now derived from the full
--    number by trigger (letters allowed, since many policy numbers contain them).
-- 2. `premium_end_date`: when premiums stop (e.g. LIC: pay 15 years, matures at 21).
-- 3. A debit transaction can be linked to the policy or loan it paid for, so each policy /
--    loan shows its own payment history. Links must point at the same user's rows.

alter table public.insurance_policies
  add column policy_number text check (policy_number is null or char_length(policy_number) between 1 and 40),
  add column premium_end_date date;

alter table public.insurance_policies drop constraint if exists insurance_policies_policy_no_last4_check;
alter table public.insurance_policies add constraint insurance_policies_policy_no_last4_check
  check (policy_no_last4 is null or policy_no_last4 ~ '^[A-Za-z0-9]{1,4}$');

alter table public.loans
  add column account_number text check (account_number is null or char_length(account_number) between 1 and 40);

alter table public.loans drop constraint if exists loans_account_last4_check;
alter table public.loans add constraint loans_account_last4_check
  check (account_last4 is null or account_last4 ~ '^[A-Za-z0-9]{1,4}$');

create or replace function public.policy_derive_last4()
returns trigger
language plpgsql set search_path = '' as $$
begin
  if new.policy_number is not null then
    new.policy_number := nullif(btrim(new.policy_number), '');
    new.policy_no_last4 := nullif(upper(right(regexp_replace(coalesce(new.policy_number, ''), '[^A-Za-z0-9]', '', 'g'), 4)), '');
  end if;
  return new;
end;
$$;
create trigger insurance_policies_last4 before insert or update of policy_number on public.insurance_policies
  for each row execute function public.policy_derive_last4();

create or replace function public.loan_derive_last4()
returns trigger
language plpgsql set search_path = '' as $$
begin
  if new.account_number is not null then
    new.account_number := nullif(btrim(new.account_number), '');
    new.account_last4 := nullif(upper(right(regexp_replace(coalesce(new.account_number, ''), '[^A-Za-z0-9]', '', 'g'), 4)), '');
  end if;
  return new;
end;
$$;
create trigger loans_last4 before insert or update of account_number on public.loans
  for each row execute function public.loan_derive_last4();

alter table public.transactions
  add column linked_policy_id uuid references public.insurance_policies (id) on delete set null,
  add column linked_loan_id uuid references public.loans (id) on delete set null,
  add constraint transactions_one_link check (linked_policy_id is null or linked_loan_id is null);
create index transactions_linked_policy on public.transactions (linked_policy_id) where linked_policy_id is not null;
create index transactions_linked_loan on public.transactions (linked_loan_id) where linked_loan_id is not null;

-- A transaction may only be linked to the same user's policy / loan (runs with the caller's RLS).
create or replace function public.transactions_link_owner()
returns trigger
language plpgsql set search_path = '' as $$
begin
  if new.linked_policy_id is not null and not exists (select 1 from public.insurance_policies p where p.id = new.linked_policy_id and p.user_id = new.user_id) then
    raise exception 'Policy not found' using errcode = '42501';
  end if;
  if new.linked_loan_id is not null and not exists (select 1 from public.loans l where l.id = new.linked_loan_id and l.user_id = new.user_id) then
    raise exception 'Loan not found' using errcode = '42501';
  end if;
  return new;
end;
$$;
create trigger transactions_link_owner before insert or update of linked_policy_id, linked_loan_id on public.transactions
  for each row execute function public.transactions_link_owner();
