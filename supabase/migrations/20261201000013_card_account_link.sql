-- Nexora · 0013 · Debit cards linked to their bank account
--
-- A debit card spends from a bank account, and bank SMS usually name the ACCOUNT
-- ("A/c XX4521 debited", UPI transfers) rather than the card. The card form takes the
-- account number; the full number stays in the on-device vault and only its last 4
-- characters are stored here, so alerts that quote the account can be matched to the card.
-- holder_name lets UPI alerts without account digits be matched by bank + name.

alter table public.bank_accounts
  add column if not exists account_last4 text check (account_last4 is null or account_last4 ~ '^[0-9A-Za-z]{4}$'),
  add column if not exists holder_name text check (holder_name is null or char_length(holder_name) between 1 and 60);

create index if not exists bank_accounts_account_last4_idx on public.bank_accounts (user_id, account_last4) where deleted_at is null;
