import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import test from 'node:test'
import { getIpRateLimitBucket } from '../lib/server-rate-limit.ts'

const load = (path) => readFile(new URL(`../${path}`, import.meta.url), 'utf8')
const [click, analytics, checkout, sync, purchaseLibrary, tickets, migration] = await Promise.all([
  load('app/api/affiliates/click/route.ts'),
  load('app/api/analytics/creator/route.ts'),
  load('app/api/payments/razorpay/checkout/route.ts'),
  load('app/api/platform/subscriptions/sync/route.ts'),
  load('app/api/purchase-library/account/route.ts'),
  load('app/api/platform/admin/tickets/route.ts'),
  load('supabase/migrations/20261228110000_security_abuse_controls.sql'),
])

test('all six costly endpoints use durable server-side limits', () => {
  for (const route of [click, analytics, checkout, sync, purchaseLibrary, tickets]) {
    assert.match(route, /consumeDurableRateLimit\(/)
    assert.match(route, /=== 'unavailable'/)
    assert.match(route, /=== 'limited'/)
  }
  assert.match(click, /getIpRateLimitBucket\(request, 'affiliate-click'\)/)
  assert.match(analytics, /\$\{user\.id\}:creator-analytics/)
  assert.match(checkout, /getIpRateLimitBucket\(request, 'razorpay-checkout'\)/)
  assert.match(checkout, /consumeDurableRateLimit\(bucketKey, 6, 60\)/)
  assert.match(checkout, /consumeDurableRateLimit\(`\$\{bucketKey\}:hour`, 30, 3600\)/)
  assert.match(sync, /\$\{user\.id\}:subscription-sync`, 1, 60/)
  assert.match(purchaseLibrary, /\$\{user\.id\}:purchase-library/)
})

test('public IP buckets use the platform IP header, are pseudonymized, and fail closed in production', () => {
  const originalSecret = process.env.SUPABASE_JWT_SECRET
  const originalNodeEnv = process.env.NODE_ENV
  process.env.SUPABASE_JWT_SECRET = 'rate-limit-test-secret'
  process.env.NODE_ENV = 'production'
  try {
    const first = new Request('https://creator.example/api', {
      headers: { 'x-real-ip': '203.0.113.7', 'x-forwarded-for': '198.51.100.99' },
    })
    const sameClient = new Request('https://creator.example/api', {
      headers: { 'x-real-ip': '203.0.113.7', 'x-forwarded-for': '192.0.2.99' },
    })
    const otherClient = new Request('https://creator.example/api', { headers: { 'x-real-ip': '203.0.113.8' } })
    assert.equal(getIpRateLimitBucket(first, 'checkout'), getIpRateLimitBucket(sameClient, 'checkout'))
    assert.notEqual(getIpRateLimitBucket(first, 'checkout'), getIpRateLimitBucket(otherClient, 'checkout'))
    assert.equal(getIpRateLimitBucket(new Request('https://creator.example/api'), 'checkout'), null)
    assert.equal(getIpRateLimitBucket(first, 'invalid scope'), null)
    assert.doesNotMatch(getIpRateLimitBucket(first, 'checkout'), /203\.0\.113/)
  } finally {
    if (originalSecret === undefined) delete process.env.SUPABASE_JWT_SECRET
    else process.env.SUPABASE_JWT_SECRET = originalSecret
    if (originalNodeEnv === undefined) delete process.env.NODE_ENV
    else process.env.NODE_ENV = originalNodeEnv
  }
})

test('ticket creation and updates write their audit records inside the same restricted RPC', () => {
  assert.match(tickets, /userCanManagePlatform\(user\)/)
  assert.match(tickets, /rpc\('create_platform_admin_ticket_with_audit'/)
  assert.match(tickets, /rpc\('update_platform_admin_ticket_with_audit'/)
  assert.doesNotMatch(tickets, /from\('platform_admin_tickets'\)\.(?:insert|update)/)
  assert.doesNotMatch(tickets, /from\('platform_admin_audit_logs'\)\.insert/)

  assert.match(migration, /create or replace function public\.create_platform_admin_ticket_with_audit/)
  assert.match(migration, /create or replace function public\.update_platform_admin_ticket_with_audit/)
  assert.match(migration, /insert into public\.platform_admin_audit_logs/)
  assert.match(migration, /revoke all on function public\.update_platform_admin_ticket_with_audit[\s\S]*?from public, anon, authenticated/)
  assert.match(migration, /grant execute on function public\.update_platform_admin_ticket_with_audit[\s\S]*?to service_role/)
  assert.match(migration, /jsonb_object_keys\(p_changes\)/)
  assert.match(migration, /changedFields/)
})

test('durable rate buckets have expiry indexing and bounded stale-entry cleanup', () => {
  assert.match(migration, /platform_admin_rate_limits_window_started_idx/)
  assert.match(migration, /window_started_at < pg_catalog\.now\(\) - interval '1 day'/)
  assert.match(migration, /limit 500/)
})
