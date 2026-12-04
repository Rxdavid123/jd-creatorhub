begin;

alter table public.platform_subscriptions
  add column if not exists amount_minor bigint,
  add column if not exists currency text;

alter table public.platform_subscriptions
  add constraint platform_subscriptions_amount_minor_check
    check (amount_minor is null or amount_minor >= 0),
  add constraint platform_subscriptions_currency_check
    check (currency is null or currency ~ '^[A-Z]{3}$');

create unique index if not exists platform_subscriptions_provider_subscription_unique_idx
  on public.platform_subscriptions (billing_provider, provider_subscription_id)
  where provider_subscription_id is not null;

create unique index if not exists platform_billing_records_payment_reference_unique_idx
  on public.platform_billing_records (payment_reference)
  where payment_reference is not null;

create table public.platform_razorpay_test_plans (
  id uuid primary key default gen_random_uuid(),
  platform_plan_id uuid not null references public.platform_subscription_plans(id) on delete restrict,
  billing_interval text not null check (billing_interval in ('monthly', 'yearly')),
  amount_minor bigint not null check (amount_minor > 0),
  currency text not null check (currency ~ '^[A-Z]{3}$'),
  provider_plan_id text not null unique check (provider_plan_id ~ '^plan_[A-Za-z0-9]+$'),
  created_at timestamptz not null default now(),
  unique (platform_plan_id, billing_interval, amount_minor, currency)
);

create table public.platform_subscription_checkout_attempts (
  id uuid primary key default gen_random_uuid(),
  creator_id uuid not null references auth.users(id) on delete cascade,
  plan_id uuid not null references public.platform_subscription_plans(id) on delete restrict,
  billing_interval text not null check (billing_interval in ('monthly', 'yearly')),
  provider_plan_id text not null check (provider_plan_id ~ '^plan_[A-Za-z0-9]+$'),
  provider_subscription_id text unique check (provider_subscription_id is null or provider_subscription_id ~ '^sub_[A-Za-z0-9]+$'),
  amount_minor bigint not null check (amount_minor > 0),
  currency text not null check (currency ~ '^[A-Z]{3}$'),
  status text not null default 'creating' check (status in ('creating', 'created', 'authenticated', 'completed', 'failed', 'canceled', 'expired')),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  completed_at timestamptz
);

create unique index platform_subscription_checkout_attempts_one_open_per_creator_idx
  on public.platform_subscription_checkout_attempts (creator_id)
  where status in ('creating', 'created', 'authenticated');
create index platform_subscription_checkout_attempts_provider_subscription_idx
  on public.platform_subscription_checkout_attempts (provider_subscription_id)
  where provider_subscription_id is not null;

alter table public.platform_razorpay_test_plans enable row level security;
alter table public.platform_subscription_checkout_attempts enable row level security;
revoke all on public.platform_razorpay_test_plans from public, anon, authenticated;
revoke all on public.platform_subscription_checkout_attempts from public, anon, authenticated;
grant all on public.platform_razorpay_test_plans, public.platform_subscription_checkout_attempts to service_role;

create or replace function public.set_platform_checkout_attempt_updated_at()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  new.updated_at := pg_catalog.now();
  return new;
end;
$$;
revoke all on function public.set_platform_checkout_attempt_updated_at() from public, anon, authenticated;
create trigger platform_subscription_checkout_attempts_updated_at
  before update on public.platform_subscription_checkout_attempts
  for each row execute function public.set_platform_checkout_attempt_updated_at();

create or replace function public.begin_platform_subscription_checkout(
  p_creator_id uuid,
  p_plan_id uuid,
  p_billing_interval text,
  p_provider_plan_id text
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  plan_row public.platform_subscription_plans%rowtype;
  amount_value bigint;
  existing_attempt public.platform_subscription_checkout_attempts%rowtype;
  attempt_id_value uuid;
begin
  if p_creator_id is null or p_plan_id is null
    or p_billing_interval is null or p_billing_interval not in ('monthly', 'yearly')
    or p_provider_plan_id is null or p_provider_plan_id !~ '^plan_[A-Za-z0-9]+$' then
    raise exception 'invalid_platform_checkout_input' using errcode = '22023';
  end if;

  perform pg_catalog.pg_advisory_xact_lock(
    pg_catalog.hashtextextended(p_creator_id::text || ':platform-checkout', 0)
  );

  select p.* into plan_row
  from public.platform_subscription_plans p
  where p.id = p_plan_id and p.is_active = true and p.slug <> 'free';
  if not found then
    raise exception 'platform_plan_unavailable' using errcode = '22023';
  end if;

  amount_value := case when p_billing_interval = 'monthly'
    then plan_row.monthly_price_minor else plan_row.yearly_price_minor end;
  if amount_value is null or amount_value <= 0 or plan_row.currency !~ '^[A-Z]{3}$' then
    raise exception 'platform_plan_price_unavailable' using errcode = '22023';
  end if;

  if not exists (
    select 1 from public.platform_razorpay_test_plans rp
    where rp.platform_plan_id = p_plan_id
      and rp.billing_interval = p_billing_interval
      and rp.provider_plan_id = p_provider_plan_id
      and rp.amount_minor = amount_value
      and rp.currency = plan_row.currency
  ) then
    raise exception 'platform_provider_plan_mismatch' using errcode = '23514';
  end if;

  if exists (
    select 1
    from public.platform_subscriptions s
    join public.platform_subscription_plans p on p.id = s.plan_id
    where s.creator_id = p_creator_id
      and p.slug <> 'free'
      and s.status in ('pending', 'trialing', 'active', 'past_due')
      and (s.current_period_end is null or s.current_period_end > pg_catalog.now())
  ) then
    raise exception 'platform_paid_subscription_already_current' using errcode = '23505';
  end if;

  select a.* into existing_attempt
  from public.platform_subscription_checkout_attempts a
  where a.creator_id = p_creator_id
    and a.status in ('creating', 'created', 'authenticated')
  order by a.created_at desc
  limit 1
  for update;

  if found then
    if existing_attempt.plan_id <> p_plan_id
      or existing_attempt.billing_interval <> p_billing_interval
      or existing_attempt.amount_minor <> amount_value
      or existing_attempt.currency <> plan_row.currency
      or existing_attempt.provider_plan_id <> p_provider_plan_id then
      raise exception 'platform_checkout_already_in_progress' using errcode = '23505';
    end if;
    return pg_catalog.jsonb_build_object(
      'attempt_id', existing_attempt.id,
      'provider_subscription_id', existing_attempt.provider_subscription_id,
      'amount_minor', existing_attempt.amount_minor,
      'currency', existing_attempt.currency,
      'status', existing_attempt.status,
      'should_create', false
    );
  end if;

  insert into public.platform_subscription_checkout_attempts (
    creator_id, plan_id, billing_interval, provider_plan_id, amount_minor, currency, status
  ) values (
    p_creator_id, p_plan_id, p_billing_interval, p_provider_plan_id, amount_value, plan_row.currency, 'creating'
  ) returning id into attempt_id_value;

  return pg_catalog.jsonb_build_object(
    'attempt_id', attempt_id_value,
    'provider_subscription_id', null,
    'amount_minor', amount_value,
    'currency', plan_row.currency,
    'status', 'creating',
    'should_create', true
  );
end;
$$;
revoke all on function public.begin_platform_subscription_checkout(uuid, uuid, text, text) from public, anon, authenticated;
grant execute on function public.begin_platform_subscription_checkout(uuid, uuid, text, text) to service_role;

create or replace function public.record_platform_subscription_checkout_created(
  p_attempt_id uuid,
  p_provider_subscription_id text
)
returns boolean
language plpgsql
security definer
set search_path = ''
as $$
declare
  attempt_row public.platform_subscription_checkout_attempts%rowtype;
begin
  if p_attempt_id is null or p_provider_subscription_id is null
    or p_provider_subscription_id !~ '^sub_[A-Za-z0-9]+$' then
    return false;
  end if;

  select a.* into attempt_row
  from public.platform_subscription_checkout_attempts a
  where a.id = p_attempt_id
  for update;
  if not found then return false; end if;

  if attempt_row.provider_subscription_id = p_provider_subscription_id
    and attempt_row.status in ('created', 'authenticated', 'completed') then
    return true;
  end if;
  if attempt_row.status <> 'creating' or attempt_row.provider_subscription_id is not null then
    return false;
  end if;

  update public.platform_subscription_checkout_attempts
  set provider_subscription_id = p_provider_subscription_id, status = 'created'
  where id = p_attempt_id;
  return true;
end;
$$;
revoke all on function public.record_platform_subscription_checkout_created(uuid, text) from public, anon, authenticated;
grant execute on function public.record_platform_subscription_checkout_created(uuid, text) to service_role;

create or replace function public.fail_platform_subscription_checkout_creation(p_attempt_id uuid)
returns boolean
language plpgsql
security definer
set search_path = ''
as $$
begin
  update public.platform_subscription_checkout_attempts
  set status = 'failed'
  where id = p_attempt_id and status = 'creating';
  return found;
end;
$$;
revoke all on function public.fail_platform_subscription_checkout_creation(uuid) from public, anon, authenticated;
grant execute on function public.fail_platform_subscription_checkout_creation(uuid) to service_role;

create or replace function public.mark_platform_subscription_attempt_authenticated(p_provider_subscription_id text)
returns boolean
language plpgsql
security definer
set search_path = ''
as $$
begin
  update public.platform_subscription_checkout_attempts
  set status = 'authenticated'
  where provider_subscription_id = p_provider_subscription_id
    and status = 'created';
  return found or exists (
    select 1 from public.platform_subscription_checkout_attempts a
    where a.provider_subscription_id = p_provider_subscription_id
      and a.status in ('authenticated', 'completed')
  );
end;
$$;
revoke all on function public.mark_platform_subscription_attempt_authenticated(text) from public, anon, authenticated;
grant execute on function public.mark_platform_subscription_attempt_authenticated(text) to service_role;

create or replace function public.apply_platform_subscription_payment(
  p_provider_subscription_id text,
  p_provider_payment_id text,
  p_invoice_reference text,
  p_amount_minor bigint,
  p_currency text,
  p_period_start timestamptz default null,
  p_period_end timestamptz default null
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  subscription_row public.platform_subscriptions%rowtype;
  attempt_row public.platform_subscription_checkout_attempts%rowtype;
  billing_row public.platform_billing_records%rowtype;
  new_subscription_id uuid;
  creator_id_value uuid;
  plan_id_value uuid;
  interval_value text;
  amount_value bigint;
  currency_value text;
  plan_slug_value text;
  period_start_value timestamptz;
  period_end_value timestamptz;
begin
  if p_provider_subscription_id is null or p_provider_subscription_id !~ '^sub_[A-Za-z0-9]+$'
    or p_provider_payment_id is null or p_provider_payment_id !~ '^pay_[A-Za-z0-9]+$'
    or p_amount_minor is null or p_amount_minor <= 0
    or p_currency is null or p_currency !~ '^[A-Z]{3}$'
    or ((p_period_start is null) <> (p_period_end is null))
    or (p_period_start is not null and p_period_end <= p_period_start) then
    raise exception 'invalid_platform_payment' using errcode = '22023';
  end if;

  perform pg_catalog.pg_advisory_xact_lock(
    pg_catalog.hashtextextended(p_provider_subscription_id || ':platform-payment', 0)
  );

  select b.* into billing_row
  from public.platform_billing_records b
  where b.payment_reference = p_provider_payment_id
  for update;

  select s.* into subscription_row
  from public.platform_subscriptions s
  where s.billing_provider = 'razorpay'
    and s.provider_subscription_id = p_provider_subscription_id
  for update;

  if found then
    if subscription_row.amount_minor <> p_amount_minor or subscription_row.currency <> p_currency then
      raise exception 'platform_payment_amount_mismatch' using errcode = '23514';
    end if;
    if subscription_row.status in ('canceled', 'expired') then
      raise exception 'platform_subscription_not_payable' using errcode = '23514';
    end if;
    creator_id_value := subscription_row.creator_id;
    plan_id_value := subscription_row.plan_id;
    interval_value := subscription_row.billing_interval;
    amount_value := subscription_row.amount_minor;
    currency_value := subscription_row.currency;
    select p.slug into plan_slug_value from public.platform_subscription_plans p where p.id = plan_id_value;

    if billing_row.id is not null then
      if billing_row.creator_id <> creator_id_value or billing_row.amount_minor <> amount_value
        or billing_row.currency <> currency_value or billing_row.status not in ('failed', 'paid') then
        raise exception 'platform_payment_reference_conflict' using errcode = '23505';
      end if;
      if billing_row.status = 'paid' then
        return pg_catalog.jsonb_build_object('ok', true, 'duplicate', true, 'subscription_id', subscription_row.id);
      end if;
    end if;

    period_start_value := coalesce(
      p_period_start,
      case when subscription_row.current_period_end is not null and subscription_row.current_period_end > pg_catalog.now()
        then subscription_row.current_period_end else pg_catalog.now() end
    );
    period_end_value := coalesce(
      p_period_end,
      case when interval_value = 'yearly' then period_start_value + interval '1 year'
        else period_start_value + interval '1 month' end
    );
    if period_end_value <= period_start_value
      or (subscription_row.current_period_end is not null and period_start_value < subscription_row.current_period_end) then
      raise exception 'platform_subscription_period_invalid' using errcode = '23514';
    end if;

    update public.platform_subscriptions
    set status = 'active', current_period_start = period_start_value, current_period_end = period_end_value
    where id = subscription_row.id;

    if billing_row.id is null then
      insert into public.platform_billing_records (
        creator_id, subscription_id, invoice_reference, payment_reference, amount_minor, currency,
        status, billing_period_start, billing_period_end, metadata
      ) values (
        creator_id_value, subscription_row.id, nullif(p_invoice_reference, ''), p_provider_payment_id,
        amount_value, currency_value, 'paid', period_start_value, period_end_value,
        pg_catalog.jsonb_build_object('provider', 'razorpay', 'billing_interval', interval_value, 'plan_slug', plan_slug_value)
      );
    else
      update public.platform_billing_records
      set subscription_id = subscription_row.id,
        invoice_reference = coalesce(nullif(p_invoice_reference, ''), invoice_reference),
        status = 'paid', billing_period_start = period_start_value,
        billing_period_end = period_end_value,
        metadata = pg_catalog.jsonb_build_object('provider', 'razorpay', 'billing_interval', interval_value, 'plan_slug', plan_slug_value)
      where id = billing_row.id;
    end if;

    return pg_catalog.jsonb_build_object('ok', true, 'duplicate', false, 'subscription_id', subscription_row.id);
  end if;

  select a.* into attempt_row
  from public.platform_subscription_checkout_attempts a
  where a.provider_subscription_id = p_provider_subscription_id
  for update;
  if not found then
    raise exception 'platform_subscription_not_found' using errcode = 'P0002';
  end if;
  if attempt_row.status not in ('created', 'authenticated', 'completed')
    or attempt_row.amount_minor <> p_amount_minor or attempt_row.currency <> p_currency then
    raise exception 'platform_payment_attempt_mismatch' using errcode = '23514';
  end if;

  if billing_row.id is not null then
    if billing_row.creator_id <> attempt_row.creator_id or billing_row.amount_minor <> attempt_row.amount_minor
      or billing_row.currency <> attempt_row.currency or billing_row.status not in ('failed', 'paid') then
      raise exception 'platform_payment_reference_conflict' using errcode = '23505';
    end if;
    if billing_row.status = 'paid' then
      raise exception 'platform_paid_payment_subscription_missing' using errcode = '23514';
    end if;
  end if;

  period_start_value := coalesce(p_period_start, pg_catalog.now());
  period_end_value := coalesce(
    p_period_end,
    case when attempt_row.billing_interval = 'yearly' then period_start_value + interval '1 year'
      else period_start_value + interval '1 month' end
  );
  if period_end_value <= period_start_value then
    raise exception 'platform_subscription_period_invalid' using errcode = '23514';
  end if;

  update public.platform_subscriptions s
  set status = 'past_due'
  from public.platform_subscription_plans p
  where s.plan_id = p.id and p.slug <> 'free'
    and s.creator_id = attempt_row.creator_id and s.status = 'active'
    and s.current_period_end is not null and s.current_period_end <= pg_catalog.now();
  update public.platform_subscriptions s
  set status = 'expired'
  from public.platform_subscription_plans p
  where s.plan_id = p.id and p.slug <> 'free'
    and s.creator_id = attempt_row.creator_id and s.status = 'past_due'
    and s.current_period_end is not null and s.current_period_end <= pg_catalog.now();

  update public.platform_subscriptions s
  set status = 'canceled', canceled_at = pg_catalog.now()
  from public.platform_subscription_plans p
  where s.plan_id = p.id and p.slug = 'free'
    and s.creator_id = attempt_row.creator_id and s.status = 'active';

  insert into public.platform_subscriptions (
    creator_id, plan_id, status, billing_interval, billing_provider, provider_subscription_id,
    started_at, current_period_start, current_period_end, amount_minor, currency
  ) values (
    attempt_row.creator_id, attempt_row.plan_id, 'active', attempt_row.billing_interval,
    'razorpay', p_provider_subscription_id, period_start_value, period_start_value, period_end_value,
    attempt_row.amount_minor, attempt_row.currency
  ) returning id into new_subscription_id;

  if billing_row.id is null then
    insert into public.platform_billing_records (
      creator_id, subscription_id, invoice_reference, payment_reference, amount_minor, currency,
      status, billing_period_start, billing_period_end, metadata
    ) values (
      attempt_row.creator_id, new_subscription_id, nullif(p_invoice_reference, ''), p_provider_payment_id,
      attempt_row.amount_minor, attempt_row.currency, 'paid', period_start_value, period_end_value,
      pg_catalog.jsonb_build_object('provider', 'razorpay', 'billing_interval', attempt_row.billing_interval, 'plan_slug', (select p.slug from public.platform_subscription_plans p where p.id = attempt_row.plan_id))
    );
  else
    update public.platform_billing_records
    set subscription_id = new_subscription_id,
      invoice_reference = coalesce(nullif(p_invoice_reference, ''), invoice_reference),
      status = 'paid', billing_period_start = period_start_value,
      billing_period_end = period_end_value,
      metadata = pg_catalog.jsonb_build_object('provider', 'razorpay', 'billing_interval', attempt_row.billing_interval, 'plan_slug', (select p.slug from public.platform_subscription_plans p where p.id = attempt_row.plan_id))
    where id = billing_row.id;
  end if;

  update public.platform_subscription_checkout_attempts
  set status = 'completed', completed_at = coalesce(completed_at, pg_catalog.now())
  where id = attempt_row.id;

  return pg_catalog.jsonb_build_object('ok', true, 'duplicate', false, 'subscription_id', new_subscription_id);
end;
$$;
revoke all on function public.apply_platform_subscription_payment(text, text, text, bigint, text, timestamptz, timestamptz) from public, anon, authenticated;
grant execute on function public.apply_platform_subscription_payment(text, text, text, bigint, text, timestamptz, timestamptz) to service_role;

create or replace function public.record_platform_subscription_payment_failure(
  p_provider_subscription_id text,
  p_provider_payment_id text default null,
  p_invoice_reference text default null,
  p_amount_minor bigint default null,
  p_currency text default null,
  p_final boolean default false
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  subscription_row public.platform_subscriptions%rowtype;
  attempt_row public.platform_subscription_checkout_attempts%rowtype;
  existing_record public.platform_billing_records%rowtype;
  creator_id_value uuid;
  subscription_id_value uuid;
  amount_value bigint;
  currency_value text;
begin
  if p_provider_subscription_id is null or p_provider_subscription_id !~ '^sub_[A-Za-z0-9]+$'
    or (p_provider_payment_id is not null and p_provider_payment_id !~ '^pay_[A-Za-z0-9]+$')
    or (p_provider_payment_id is not null and (p_amount_minor is null or p_amount_minor <= 0 or p_currency is null or p_currency !~ '^[A-Z]{3}$')) then
    raise exception 'invalid_platform_payment_failure' using errcode = '22023';
  end if;

  perform pg_catalog.pg_advisory_xact_lock(
    pg_catalog.hashtextextended(p_provider_subscription_id || ':platform-payment', 0)
  );

  select s.* into subscription_row
  from public.platform_subscriptions s
  where s.billing_provider = 'razorpay' and s.provider_subscription_id = p_provider_subscription_id
  for update;
  if found then
    creator_id_value := subscription_row.creator_id;
    subscription_id_value := subscription_row.id;
    amount_value := subscription_row.amount_minor;
    currency_value := subscription_row.currency;
    if p_amount_minor is not null and (p_amount_minor <> amount_value or p_currency <> currency_value) then
      raise exception 'platform_payment_amount_mismatch' using errcode = '23514';
    end if;
  else
    select a.* into attempt_row
    from public.platform_subscription_checkout_attempts a
    where a.provider_subscription_id = p_provider_subscription_id
    for update;
    if not found then
      raise exception 'platform_subscription_not_found' using errcode = 'P0002';
    end if;
    creator_id_value := attempt_row.creator_id;
    amount_value := attempt_row.amount_minor;
    currency_value := attempt_row.currency;
    if p_amount_minor is not null and (p_amount_minor <> amount_value or p_currency <> currency_value) then
      raise exception 'platform_payment_amount_mismatch' using errcode = '23514';
    end if;
    if p_final and attempt_row.status in ('created', 'authenticated') then
      update public.platform_subscription_checkout_attempts set status = 'failed' where id = attempt_row.id;
    end if;
  end if;

  if p_provider_payment_id is not null then
    select b.* into existing_record
    from public.platform_billing_records b
    where b.payment_reference = p_provider_payment_id
    for update;
    if found then
      if existing_record.creator_id <> creator_id_value or existing_record.amount_minor <> amount_value
        or existing_record.currency <> currency_value then
        raise exception 'platform_payment_reference_conflict' using errcode = '23505';
      end if;
      if existing_record.status = 'paid' then
        return pg_catalog.jsonb_build_object('ok', true, 'duplicate', true);
      end if;
    else
      insert into public.platform_billing_records (
        creator_id, subscription_id, invoice_reference, payment_reference, amount_minor, currency, status, metadata
      ) values (
        creator_id_value, subscription_id_value, nullif(p_invoice_reference, ''), p_provider_payment_id,
        amount_value, currency_value, 'failed', pg_catalog.jsonb_build_object('provider', 'razorpay')
      );
    end if;
  end if;

  if subscription_id_value is not null and subscription_row.status = 'active' then
    update public.platform_subscriptions set status = 'past_due' where id = subscription_id_value;
  end if;

  return pg_catalog.jsonb_build_object('ok', true, 'duplicate', false);
end;
$$;
revoke all on function public.record_platform_subscription_payment_failure(text, text, text, bigint, text, boolean) from public, anon, authenticated;
grant execute on function public.record_platform_subscription_payment_failure(text, text, text, bigint, text, boolean) to service_role;

create or replace function public.set_platform_subscription_cancel_requested(
  p_creator_id uuid,
  p_provider_subscription_id text,
  p_cancel_at_period_end boolean
)
returns boolean
language plpgsql
security definer
set search_path = ''
as $$
begin
  if p_creator_id is null or p_provider_subscription_id is null
    or p_provider_subscription_id !~ '^sub_[A-Za-z0-9]+$' or p_cancel_at_period_end is null then
    return false;
  end if;
  update public.platform_subscriptions
  set cancel_at_period_end = p_cancel_at_period_end
  where creator_id = p_creator_id and billing_provider = 'razorpay'
    and provider_subscription_id = p_provider_subscription_id
    and status in ('active', 'past_due');
  return found;
end;
$$;
revoke all on function public.set_platform_subscription_cancel_requested(uuid, text, boolean) from public, anon, authenticated;
grant execute on function public.set_platform_subscription_cancel_requested(uuid, text, boolean) to service_role;

create or replace function public.finish_platform_subscription(
  p_provider_subscription_id text,
  p_final_status text
)
returns boolean
language plpgsql
security definer
set search_path = ''
as $$
declare
  subscription_row public.platform_subscriptions%rowtype;
  attempt_row public.platform_subscription_checkout_attempts%rowtype;
begin
  if p_provider_subscription_id is null or p_provider_subscription_id !~ '^sub_[A-Za-z0-9]+$'
    or p_final_status is null or p_final_status not in ('canceled', 'expired') then
    return false;
  end if;

  perform pg_catalog.pg_advisory_xact_lock(
    pg_catalog.hashtextextended(p_provider_subscription_id || ':platform-payment', 0)
  );
  select s.* into subscription_row
  from public.platform_subscriptions s
  where s.billing_provider = 'razorpay' and s.provider_subscription_id = p_provider_subscription_id
  for update;
  if found then
    if p_final_status = 'canceled' then
      update public.platform_subscriptions
      set status = 'canceled', canceled_at = coalesce(canceled_at, pg_catalog.now()), cancel_at_period_end = false
      where id = subscription_row.id and status in ('active', 'past_due', 'pending', 'trialing');
      return found or subscription_row.status = 'canceled';
    end if;
    if subscription_row.status = 'active' then
      update public.platform_subscriptions set status = 'past_due' where id = subscription_row.id;
    end if;
    update public.platform_subscriptions
    set status = 'expired', cancel_at_period_end = false
    where id = subscription_row.id and status in ('pending', 'trialing', 'past_due');
    return found or subscription_row.status = 'expired';
  end if;

  select a.* into attempt_row
  from public.platform_subscription_checkout_attempts a
  where a.provider_subscription_id = p_provider_subscription_id
  for update;
  if found then
    update public.platform_subscription_checkout_attempts
    set status = p_final_status
    where id = attempt_row.id and status in ('created', 'authenticated');
    return found or attempt_row.status = p_final_status;
  end if;
  return false;
end;
$$;
revoke all on function public.finish_platform_subscription(text, text) from public, anon, authenticated;
grant execute on function public.finish_platform_subscription(text, text) to service_role;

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
    and (s.current_period_end is null or s.current_period_end > pg_catalog.now())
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
    select s.user_id into creator_id_value from public.stores s where s.id = new.store_id;
    resource_key := 'products';
  elsif tg_table_name = 'courses' then
    creator_id_value := new.owner_id;
    resource_key := 'courses';
  elsif tg_table_name = 'booking_services' then
    creator_id_value := new.creator_id;
    resource_key := 'booking_services';
  elsif tg_table_name = 'creator_membership_plans' then
    select s.user_id into creator_id_value from public.stores s where s.id = new.store_id;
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
    and (s.current_period_end is null or s.current_period_end > pg_catalog.now())
  order by s.created_at desc
  limit 1;
  if not found then
    select p.* into plan_row from public.platform_subscription_plans p where p.slug = 'free';
  end if;
  if plan_row.id is null then raise exception 'platform_free_plan_missing'; end if;

  if resource_key = 'products' then
    resource_limit := plan_row.max_products;
    select count(*) into resource_usage from public.products p
    join public.stores s on s.id = p.store_id
    where s.user_id = creator_id_value and p.id <> new.id;
  elsif resource_key = 'courses' then
    resource_limit := plan_row.max_courses;
    select count(*) into resource_usage from public.courses c
    where c.owner_id = creator_id_value and c.status <> 'deleted' and c.id <> new.id;
  elsif resource_key = 'booking_services' then
    resource_limit := plan_row.max_booking_services;
    select count(*) into resource_usage from public.booking_services b
    where b.creator_id = creator_id_value and b.status <> 'archived' and b.id <> new.id;
  else
    if plan_row.memberships_enabled is false then
      raise exception 'platform_feature_not_included' using errcode = '23514', detail = 'memberships';
    end if;
    resource_limit := plan_row.max_membership_plans;
    select count(*) into resource_usage from public.creator_membership_plans m
    join public.stores s on s.id = m.store_id
    where s.user_id = creator_id_value and m.id <> new.id;
  end if;

  if resource_limit is not null and resource_usage >= resource_limit then
    raise exception 'platform_plan_limit_reached' using errcode = '23514', detail = resource_key;
  end if;
  return new;
end;
$$;
revoke all on function public.enforce_platform_creator_resource_limit() from public, anon, authenticated;

drop policy if exists platform_plans_assigned_creator_read on public.platform_subscription_plans;
create policy platform_plans_assigned_creator_read
  on public.platform_subscription_plans for select to authenticated
  using (
    exists (
      select 1 from public.platform_subscriptions s
      where s.plan_id = platform_subscription_plans.id
        and s.creator_id = (select auth.uid())
        and s.status in ('pending', 'trialing', 'active', 'past_due')
        and (s.current_period_end is null or s.current_period_end > pg_catalog.now())
    )
  );

commit;
