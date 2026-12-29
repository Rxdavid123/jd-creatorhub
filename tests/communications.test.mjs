import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import test from 'node:test'

const { escapeEmailHtml, renderEmailTemplate } = await import('../lib/communications/email-templates.ts')
const { retryDisposition } = await import('../lib/communications/delivery-state.ts')
const { canManageCommunications, shouldQueueEmail } = await import('../lib/communications/policies.ts')
const migration = await readFile(new URL('../supabase/migrations/20261226110000_communications_center.sql', import.meta.url), 'utf8')
const adminRoute = await readFile(new URL('../app/api/communications/admin/route.ts', import.meta.url), 'utf8')

test('email variable substitution safely escapes values and rejects unsafe action URLs', () => {
  const result = renderEmailTemplate('welcome', { name: '<img src=x onerror=alert(1)>', action_url: '/dashboard' })
  assert.ok(result)
  assert.equal(result.html.includes('<img'), false)
  assert.match(result.html, /&lt;img/)
  assert.match(result.text, /&lt;img/)
  assert.match(result.subject, /&lt;img/)
  assert.equal(renderEmailTemplate('welcome', { name: 'A', action_url: 'javascript:alert(1)' }).html.includes('javascript:'), false)
  assert.equal(renderEmailTemplate('welcome', { name: 'A', action_url: '/\\\\evil.example' }).html.includes('\\\\evil'), false)
  assert.equal(escapeEmailHtml('"&\''), '&quot;&amp;&#39;')
  assert.equal(renderEmailTemplate('unlisted', {}), null)
})

test('outbox has stable unique idempotency and bounded exponential retry disposition', () => {
  assert.match(migration, /idempotency_key text not null unique/)
  assert.deepEqual(retryDisposition(1, true), { status: 'pending', delaySeconds: 30 })
  assert.deepEqual(retryDisposition(4, true), { status: 'pending', delaySeconds: 240 })
  assert.deepEqual(retryDisposition(8, true), { status: 'dead_letter', delaySeconds: null })
  assert.deepEqual(retryDisposition(2, false), { status: 'failed', delaySeconds: null })
})

test('email channel preferences cannot disable mandatory security mail', () => {
  const disabled = { categories: { orders: { email: false }, security: { email: false } } }
  assert.equal(shouldQueueEmail('orders', disabled), false)
  assert.equal(shouldQueueEmail('security', disabled), true)
  assert.equal(shouldQueueEmail('orders', null), false)
  assert.equal(shouldQueueEmail('orders', { categories: { orders: { email: true } } }), true)
})

test('admin operations require trusted super-admin metadata and broadcast writes stay server-gated', () => {
  assert.equal(canManageCommunications({ platform_role: 'super_admin' }), true)
  assert.equal(canManageCommunications({ platform_role: 'admin' }), false)
  assert.equal(canManageCommunications({ user_metadata: { platform_role: 'super_admin' } }), false)
  assert.match(adminRoute, /if \(!canManageCommunications\(user\.app_metadata\)\)/)
  assert.match(migration, /create policy platform_announcements_admin_read[\s\S]*?public\.is_platform_super_admin\(\)/)
  assert.match(migration, /create policy platform_notifications_read_own[\s\S]*?recipient_id = \(select auth\.uid\(\)\)/)
  assert.match(migration, /create policy platform_communications_audit_admin_read[\s\S]*?public\.is_platform_super_admin\(\)/)
})
