-- Paid from: which bank account / card a chit instalment or lending payment used, and the
-- Finance transaction it is linked to (one the app created, or a matching bank-SMS
-- transaction it adopted, so the same money is never counted twice).
--
-- * Additive only: two nullable columns on each table. Existing rows keep null.
-- * Deleting an account or a transaction only clears the link (on delete set null).
-- * The ownership trigger now also checks that the account and the transaction are the user's.

alter table public.chit_installments
  add column if not exists bank_account_id uuid references public.bank_accounts (id) on delete set null,
  add column if not exists transaction_id uuid references public.transactions (id) on delete set null;

alter table public.lending_payments
  add column if not exists bank_account_id uuid references public.bank_accounts (id) on delete set null,
  add column if not exists transaction_id uuid references public.transactions (id) on delete set null;

create index if not exists chit_installments_transaction on public.chit_installments (transaction_id) where transaction_id is not null;
create index if not exists lending_payments_transaction on public.lending_payments (transaction_id) where transaction_id is not null;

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
      ok := exists (select 1 from public.chit_funds c where c.id = new.chit_id and c.user_id = new.user_id)
        and ((r ->> 'bank_account_id') is null or exists (select 1 from public.bank_accounts b where b.id = (r ->> 'bank_account_id')::uuid and b.user_id = new.user_id))
        and ((r ->> 'transaction_id') is null or exists (select 1 from public.transactions x where x.id = (r ->> 'transaction_id')::uuid and x.user_id = new.user_id));
    when 'lending_rate_changes', 'lending_payments' then
      ok := exists (select 1 from public.lending_records l where l.id = (r ->> 'record_id')::uuid and l.user_id = new.user_id)
        and ((r ->> 'bank_account_id') is null or exists (select 1 from public.bank_accounts b where b.id = (r ->> 'bank_account_id')::uuid and b.user_id = new.user_id))
        and ((r ->> 'transaction_id') is null or exists (select 1 from public.transactions x where x.id = (r ->> 'transaction_id')::uuid and x.user_id = new.user_id));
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
