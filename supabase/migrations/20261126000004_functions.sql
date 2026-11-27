-- Nexora · 0004 · reporting views, assistant tools, rate limiting
-- Views and functions are SECURITY INVOKER: they run as the caller, so RLS still applies.

-- Bill status mirrors src/app/shared/domain/bill-status.ts.
create or replace view public.v_bill_status
with (security_invoker = true) as
select
  b.*,
  coalesce(p.paid, 0) as paid_amount,
  (b.due_date - current_date) as days_to_due,
  case
    when b.expected_amount > 0 and coalesce(p.paid, 0) >= b.expected_amount then 'paid'
    when coalesce(p.paid, 0) > 0 then 'partially_paid'
    when p.unconfirmed > 0 then 'unconfirmed'
    when b.due_date < current_date then 'overdue'
    when b.due_date <= current_date + 3 then 'due_soon'
    else 'upcoming'
  end as payment_status
from public.bills b
left join lateral (
  select
    sum(bp.paid_amount) filter (where bp.confirmed) as paid,
    count(*) filter (where not bp.confirmed) as unconfirmed
  from public.bill_payments bp
  where bp.bill_id = b.id and bp.deleted_at is null
) p on true
where b.deleted_at is null and b.status <> 'rejected';

-- Countable transactions: confirmed, not deleted, not own-account transfers.
create or replace view public.v_countable_transactions
with (security_invoker = true) as
select * from public.transactions
where status = 'confirmed' and deleted_at is null and not is_self_transfer;

create or replace view public.v_monthly_summary
with (security_invoker = true) as
select
  user_id,
  date_trunc('month', txn_at at time zone 'Asia/Kolkata')::date as month,
  sum(amount) filter (where direction = 'credit') as income,
  sum(amount) filter (where direction = 'debit') as expenses
from public.v_countable_transactions
group by 1, 2;

-- Assistant tools ------------------------------------------------------------------------
-- Each returns exact figures in paise. The financial-assistant Edge Function calls these
-- with the user's JWT and lets Claude only phrase the answer.

create or replace function public.fn_spend_summary(p_from date, p_to date)
returns table (income bigint, expenses bigint, cash_expenses bigint, savings bigint)
language sql stable security invoker set search_path = '' as $$
  with t as (
    select
      coalesce(sum(amount) filter (where direction = 'credit'), 0)::bigint as income,
      coalesce(sum(amount) filter (where direction = 'debit'), 0)::bigint as expenses
    from public.v_countable_transactions
    where (txn_at at time zone 'Asia/Kolkata')::date between p_from and p_to
  ), e as (
    select coalesce(sum(amount), 0)::bigint as cash from public.expenses
    where deleted_at is null and spent_on between p_from and p_to
  )
  select t.income, t.expenses, e.cash, t.income - t.expenses - e.cash from t, e;
$$;

create or replace function public.fn_pending_bills(p_days int default 31)
returns table (id uuid, provider text, bill_type text, amount_due bigint, due_date date, days_to_due int, payment_status text)
language sql stable security invoker set search_path = '' as $$
  select id, provider, bill_type, expected_amount - paid_amount, due_date, days_to_due, payment_status
  from public.v_bill_status
  where payment_status <> 'paid' and due_date <= current_date + p_days
  order by due_date;
$$;

-- The EMI date in the month containing p_month, clamped to the month's last day (e.g. day 31 in Feb → 28/29).
create or replace function public.emi_date_in_month(p_month date, p_day int)
returns date
language sql immutable set search_path = '' as $$
  select make_date(
    extract(year from p_month)::int,
    extract(month from p_month)::int,
    least(p_day, extract(day from (date_trunc('month', p_month) + interval '1 month - 1 day'))::int)
  );
$$;

create or replace function public.fn_next_emis()
returns table (id uuid, lender text, loan_type text, emi_amount bigint, next_due date, outstanding bigint)
language sql stable security invoker set search_path = '' as $$
  select l.id, l.lender, l.loan_type, l.emi_amount,
    case
      when public.emi_date_in_month(current_date, l.emi_day) >= current_date then public.emi_date_in_month(current_date, l.emi_day)
      else public.emi_date_in_month((current_date + interval '1 month')::date, l.emi_day)
    end as next_due,
    l.outstanding
  from public.loans l
  where l.deleted_at is null and l.status = 'confirmed' and l.outstanding > 0
  order by next_due;
$$;

create or replace function public.fn_expiring_policies(p_days int default 90)
returns table (id uuid, insurer text, plan_name text, policy_type text, premium bigint, renewal_date date)
language sql stable security invoker set search_path = '' as $$
  select id, insurer, plan_name, policy_type, premium, coalesce(renewal_date, expiry_date)
  from public.insurance_policies
  where deleted_at is null and status = 'confirmed'
    and coalesce(renewal_date, expiry_date) between current_date and current_date + p_days
  order by 6;
$$;

create or replace function public.fn_subscription_totals()
returns table (active_count int, monthly bigint, yearly bigint)
language sql stable security invoker set search_path = '' as $$
  select count(*)::int,
    coalesce(sum(case cycle when 'weekly' then amount * 52 / 12 when 'monthly' then amount when 'quarterly' then amount / 3 else amount / 12 end), 0)::bigint,
    coalesce(sum(case cycle when 'weekly' then amount * 52 when 'monthly' then amount * 12 when 'quarterly' then amount * 4 else amount end), 0)::bigint
  from public.subscriptions
  where deleted_at is null and active and status = 'confirmed';
$$;

create or replace function public.fn_bank_wise(p_from date, p_to date)
returns table (bank text, last4 text, income bigint, expenses bigint)
language sql stable security invoker set search_path = '' as $$
  select coalesce(a.bank_name, 'Other'), a.last4,
    coalesce(sum(t.amount) filter (where t.direction = 'credit'), 0)::bigint,
    coalesce(sum(t.amount) filter (where t.direction = 'debit'), 0)::bigint
  from public.v_countable_transactions t
  left join public.bank_accounts a on a.id = t.bank_account_id
  where (t.txn_at at time zone 'Asia/Kolkata')::date between p_from and p_to
  group by 1, 2
  order by 4 desc;
$$;

create or replace function public.fn_bill_history(p_bill_type text, p_months int default 6)
returns table (month date, provider text, amount bigint)
language sql stable security invoker set search_path = '' as $$
  select date_trunc('month', bp.paid_at)::date, b.provider, sum(bp.paid_amount)::bigint
  from public.bill_payments bp
  join public.bills b on b.id = bp.bill_id
  where bp.confirmed and bp.deleted_at is null and b.bill_type = p_bill_type
    and bp.paid_at >= date_trunc('month', current_date) - make_interval(months => p_months - 1)
  group by 1, 2
  order by 1;
$$;

create or replace function public.fn_find_refunds(p_days int default 60)
returns table (id uuid, counterparty text, amount bigint, txn_at timestamptz)
language sql stable security invoker set search_path = '' as $$
  select id, counterparty, amount, txn_at
  from public.v_countable_transactions
  where direction = 'credit' and txn_at >= now() - make_interval(days => p_days)
    and (counterparty ilike '%refund%' or description ilike '%refund%' or description ilike '%reversal%')
  order by txn_at desc;
$$;

-- Rate limiting -----------------------------------------------------------------------
-- Fixed-window counter; one atomic statement per request. Server-only.
create or replace function public.consume_rate_limit(p_user uuid, p_bucket text, p_limit int, p_window interval)
returns boolean
language plpgsql security definer set search_path = '' as $$
declare
  w timestamptz := to_timestamp(floor(extract(epoch from now()) / extract(epoch from p_window)) * extract(epoch from p_window));
  n int;
begin
  insert into public.rate_limits as r (user_id, bucket, window_start, hits)
  values (p_user, p_bucket, w, 1)
  on conflict (user_id, bucket, window_start) do update set hits = r.hits + 1
  returning hits into n;
  return n <= p_limit;
end;
$$;
revoke execute on function public.consume_rate_limit(uuid, text, int, interval) from public, anon, authenticated;

-- AI usage today for quota checks (server-side).
create or replace function public.ai_calls_today(p_user uuid, p_task text)
returns int
language sql stable security definer set search_path = '' as $$
  select count(*)::int from public.ai_processing_logs
  where user_id = p_user and task = p_task and outcome <> 'quota'
    and created_at >= date_trunc('day', now() at time zone 'Asia/Kolkata') at time zone 'Asia/Kolkata';
$$;
revoke execute on function public.ai_calls_today(uuid, text) from public, anon, authenticated;

-- Assistant tools are callable by signed-in users only.
revoke execute on all functions in schema public from anon;
