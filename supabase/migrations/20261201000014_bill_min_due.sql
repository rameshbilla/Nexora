-- Nexora · 0014 · Minimum amount due on bills
--
-- Credit card statements (read from SMS / email) become bills of type 'credit_card' with the
-- total due as expected_amount. The minimum due is kept too, so reminders and the bill screen
-- can show "Total ₹12,345 · Minimum ₹620".

alter table public.bills
  add column if not exists min_due bigint check (min_due is null or (min_due >= 0 and min_due <= expected_amount));
