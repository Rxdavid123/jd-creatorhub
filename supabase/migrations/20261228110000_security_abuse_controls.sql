begin;

create index if not exists platform_admin_rate_limits_window_started_idx
  on public.platform_admin_rate_limits (window_started_at);

create or replace function public.consume_platform_admin_rate_limit(p_bucket_key text, p_limit integer, p_window_seconds integer)
returns boolean
language plpgsql
security definer
set search_path = ''
as $$
declare
  allowed boolean;
begin
  if p_bucket_key is null or char_length(p_bucket_key) > 160 or p_limit is null or p_limit < 1 or p_window_seconds is null or p_window_seconds < 1 then
    return false;
  end if;

  if pg_catalog.mod(pg_catalog.abs(pg_catalog.hashtext(p_bucket_key)::bigint), 64) = 0 then
    with stale_buckets as (
      select bucket_key
      from public.platform_admin_rate_limits
      where window_started_at < pg_catalog.now() - interval '1 day'
      order by window_started_at
      limit 500
    )
    delete from public.platform_admin_rate_limits as limits
    using stale_buckets
    where limits.bucket_key = stale_buckets.bucket_key;
  end if;

  insert into public.platform_admin_rate_limits(bucket_key, window_started_at, request_count)
  values (p_bucket_key, pg_catalog.now(), 1)
  on conflict (bucket_key) do update
    set window_started_at = case
          when public.platform_admin_rate_limits.window_started_at <= pg_catalog.now() - (p_window_seconds * interval '1 second') then pg_catalog.now()
          else public.platform_admin_rate_limits.window_started_at end,
        request_count = case
          when public.platform_admin_rate_limits.window_started_at <= pg_catalog.now() - (p_window_seconds * interval '1 second') then 1
          else public.platform_admin_rate_limits.request_count + 1 end
  returning request_count <= p_limit into allowed;
  return allowed;
end;
$$;
revoke all on function public.consume_platform_admin_rate_limit(text, integer, integer) from public, anon, authenticated;
grant execute on function public.consume_platform_admin_rate_limit(text, integer, integer) to service_role;

create or replace function public.create_platform_admin_ticket_with_audit(
  p_actor_id uuid,
  p_subject text,
  p_description text,
  p_category text,
  p_priority text
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_ticket public.platform_admin_tickets%rowtype;
begin
  if p_actor_id is null
    or p_subject is null or char_length(btrim(p_subject)) not between 3 and 180
    or p_description is null or char_length(btrim(p_description)) not between 3 and 5000
    or p_category not in ('support', 'creator_complaint', 'user_report', 'service_dispute', 'collaboration_dispute')
    or p_priority not in ('low', 'normal', 'high', 'urgent') then
    raise exception 'invalid_ticket_input';
  end if;

  insert into public.platform_admin_tickets(created_by, subject, description, category, priority)
  values (p_actor_id, p_subject, p_description, p_category, p_priority)
  returning * into v_ticket;

  insert into public.platform_admin_audit_logs(actor_id, action, target_type, target_id, reason)
  values (p_actor_id, 'ticket.created', 'support_ticket', v_ticket.id::text, 'Created ticket: ' || p_subject);

  return pg_catalog.to_jsonb(v_ticket);
end;
$$;
revoke all on function public.create_platform_admin_ticket_with_audit(uuid, text, text, text, text) from public, anon, authenticated;
grant execute on function public.create_platform_admin_ticket_with_audit(uuid, text, text, text, text) to service_role;

create or replace function public.update_platform_admin_ticket_with_audit(
  p_actor_id uuid,
  p_ticket_id uuid,
  p_changes jsonb,
  p_reason text
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_ticket public.platform_admin_tickets%rowtype;
begin
  if p_actor_id is null or p_ticket_id is null
    or p_reason is null or char_length(btrim(p_reason)) not between 3 and 1000
    or p_changes is null or pg_catalog.jsonb_typeof(p_changes) <> 'object' or p_changes = '{}'::jsonb then
    raise exception 'invalid_ticket_update';
  end if;

  if exists (
    select 1 from pg_catalog.jsonb_object_keys(p_changes) as supplied(key)
    where supplied.key not in ('status', 'priority', 'internal_notes', 'resolution')
  ) then
    raise exception 'invalid_ticket_update_fields';
  end if;
  if p_changes ? 'status' and (
    pg_catalog.jsonb_typeof(p_changes->'status') <> 'string'
    or p_changes->>'status' not in ('open', 'in_progress', 'waiting', 'resolved', 'closed')
  ) then
    raise exception 'invalid_ticket_status';
  end if;
  if p_changes ? 'priority' and (
    pg_catalog.jsonb_typeof(p_changes->'priority') <> 'string'
    or p_changes->>'priority' not in ('low', 'normal', 'high', 'urgent')
  ) then
    raise exception 'invalid_ticket_priority';
  end if;
  if p_changes ? 'internal_notes' and (
    pg_catalog.jsonb_typeof(p_changes->'internal_notes') <> 'string'
    or pg_catalog.char_length(p_changes->>'internal_notes') > 5000
  ) then
    raise exception 'invalid_ticket_notes';
  end if;
  if p_changes ? 'resolution' and (
    pg_catalog.jsonb_typeof(p_changes->'resolution') <> 'string'
    or pg_catalog.char_length(p_changes->>'resolution') > 3000
  ) then
    raise exception 'invalid_ticket_resolution';
  end if;

  update public.platform_admin_tickets as tickets
  set status = case when p_changes ? 'status' then p_changes->>'status' else tickets.status end,
      priority = case when p_changes ? 'priority' then p_changes->>'priority' else tickets.priority end,
      internal_notes = case when p_changes ? 'internal_notes' then p_changes->>'internal_notes' else tickets.internal_notes end,
      resolution = case when p_changes ? 'resolution' then p_changes->>'resolution' else tickets.resolution end,
      resolved_at = case
        when p_changes ? 'status' and p_changes->>'status' in ('resolved', 'closed') then pg_catalog.now()
        when p_changes ? 'status' then null
        else tickets.resolved_at
      end
  where tickets.id = p_ticket_id
  returning tickets.* into v_ticket;

  if not found then return null; end if;

  insert into public.platform_admin_audit_logs(actor_id, action, target_type, target_id, reason, details)
  values (
    p_actor_id,
    'ticket.updated',
    'support_ticket',
    p_ticket_id::text,
    btrim(p_reason),
    pg_catalog.jsonb_build_object(
      'changedFields', (select pg_catalog.jsonb_agg(key order by key) from pg_catalog.jsonb_object_keys(p_changes) as fields(key))
    )
  );

  return pg_catalog.to_jsonb(v_ticket);
end;
$$;
revoke all on function public.update_platform_admin_ticket_with_audit(uuid, uuid, jsonb, text) from public, anon, authenticated;
grant execute on function public.update_platform_admin_ticket_with_audit(uuid, uuid, jsonb, text) to service_role;

commit;
