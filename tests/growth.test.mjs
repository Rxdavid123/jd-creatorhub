import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import test from 'node:test'

const load = (path) => readFile(new URL(`../${path}`, import.meta.url), 'utf8')
const [campaigns, segments, workflows, runs, checkouts, migration, growthServer] = await Promise.all([
  load('app/api/growth/campaigns/route.ts'),
  load('app/api/growth/segments/route.ts'),
  load('app/api/growth/workflows/route.ts'),
  load('app/api/growth/workflows/[workflowId]/runs/route.ts'),
  load('app/api/growth/checkouts/route.ts'),
  load('supabase/migrations/20261225130000_creator_growth_automation.sql'),
  load('lib/growth/server.ts'),
])

test('campaign APIs authenticate and scope every operation to the session creator', () => {
  for (const method of ['GET', 'POST', 'PATCH', 'DELETE']) {
    assert.match(campaigns, new RegExp(`export async function ${method}\\(`))
  }
  assert.equal((campaigns.match(/if \(!user\) return jsonError\('Authentication required\.'/g) ?? []).length, 4)
  assert.match(campaigns, /insert\(\{ \.\.\.input, creator_id: user\.id \}\)/)
  assert.match(campaigns, /\.update\(\{ \.\.\.input[\s\S]*?\.eq\('creator_id', user\.id\)/)
  assert.match(campaigns, /\.delete\(\)\.eq\('id', body\.id\)\.eq\('creator_id', user\.id\)/)
})

test('campaign validation allowlists fields and constrains schedule and budget values', () => {
  assert.match(growthServer, /campaignTypes = \['product', 'course', 'membership', 'booking'\]/)
  assert.match(growthServer, /campaignChannels = \['email', 'whatsapp', 'multi'\]/)
  assert.match(campaigns, /Number\.isSafeInteger\(value\.budget_minor\)/)
  assert.match(campaigns, /end_date.*start_date/)
  assert.doesNotMatch(campaigns, /\.insert\(body\)/)
})

test('segmentation reads only the signed-in creator store and returns aggregates, not customer records', () => {
  assert.match(segments, /\.from\('stores'\)\.select\('id'\)\.eq\('user_id', userId\)/)
  assert.match(segments, /\.eq\('store_id', store\.id\)/)
  assert.match(segments, /\.in\('status', \['processing', 'fulfilled'\]\)/)
  assert.match(segments, /audiences, products: aggregates\.productCounts, segments: saved/)
  assert.doesNotMatch(segments, /NextResponse\.json\(\{[^}]*customers[,}]/)
})

test('growth tables enable RLS and use creator ownership policies', () => {
  for (const table of ['campaigns', 'email_templates', 'segments', 'abandoned_checkouts', 'workflows', 'workflow_runs', 'notifications']) {
    assert.match(migration, new RegExp(`alter table public\\.creator_growth_${table} enable row level security`))
  }
  for (const policy of ['campaigns_owner', 'templates_owner', 'segments_owner', 'abandoned_owner', 'workflows_owner', 'runs_owner', 'notifications_owner']) {
    assert.match(migration, new RegExp(`creator_growth_${policy}`))
  }
  assert.match(migration, /using \(creator_id = \(select auth\.uid\(\)\)\) with check/)
})

test('workflow execution requires the verified owner and an active workflow', () => {
  assert.match(migration, /v_creator_id uuid := auth\.uid\(\)/)
  assert.match(migration, /creator_id = v_creator_id and status = 'active' for update/)
  assert.match(runs, /if \(!user\) return jsonError\('Authentication required\.'/)
  assert.match(runs, /p_workflow_id: workflowId/)
})

test('workflow execution is durable and idempotent, including notification actions', () => {
  assert.match(migration, /unique \(creator_id, idempotency_key\)/)
  assert.match(migration, /on conflict \(creator_id, idempotency_key\) do nothing/)
  assert.match(migration, /idempotency_key_conflict/)
  assert.match(migration, /unique \(workflow_run_id\)/)
  assert.match(migration, /if v_workflow\.actions @> '\[\{"type":"dashboard_notification"\}\]'::jsonb/)
})

test('checkout recovery requires a confirmed same-store order and matching customer reference', () => {
  assert.match(checkouts, /\.eq\('store_id', store\.id\)\.in\('status', \['processing', 'fulfilled'\]\)/)
  assert.match(checkouts, /checkout\.customer_reference\.trim\(\)\.toLowerCase\(\) !== order\.customer_email\.trim\(\)\.toLowerCase\(\)/)
  assert.match(checkouts, /\.eq\('creator_id', user\.id\)/)
  assert.match(checkouts, /\.is\('recovered_order_id', null\)/)
  assert.match(checkouts, /This checkout was linked to another order/)
  assert.match(checkouts, /\.is\('recovered_order_id', null\)/)
  assert.match(checkouts, /This checkout was linked to another order/)
})
