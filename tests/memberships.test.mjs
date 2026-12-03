import assert from 'node:assert/strict'
import fs from 'node:fs'

const migration = fs.readFileSync('supabase/migrations/20261204120000_creator_memberships.sql', 'utf8')
const plansRoute = fs.readFileSync('app/api/memberships/plans/route.ts', 'utf8')
const enrollmentsRoute = fs.readFileSync('app/api/memberships/enrollments/route.ts', 'utf8')
const accessHelper = fs.readFileSync('lib/membership-access.ts', 'utf8')
const customerPage = fs.readFileSync('app/memberships/page.tsx', 'utf8')

for (const table of ['creator_membership_plans', 'creator_memberships']) {
  assert.match(migration, new RegExp(`create table public\\.${table}`))
  assert.match(migration, new RegExp(`alter table public\\.${table} enable row level security`))
}
assert.match(migration, /create unique index creator_memberships_one_open_enrollment_idx/)
assert.match(migration, /create or replace function public\.create_creator_membership_enrollment/)
assert.match(migration, /security definer[\s\S]*?set search_path = ''/i)
assert.match(migration, /grant execute on function public\.create_creator_membership_enrollment\(uuid\) to authenticated/i)
assert.match(migration, /member_user_id = \(select auth\.uid\(\)\)/)
assert.match(migration, /plan_row\.price_minor = 0[\s\S]*?membership_status := 'active'[\s\S]*?else[\s\S]*?membership_status := 'pending'/)

assert.match(plansRoute, /\.eq\('user_id', user\.id\)/)
assert.match(plansRoute, /store_id: context\.store\.id/)
assert.match(plansRoute, /\.eq\('store_id', context\.store\.id\)/)
assert.match(plansRoute, /Number\.isSafeInteger\(priceMinor\)/)
assert.doesNotMatch(plansRoute, /SUPABASE_SERVICE_ROLE_KEY|adminClient/)

assert.match(enrollmentsRoute, /rpc\('create_creator_membership_enrollment'/)
assert.match(enrollmentsRoute, /\.eq\('member_user_id', user\.id\)/)
assert.match(enrollmentsRoute, /\.in\('status', \['active', 'pending'\]\)/)
assert.doesNotMatch(enrollmentsRoute, /razorpay|checkout|payment captured/i)
assert.match(accessHelper, /rpc\('has_active_creator_membership'/)
assert.match(customerPage, /\.eq\('member_user_id', user\.id\)/)

console.log('creator membership security checks passed')
