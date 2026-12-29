import assert from 'node:assert/strict'
import fs from 'node:fs'
import test from 'node:test'

const {
  canTransitionSubscriptionStatus,
  featureIsAvailable,
  isPlatformSuperAdmin,
  limitAllows,
  parsePlatformPlanInput,
} = await import('../lib/platform-subscription-rules.ts')

const migration = fs.readFileSync('supabase/migrations/20261204130000_platform_subscription_foundation.sql', 'utf8')
const pricingMigration = fs.readFileSync('supabase/migrations/20261205110000_configure_platform_subscription_pricing_and_limits.sql', 'utf8')
const billingRoute = fs.readFileSync('app/api/platform/billing/route.ts', 'utf8')
const planRoute = fs.readFileSync('app/api/platform/admin/plans/route.ts', 'utf8')
const overviewRoute = fs.readFileSync('app/api/platform/admin/overview/route.ts', 'utf8')
const reviewRoute = fs.readFileSync('app/api/platform/admin/requests/[id]/route.ts', 'utf8')
const bootstrapScript = fs.readFileSync('scripts/platform-super-admin.mjs', 'utf8')

const basePlan = {
  slug: 'free',
  name: 'Free',
  description: '',
  monthly_price_minor: 0,
  quarterly_price_minor: 0,
  yearly_price_minor: 0,
  trial_days: 0,
  currency: 'INR',
  max_products: null,
  max_courses: null,
  max_booking_services: null,
  max_membership_plans: null,
  max_storage_bytes: null,
  storefront_custom_domain: null,
  storefront_analytics: null,
  storefront_remove_branding: null,
  memberships_enabled: null,
  membership_analytics: null,
  is_active: true,
  is_published: true,
  display_order: 0,
}

test('super-admin authorization trusts app_metadata only', () => {
  assert.equal(isPlatformSuperAdmin({ platform_role: 'super_admin' }), true)
  assert.equal(isPlatformSuperAdmin({ platform_role: 'creator' }), false)
  assert.equal(isPlatformSuperAdmin(null), false)
  assert.equal(isPlatformSuperAdmin({ user_metadata: { platform_role: 'super_admin' } }), false)
})

test('plan limits fail closed when configured and allow unconfigured limits', () => {
  assert.equal(limitAllows(5, 4), true)
  assert.equal(limitAllows(5, 5), false)
  assert.equal(limitAllows(0, 0), false)
  assert.equal(limitAllows(null, 100), true)
  assert.equal(limitAllows(10, -1), false)
  assert.equal(featureIsAvailable(true), true)
  assert.equal(featureIsAvailable(false), false)
  assert.equal(featureIsAvailable(null), true)
})

test('subscription status transitions cannot reopen terminal states', () => {
  assert.equal(canTransitionSubscriptionStatus('pending', 'active'), true)
  assert.equal(canTransitionSubscriptionStatus('active', 'past_due'), true)
  assert.equal(canTransitionSubscriptionStatus('past_due', 'active'), true)
  assert.equal(canTransitionSubscriptionStatus('active', 'paused'), true)
  assert.equal(canTransitionSubscriptionStatus('paused', 'active'), true)
  assert.equal(canTransitionSubscriptionStatus('active', 'expired'), false)
  assert.equal(canTransitionSubscriptionStatus('canceled', 'active'), false)
  assert.equal(canTransitionSubscriptionStatus('expired', 'trialing'), false)
})

test('plan input validation preserves unset commercial prices and rejects invalid values', () => {
  assert.equal('value' in parsePlatformPlanInput(basePlan), true)
  assert.equal('value' in parsePlatformPlanInput({ ...basePlan, monthly_price_minor: -1 }), false)
  assert.equal('value' in parsePlatformPlanInput({ ...basePlan, slug: 'Paid Plan' }), false)
  assert.equal('value' in parsePlatformPlanInput({ ...basePlan, is_active: false }), false)
  assert.equal('value' in parsePlatformPlanInput({ ...basePlan, monthly_price_minor: 1 }), false)
  assert.equal('value' in parsePlatformPlanInput({ ...basePlan, yearly_price_minor: 1 }), false)
  assert.equal('value' in parsePlatformPlanInput({ ...basePlan, slug: 'starter', monthly_price_minor: null, yearly_price_minor: null }), true)
})

test('migration isolates platform billing and protects customer payment flows', () => {
  for (const table of ['platform_subscription_plans', 'platform_subscriptions', 'platform_billing_records', 'platform_subscription_change_requests']) {
    assert.match(migration, new RegExp(`create table public\\.${table}`))
    assert.match(migration, new RegExp(`alter table public\\.${table} enable row level security`))
  }
  assert.match(migration, /insert into public\.platform_subscription_plans[\s\S]*?\('starter',[\s\S]*?null, null/)
  assert.match(migration, /platform_subscriptions_one_current_per_creator_idx/)
  assert.match(migration, /platform_subscriptions_status_transition/)
  assert.match(migration, /storage_objects_platform_quota/)
  assert.match(migration, /products_platform_quota/)
  assert.match(migration, /courses_platform_quota/)
  assert.match(migration, /booking_services_platform_quota/)
  assert.match(migration, /creator_membership_plans_platform_quota/)
  assert.match(migration, /platform_feature_not_included/)
  assert.match(migration, /public\.is_platform_super_admin\(\)/)
  assert.match(migration, /auth\.jwt\(\) -> 'app_metadata'/)
  assert.match(migration, /creator_id = \(select auth\.uid\(\)\)/)
  assert.match(migration, /platform_billing_creator_read/)
  assert.doesNotMatch(migration, /create table public\.(orders|payments|creator_memberships)\b/i)
  assert.doesNotMatch(migration, /razorpay|checkout/i)
})

test('ordinary users cannot write paid subscriptions or private billing records', () => {
  assert.match(migration, /grant select on public\.platform_subscriptions, public\.platform_billing_records to authenticated/i)
  assert.doesNotMatch(migration, /grant (?:insert|update|delete|all)[\s\S]{0,100}public\.platform_subscriptions[\s\S]{0,60}authenticated/i)
  assert.doesNotMatch(migration, /grant (?:insert|update|delete|all)[\s\S]{0,100}public\.platform_billing_records[\s\S]{0,60}authenticated/i)
  assert.match(migration, /grant all on public\.platform_subscription_plans, public\.platform_subscriptions, public\.platform_billing_records, public\.platform_subscription_change_requests to service_role/i)
  assert.match(migration, /request_platform_subscription_change/)
})

test('admin APIs enforce trusted authorization independently and never use service credentials', () => {
  for (const [source, expectedChecks] of [[planRoute, 2], [overviewRoute, 1], [reviewRoute, 1]]) {
    assert.equal([...source.matchAll(/userCanManagePlatform\(user\)/g)].length, expectedChecks)
    assert.doesNotMatch(source, /SUPABASE_SERVICE_ROLE_KEY|adminClient/)
  }
  assert.match(billingRoute, /request_platform_subscription_change/)
  assert.doesNotMatch(billingRoute, /from\('platform_subscriptions'\)\.insert|from\('platform_subscriptions'\)\.update/)
  assert.match(reviewRoute, /body\?\.status !== 'reviewed' && body\?\.status !== 'declined'/)
})

test('manual Super Admin bootstrap requires an explicit existing user and trusted app metadata', () => {
  assert.match(bootstrapScript, /const \[action, userId, confirmation, \.\.\.extraArguments\] = process\.argv\.slice\(2\)/)
  assert.match(bootstrapScript, /userIdPattern\.test\(userId \|\| ''\)/)
  assert.match(bootstrapScript, /confirmation !== '--confirm'/)
  assert.match(bootstrapScript, /process\.env\.SUPABASE_URL/)
  assert.match(bootstrapScript, /process\.env\.SUPABASE_SERVICE_ROLE_KEY/)
  assert.match(bootstrapScript, /auth\.admin\.getUserById\(userId\)/)
  assert.match(bootstrapScript, /auth\.admin\.updateUserById\(userId, \{\s*app_metadata: nextAppMetadata/s)
  assert.match(bootstrapScript, /auth\.admin\.getUserById\(userId\)[\s\S]*?Verified:/)
  assert.doesNotMatch(bootstrapScript, /user_metadata|NEXT_PUBLIC_|app\/api\/|\bfetch\s*\(/)
})

test('pricing migration configures approved INR prices and exact resource limits', () => {
  assert.match(pricingMigration, /\('free',\s*0::bigint,\s*0::bigint,\s*5::integer,\s*1::integer,\s*1::integer,\s*1::integer,\s*524288000::bigint\)/)
  assert.match(pricingMigration, /\('starter',\s*49900::bigint,\s*499900::bigint,\s*25::integer,\s*5::integer,\s*5::integer,\s*3::integer,\s*5368709120::bigint\)/)
  assert.match(pricingMigration, /\('professional',\s*99900::bigint,\s*999900::bigint,\s*100::integer,\s*25::integer,\s*20::integer,\s*10::integer,\s*26843545600::bigint\)/)
  assert.match(pricingMigration, /\('business',\s*249900::bigint,\s*2499900::bigint,\s*null::integer,\s*null::integer,\s*null::integer,\s*null::integer,\s*107374182400::bigint\)/)
  assert.match(pricingMigration, /currency = 'INR'/)
})

test('pricing migration updates existing rows only and protects the active Free plan', () => {
  assert.match(pricingMigration, /update public\.platform_subscription_plans/i)
  assert.doesNotMatch(pricingMigration, /insert into public\.platform_subscription_plans/i)
  assert.match(pricingMigration, /platform_subscription_plan_catalog_mismatch/)
  assert.match(pricingMigration, /platform_free_plan_must_remain_active_and_free/)
  assert.match(pricingMigration, /platform_paid_plans_must_remain_active/)
  assert.match(migration, /check \(slug <> 'free' or \(is_active = true and monthly_price_minor = 0 and yearly_price_minor = 0\)\)/)
  assert.match(migration, /create trigger platform_free_plan_protected/)
  assert.doesNotMatch(pricingMigration, /set\s+is_active\s*=/i)
  assert.doesNotMatch(pricingMigration, /update public\.(platform_subscriptions|platform_billing_records)\b/i)
  assert.doesNotMatch(pricingMigration, /razorpay|checkout/i)
})

test('unapproved feature flags are preserved without changing their current meaning', () => {
  for (const flag of [
    'storefront_custom_domain',
    'storefront_analytics',
    'storefront_remove_branding',
    'memberships_enabled',
    'membership_analytics',
  ]) {
    assert.doesNotMatch(pricingMigration, new RegExp(`\\b${flag}\\b`))
  }
  assert.match(migration, /if plan_row\.memberships_enabled is false/)
})

test('database quotas enforce resource and storage caps, with NULL meaning unlimited', () => {
  for (const trigger of [
    'products_platform_quota',
    'courses_platform_quota',
    'booking_services_platform_quota',
    'creator_membership_plans_platform_quota',
  ]) {
    assert.match(migration, new RegExp(trigger))
  }
  assert.match(migration, /if resource_limit is not null and resource_usage >= resource_limit/)
  assert.match(migration, /if plan_row\.max_storage_bytes is not null then/)
  assert.match(migration, /if \(new\.metadata ->> 'size'\) ~ '\^\[0-9\]\+\$'/)
  assert.equal(limitAllows(null, 100, 100), true)
})

test('platform subscriptions remain separate from creator membership plans', () => {
  assert.match(migration, /create table public\.platform_subscriptions[\s\S]*?plan_id uuid not null references public\.platform_subscription_plans\(id\)/i)
  assert.match(migration, /elsif tg_table_name = 'creator_membership_plans'[\s\S]*?resource_key := 'memberships'/)
  assert.match(migration, /from public\.creator_membership_plans m/)
  assert.doesNotMatch(pricingMigration, /create\s+table\s+public\.(platform_subscriptions|creator_memberships|creator_membership_plans)/i)
})
