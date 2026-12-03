begin;

create table public.platform_subscription_plans (
  id uuid primary key default gen_random_uuid(),
  slug text not null unique check (slug ~ '^[a-z0-9]+(?:-[a-z0-9]+)*$'),
  name text not null check (char_length(btrim(name)) between 1 and 100),
  description text not null default '' check (char_length(description) <= 2000),
  monthly_price_minor bigint check (monthly_price_minor is null or monthly_price_minor >= 0),
  yearly_price_minor bigint check (yearly_price_minor is null or yearly_price_minor >= 0),
  currency text not null default 'INR' check (currency ~ '^[A-Z]{3}$'),
  max_products integer check (max_products is null or max_products >= 0),
  max_courses integer check (max_courses is null or max_courses >= 0),
  max_booking_services integer check (max_booking_services is null or max_booking_services >= 0),
  max_membership_plans integer check (max_membership_plans is null or max_membership_plans >= 0),
  max_storage_bytes bigint check (max_storage_bytes is null or max_storage_bytes >= 0),
  storefront_custom_domain boolean,
  storefront_analytics boolean,
  storefront_remove_branding boolean,
  memberships_enabled boolean,
  membership_analytics boolean,
  is_active boolean not null default true,
  display_order integer not null default 0,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  check (slug <> 'free' or (is_active = true and monthly_price_minor = 0 and yearly_price_minor = 0))
);

create table public.platform_subscriptions (
  id uuid primary key default gen_random_uuid(),
  creator_id uuid not null references auth.users(id) on delete cascade,
  plan_id uuid not null references public.platform_subscription_plans(id) on delete restrict,
  status text not null default 'active' check (status in ('pending', 'trialing', 'active', 'past_due', 'canceled', 'expired')),
  billing_interval text not null default 'free' check (billing_interval in ('free', 'monthly', 'yearly')),
  billing_provider text,
  provider_subscription_id text,
  started_at timestamptz not null default now(),
  current_period_start timestamptz not null default now(),
  current_period_end timestamptz,
  cancel_at_period_end boolean not null default false,
  canceled_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  check (current_period_end is null or current_period_end > current_period_start),
  check (billing_interval <> 'free' or plan_id is not null)
);

create unique index platform_subscriptions_one_current_per_creator_idx
  on public.platform_subscriptions (creator_id)
  where status in ('pending', 'trialing', 'active', 'past_due');
create index platform_subscriptions_creator_status_idx
  on public.platform_subscriptions (creator_id, status, created_at desc);
create index platform_subscriptions_plan_status_idx
  on public.platform_subscriptions (plan_id, status);

create table public.platform_billing_records (
  id uuid primary key default gen_random_uuid(),
  creator_id uuid not null references auth.users(id) on delete cascade,
  subscription_id uuid references public.platform_subscriptions(id) on delete set null,
  invoice_reference text,
  payment_reference text,
  amount_minor bigint not null check (amount_minor >= 0),
  currency text not null check (currency ~ '^[A-Z]{3}$'),
  status text not null check (status in ('pending', 'paid', 'failed', 'refunded', 'void')),
  billing_period_start timestamptz,
  billing_period_end timestamptz,
  invoice_url text check (invoice_url is null or invoice_url ~* '^https://'),
  metadata jsonb not null default '{}'::jsonb check (jsonb_typeof(metadata) = 'object'),
  created_at timestamptz not null default now(),
  check (billing_period_end is null or billing_period_start is null or billing_period_end > billing_period_start)
);
create index platform_billing_records_creator_created_idx
  on public.platform_billing_records (creator_id, created_at desc);
create index platform_billing_records_subscription_idx
  on public.platform_billing_records (subscription_id, created_at desc);
create index platform_billing_records_status_idx
  on public.platform_billing_records (status, created_at desc);

create table public.platform_subscription_change_requests (
  id uuid primary key default gen_random_uuid(),
  creator_id uuid not null references auth.users(id) on delete cascade,
  current_plan_id uuid references public.platform_subscription_plans(id) on delete set null,
  target_plan_id uuid references public.platform_subscription_plans(id) on delete set null,
  change_type text not null check (change_type in ('plan_change', 'cancel')),
  status text not null default 'pending' check (status in ('pending', 'reviewed', 'declined', 'withdrawn')),
  creator_note text check (creator_note is null or char_length(creator_note) <= 1000),
  reviewed_at timestamptz,
  reviewed_by uuid references auth.users(id) on delete set null,
  created_at timestamptz not null default now(),
  check ((change_type = 'plan_change' and target_plan_id is not null) or (change_type = 'cancel' and target_plan_id is null))
);
create index platform_subscription_change_requests_creator_idx
  on public.platform_subscription_change_requests (creator_id, created_at desc);
create index platform_subscription_change_requests_status_idx
  on public.platform_subscription_change_requests (status, created_at desc);
create unique index platform_subscription_change_requests_one_pending_idx
  on public.platform_subscription_change_requests (creator_id)
  where status = 'pending';

insert into public.platform_subscription_plans (
  slug, name, description, monthly_price_minor, yearly_price_minor, currency, display_order
) values
  ('free', 'Free', 'A starting point for your creator business.', 0, 0, 'INR', 0),
  ('starter', 'Starter', 'A configurable plan for growing creators.', null, null, 'INR', 1),
  ('professional', 'Professional', 'A configurable plan for established creators.', null, null, 'INR', 2),
  ('business', 'Business', 'A configurable plan for larger creator businesses.', null, null, 'INR', 3)
on conflict (slug) do nothing;

create or replace function public.is_platform_super_admin()
returns boolean
language sql
stable
set search_path = ''
as $$
  select coalesce(auth.jwt() -> 'app_metadata' ->> 'platform_role' = 'super_admin', false);
$$;
revoke all on function public.is_platform_super_admin() from public, anon;
grant execute on function public.is_platform_super_admin() to authenticated;

alter table public.platform_subscription_plans enable row level security;
alter table public.platform_subscriptions enable row level security;
alter table public.platform_billing_records enable row level security;
alter table public.platform_subscription_change_requests enable row level security;

revoke all on public.platform_subscription_plans from public, anon, authenticated;
revoke all on public.platform_subscriptions from public, anon, authenticated;
revoke all on public.platform_billing_records from public, anon, authenticated;
revoke all on public.platform_subscription_change_requests from public, anon, authenticated;
grant select, insert, update on public.platform_subscription_plans to authenticated;
grant select on public.platform_subscriptions, public.platform_billing_records to authenticated;
grant select, update (status) on public.platform_subscription_change_requests to authenticated;
grant all on public.platform_subscription_plans, public.platform_subscriptions, public.platform_billing_records, public.platform_subscription_change_requests to service_role;

create policy platform_plans_active_read
  on public.platform_subscription_plans for select to authenticated
  using (is_active = true);
create policy platform_plans_admin_read
  on public.platform_subscription_plans for select to authenticated
  using (public.is_platform_super_admin());
create policy platform_plans_assigned_creator_read
  on public.platform_subscription_plans for select to authenticated
  using (
    exists (
      select 1 from public.platform_subscriptions s
      where s.plan_id = platform_subscription_plans.id
        and s.creator_id = (select auth.uid())
        and s.status in ('pending', 'trialing', 'active', 'past_due')
    )
  );
create policy platform_plans_admin_insert
  on public.platform_subscription_plans for insert to authenticated
  with check (public.is_platform_super_admin());
create policy platform_plans_admin_update
  on public.platform_subscription_plans for update to authenticated
  using (public.is_platform_super_admin())
  with check (public.is_platform_super_admin());

create policy platform_subscriptions_creator_read
  on public.platform_subscriptions for select to authenticated
  using (creator_id = (select auth.uid()));
create policy platform_subscriptions_admin_read
  on public.platform_subscriptions for select to authenticated
  using (public.is_platform_super_admin());

create policy platform_billing_creator_read
  on public.platform_billing_records for select to authenticated
  using (creator_id = (select auth.uid()));
create policy platform_billing_admin_read
  on public.platform_billing_records for select to authenticated
  using (public.is_platform_super_admin());

create policy platform_change_requests_creator_read
  on public.platform_subscription_change_requests for select to authenticated
  using (creator_id = (select auth.uid()));
create policy platform_change_requests_admin_read
  on public.platform_subscription_change_requests for select to authenticated
  using (public.is_platform_super_admin());
create policy platform_change_requests_creator_withdraw
  on public.platform_subscription_change_requests for update to authenticated
  using (creator_id = (select auth.uid()) and status = 'pending')
  with check (creator_id = (select auth.uid()) and status = 'withdrawn');
create policy platform_change_requests_admin_review
  on public.platform_subscription_change_requests for update to authenticated
  using (public.is_platform_super_admin() and status = 'pending')
  with check (public.is_platform_super_admin() and status in ('reviewed', 'declined'));

create or replace function public.protect_platform_free_plan()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if old.slug = 'free' and (new.slug <> 'free' or new.is_active is distinct from true or new.monthly_price_minor is distinct from 0 or new.yearly_price_minor is distinct from 0) then
    raise exception 'platform_free_plan_is_required_and_free' using errcode = '23514';
  end if;
  return new;
end;
$$;
revoke all on function public.protect_platform_free_plan() from public, anon, authenticated;
create trigger platform_free_plan_protected
  before update on public.platform_subscription_plans
  for each row execute function public.protect_platform_free_plan();

create or replace function public.set_platform_subscription_updated_at()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  new.updated_at := pg_catalog.now();
  return new;
end;
$$;
revoke all on function public.set_platform_subscription_updated_at() from public, anon, authenticated;
create trigger platform_subscription_plans_updated_at
  before update on public.platform_subscription_plans
  for each row execute function public.set_platform_subscription_updated_at();
create trigger platform_subscriptions_updated_at
  before update on public.platform_subscriptions
  for each row execute function public.set_platform_subscription_updated_at();

create or replace function public.enforce_platform_subscription_status_transition()
returns trigger
language plpgsql
set search_path = ''
as $$
declare
  transition_allowed boolean := false;
begin
  if new.status = old.status then
    return new;
  end if;

  transition_allowed := case old.status
    when 'pending' then new.status in ('trialing', 'active', 'canceled', 'expired')
    when 'trialing' then new.status in ('active', 'past_due', 'canceled', 'expired')
    when 'active' then new.status in ('past_due', 'canceled')
    when 'past_due' then new.status in ('active', 'canceled', 'expired')
    else false
  end;

  if not transition_allowed then
    raise exception 'platform_subscription_status_transition_not_allowed'
      using errcode = '23514';
  end if;
  return new;
end;
$$;
revoke all on function public.enforce_platform_subscription_status_transition() from public, anon, authenticated;
create trigger platform_subscriptions_status_transition
  before update of status on public.platform_subscriptions
  for each row execute function public.enforce_platform_subscription_status_transition();

create or replace function public.set_platform_change_review_metadata()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if old.status = 'pending' and new.status in ('reviewed', 'declined') then
    new.reviewed_at := pg_catalog.now();
    new.reviewed_by := (select auth.uid());
  elsif new.status = 'withdrawn' then
    new.reviewed_at := null;
    new.reviewed_by := null;
  end if;
  return new;
end;
$$;
revoke all on function public.set_platform_change_review_metadata() from public, anon, authenticated;
create trigger platform_change_requests_review_metadata
  before update of status on public.platform_subscription_change_requests
  for each row execute function public.set_platform_change_review_metadata();

create or replace function public.ensure_free_platform_subscription(p_creator_id uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  free_plan_id uuid;
begin
  if p_creator_id is null then
    return;
  end if;

  select id into free_plan_id
  from public.platform_subscription_plans
  where slug = 'free';
  if free_plan_id is null then
    raise exception 'platform_free_plan_missing';
  end if;

  insert into public.platform_subscriptions (creator_id, plan_id, status, billing_interval)
  values (p_creator_id, free_plan_id, 'active', 'free')
  on conflict (creator_id)
    where status in ('pending', 'trialing', 'active', 'past_due')
    do nothing;
end;
$$;
revoke all on function public.ensure_free_platform_subscription(uuid) from public, anon, authenticated;

create or replace function public.assign_free_platform_subscription_to_store()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  perform public.ensure_free_platform_subscription(new.user_id);
  return new;
end;
$$;
revoke all on function public.assign_free_platform_subscription_to_store() from public, anon, authenticated;
create trigger stores_assign_free_platform_subscription
  after insert on public.stores
  for each row execute function public.assign_free_platform_subscription_to_store();

insert into public.platform_subscriptions (creator_id, plan_id, status, billing_interval)
select distinct s.user_id, p.id, 'active', 'free'
from public.stores s
cross join public.platform_subscription_plans p
where p.slug = 'free'
on conflict (creator_id)
  where status in ('pending', 'trialing', 'active', 'past_due')
  do nothing;

create or replace function public.platform_storage_creator_id(
  p_bucket_id text,
  p_name text,
  p_owner_id text
)
returns uuid
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  path_owner_id text;
  creator_id_value uuid;
begin
  if p_owner_id ~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$' then
    return p_owner_id::uuid;
  end if;

  if p_bucket_id = 'product-files' then
    path_owner_id := pg_catalog.split_part(p_name, '/', 1);
    select u.id into creator_id_value
    from auth.users u
    where u.id::text = path_owner_id;
    return creator_id_value;
  elsif p_bucket_id = 'creator-assets' then
    path_owner_id := (storage.foldername(p_name))[3];
    select u.id into creator_id_value
    from auth.users u
    where u.id::text = path_owner_id;
    return creator_id_value;
  elsif p_bucket_id = 'course-files' then
    select c.owner_id into creator_id_value
    from public.courses c
    where c.id::text = pg_catalog.split_part(p_name, '/', 1);
    return creator_id_value;
  end if;

  return null;
end;
$$;
revoke all on function public.platform_storage_creator_id(text, text, text) from public, anon, authenticated;

create or replace function public.platform_creator_storage_usage(p_creator_id uuid)
returns bigint
language sql
stable
security definer
set search_path = ''
as $$
  select coalesce(sum(
    case
      when (o.metadata ->> 'size') ~ '^[0-9]+$' then (o.metadata ->> 'size')::bigint
      else 0::bigint
    end
  ), 0)::bigint
  from storage.objects o
  where o.bucket_id in ('product-files', 'course-files', 'creator-assets')
    and public.platform_storage_creator_id(o.bucket_id, o.name, o.owner_id) = p_creator_id;
$$;
revoke all on function public.platform_creator_storage_usage(uuid) from public, anon, authenticated;

create or replace function public.enforce_platform_storage_limit()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  creator_id_value uuid;
  old_creator_id uuid;
  plan_row public.platform_subscription_plans%rowtype;
  current_usage bigint;
  previous_size bigint := 0;
  next_size bigint := 0;
begin
  if new.bucket_id is null or new.bucket_id not in ('product-files', 'course-files', 'creator-assets') then
    return new;
  end if;

  creator_id_value := public.platform_storage_creator_id(new.bucket_id, new.name, new.owner_id);
  if creator_id_value is null then
    raise exception 'platform_storage_owner_unresolved' using errcode = '23514';
  end if;

  perform pg_catalog.pg_advisory_xact_lock(
    pg_catalog.hashtextextended(creator_id_value::text || ':platform-storage', 0)
  );

  select p.* into plan_row
  from public.platform_subscriptions s
  join public.platform_subscription_plans p on p.id = s.plan_id
  where s.creator_id = creator_id_value
    and s.status in ('pending', 'trialing', 'active', 'past_due')
  order by s.created_at desc
  limit 1;
  if not found then
    select p.* into plan_row
    from public.platform_subscription_plans p
    where p.slug = 'free';
  end if;
  if plan_row.id is null then
    raise exception 'platform_free_plan_missing';
  end if;

  if tg_op = 'UPDATE' then
    old_creator_id := public.platform_storage_creator_id(old.bucket_id, old.name, old.owner_id);
    if old_creator_id = creator_id_value and (old.metadata ->> 'size') ~ '^[0-9]+$' then
      previous_size := (old.metadata ->> 'size')::bigint;
    end if;
  end if;

  if (new.metadata ->> 'size') ~ '^[0-9]+$' then
    next_size := (new.metadata ->> 'size')::bigint;
  elsif plan_row.max_storage_bytes is not null then
    raise exception 'platform_storage_size_required' using errcode = '23514';
  end if;

  if plan_row.max_storage_bytes is not null then
    current_usage := public.platform_creator_storage_usage(creator_id_value);
    current_usage := greatest(0, current_usage - previous_size);
    if current_usage + next_size > plan_row.max_storage_bytes then
      raise exception 'platform_storage_limit_reached' using errcode = '23514';
    end if;
  end if;

  return new;
end;
$$;
revoke all on function public.enforce_platform_storage_limit() from public, anon, authenticated;
create trigger storage_objects_platform_quota
  before insert or update on storage.objects
  for each row execute function public.enforce_platform_storage_limit();

create or replace function public.enforce_platform_creator_resource_limit()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  creator_id_value uuid;
  resource_key text;
  resource_limit integer;
  resource_usage bigint;
  plan_row public.platform_subscription_plans%rowtype;
begin
  if tg_table_name = 'products' then
    select s.user_id into creator_id_value
    from public.stores s
    where s.id = new.store_id;
    resource_key := 'products';
  elsif tg_table_name = 'courses' then
    creator_id_value := new.owner_id;
    resource_key := 'courses';
  elsif tg_table_name = 'booking_services' then
    creator_id_value := new.creator_id;
    resource_key := 'booking_services';
  elsif tg_table_name = 'creator_membership_plans' then
    select s.user_id into creator_id_value
    from public.stores s
    where s.id = new.store_id;
    resource_key := 'memberships';
  else
    raise exception 'platform_resource_not_supported';
  end if;

  if creator_id_value is null then
    raise exception 'platform_creator_not_found' using errcode = '23503';
  end if;

  perform pg_catalog.pg_advisory_xact_lock(
    pg_catalog.hashtextextended(creator_id_value::text || ':platform-resource:' || resource_key, 0)
  );

  select p.* into plan_row
  from public.platform_subscriptions s
  join public.platform_subscription_plans p on p.id = s.plan_id
  where s.creator_id = creator_id_value
    and s.status in ('pending', 'trialing', 'active', 'past_due')
  order by s.created_at desc
  limit 1;
  if not found then
    select p.* into plan_row
    from public.platform_subscription_plans p
    where p.slug = 'free';
  end if;
  if plan_row.id is null then
    raise exception 'platform_free_plan_missing';
  end if;

  if resource_key = 'products' then
    resource_limit := plan_row.max_products;
    select count(*) into resource_usage
    from public.products p
    join public.stores s on s.id = p.store_id
    where s.user_id = creator_id_value and p.id <> new.id;
  elsif resource_key = 'courses' then
    resource_limit := plan_row.max_courses;
    select count(*) into resource_usage
    from public.courses c
    where c.owner_id = creator_id_value
      and c.status <> 'deleted'
      and c.id <> new.id;
  elsif resource_key = 'booking_services' then
    resource_limit := plan_row.max_booking_services;
    select count(*) into resource_usage
    from public.booking_services b
    where b.creator_id = creator_id_value
      and b.status <> 'archived'
      and b.id <> new.id;
  else
    if plan_row.memberships_enabled is false then
      raise exception 'platform_feature_not_included'
        using errcode = '23514', detail = 'memberships';
    end if;
    resource_limit := plan_row.max_membership_plans;
    select count(*) into resource_usage
    from public.creator_membership_plans m
    join public.stores s on s.id = m.store_id
    where s.user_id = creator_id_value and m.id <> new.id;
  end if;

  if resource_limit is not null and resource_usage >= resource_limit then
    raise exception 'platform_plan_limit_reached'
      using errcode = '23514', detail = resource_key;
  end if;
  return new;
end;
$$;
revoke all on function public.enforce_platform_creator_resource_limit() from public, anon, authenticated;
create trigger products_platform_quota
  before insert or update of store_id on public.products
  for each row execute function public.enforce_platform_creator_resource_limit();
create trigger courses_platform_quota
  before insert or update of owner_id, status on public.courses
  for each row execute function public.enforce_platform_creator_resource_limit();
create trigger booking_services_platform_quota
  before insert or update of creator_id, store_id, status on public.booking_services
  for each row execute function public.enforce_platform_creator_resource_limit();
create trigger creator_membership_plans_platform_quota
  before insert or update of store_id on public.creator_membership_plans
  for each row execute function public.enforce_platform_creator_resource_limit();

create or replace function public.get_platform_subscription_usage()
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  creator_id_value uuid := (select auth.uid());
  store_count bigint;
  product_count bigint;
  course_count bigint;
  booking_service_count bigint;
  membership_plan_count bigint;
  storage_bytes bigint;
begin
  if creator_id_value is null then
    raise exception 'authentication_required' using errcode = '28000';
  end if;

  select count(*) into store_count from public.stores s where s.user_id = creator_id_value;
  select count(*) into product_count
  from public.products p join public.stores s on s.id = p.store_id
  where s.user_id = creator_id_value;
  select count(*) into course_count
  from public.courses c where c.owner_id = creator_id_value and c.status <> 'deleted';
  select count(*) into booking_service_count
  from public.booking_services b where b.creator_id = creator_id_value and b.status <> 'archived';
  select count(*) into membership_plan_count
  from public.creator_membership_plans m
  join public.stores s on s.id = m.store_id
  where s.user_id = creator_id_value;
  storage_bytes := public.platform_creator_storage_usage(creator_id_value);

  return pg_catalog.jsonb_build_object(
    'stores', store_count,
    'products', product_count,
    'courses', course_count,
    'booking_services', booking_service_count,
    'membership_plans', membership_plan_count,
    'storage_bytes', storage_bytes
  );
end;
$$;
revoke all on function public.get_platform_subscription_usage() from public, anon;
grant execute on function public.get_platform_subscription_usage() to authenticated;

create or replace function public.request_platform_subscription_change(
  p_change_type text,
  p_target_plan_id uuid default null,
  p_creator_note text default null
)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  creator_id_value uuid := (select auth.uid());
  current_plan_id_value uuid;
  current_plan_slug text;
  target_plan_id_value uuid;
  request_id uuid;
begin
  if creator_id_value is null then
    raise exception 'authentication_required' using errcode = '28000';
  end if;
  if p_change_type is null or p_change_type not in ('plan_change', 'cancel') then
    raise exception 'invalid_change_type' using errcode = '22023';
  end if;
  if p_creator_note is not null and char_length(p_creator_note) > 1000 then
    raise exception 'creator_note_too_long' using errcode = '22023';
  end if;

  perform pg_catalog.pg_advisory_xact_lock(
    pg_catalog.hashtextextended(creator_id_value::text || ':platform-change-request', 0)
  );
  if exists (
    select 1 from public.platform_subscription_change_requests r
    where r.creator_id = creator_id_value and r.status = 'pending'
  ) then
    raise exception 'pending_change_request_exists' using errcode = '23505';
  end if;

  select s.plan_id, p.slug into current_plan_id_value, current_plan_slug
  from public.platform_subscriptions s
  join public.platform_subscription_plans p on p.id = s.plan_id
  where s.creator_id = creator_id_value
    and s.status in ('pending', 'trialing', 'active', 'past_due')
  order by s.created_at desc
  limit 1;

  if current_plan_id_value is null then
    select p.id, p.slug into current_plan_id_value, current_plan_slug
    from public.platform_subscription_plans p
    where p.slug = 'free';
  end if;
  if current_plan_id_value is null then
    raise exception 'platform_free_plan_missing';
  end if;

  if p_change_type = 'plan_change' then
    if p_target_plan_id is null then
      raise exception 'target_plan_required' using errcode = '22023';
    end if;
    select p.id into target_plan_id_value
    from public.platform_subscription_plans p
    where p.id = p_target_plan_id and p.is_active = true;
    if target_plan_id_value is null then
      raise exception 'target_plan_unavailable' using errcode = '22023';
    end if;
    if target_plan_id_value = current_plan_id_value then
      raise exception 'already_on_target_plan' using errcode = '22023';
    end if;
  else
    if p_target_plan_id is not null then
      raise exception 'cancel_request_has_no_target_plan' using errcode = '22023';
    end if;
    if current_plan_slug = 'free' then
      raise exception 'free_plan_cannot_be_canceled' using errcode = '22023';
    end if;
  end if;

  insert into public.platform_subscription_change_requests (
    creator_id, current_plan_id, target_plan_id, change_type, creator_note
  ) values (
    creator_id_value, current_plan_id_value, target_plan_id_value, p_change_type,
    nullif(pg_catalog.btrim(p_creator_note), '')
  ) returning id into request_id;

  return request_id;
end;
$$;
revoke all on function public.request_platform_subscription_change(text, uuid, text) from public, anon;
grant execute on function public.request_platform_subscription_change(text, uuid, text) to authenticated;

commit;
