import assert from 'node:assert/strict'
import test from 'node:test'
import {
  AI_STUDIO_MAX_FIELD_CHARS,
  aiStudioTools,
  buildGenerationPrompt,
  getAiStudioTool,
  parseGenerationRequest,
} from '../lib/ai-studio/catalog.ts'
import { readFile } from 'node:fs/promises'
import { AI_STUDIO_LIMITS } from '../lib/ai-studio/limits.ts'
import { classifyAiProviderError } from '../lib/ai-studio/errors.ts'
import { formatOrderStatsForPrompt, summarizeOrderStats } from '../lib/ai-studio/insights.ts'
import { parseReservationPayload, reserveGenerationSlotWith } from '../lib/ai-studio/reservations.ts'

const MIGRATION_PATH = new URL('../supabase/migrations/20261209110000_ai_studio_atomic_usage_limits.sql', import.meta.url)
const ROUTE_PATH = new URL('../app/api/ai-studio/generate/route.ts', import.meta.url)

const NOW = new Date('2026-12-09T12:00:00.000Z')
const daysAgo = days => new Date(NOW.getTime() - days * 24 * 60 * 60 * 1000).toISOString()

test('every AI Studio tool has a unique id and at least one input field', () => {
  const ids = aiStudioTools.map(tool => tool.id)
  assert.equal(new Set(ids).size, ids.length)
  for (const tool of aiStudioTools) assert.ok(tool.fields.length > 0, `${tool.id} has no fields`)
})

test('parseGenerationRequest rejects unknown tools and non-object bodies', () => {
  assert.equal(parseGenerationRequest(null).ok, false)
  assert.equal(parseGenerationRequest(['product_titles']).ok, false)
  assert.equal(parseGenerationRequest({ toolId: 'does_not_exist', values: {} }).ok, false)
})

test('parseGenerationRequest reports missing required fields by label', () => {
  const result = parseGenerationRequest({ toolId: 'product_description', values: { productDetails: 'Guide' } })
  assert.equal(result.ok, false)
  assert.equal(result.error, 'Product name is required.')
})

test('parseGenerationRequest trims values and drops keys the tool does not declare', () => {
  const result = parseGenerationRequest({
    toolId: 'product_titles',
    values: { productDetails: '  Templates and checklists  ', audience: ' Creators ', injected: 'ignored' },
  })
  assert.equal(result.ok, true)
  assert.equal(result.value.values.productDetails, 'Templates and checklists')
  assert.equal(result.value.values.audience, 'Creators')
  assert.equal('injected' in result.value.values, false)
})

test('parseGenerationRequest enforces field length and rejects NUL characters', () => {
  const tooLong = parseGenerationRequest({
    toolId: 'product_titles',
    values: { productDetails: 'a'.repeat(AI_STUDIO_MAX_FIELD_CHARS + 1) },
  })
  assert.equal(tooLong.ok, false)
  assert.match(tooLong.error, /characters or fewer/)

  const nulCharacter = parseGenerationRequest({
    toolId: 'product_titles',
    values: { productDetails: 'bad\u0000input' },
  })
  assert.equal(nulCharacter.ok, false)
  assert.match(nulCharacter.error, /unsupported characters/)
})

test('buildGenerationPrompt keeps creator input in the user prompt, not the system instruction', () => {
  const tool = getAiStudioTool('product_titles')
  const { system, prompt } = buildGenerationPrompt(tool, { productDetails: 'Templates', audience: 'Creators' })
  assert.ok(system.includes(tool.instruction))
  assert.ok(!system.includes('Templates'))
  assert.ok(prompt.includes('What it includes: Templates'))
  assert.ok(prompt.includes('Who it is for: Creators'))
})

test('usage limits are 6 per rolling minute and 40 per rolling day', () => {
  assert.equal(AI_STUDIO_LIMITS.perMinute, 6)
  assert.equal(AI_STUDIO_LIMITS.perDay, 40)
})

test('reserve_ai_studio_generation takes a per-creator lock before counting and is server-only', async () => {
  const migration = await readFile(MIGRATION_PATH, 'utf8')
  const functionBody = migration.slice(migration.indexOf('create or replace function public.reserve_ai_studio_generation'))

  assert.match(functionBody, /security definer\s+set search_path = ''/)
  const lockIndex = functionBody.indexOf('pg_advisory_xact_lock')
  assert.ok(lockIndex > 0, 'missing advisory lock')
  assert.ok(lockIndex < functionBody.indexOf('count(*)'), 'lock must be taken before counting')
  assert.match(migration, /revoke all on function public\.reserve_ai_studio_generation\(uuid, integer, integer\) from public, anon, authenticated/)
  assert.match(migration, /grant execute on function public\.reserve_ai_studio_generation\(uuid, integer, integer\) to service_role/)
  assert.doesNotMatch(migration, /grant execute on function public\.reserve_ai_studio_generation[^;]*authenticated/)
})

test('usage reservation table has RLS enabled and no policies or grants for browser roles', async () => {
  const migration = await readFile(MIGRATION_PATH, 'utf8')
  assert.match(migration, /alter table public\.ai_studio_usage_reservations enable row level security/)
  assert.match(migration, /revoke all on public\.ai_studio_usage_reservations from anon, authenticated/)
  assert.doesNotMatch(migration, /create policy[^;]*ai_studio_usage_reservations/)
  assert.doesNotMatch(migration, /grant [^;]*on public\.ai_studio_usage_reservations to (anon|authenticated)/)
})

test('parseReservationPayload accepts only well-formed RPC results and fails closed otherwise', () => {
  assert.deepEqual(parseReservationPayload({ allowed: true }), { allowed: true })
  assert.deepEqual(parseReservationPayload({ allowed: false, retryAfterSeconds: 60 }), {
    allowed: false,
    retryAfterSeconds: 60,
  })
  assert.equal(parseReservationPayload(null), null)
  assert.equal(parseReservationPayload({ allowed: 'yes' }), null)
  assert.equal(parseReservationPayload({ allowed: false, retryAfterSeconds: 0 }), null)
  assert.equal(parseReservationPayload({ allowed: false, retryAfterSeconds: 1.5 }), null)
})

test('reserveGenerationSlotWith sends the creator and configured limits to the reservation RPC', async () => {
  const calls = []
  const client = {
    rpc: async (name, args) => {
      calls.push({ name, args })
      return { data: { allowed: true }, error: null }
    },
  }

  const result = await reserveGenerationSlotWith(client, 'creator-1', AI_STUDIO_LIMITS)
  assert.deepEqual(result, { allowed: true })
  assert.deepEqual(calls, [
    {
      name: 'reserve_ai_studio_generation',
      args: { p_creator_id: 'creator-1', p_per_minute: 6, p_per_day: 40 },
    },
  ])
})

test('reserveGenerationSlotWith returns null on RPC failure so the route fails closed', async () => {
  const client = { rpc: async () => ({ data: null, error: { code: 'XX000' } }) }
  assert.equal(await reserveGenerationSlotWith(client, 'creator-1', AI_STUDIO_LIMITS), null)
})

test('generate route reserves a slot from the verified session user before any provider call', async () => {
  const route = await readFile(ROUTE_PATH, 'utf8')

  assert.match(route, /reserveGenerationSlot\(auth\.user\.id, AI_STUDIO_LIMITS\)/)
  assert.ok(route.indexOf('reserveGenerationSlot(') < route.indexOf('generateText({'))
  assert.doesNotMatch(route, /SUPABASE_SERVICE_ROLE_KEY|createAdminClient|readUsageCounts|evaluateGenerationLimit/)
})

test('classifyAiProviderError maps provider status and timeouts without forwarding provider messages', () => {
  const rateLimited = classifyAiProviderError(Object.assign(new Error('quota for account 123'), { statusCode: 429 }))
  assert.equal(rateLimited.code, 'ai_rate_limited')
  assert.equal(rateLimited.status, 429)

  const timeoutError = new Error('aborted')
  timeoutError.name = 'TimeoutError'
  assert.equal(classifyAiProviderError(timeoutError).code, 'ai_timeout')

  const unavailable = classifyAiProviderError(new Error('connect ECONNREFUSED internal-host'))
  assert.equal(unavailable.code, 'ai_provider_unavailable')
  assert.equal(unavailable.status, 503)
  assert.ok(!unavailable.message.includes('ECONNREFUSED'))
})

test('summarizeOrderStats counts only orders inside the window and excludes cancelled revenue', () => {
  const stats = summarizeOrderStats(
    [
      { status: 'fulfilled', currency: 'INR', total_minor: 100000, created_at: daysAgo(2) },
      { status: 'cancelled', currency: 'INR', total_minor: 50000, created_at: daysAgo(3) },
      { status: 'pending', currency: 'INR', total_minor: '20000', created_at: daysAgo(1) },
      { status: 'fulfilled', currency: 'INR', total_minor: 999999, created_at: daysAgo(45) },
    ],
    NOW,
  )

  assert.equal(stats.orderCount, 3)
  assert.equal(stats.fulfilledCount, 1)
  assert.equal(stats.openCount, 1)
  assert.equal(stats.cancelledCount, 1)
  assert.deepEqual(stats.revenue, [{ currency: 'INR', totalMinor: 120000, orderCount: 2 }])
})

test('formatOrderStatsForPrompt states actual figures in readable form', () => {
  const stats = summarizeOrderStats(
    [{ status: 'fulfilled', currency: 'INR', total_minor: 120000, created_at: daysAgo(2) }],
    NOW,
  )
  const summary = formatOrderStatsForPrompt(stats)
  assert.ok(summary.includes('Orders in the last 30 days: 1'))
  assert.ok(summary.includes('INR 1200.00 from 1 orders'))
})

test('formatOrderStatsForPrompt reports an empty window plainly', () => {
  assert.equal(formatOrderStatsForPrompt(summarizeOrderStats([], NOW)), 'No orders in the last 30 days.')
})
