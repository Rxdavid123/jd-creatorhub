begin;

create table if not exists public.platform_admin_audit_logs (
  id uuid primary key default gen_random_uuid(),
  actor_id uuid not null references auth.users(id) on delete restrict,
  action text not null check (char_length(action) between 1 and 80),
  target_type text not null check (char_length(target_type) between 1 and 60),
  target_id text check (target_id is null or char_length(target_id) <= 200),
  reason text not null check (char_length(btrim(reason)) between 3 and 1000),
  details jsonb not null default '{}'::jsonb check (jsonb_typeof(details) = 'object'),
  created_at timestamptz not null default now()
);
create index if not exists platform_admin_audit_logs_created_idx on public.platform_admin_audit_logs (created_at desc);
create index if not exists platform_admin_audit_logs_actor_idx on public.platform_admin_audit_logs (actor_id, created_at desc);
alter table public.platform_admin_audit_logs enable row level security;
revoke all on public.platform_admin_audit_logs from public, anon, authenticated;
grant select on public.platform_admin_audit_logs to authenticated;
grant all on public.platform_admin_audit_logs to service_role;
create policy platform_admin_audit_read on public.platform_admin_audit_logs
  for select to authenticated using (public.is_platform_super_admin());

create table if not exists public.platform_admin_tickets (
  id uuid primary key default gen_random_uuid(),
  created_by uuid not null references auth.users(id) on delete restrict,
  subject text not null check (char_length(btrim(subject)) between 3 and 180),
  description text not null check (char_length(btrim(description)) between 3 and 5000),
  category text not null check (category in ('support', 'creator_complaint', 'user_report', 'service_dispute', 'collaboration_dispute')),
  priority text not null default 'normal' check (priority in ('low', 'normal', 'high', 'urgent')),
  status text not null default 'open' check (status in ('open', 'in_progress', 'waiting', 'resolved', 'closed')),
  assigned_to uuid references auth.users(id) on delete set null,
  internal_notes text not null default '' check (char_length(internal_notes) <= 5000),
  resolution text check (resolution is null or char_length(resolution) <= 3000),
  resolved_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index if not exists platform_admin_tickets_status_created_idx on public.platform_admin_tickets (status, created_at desc);
create index if not exists platform_admin_tickets_priority_status_idx on public.platform_admin_tickets (priority, status);
alter table public.platform_admin_tickets enable row level security;
revoke all on public.platform_admin_tickets from public, anon, authenticated;
grant select, insert, update on public.platform_admin_tickets to authenticated;
grant all on public.platform_admin_tickets to service_role;
create policy platform_admin_tickets_read on public.platform_admin_tickets
  for select to authenticated using (public.is_platform_super_admin());
create policy platform_admin_tickets_insert on public.platform_admin_tickets
  for insert to authenticated with check (public.is_platform_super_admin() and created_by = (select auth.uid()));
create policy platform_admin_tickets_update on public.platform_admin_tickets
  for update to authenticated using (public.is_platform_super_admin()) with check (public.is_platform_super_admin());

create table if not exists public.platform_admin_incidents (
  id uuid primary key default gen_random_uuid(),
  created_by uuid not null references auth.users(id) on delete restrict,
  title text not null check (char_length(btrim(title)) between 3 and 180),
  summary text not null check (char_length(btrim(summary)) between 3 and 3000),
  severity text not null check (severity in ('low', 'medium', 'high', 'critical')),
  status text not null default 'investigating' check (status in ('investigating', 'identified', 'monitoring', 'resolved')),
  started_at timestamptz not null default now(),
  resolved_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index if not exists platform_admin_incidents_status_started_idx on public.platform_admin_incidents (status, started_at desc);
alter table public.platform_admin_incidents enable row level security;
revoke all on public.platform_admin_incidents from public, anon, authenticated;
grant select, insert, update on public.platform_admin_incidents to authenticated;
grant all on public.platform_admin_incidents to service_role;
create policy platform_admin_incidents_admin_all on public.platform_admin_incidents
  for all to authenticated using (public.is_platform_super_admin()) with check (public.is_platform_super_admin() and created_by = (select auth.uid()));

create table if not exists public.platform_admin_rate_limits (
  bucket_key text primary key check (char_length(bucket_key) between 1 and 160),
  window_started_at timestamptz not null,
  request_count integer not null check (request_count >= 0)
);
alter table public.platform_admin_rate_limits enable row level security;
revoke all on public.platform_admin_rate_limits from public, anon, authenticated;
grant all on public.platform_admin_rate_limits to service_role;

create or replace function public.consume_platform_admin_rate_limit(p_bucket_key text, p_limit integer, p_window_seconds integer)
returns boolean
language plpgsql
security definer
set search_path = ''
as $$
declare
  allowed boolean;
begin
  if p_bucket_key is null or char_length(p_bucket_key) > 160 or p_limit < 1 or p_window_seconds < 1 then
    return false;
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

create trigger platform_admin_tickets_updated_at before update on public.platform_admin_tickets
  for each row execute function public.set_platform_subscription_updated_at();
create trigger platform_admin_incidents_updated_at before update on public.platform_admin_incidents
  for each row execute function public.set_platform_subscription_updated_at();

commit;
