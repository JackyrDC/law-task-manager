create table if not exists public.document_upload_rate_events (
  id bigint generated always as identity primary key,
  lawyer_id bigint not null,
  ip_hash text not null,
  created_at timestamptz not null default now()
);

create index if not exists document_upload_rate_events_lawyer_created_at_idx
  on public.document_upload_rate_events (lawyer_id, created_at desc);

create index if not exists document_upload_rate_events_ip_created_at_idx
  on public.document_upload_rate_events (ip_hash, created_at desc);

revoke all on table public.document_upload_rate_events from anon, authenticated;

drop policy if exists "block_client_uploads_to_cases_files" on storage.objects;

create policy "block_client_uploads_to_cases_files"
  on storage.objects
  as restrictive
  for insert
  to anon, authenticated
  with check (bucket_id <> 'cases_files');

create or replace function public.try_consume_document_upload_rate_limit(
  p_lawyer_id bigint,
  p_ip_hash text
)
returns boolean
language plpgsql
security definer
set search_path = pg_catalog, public
as $$
declare
  v_lock_key bigint;
begin
  if p_lawyer_id is null or p_ip_hash is null or p_ip_hash = '' then
    raise exception 'lawyer id and IP hash are required';
  end if;

  if not exists (
    select 1
    from public.lawyers
    where id = p_lawyer_id
      and user_id = auth.uid()
  ) then
    raise exception 'lawyer does not belong to the authenticated user';
  end if;

  for v_lock_key in
    select lock_key
    from (
      values
        (hashtextextended('lawyer:' || p_lawyer_id::text, 0)),
        (hashtextextended('ip:' || p_ip_hash, 0))
    ) as lock_keys(lock_key)
    order by lock_key
  loop
    perform pg_advisory_xact_lock(v_lock_key);
  end loop;

  delete from public.document_upload_rate_events
  where created_at <= now() - interval '1 hour';

  if (
    select count(*)
    from public.document_upload_rate_events
    where lawyer_id = p_lawyer_id
      and created_at > now() - interval '1 hour'
  ) >= 3 or (
    select count(*)
    from public.document_upload_rate_events
    where ip_hash = p_ip_hash
      and created_at > now() - interval '1 hour'
  ) >= 3 then
    return false;
  end if;

  insert into public.document_upload_rate_events (lawyer_id, ip_hash)
  values (p_lawyer_id, p_ip_hash);

  return true;
end;
$$;

revoke all on function public.try_consume_document_upload_rate_limit(bigint, text)
  from public, anon, authenticated;
grant execute on function public.try_consume_document_upload_rate_limit(bigint, text)
  to authenticated;
