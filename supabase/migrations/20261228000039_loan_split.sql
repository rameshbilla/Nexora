-- Split a loan between people: who shares the EMI, how, and what each has paid the user back.
--
-- * One nullable JSON column on the loan, written as a whole, so shares can never be half saved.
--   Existing row security, grants, realtime and the data export already cover it.
-- * Shape: { method, from, people: [{ id, name, self, weight }], payments: [{ id, person_id, paid_on, amount }] }
-- * Additive: null (not split) for every existing loan.

alter table public.loans add column if not exists split jsonb;

alter table public.loans drop constraint if exists loans_split_shape;
alter table public.loans add constraint loans_split_shape check (
  split is null or coalesce(
    jsonb_typeof(split) = 'object'
    and split ->> 'method' in ('equal', 'percent', 'amount')
    and jsonb_typeof(split -> 'people') = 'array'
    and jsonb_typeof(split -> 'payments') = 'array'
    and char_length(split::text) <= 200000,
    false)
);

-- The API sees the new column straight away.
notify pgrst, 'reload schema';
