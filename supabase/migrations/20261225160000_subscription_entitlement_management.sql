begin;

alter table public.platform_subscription_plans
  add column if not exists quarterly_price_minor bigint check (quarterly_price_minor is null or quarterly_price_minor >= 0),
  add column if not exists trial_days integer not null default 0 check (trial_days between 0 and 365),
  add column if not exists promotional_eligible boolean not null default false,
  add column if not exists is_published boolean not null default true,
  add column if not exists archived_at timestamptz,
  add column if not exists version integer not null default 1 check (version > 0),
  add column if not exists entitlements jsonb not null default '{}'::jsonb check (jsonb_typeof(entitlements) = 'object');

alter table public.platform_subscriptions
  add column if not exists trial_ends_at timestamptz,
  add column if not exists paused_at timestamptz,
  add column if not exists scheduled_plan_id uuid references public.platform_subscription_plans(id) on delete set null,
  add column if not exists billing_customer jsonb not null default '{}'::jsonb check (jsonb_typeof(billing_customer) = 'object');

alter table public.platform_billing_records
  add column if not exists invoice_number text,
  add column if not exists line_items jsonb not null default '[]'::jsonb check (jsonb_typeof(line_items) = 'array'),
  add column if not exists tax_minor bigint not null default 0 check (tax_minor >= 0),
  add column if not exists discount_minor bigint not null default 0 check (discount_minor >= 0),
  add column if not exists refunded_minor bigint not null default 0 check (refunded_minor >= 0 and refunded_minor <= amount_minor),
  add column if not exists billing_details jsonb not null default '{}'::jsonb check (jsonb_typeof(billing_details) = 'object');

alter table public.platform_subscriptions drop constraint if exists platform_subscriptions_status_check;
alter table public.platform_subscriptions add constraint platform_subscriptions_status_check
  check (status in ('pending', 'trialing', 'active', 'past_due', 'paused', 'canceled', 'expired'));
alter table public.platform_subscriptions drop constraint if exists platform_subscriptions_billing_interval_check;
alter table public.platform_subscriptions add constraint platform_subscriptions_billing_interval_check
  check (billing_interval in ('free', 'monthly', 'quarterly', 'yearly'));
alter table public.platform_subscription_checkout_attempts drop constraint if exists platform_subscription_checkout_attempts_billing_interval_check;
alter table public.platform_subscription_checkout_attempts add constraint platform_subscription_checkout_attempts_billing_interval_check
  check (billing_interval in ('monthly', 'quarterly', 'yearly'));
alter table public.platform_razorpay_test_plans drop constraint if exists platform_razorpay_test_plans_billing_interval_check;
alter table public.platform_razorpay_test_plans add constraint platform_razorpay_test_plans_billing_interval_check
  check (billing_interval in ('monthly', 'quarterly', 'yearly'));

update public.platform_subscription_plans set quarterly_price_minor = 0 where slug = 'free';
update public.platform_subscription_plans set slug = 'pro', name = 'Pro' where slug = 'professional';
insert into public.platform_subscription_plans (slug, name, description, currency, display_order, monthly_price_minor, quarterly_price_minor, yearly_price_minor, is_published)
values ('enterprise', 'Enterprise', 'A configurable plan for enterprise creator businesses.', 'INR', 4, null, null, null, false)
on conflict (slug) do nothing;

create table public.platform_subscription_plan_versions (
  id uuid primary key default gen_random_uuid(),
  plan_id uuid not null references public.platform_subscription_plans(id) on delete cascade,
  version integer not null check (version > 0),
  snapshot jsonb not null check (jsonb_typeof(snapshot) = 'object'),
  actor_id uuid references auth.users(id) on delete set null,
  change_reason text,
  created_at timestamptz not null default now(),
  unique (plan_id, version)
);

create table public.platform_subscription_audit (
  id uuid primary key default gen_random_uuid(),
  subscription_id uuid references public.platform_subscriptions(id) on delete set null,
  creator_id uuid references auth.users(id) on delete set null,
  actor_id uuid references auth.users(id) on delete set null,
  action text not null check (char_length(action) between 1 and 100),
  reason text,
  source text not null default 'application' check (source in ('application', 'admin', 'provider', 'system')),
  before_state jsonb not null default '{}'::jsonb check (jsonb_typeof(before_state) = 'object'),
  after_state jsonb not null default '{}'::jsonb check (jsonb_typeof(after_state) = 'object'),
  created_at timestamptz not null default now()
);

create table public.platform_entitlement_overrides (
  id uuid primary key default gen_random_uuid(),
  creator_id uuid not null references auth.users(id) on delete cascade,
  entitlement_key text not null check (entitlement_key ~ '^[a-z][a-z0-9_.-]{0,99}$'),
  entitlement_value jsonb not null,
  starts_at timestamptz not null default now(),
  expires_at timestamptz,
  reason text not null check (char_length(btrim(reason)) between 1 and 1000),
  actor_id uuid not null references auth.users(id) on delete restrict,
  created_at timestamptz not null default now(),
  check (expires_at is null or expires_at > starts_at)
);
create index platform_entitlement_overrides_creator_active_idx on public.platform_entitlement_overrides (creator_id, entitlement_key, expires_at);

create table public.platform_usage_events (
  id uuid primary key default gen_random_uuid(),
  creator_id uuid not null references auth.users(id) on delete cascade,
  metric text not null check (metric ~ '^[a-z][a-z0-9_.-]{0,99}$'),
  quantity bigint not null check (quantity > 0),
  idempotency_key text not null check (char_length(idempotency_key) between 8 and 200),
  period_start date not null,
  metadata jsonb not null default '{}'::jsonb check (jsonb_typeof(metadata) = 'object'),
  created_at timestamptz not null default now(),
  unique (creator_id, idempotency_key)
);
create index platform_usage_events_creator_period_idx on public.platform_usage_events (creator_id, metric, period_start desc);

create table public.platform_usage_monthly (
  creator_id uuid not null references auth.users(id) on delete cascade,
  metric text not null,
  period_start date not null,
  quantity bigint not null default 0 check (quantity >= 0),
  updated_at timestamptz not null default now(),
  primary key (creator_id, metric, period_start)
);

create table public.platform_billing_profiles (
  creator_id uuid primary key references auth.users(id) on delete cascade,
  legal_name text,
  email text,
  address jsonb not null default '{}'::jsonb check (jsonb_typeof(address) = 'object'),
  tax_id text,
  updated_at timestamptz not null default now()
);

create unique index if not exists platform_billing_records_invoice_number_uidx
  on public.platform_billing_records (invoice_number) where invoice_number is not null;
create index if not exists platform_billing_records_invoice_lookup_idx
  on public.platform_billing_records (creator_id, invoice_number, created_at desc);

alter table public.platform_subscription_plan_versions enable row level security;
alter table public.platform_subscription_audit enable row level security;
alter table public.platform_entitlement_overrides enable row level security;
alter table public.platform_usage_events enable row level security;
alter table public.platform_usage_monthly enable row level security;
alter table public.platform_billing_profiles enable row level security;
revoke all on public.platform_subscription_plan_versions, public.platform_subscription_audit, public.platform_entitlement_overrides,
  public.platform_usage_events, public.platform_usage_monthly, public.platform_billing_profiles from public, anon, authenticated;
grant select on public.platform_usage_monthly, public.platform_billing_profiles to authenticated;
grant insert, update on public.platform_billing_profiles to authenticated;
grant all on public.platform_subscription_plan_versions, public.platform_subscription_audit, public.platform_entitlement_overrides,
  public.platform_usage_events, public.platform_usage_monthly, public.platform_billing_profiles to service_role;

create policy platform_usage_monthly_creator_read on public.platform_usage_monthly for select to authenticated using (creator_id = (select auth.uid()));
create policy platform_billing_profile_creator_read on public.platform_billing_profiles for select to authenticated using (creator_id = (select auth.uid()));
create policy platform_billing_profile_creator_insert on public.platform_billing_profiles for insert to authenticated with check (creator_id = (select auth.uid()));
create policy platform_billing_profile_creator_update on public.platform_billing_profiles for update to authenticated using (creator_id = (select auth.uid())) with check (creator_id = (select auth.uid()));

create or replace function public.write_platform_subscription_audit()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  insert into public.platform_subscription_audit(subscription_id, creator_id, actor_id, action, source, before_state, after_state)
  values (new.id, new.creator_id, (select auth.uid()),
    case when tg_op = 'INSERT' then 'subscription.created' else 'subscription.updated' end,
    case when (select auth.uid()) is null then 'provider' else 'application' end,
    case when tg_op = 'INSERT' then '{}'::jsonb else pg_catalog.to_jsonb(old) end,
    pg_catalog.to_jsonb(new));
  return new;
end;
$$;
revoke all on function public.write_platform_subscription_audit() from public, anon, authenticated;
create trigger platform_subscriptions_audit_after_write after insert or update on public.platform_subscriptions
for each row execute function public.write_platform_subscription_audit();

create or replace function public.protect_platform_audit_immutability()
returns trigger language plpgsql set search_path = '' as $$
begin raise exception 'platform_audit_is_immutable' using errcode = '55000'; end;
$$;
revoke all on function public.protect_platform_audit_immutability() from public, anon, authenticated;
create trigger platform_subscription_audit_immutable before update or delete on public.platform_subscription_audit
for each row execute function public.protect_platform_audit_immutability();

create or replace function public.bump_platform_subscription_plan_version()
returns trigger language plpgsql set search_path = '' as $$
begin
  if tg_op = 'UPDATE' then new.version := old.version + 1; end if;
  return new;
end;
$$;
revoke all on function public.bump_platform_subscription_plan_version() from public, anon, authenticated;
create trigger platform_subscription_plan_version_before_write before update on public.platform_subscription_plans
for each row execute function public.bump_platform_subscription_plan_version();

create or replace function public.snapshot_platform_subscription_plan()
returns trigger language plpgsql security definer set search_path = '' as $$
declare snapshot_value jsonb;
begin
  snapshot_value := pg_catalog.to_jsonb(new) - 'created_at' - 'updated_at';
  insert into public.platform_subscription_plan_versions(plan_id, version, snapshot, actor_id)
  values (new.id, new.version, snapshot_value, (select auth.uid()));
  return new;
end;
$$;
revoke all on function public.snapshot_platform_subscription_plan() from public, anon, authenticated;
create trigger platform_subscription_plan_snapshot_after_write after insert or update on public.platform_subscription_plans
for each row execute function public.snapshot_platform_subscription_plan();

create or replace function public.begin_platform_subscription_checkout(
  p_creator_id uuid,
  p_plan_id uuid,
  p_billing_interval text,
  p_provider_plan_id text
)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  plan_row public.platform_subscription_plans%rowtype;
  amount_value bigint;
  existing_attempt public.platform_subscription_checkout_attempts%rowtype;
  attempt_id_value uuid;
begin
  if p_creator_id is null or p_plan_id is null
    or p_billing_interval not in ('monthly', 'quarterly', 'yearly')
    or p_provider_plan_id is null or p_provider_plan_id !~ '^plan_[A-Za-z0-9]+$' then
    raise exception 'invalid_platform_checkout_input' using errcode = '22023';
  end if;
  perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended(p_creator_id::text || ':platform-checkout', 0));
  select p.* into plan_row from public.platform_subscription_plans p
  where p.id = p_plan_id and p.is_active and p.is_published and p.archived_at is null and p.slug <> 'free';
  if not found then raise exception 'platform_plan_unavailable' using errcode = '22023'; end if;
  amount_value := case p_billing_interval when 'monthly' then plan_row.monthly_price_minor
    when 'quarterly' then plan_row.quarterly_price_minor else plan_row.yearly_price_minor end;
  if amount_value is null or amount_value <= 0 or plan_row.currency !~ '^[A-Z]{3}$' then
    raise exception 'platform_plan_price_unavailable' using errcode = '22023';
  end if;
  if not exists (select 1 from public.platform_razorpay_test_plans rp where rp.platform_plan_id = p_plan_id
    and rp.billing_interval = p_billing_interval and rp.provider_plan_id = p_provider_plan_id
    and rp.amount_minor = amount_value and rp.currency = plan_row.currency) then
    raise exception 'platform_provider_plan_mismatch' using errcode = '23514';
  end if;
  if exists (select 1 from public.platform_subscriptions s join public.platform_subscription_plans p on p.id = s.plan_id
    where s.creator_id = p_creator_id and p.slug <> 'free'
    and s.status in ('pending', 'trialing', 'active', 'past_due', 'paused')
    and (s.current_period_end is null or s.current_period_end > pg_catalog.now())) then
    raise exception 'platform_paid_subscription_already_current' using errcode = '23505';
  end if;
  select a.* into existing_attempt from public.platform_subscription_checkout_attempts a
  where a.creator_id = p_creator_id and a.status in ('creating', 'created', 'authenticated')
  order by a.created_at desc limit 1 for update;
  if found then
    if existing_attempt.plan_id <> p_plan_id or existing_attempt.billing_interval <> p_billing_interval
      or existing_attempt.amount_minor <> amount_value or existing_attempt.currency <> plan_row.currency
      or existing_attempt.provider_plan_id <> p_provider_plan_id then
      raise exception 'platform_checkout_already_in_progress' using errcode = '23505';
    end if;
    return pg_catalog.jsonb_build_object('attempt_id', existing_attempt.id,
      'provider_subscription_id', existing_attempt.provider_subscription_id, 'amount_minor', existing_attempt.amount_minor,
      'currency', existing_attempt.currency, 'status', existing_attempt.status, 'should_create', false);
  end if;
  insert into public.platform_subscription_checkout_attempts
    (creator_id, plan_id, billing_interval, provider_plan_id, amount_minor, currency, status)
  values (p_creator_id, p_plan_id, p_billing_interval, p_provider_plan_id, amount_value, plan_row.currency, 'creating')
  returning id into attempt_id_value;
  return pg_catalog.jsonb_build_object('attempt_id', attempt_id_value, 'provider_subscription_id', null,
    'amount_minor', amount_value, 'currency', plan_row.currency, 'status', 'creating', 'should_create', true);
end;
$$;
revoke all on function public.begin_platform_subscription_checkout(uuid,uuid,text,text) from public, anon, authenticated;
grant execute on function public.begin_platform_subscription_checkout(uuid,uuid,text,text) to service_role;

create or replace function public.get_platform_entitlements()
returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare creator_id_value uuid := (select auth.uid()); plan_value jsonb; override_row record;
begin
  if creator_id_value is null then raise exception 'authentication_required' using errcode = '28000'; end if;
  select pg_catalog.to_jsonb(p) into plan_value
  from public.platform_subscriptions s join public.platform_subscription_plans p on p.id = s.plan_id
  where s.creator_id = creator_id_value and s.status in ('trialing','active','past_due','paused')
  order by s.created_at desc limit 1;
  if plan_value is null then select pg_catalog.to_jsonb(p) into plan_value from public.platform_subscription_plans p where p.slug = 'free'; end if;
  if plan_value is null then raise exception 'platform_free_plan_missing'; end if;
  plan_value := plan_value || coalesce(plan_value->'entitlements', '{}'::jsonb);
  for override_row in
    select entitlement_key, entitlement_value from public.platform_entitlement_overrides
    where creator_id = creator_id_value and starts_at <= now() and (expires_at is null or expires_at > now())
    order by created_at
  loop plan_value := pg_catalog.jsonb_set(plan_value, array[override_row.entitlement_key], override_row.entitlement_value, true); end loop;
  return plan_value;
end;
$$;
revoke all on function public.get_platform_entitlements() from public, anon;
grant execute on function public.get_platform_entitlements() to authenticated;

create or replace function public.record_platform_usage(p_metric text, p_quantity bigint, p_idempotency_key text, p_metadata jsonb default '{}'::jsonb)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare creator_id_value uuid := (select auth.uid()); month_value date := pg_catalog.date_trunc('month', now())::date; inserted_id uuid; new_total bigint; limit_value bigint; entitlements_value jsonb;
begin
  if creator_id_value is null then raise exception 'authentication_required' using errcode = '28000'; end if;
  if p_metric is null or p_metric !~ '^[a-z][a-z0-9_.-]{0,99}$' or p_quantity is null or p_quantity < 1
    or p_quantity > 1000000 or p_idempotency_key is null or char_length(p_idempotency_key) not between 8 and 200
    or p_metadata is null or jsonb_typeof(p_metadata) <> 'object' then
    raise exception 'invalid_platform_usage_input' using errcode = '22023';
  end if;
  insert into public.platform_usage_events(creator_id, metric, quantity, idempotency_key, period_start, metadata)
  values (creator_id_value, p_metric, p_quantity, p_idempotency_key, month_value, p_metadata)
  on conflict (creator_id, idempotency_key) do nothing returning id into inserted_id;
  if inserted_id is null then
    select quantity into new_total from public.platform_usage_monthly where creator_id = creator_id_value and metric = p_metric and period_start = month_value;
    return pg_catalog.jsonb_build_object('duplicate', true, 'used', coalesce(new_total, 0));
  end if;
  insert into public.platform_usage_monthly(creator_id, metric, period_start, quantity)
  values (creator_id_value, p_metric, month_value, p_quantity)
  on conflict (creator_id, metric, period_start) do update set quantity = public.platform_usage_monthly.quantity + excluded.quantity, updated_at = now()
  returning quantity into new_total;
  entitlements_value := public.get_platform_entitlements();
  limit_value := nullif(entitlements_value->>(p_metric || '_monthly_limit'), '')::bigint;
  if limit_value is not null and new_total > limit_value then
    raise exception 'platform_usage_limit_reached' using errcode = '23514', detail = p_metric;
  end if;
  return pg_catalog.jsonb_build_object('duplicate', false, 'used', new_total, 'limit', limit_value);
end;
$$;
revoke all on function public.record_platform_usage(text,bigint,text,jsonb) from public, anon;
grant execute on function public.record_platform_usage(text,bigint,text,jsonb) to authenticated;

commit;
