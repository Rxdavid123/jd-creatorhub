import assert from 'node:assert/strict'
import test from 'node:test'
import { readFile } from 'node:fs/promises'
import { parseAssistantRequest } from '../lib/ai-assistant/catalog.ts'
import { summarizeSnapshotForPrompt } from '../lib/ai-assistant/business-data.ts'

const migrationUrl = new URL('../supabase/migrations/20261225120000_creator_ai_assistant.sql', import.meta.url)
const chatRouteUrl = new URL('../app/api/ai-assistant/chat/route.ts', import.meta.url)
const historyRouteUrl = new URL('../app/api/ai-assistant/history/route.ts', import.meta.url)

const snapshot = {
  hasStore: true,
  generatedAt: '2026-12-25T00:00:00.000Z',
  windowDays: 90,
  customerWindowDays: 365,
  ordersLast90Days: 3,
  fulfilledOrdersLast90Days: 2,
  openOrdersLast90Days: 1,
  cancelledOrdersLast90Days: 0,
  fulfilledRevenueLast90Days: [{ currency: 'INR', totalMinor: 120000, orderCount: 2 }],
  customersLast365Days: 2,
  repeatCustomersLast365Days: 1,
  averageOrdersPerCustomerLast365Days: 1.5,
  projectedRevenueNext30Days: [{ currency: 'INR', totalMinor: 40000, orderCount: 2 }],
  products: [{ id: 'product-id', name: 'Guide', description: 'A creator guide', price: 499, currency: 'INR', status: 'published', fulfilledUnitsLast90Days: 2 }],
  dataLimited: false,
}

test('assistant request parser accepts known modules and trims bounded messages', () => {
  const parsed = parseAssistantRequest({ module: 'sales_insights', message: '  Review my sales  ' })
  assert.equal(parsed.ok, true)
  assert.equal(parsed.value.module.id, 'sales_insights')
  assert.equal(parsed.value.message, 'Review my sales')
  assert.equal(parsed.value.conversationId, null)
})

test('assistant request parser rejects malformed input, unknown modules, NUL, oversize, and bad IDs', () => {
  assert.equal(parseAssistantRequest(null).ok, false)
  assert.equal(parseAssistantRequest({ module: 'fake', message: 'hello' }).ok, false)
  assert.equal(parseAssistantRequest({ module: 'business_advisor', message: 'bad\u0000input' }).ok, false)
  assert.equal(parseAssistantRequest({ module: 'business_advisor', message: 'x'.repeat(2501) }).ok, false)
  assert.equal(parseAssistantRequest({ module: 'business_advisor', message: 'hello', conversationId: 'not-a-uuid' }).ok, false)
})

test('assistant prompt snapshot contains real aggregates but no customer identifiers', () => {
  const promptData = summarizeSnapshotForPrompt(snapshot)
  const serialized = JSON.stringify(promptData)
  assert.equal(promptData.actual.fulfilledRevenueLast90Days[0].totalMinor, 120000)
  assert.equal(promptData.estimate.projectedRevenueNext30Days[0].totalMinor, 40000)
  assert.doesNotMatch(serialized, /customer_email|customer_name|product-id/)
  assert.match(serialized, /estimate/i)
})

test('assistant tables use RLS and enforce both creator and parent-conversation ownership', async () => {
  const migration = await readFile(migrationUrl, 'utf8')
  assert.match(migration, /alter table public\.creator_ai_conversations enable row level security/)
  assert.match(migration, /alter table public\.creator_ai_messages enable row level security/)
  assert.match(migration, /creator_ai_conversations_select_own[\s\S]*?creator_id = \(select auth\.uid\(\)\)/)
  assert.match(migration, /creator_ai_messages_select_own[\s\S]*?creator_id = \(select auth\.uid\(\)\)[\s\S]*?c\.creator_id = \(select auth\.uid\(\)\)/)
  assert.match(migration, /foreign key \(conversation_id, creator_id\)[\s\S]*?references public\.creator_ai_conversations\(id, creator_id\)/)
  assert.match(migration, /revoke all on public\.creator_ai_messages from anon, authenticated/)
})

test('chat route authenticates, scopes conversations to the verified creator, and reuses the free AI Studio model', async () => {
  const route = await readFile(chatRouteUrl, 'utf8')
  assert.match(route, /supabase\.auth\.getUser\(\)/)
  assert.match(route, /\.eq\('creator_id', auth\.user\.id\)/)
  assert.match(route, /loadCreatorBusinessSnapshot\(supabase, auth\.user\.id\)/)
  assert.match(route, /model: AI_STUDIO_MODEL/)
  assert.match(route, /reasoning: 'none'/)
  assert.match(route, /reserveGenerationSlot\(auth\.user\.id, AI_STUDIO_LIMITS\)/)
  assert.doesNotMatch(route, /SUPABASE_SERVICE_ROLE_KEY|createAdminClient/)
})

test('history route authenticates and scopes message reads by conversation and creator', async () => {
  const route = await readFile(historyRouteUrl, 'utf8')
  assert.match(route, /supabase\.auth\.getUser\(\)/)
  assert.match(route, /\.eq\('id', conversationId\)[\s\S]*?\.eq\('creator_id', auth\.user\.id\)/)
  assert.match(route, /\.eq\('conversation_id', conversation\.id\)[\s\S]*?\.eq\('creator_id', auth\.user\.id\)/)
})
