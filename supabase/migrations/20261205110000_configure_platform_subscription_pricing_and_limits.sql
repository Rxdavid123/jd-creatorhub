begin;

do $guard$
begin
  if (
    select count(*)
    from public.platform_subscription_plans
    where slug in ('free', 'starter', 'professional', 'business')
  ) <> 4 then
    raise exception 'platform_subscription_plan_catalog_mismatch'
      using errcode = '23514';
  end if;

  if not exists (
    select 1
    from public.platform_subscription_plans
    where slug = 'free'
      and is_active is true
      and monthly_price_minor = 0
      and yearly_price_minor = 0
  ) then
    raise exception 'platform_free_plan_must_remain_active_and_free'
      using errcode = '23514';
  end if;

  if (
    select count(*)
    from public.platform_subscription_plans
    where slug in ('starter', 'professional', 'business')
      and is_active is true
  ) <> 3 then
    raise exception 'platform_paid_plans_must_remain_active'
      using errcode = '23514';
  end if;
end;
$guard$;

update public.platform_subscription_plans as plan
set monthly_price_minor = approved.monthly_price_minor,
    yearly_price_minor = approved.yearly_price_minor,
    currency = 'INR',
    max_products = approved.max_products,
    max_courses = approved.max_courses,
    max_booking_services = approved.max_booking_services,
    max_membership_plans = approved.max_membership_plans,
    max_storage_bytes = approved.max_storage_bytes,
    updated_at = pg_catalog.now()
from (values
  ('free', 0::bigint, 0::bigint, 5::integer, 1::integer, 1::integer, 1::integer, 524288000::bigint),
  ('starter', 49900::bigint, 499900::bigint, 25::integer, 5::integer, 5::integer, 3::integer, 5368709120::bigint),
  ('professional', 99900::bigint, 999900::bigint, 100::integer, 25::integer, 20::integer, 10::integer, 26843545600::bigint),
  ('business', 249900::bigint, 2499900::bigint, null::integer, null::integer, null::integer, null::integer, 107374182400::bigint)
) as approved(slug, monthly_price_minor, yearly_price_minor, max_products, max_courses, max_booking_services, max_membership_plans, max_storage_bytes)
where plan.slug = approved.slug;

commit;
