create table if not exists public.document_analysis_rate_events (
  id bigint generated always as identity primary key,
  lawyer_id bigint not null references public.lawyers(id) on delete cascade,
  created_at timestamptz not null default now()
);

create index if not exists document_analysis_rate_events_lawyer_created_at_idx
  on public.document_analysis_rate_events (lawyer_id, created_at desc);

create index if not exists document_analysis_rate_events_created_at_idx
  on public.document_analysis_rate_events (created_at);

create table if not exists public.document_analysis_runs (
  file_id bigint primary key references public.files(id) on delete cascade,
  lawyer_id bigint not null references public.lawyers(id) on delete cascade,
  status text not null check (
    status in ('processing', 'completed', 'no_text', 'failed_retryable', 'failed_terminal')
  ),
  proposed_count integer not null default 0 check (proposed_count >= 0),
  attempts integer not null default 1 check (attempts > 0),
  lease_token uuid,
  lease_expires_at timestamptz,
  updated_at timestamptz not null default now()
);

revoke all on table public.document_analysis_rate_events from public, anon, authenticated;
revoke all on table public.document_analysis_runs from public, anon, authenticated;

create or replace function public.claim_document_analysis(
  p_lawyer_id bigint,
  p_file_id bigint
)
returns jsonb
language plpgsql
security definer
set search_path = pg_catalog, public
as $$
declare
  v_run public.document_analysis_runs%rowtype;
  v_event_count bigint;
  v_oldest_event timestamptz;
  v_retry_after integer;
  v_lease_token uuid;
  v_lock_key bigint;
begin
  if auth.role() is distinct from 'service_role' then
    raise exception 'document analysis functions are server-only';
  end if;

  if p_lawyer_id is null or p_file_id is null then
    raise exception 'lawyer id and file id are required';
  end if;

  if not exists (
    select 1
    from public.lawyers l
    where l.id = p_lawyer_id
  ) then
    raise exception 'lawyer does not exist';
  end if;

  if not exists (
    select 1
    from public.files f
    join public.lawyers l on l.id = p_lawyer_id
    join public.cases c on c.id = f.related_case and c.firm_id = f.firm_id
    where f.id = p_file_id
      and f.firm_id = l.firm_id
  ) then
    raise exception 'file does not belong to the lawyer firm';
  end if;

  for v_lock_key in
    select lock_key
    from (
      values
        (hashtextextended('analysis:lawyer:' || p_lawyer_id::text, 0)),
        (hashtextextended('analysis:file:' || p_file_id::text, 0))
    ) as lock_keys(lock_key)
    order by lock_key
  loop
    perform pg_advisory_xact_lock(v_lock_key);
  end loop;

  select *
  into v_run
  from public.document_analysis_runs
  where file_id = p_file_id
  for update;

  if found then
    if v_run.status in ('completed', 'no_text') then
      return jsonb_build_object(
        'status', v_run.status,
        'proposed_count', v_run.proposed_count
      );
    end if;

    if v_run.status = 'failed_terminal' then
      return jsonb_build_object('status', 'failed_terminal');
    end if;

    if v_run.status = 'processing' and v_run.lease_expires_at > now() then
      return jsonb_build_object('status', 'processing');
    end if;
  end if;

  delete from public.document_analysis_rate_events
  where created_at <= now() - interval '1 hour';

  select count(*), min(created_at)
  into v_event_count, v_oldest_event
  from public.document_analysis_rate_events
  where lawyer_id = p_lawyer_id
    and created_at > now() - interval '1 hour';

  if v_event_count >= 3 then
    v_retry_after := greatest(
      1,
      ceil(extract(epoch from (v_oldest_event + interval '1 hour' - now())))::integer
    );
    return jsonb_build_object(
      'status', 'rate_limited',
      'retry_after_seconds', v_retry_after
    );
  end if;

  insert into public.document_analysis_rate_events (lawyer_id)
  values (p_lawyer_id);

  v_lease_token := gen_random_uuid();

  insert into public.document_analysis_runs (
    file_id,
    lawyer_id,
    status,
    proposed_count,
    attempts,
    lease_token,
    lease_expires_at,
    updated_at
  )
  values (
    p_file_id,
    p_lawyer_id,
    'processing',
    0,
    1,
    v_lease_token,
    now() + interval '5 minutes',
    now()
  )
  on conflict (file_id) do update
  set lawyer_id = excluded.lawyer_id,
      status = 'processing',
      proposed_count = 0,
      attempts = public.document_analysis_runs.attempts + 1,
      lease_token = excluded.lease_token,
      lease_expires_at = excluded.lease_expires_at,
      updated_at = excluded.updated_at;

  return jsonb_build_object(
    'status', 'claimed',
    'lease_token', v_lease_token
  );
end;
$$;

create or replace function public.complete_document_analysis(
  p_lawyer_id bigint,
  p_file_id bigint,
  p_lease_token uuid,
  p_tasks jsonb,
  p_no_text boolean
)
returns jsonb
language plpgsql
security definer
set search_path = pg_catalog, public
as $$
declare
  v_run public.document_analysis_runs%rowtype;
  v_proposed_count integer := 0;
begin
  if auth.role() is distinct from 'service_role' then
    raise exception 'document analysis functions are server-only';
  end if;

  if p_lawyer_id is null or p_file_id is null or p_lease_token is null
    or p_no_text is null or p_tasks is null
    or jsonb_typeof(p_tasks) <> 'array' then
    raise exception 'invalid document analysis completion data';
  end if;

  if not exists (
    select 1
    from public.lawyers l
    where l.id = p_lawyer_id
      and exists (
        select 1
        from public.files f
        join public.cases c on c.id = f.related_case and c.firm_id = f.firm_id
        where f.id = p_file_id
          and f.firm_id = l.firm_id
      )
  ) then
    raise exception 'file does not belong to the lawyer firm';
  end if;

  select *
  into v_run
  from public.document_analysis_runs
  where file_id = p_file_id
    and lawyer_id = p_lawyer_id
    and status = 'processing'
    and lease_token = p_lease_token
    and lease_expires_at > now()
  for update;

  if not found then
    return jsonb_build_object('status', 'lease_lost');
  end if;

  if p_no_text then
    if jsonb_array_length(p_tasks) <> 0 then
      raise exception 'no-text analysis cannot contain tasks';
    end if;

    update public.document_analysis_runs
    set status = 'no_text',
        proposed_count = 0,
        lease_token = null,
        lease_expires_at = null,
        updated_at = now()
    where file_id = p_file_id;

    return jsonb_build_object('status', 'no_text', 'proposed_count', 0);
  end if;

  insert into public.tasks (
    firm_id,
    case_id,
    source_file_id,
    title,
    description,
    due_date,
    priority,
    source_excerpt,
    confidence,
    status,
    created_by_ai
  )
  select
    f.firm_id,
    f.related_case,
    f.id,
    t.title,
    t.description,
    (jsonb_populate_record(
      null::public.tasks,
      jsonb_build_object('due_date', t.due_date)
    )).due_date,
    (jsonb_populate_record(
      null::public.tasks,
      jsonb_build_object('priority', t.priority)
    )).priority,
    t.source_excerpt,
    (jsonb_populate_record(
      null::public.tasks,
      jsonb_build_object('confidence', t.confidence)
    )).confidence,
    'propuesta',
    true
  from jsonb_to_recordset(p_tasks) as t(
    title text,
    description text,
    due_date text,
    priority text,
    source_excerpt text,
    confidence double precision
  )
  join public.files f on f.id = p_file_id;

  get diagnostics v_proposed_count = row_count;

  update public.document_analysis_runs
  set status = 'completed',
      proposed_count = v_proposed_count,
      lease_token = null,
      lease_expires_at = null,
      updated_at = now()
  where file_id = p_file_id;

  return jsonb_build_object(
    'status', 'completed',
    'proposed_count', v_proposed_count
  );
end;
$$;

create or replace function public.fail_document_analysis(
  p_lawyer_id bigint,
  p_file_id bigint,
  p_lease_token uuid,
  p_retryable boolean
)
returns boolean
language plpgsql
security definer
set search_path = pg_catalog, public
as $$
begin
  if auth.role() is distinct from 'service_role' then
    raise exception 'document analysis functions are server-only';
  end if;

  if p_lawyer_id is null or p_file_id is null or p_lease_token is null
    or p_retryable is null then
    raise exception 'invalid document analysis failure data';
  end if;

  if not exists (
    select 1
    from public.lawyers l
    where l.id = p_lawyer_id
  ) then
    raise exception 'lawyer does not exist';
  end if;

  update public.document_analysis_runs
  set status = case when p_retryable then 'failed_retryable' else 'failed_terminal' end,
      lease_token = null,
      lease_expires_at = null,
      updated_at = now()
  where file_id = p_file_id
    and lawyer_id = p_lawyer_id
    and status = 'processing'
    and lease_token = p_lease_token;

  return found;
end;
$$;

revoke all on function public.claim_document_analysis(bigint, bigint)
  from public, anon, authenticated;
revoke all on function public.complete_document_analysis(bigint, bigint, uuid, jsonb, boolean)
  from public, anon, authenticated;
revoke all on function public.fail_document_analysis(bigint, bigint, uuid, boolean)
  from public, anon, authenticated;

grant execute on function public.claim_document_analysis(bigint, bigint)
  to service_role;
grant execute on function public.complete_document_analysis(bigint, bigint, uuid, jsonb, boolean)
  to service_role;
grant execute on function public.fail_document_analysis(bigint, bigint, uuid, boolean)
  to service_role;
