begin;

create table public.creator_growth_campaigns (
  id uuid primary key default gen_random_uuid(),
  creator_id uuid not null references auth.users(id) on delete cascade,
  name text not null check (char_length(name) between 1 and 120),
  campaign_type text not null check (campaign_type in ('product','course','membership','booking')),
  channel text not null check (channel in ('email','whatsapp','multi')),
  objective text not null check (char_length(objective) between 1 and 500),
  audience text not null default 'All customers' check (char_length(audience) <= 160),
  budget_minor bigint not null default 0 check (budget_minor >= 0),
  start_date date,
  end_date date,
  status text not null default 'draft' check (status in ('draft','scheduled','active','paused','archived')),
  subject text,
  content text not null default '' check (char_length(content) <= 12000),
  metrics jsonb not null default '{}'::jsonb check (jsonb_typeof(metrics) = 'object'),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (id, creator_id),
  check (end_date is null or start_date is null or end_date >= start_date)
);
create index creator_growth_campaigns_creator_updated_idx on public.creator_growth_campaigns(creator_id, updated_at desc);
create index creator_growth_campaigns_creator_dates_idx on public.creator_growth_campaigns(creator_id, start_date, end_date);

create table public.creator_growth_email_templates (
  id uuid primary key default gen_random_uuid(),
  creator_id uuid not null references auth.users(id) on delete cascade,
  name text not null check (char_length(name) between 1 and 100),
  subject text not null check (char_length(subject) between 1 and 200),
  body text not null check (char_length(body) between 1 and 12000),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (id, creator_id)
);
create index creator_growth_email_templates_creator_idx on public.creator_growth_email_templates(creator_id, updated_at desc);

create table public.creator_growth_segments (
  id uuid primary key default gen_random_uuid(),
  creator_id uuid not null references auth.users(id) on delete cascade,
  name text not null check (char_length(name) between 1 and 100),
  filters jsonb not null default '{}'::jsonb check (jsonb_typeof(filters) = 'object'),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (id, creator_id)
);
create index creator_growth_segments_creator_idx on public.creator_growth_segments(creator_id, updated_at desc);

create table public.creator_growth_abandoned_checkouts (
  id uuid primary key default gen_random_uuid(),
  creator_id uuid not null references auth.users(id) on delete cascade,
  checkout_reference text not null check (char_length(checkout_reference) between 1 and 200),
  customer_reference text,
  cart_items jsonb not null default '[]'::jsonb check (jsonb_typeof(cart_items) = 'array'),
  total_minor bigint not null check (total_minor >= 0),
  currency text not null check (currency ~ '^[A-Z]{3}$'),
  started_at timestamptz not null,
  abandoned_at timestamptz not null,
  recovered_order_id uuid,
  recovered_at timestamptz,
  created_at timestamptz not null default now(),
  unique (creator_id, checkout_reference),
  check ((recovered_order_id is null) = (recovered_at is null))
);
create index creator_growth_abandoned_creator_time_idx on public.creator_growth_abandoned_checkouts(creator_id, abandoned_at desc);

create table public.creator_growth_workflows (
  id uuid primary key default gen_random_uuid(),
  creator_id uuid not null references auth.users(id) on delete cascade,
  name text not null check (char_length(name) between 1 and 120),
  trigger_type text not null check (trigger_type in ('new_order','repeat_purchase','inactive_customer','abandoned_checkout')),
  conditions jsonb not null default '{}'::jsonb check (jsonb_typeof(conditions) = 'object'),
  actions jsonb not null default '[]'::jsonb check (jsonb_typeof(actions) = 'array'),
  status text not null default 'paused' check (status in ('active','paused')),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (id, creator_id)
);
create index creator_growth_workflows_creator_idx on public.creator_growth_workflows(creator_id, updated_at desc);

create table public.creator_growth_workflow_runs (
  id uuid primary key default gen_random_uuid(),
  workflow_id uuid not null,
  creator_id uuid not null references auth.users(id) on delete cascade,
  idempotency_key text not null check (char_length(idempotency_key) between 16 and 100),
  status text not null check (status in ('completed','failed')),
  result jsonb not null default '{}'::jsonb check (jsonb_typeof(result) = 'object'),
  created_at timestamptz not null default now(),
  constraint creator_growth_runs_workflow_owner_fk foreign key (workflow_id, creator_id)
    references public.creator_growth_workflows(id, creator_id) on delete cascade,
  unique (creator_id, idempotency_key),
  unique (id, creator_id)
);
create index creator_growth_workflow_runs_workflow_created_idx on public.creator_growth_workflow_runs(workflow_id, created_at desc);

create table public.creator_growth_notifications (
  id uuid primary key default gen_random_uuid(),
  creator_id uuid not null references auth.users(id) on delete cascade,
  workflow_run_id uuid not null,
  title text not null check (char_length(title) between 1 and 120),
  message text not null check (char_length(message) between 1 and 500),
  created_at timestamptz not null default now(),
  read_at timestamptz,
  unique (workflow_run_id),
  foreign key (workflow_run_id, creator_id)
    references public.creator_growth_workflow_runs(id, creator_id) on delete cascade
);
create index creator_growth_notifications_creator_created_idx on public.creator_growth_notifications(creator_id, created_at desc);

alter table public.creator_growth_campaigns enable row level security;
alter table public.creator_growth_email_templates enable row level security;
alter table public.creator_growth_segments enable row level security;
alter table public.creator_growth_abandoned_checkouts enable row level security;
alter table public.creator_growth_workflows enable row level security;
alter table public.creator_growth_workflow_runs enable row level security;
alter table public.creator_growth_notifications enable row level security;

revoke all on public.creator_growth_campaigns, public.creator_growth_email_templates, public.creator_growth_segments,
  public.creator_growth_abandoned_checkouts, public.creator_growth_workflows, public.creator_growth_workflow_runs,
  public.creator_growth_notifications from anon, authenticated;
grant select, insert, update, delete on public.creator_growth_campaigns, public.creator_growth_email_templates,
  public.creator_growth_segments, public.creator_growth_workflows to authenticated;
grant select, update (recovered_order_id, recovered_at) on public.creator_growth_abandoned_checkouts to authenticated;
grant select on public.creator_growth_workflow_runs to authenticated;
grant select on public.creator_growth_notifications to authenticated;
grant update (read_at) on public.creator_growth_notifications to authenticated;

drop policy if exists creator_growth_campaigns_owner on public.creator_growth_campaigns;
create policy creator_growth_campaigns_owner on public.creator_growth_campaigns for all to authenticated
  using (creator_id = (select auth.uid())) with check (creator_id = (select auth.uid()));
drop policy if exists creator_growth_templates_owner on public.creator_growth_email_templates;
create policy creator_growth_templates_owner on public.creator_growth_email_templates for all to authenticated
  using (creator_id = (select auth.uid())) with check (creator_id = (select auth.uid()));
drop policy if exists creator_growth_segments_owner on public.creator_growth_segments;
create policy creator_growth_segments_owner on public.creator_growth_segments for all to authenticated
  using (creator_id = (select auth.uid())) with check (creator_id = (select auth.uid()));
drop policy if exists creator_growth_abandoned_owner on public.creator_growth_abandoned_checkouts;
create policy creator_growth_abandoned_owner on public.creator_growth_abandoned_checkouts for select to authenticated
  using (creator_id = (select auth.uid()));
create policy creator_growth_abandoned_recovery_owner on public.creator_growth_abandoned_checkouts for update to authenticated
  using (creator_id = (select auth.uid())) with check (creator_id = (select auth.uid()));
drop policy if exists creator_growth_workflows_owner on public.creator_growth_workflows;
create policy creator_growth_workflows_owner on public.creator_growth_workflows for all to authenticated
  using (creator_id = (select auth.uid())) with check (creator_id = (select auth.uid()));
drop policy if exists creator_growth_runs_owner on public.creator_growth_workflow_runs;
create policy creator_growth_runs_owner on public.creator_growth_workflow_runs for select to authenticated
  using (creator_id = (select auth.uid()));
drop policy if exists creator_growth_notifications_owner on public.creator_growth_notifications;
create policy creator_growth_notifications_owner on public.creator_growth_notifications for select to authenticated
  using (creator_id = (select auth.uid()));
drop policy if exists creator_growth_notifications_read_owner on public.creator_growth_notifications;
create policy creator_growth_notifications_read_owner on public.creator_growth_notifications for update to authenticated
  using (creator_id = (select auth.uid())) with check (creator_id = (select auth.uid()));

create or replace function public.execute_creator_growth_workflow(p_workflow_id uuid, p_idempotency_key text)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_creator_id uuid := auth.uid();
  v_workflow public.creator_growth_workflows%rowtype;
  v_existing public.creator_growth_workflow_runs%rowtype;
  v_run_id uuid;
  v_campaign_id uuid;
  v_notification_id uuid;
  v_results jsonb;
  v_channel text := 'email';
begin
  if v_creator_id is null then raise exception 'authentication_required'; end if;
  if p_idempotency_key is null or char_length(p_idempotency_key) < 16 or char_length(p_idempotency_key) > 100 then
    raise exception 'invalid_idempotency_key';
  end if;

  select * into v_existing from public.creator_growth_workflow_runs
    where creator_id = v_creator_id and idempotency_key = p_idempotency_key;
  if found then
    if v_existing.workflow_id <> p_workflow_id then raise exception 'idempotency_key_conflict'; end if;
    return v_existing.id;
  end if;

  select * into v_workflow from public.creator_growth_workflows
    where id = p_workflow_id and creator_id = v_creator_id and status = 'active' for update;
  if not found then raise exception 'workflow_unavailable'; end if;

  select coalesce(jsonb_agg(jsonb_build_object(
    'type', action_item.value->>'type',
    'status', 'prepared',
    'message', case when action_item.value->>'type' in ('prepare_whatsapp','prepare_email')
      then 'Action recorded for manual follow-up; no message content was generated or sent.' else 'Action recorded.' end
  )), '[]'::jsonb) into v_results
  from jsonb_array_elements(v_workflow.actions) as action_item(value);

  insert into public.creator_growth_workflow_runs(workflow_id, creator_id, idempotency_key, status, result)
  values (v_workflow.id, v_creator_id, p_idempotency_key, 'completed', jsonb_build_object('actions', v_results))
  on conflict (creator_id, idempotency_key) do nothing
  returning id into v_run_id;
  if v_run_id is null then
    select * into v_existing from public.creator_growth_workflow_runs
      where creator_id = v_creator_id and idempotency_key = p_idempotency_key;
    if v_existing.workflow_id <> p_workflow_id then raise exception 'idempotency_key_conflict'; end if;
    return v_existing.id;
  end if;

  if v_workflow.actions @> '[{"type":"create_campaign_draft"}]'::jsonb then
    if v_workflow.actions @> '[{"type":"prepare_whatsapp"}]'::jsonb then v_channel := 'whatsapp'; end if;
    insert into public.creator_growth_campaigns(creator_id, name, campaign_type, channel, objective, audience, status, content)
    values (v_creator_id, left(v_workflow.name || ' campaign draft', 120), 'product', v_channel,
      'Created by workflow test execution', 'Workflow audience', 'draft', 'Review this prepared draft before use.')
    returning id into v_campaign_id;
    update public.creator_growth_workflow_runs
      set result = result || jsonb_build_object('campaignId', v_campaign_id)
      where id = v_run_id and creator_id = v_creator_id;
  end if;

  if v_workflow.actions @> '[{"type":"dashboard_notification"}]'::jsonb then
    insert into public.creator_growth_notifications(creator_id, workflow_run_id, title, message)
    values (v_creator_id, v_run_id, left(v_workflow.name, 120), 'A workflow test completed. No external messages were sent.')
    returning id into v_notification_id;
    update public.creator_growth_workflow_runs
      set result = result || jsonb_build_object('notificationId', v_notification_id)
      where id = v_run_id and creator_id = v_creator_id;
  end if;

  return v_run_id;
end;
$$;
revoke all on function public.execute_creator_growth_workflow(uuid, text) from public, anon;
grant execute on function public.execute_creator_growth_workflow(uuid, text) to authenticated;

commit;
