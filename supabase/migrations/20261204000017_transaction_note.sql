-- The user's own comment on a transaction ("Rent for Dec", "Paid back to Susmitha").
alter table public.transactions add column if not exists note text check (note is null or char_length(note) <= 1000);
