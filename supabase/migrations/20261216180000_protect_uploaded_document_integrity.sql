drop policy if exists "block_client_updates_cases_files" on storage.objects;

create policy "block_client_updates_cases_files"
  on storage.objects
  as restrictive
  for update
  to anon, authenticated
  using (bucket_id <> 'cases_files')
  with check (bucket_id <> 'cases_files');
