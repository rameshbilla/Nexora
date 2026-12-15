-- Nexora · 0026 · Admin Console: fix admin_redact for non-object values
--
-- admin_redact() removed secret keys with `jsonb - text[]`, which only works on JSON objects.
-- On every admin *create* there is no "before" row, so it received JSON null and raised
-- "cannot delete from scalar", which rolled back the create (and its audit record).
-- Found by supabase/tests/admin_console.test.sql. Behaviour for objects is unchanged.

create or replace function public.admin_redact(p jsonb)
returns jsonb language sql immutable set search_path = '' as $$
  select case
    when p is null or jsonb_typeof(p) = 'null' then null
    when jsonb_typeof(p) <> 'object' then p
    else p - array['password_hash', 'totp_secret_enc', 'totp_pending_enc', 'token_hash', 'totp_last_step']
  end;
$$;
