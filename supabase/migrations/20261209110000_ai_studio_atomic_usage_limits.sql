create table if not exists public.ai_studio_usage_reservations (
  id uuid primary key default gen_random_uuid(),
  creator_id uuid not null references auth.users(id) on delete cascade,
  reserved_at timestamptz not null default now()
);

create index if not exists ai_studio_usage_reservations_creator_reserved_idx
  on public.ai_studio_usage_reservations (creator_id, reserved_at desc);

alter table public.ai_studio_usage_reservations enable row level security;

-- Reservations are written only by reserve_ai_studio_generation (security definer).
-- No policies and no grants for anon or authenticated: browser clients cannot read or change them.
revoke all on public.ai_studio_usage_reservations from anon, authenticated;

create or replace function public.reserve_ai_studio_generation(
  p_creator_id uuid,
  p_per_minute integer,
  p_per_day integer
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_now timestamptz;
  v_minute_count integer;
  v_day_count integer;
  v_oldest_reservation timestamptz;
begin
  if p_creator_id is null
    or p_per_minute is null or p_per_minute < 1 or p_per_minute > 1000
    or p_per_day is null or p_per_day < 1 or p_per_day > 10000 then
    raise exception 'invalid AI Studio limit request' using errcode = '22023';
  end if;

  -- Serializes every reservation for one creator. Concurrent requests wait here, then count
  -- the rows the previous request committed, so simultaneous calls cannot all pass the check.
  perform pg_advisory_xact_lock(hashtextextended('ai_studio_usage:' || p_creator_id::text, 0));

  v_now := clock_timestamp();

  delete from public.ai_studio_usage_reservations
  where creator_id = p_creator_id
    and reserved_at < v_now - interval '24 hours';

  select
    count(*) filter (where reserved_at > v_now - interval '1 minute'),
    count(*),
    min(reserved_at)
  into v_minute_count, v_day_count, v_oldest_reservation
  from public.ai_studio_usage_reservations
  where creator_id = p_creator_id;

  if v_minute_count >= p_per_minute then
    return jsonb_build_object('allowed', false, 'retryAfterSeconds', 60);
  end if;

  if v_day_count >= p_per_day then
    return jsonb_build_object(
      'allowed', false,
      'retryAfterSeconds',
      greatest(1, ceil(extract(epoch from (v_oldest_reservation + interval '24 hours' - v_now)))::integer)
    );
  end if;

  insert into public.ai_studio_usage_reservations (creator_id, reserved_at)
  values (p_creator_id, v_now);

  return jsonb_build_object('allowed', true);
end;
$$;

revoke all on function public.reserve_ai_studio_generation(uuid, integer, integer) from public, anon, authenticated;
grant execute on function public.reserve_ai_studio_generation(uuid, integer, integer) to service_role;
