-- Nexora · 0005 · private storage buckets
-- Every object path is `{user_id}/{uuid}.{ext}`. Policies compare the first folder to auth.uid().
-- Clients read files only through 60-second signed URLs.

insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types) values
  ('policy-documents',   'policy-documents',   false, 15728640, array['application/pdf', 'image/jpeg', 'image/png']),
  ('bills-and-receipts', 'bills-and-receipts', false, 10485760, array['application/pdf', 'image/jpeg', 'image/png']),
  ('bank-statements',    'bank-statements',    false, 20971520, array['application/pdf', 'text/csv']),
  ('personal-documents', 'personal-documents', false, 15728640, array['application/pdf', 'image/jpeg', 'image/png']),
  ('profile-images',     'profile-images',     false,  2097152, array['image/jpeg', 'image/png', 'image/webp']),
  ('exports',            'exports',            false, 104857600, array['application/zip'])
on conflict (id) do nothing;

create policy "owner read" on storage.objects for select to authenticated
  using (bucket_id in ('policy-documents', 'bills-and-receipts', 'bank-statements', 'personal-documents', 'profile-images', 'exports')
         and (storage.foldername(name))[1] = (select auth.uid())::text);

-- Users upload into their own folder; never into `exports` (server-generated).
create policy "owner insert" on storage.objects for insert to authenticated
  with check (bucket_id in ('policy-documents', 'bills-and-receipts', 'bank-statements', 'personal-documents', 'profile-images')
              and (storage.foldername(name))[1] = (select auth.uid())::text);

create policy "owner delete" on storage.objects for delete to authenticated
  using (bucket_id in ('policy-documents', 'bills-and-receipts', 'bank-statements', 'personal-documents', 'profile-images')
         and (storage.foldername(name))[1] = (select auth.uid())::text);
-- No UPDATE policy: files are immutable; replace by delete + upload.
