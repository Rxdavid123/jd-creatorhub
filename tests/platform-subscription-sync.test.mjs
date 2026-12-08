import assert from 'node:assert/strict'
import fs from 'node:fs'
import test from 'node:test'
import {
  describeSyncOutcome,
  planProviderSyncActions,
  readProviderSubscription,
  selectUnpaidPeriodInvoices,
} from '../lib/platform-subscription-sync.ts'

const subscriptionId = 'sub_testSubscription123'
const planId = 'plan_testPlan456'
const nowMs = Date.parse('2026-06-15T00:00:00.000Z')
const futureCycleEndSeconds = 1789000000
const pastCycleEndSeconds = 1700000000
const expected = { subscriptionId, planId }
const activeLocal = { hasSubscriptionRow: true, localStatus: 'active', localPeriodEndMs: Date.parse('2026-07-01T00:00:00.000Z') }
const attemptOnlyLocal = { hasSubscriptionRow: false, localStatus: null, localPeriodEndMs: null }
const snapshot = (overrides = {}) => ({ status: 'active', cancelAtCycleEnd: false, cycleEndSeconds: null, ...overrides })
const providerEntity = (overrides = {}) => ({
  id: subscriptionId,
  plan_id: planId,
  status: 'active',
  cancel_at_cycle_end: false,
  current_end: futureCycleEndSeconds,
  ...overrides,
})

const syncRoute = fs.readFileSync('app/api/platform/subscriptions/sync/route.ts', 'utf8')
const billingUi = fs.readFileSync('components/platform-subscriptions/billing-dashboard.tsx', 'utf8')

test('provider subscription must match the stored subscription ID and plan ID', () => {
  assert.deepEqual(readProviderSubscription(providerEntity({ id: 'sub_other' }), expected), { ok: false, reason: 'subscription_mismatch' })
  assert.deepEqual(readProviderSubscription(providerEntity({ plan_id: 'plan_other' }), expected), { ok: false, reason: 'plan_mismatch' })
})

test('malformed or unrecognized provider responses are rejected without changing local state', () => {
  const malformed = [
    null,
    [],
    providerEntity({ status: 'unknown_state' }),
    providerEntity({ cancel_at_cycle_end: 'yes' }),
    providerEntity({ current_end: -1 }),
    providerEntity({ current_end: '1789000000' }),
  ]
  for (const entity of malformed) {
    assert.deepEqual(readProviderSubscription(entity, expected), { ok: false, reason: 'malformed' })
  }
})

test('cancel flag accepts boolean or 0/1 values and a missing cycle end is allowed', () => {
  const reading = readProviderSubscription(providerEntity({ cancel_at_cycle_end: 1, current_end: undefined }), expected)
  assert.deepEqual(reading, { ok: true, snapshot: { status: 'active', cancelAtCycleEnd: true, cycleEndSeconds: null } })
})

test('cancelled provider status finishes the local subscription as canceled', () => {
  assert.deepEqual(
    planProviderSyncActions(snapshot({ status: 'cancelled' }), activeLocal, nowMs),
    [{ type: 'finish', finalStatus: 'canceled' }],
  )
})

test('scheduled cancellation keeps paid access until the provider cycle end', () => {
  const actions = planProviderSyncActions(
    snapshot({ status: 'cancelled', cancelAtCycleEnd: true, cycleEndSeconds: futureCycleEndSeconds }),
    activeLocal,
    nowMs,
  )
  assert.deepEqual(actions, [{ type: 'set_cancel_requested', cancelAtPeriodEnd: true }])
})

test('completed provider status expires the local subscription', () => {
  assert.deepEqual(
    planProviderSyncActions(snapshot({ status: 'completed' }), activeLocal, nowMs),
    [{ type: 'finish', finalStatus: 'expired' }],
  )
})

test('pending status records a non-final failure without inventing a payment record', () => {
  const actions = planProviderSyncActions(snapshot({ status: 'pending' }), activeLocal, nowMs)
  assert.deepEqual(actions, [
    { type: 'record_failure', final: false },
    { type: 'set_cancel_requested', cancelAtPeriodEnd: false },
  ])
  assert.equal(JSON.stringify(actions).includes('payment'), false)
})

test('halted status expires the local subscription only after its paid period has ended', () => {
  const ended = { ...activeLocal, localPeriodEndMs: Date.parse('2026-06-01T00:00:00.000Z') }
  assert.deepEqual(planProviderSyncActions(snapshot({ status: 'halted' }), ended, nowMs), [
    { type: 'record_failure', final: true },
    { type: 'set_cancel_requested', cancelAtPeriodEnd: false },
    { type: 'finish', finalStatus: 'expired' },
  ])
  assert.deepEqual(planProviderSyncActions(snapshot({ status: 'halted' }), activeLocal, nowMs), [
    { type: 'record_failure', final: true },
    { type: 'set_cancel_requested', cancelAtPeriodEnd: false },
  ])
})

test('scheduled cancellation synchronizes only the cancel flag and never changes the local period end', () => {
  const actions = planProviderSyncActions(snapshot({ cancelAtCycleEnd: true }), activeLocal, nowMs)
  assert.deepEqual(actions, [
    { type: 'set_cancel_requested', cancelAtPeriodEnd: true },
    { type: 'reconcile_invoices' },
  ])
  assert.equal(actions.some(action => 'periodEnd' in action || 'periodStart' in action), false)
})

test('active provider status never activates a local plan on its own', () => {
  const allowedTypes = new Set(['set_cancel_requested', 'reconcile_invoices'])
  for (const local of [activeLocal, attemptOnlyLocal]) {
    const actions = planProviderSyncActions(snapshot({ status: 'active' }), local, nowMs)
    assert.ok(actions.every(action => allowedTypes.has(action.type)), JSON.stringify(actions))
    assert.equal(actions.some(action => action.type === 'finish'), false)
  }
  assert.deepEqual(planProviderSyncActions(snapshot({ status: 'active' }), attemptOnlyLocal, nowMs), [])
})

test('invoice reconciliation is planned only for an active local subscription with a known period end', () => {
  const pastDue = { ...activeLocal, localStatus: 'past_due' }
  const canceled = { ...activeLocal, localStatus: 'canceled' }
  assert.ok(planProviderSyncActions(snapshot(), pastDue, nowMs).some(action => action.type === 'reconcile_invoices'))
  assert.equal(planProviderSyncActions(snapshot(), canceled, nowMs).some(action => action.type === 'reconcile_invoices'), false)
  assert.equal(planProviderSyncActions(snapshot(), { ...activeLocal, localPeriodEndMs: null }, nowMs).some(action => action.type === 'reconcile_invoices'), false)
})

test('authenticated provider status only marks the checkout attempt as authenticated', () => {
  assert.deepEqual(planProviderSyncActions(snapshot({ status: 'authenticated' }), attemptOnlyLocal, nowMs), [{ type: 'mark_authenticated' }])
  assert.deepEqual(planProviderSyncActions(snapshot({ status: 'created' }), attemptOnlyLocal, nowMs), [])
})

test('missed invoices require paid status, matching subscription, verifiable IDs, and a period after the local end', () => {
  const periodEndMs = Date.parse('2026-07-01T00:00:00.000Z')
  const start = Date.parse('2026-07-01T00:00:00.000Z') / 1000
  const end = Date.parse('2026-08-01T00:00:00.000Z') / 1000
  const valid = { id: 'inv_valid1', status: 'paid', payment_id: 'pay_valid1', subscription_id: subscriptionId, billing_start: start, billing_end: end }
  const response = {
    count: 7,
    items: [
      valid,
      { ...valid, id: 'inv_unpaid', status: 'issued' },
      { ...valid, id: 'inv_other', subscription_id: 'sub_other' },
      { ...valid, id: 'bad id', },
      { ...valid, id: 'inv_badpay', payment_id: 'not_a_payment' },
      { ...valid, id: 'inv_reversed', billing_end: start - 10 },
      { ...valid, id: 'inv_old', billing_start: Date.parse('2026-06-01T00:00:00.000Z') / 1000, billing_end: start },
    ],
  }
  const result = selectUnpaidPeriodInvoices(response, subscriptionId, periodEndMs)
  assert.deepEqual(result.candidates.map(candidate => candidate.invoiceId), ['inv_valid1'])
  assert.equal(result.candidates[0].paymentId, 'pay_valid1')
  assert.equal(result.truncated, false)
})

test('missed invoices are processed oldest first and flag a full provider window', () => {
  const day = 86400
  const base = Date.parse('2026-07-01T00:00:00.000Z') / 1000
  const invoice = (id, offset) => ({
    id,
    status: 'paid',
    payment_id: `pay_${id.slice(4)}`,
    billing_start: base + offset * 30 * day,
    billing_end: base + (offset + 1) * 30 * day,
  })
  const response = { count: 25, items: [invoice('inv_0second', 1), invoice('inv_0first', 0)] }
  const result = selectUnpaidPeriodInvoices(response, subscriptionId, Date.parse('2026-07-01T00:00:00.000Z'))
  assert.deepEqual(result.candidates.map(candidate => candidate.invoiceId), ['inv_0first', 'inv_0second'])
  assert.equal(result.truncated, true)
})

test('sync outcome messages never expose provider identifiers', () => {
  const messages = [
    describeSyncOutcome({ applied: 0, blocked: 0, truncated: false }),
    describeSyncOutcome({ applied: 2, blocked: 0, truncated: true }),
    describeSyncOutcome({ applied: 1, blocked: 1, truncated: false }),
  ]
  for (const message of messages) {
    assert.doesNotMatch(message, /sub_|pay_|inv_|plan_/)
  }
  assert.match(messages[2], /left unchanged/)
})

test('sync route checks same-origin and authentication before any provider call', () => {
  const postStart = syncRoute.indexOf('export async function POST')
  const sameOrigin = syncRoute.indexOf('requestHasSameOrigin(request)', postStart)
  const authentication = syncRoute.indexOf('await getPlatformUserContext()', postStart)
  const providerCall = syncRoute.indexOf('await fetchProviderJson(', postStart)
  assert.ok(sameOrigin > -1 && authentication > sameOrigin && providerCall > authentication)
  assert.match(syncRoute, /json\(\{ error: 'Authentication required\.' \}, 401\)/)
  assert.match(syncRoute, /json\(\{ error: 'Request origin could not be verified\.' \}, 403\)/)
})

test('sync route fails closed when TEST MODE credentials are missing, before database or provider access', () => {
  const credentials = syncRoute.indexOf('credentials = getRazorpayTestCredentials()')
  const adminClient = syncRoute.indexOf('createPlatformSubscriptionAdminClient()')
  assert.ok(credentials > -1 && adminClient > credentials)
  assert.match(syncRoute, /Test Mode status refresh is temporarily unavailable\./)
})

test('sync route owner-scopes every subscription and checkout attempt lookup', () => {
  const ownerScopedLookups = syncRoute.match(/\.eq\('creator_id', creatorId\)/g) || []
  assert.ok(ownerScopedLookups.length >= 3, `expected owner-scoped lookups, found ${ownerScopedLookups.length}`)
  assert.match(syncRoute, /loadSyncTarget\(admin, user\.id\)/)
  assert.doesNotMatch(syncRoute, /body\?\.|request\.json|searchParams|formData/)
})

test('provider calls use timeouts, no-store caching, and server-side authorization only', () => {
  assert.match(syncRoute, /AbortSignal\.timeout\(10_000\)/)
  assert.match(syncRoute, /cache: 'no-store'/)
  assert.match(syncRoute, /headers: \{ Authorization: authorization \}/)
  assert.match(syncRoute, /'Cache-Control': 'no-store'/)
  assert.doesNotMatch(syncRoute, /error: `[^`]*\$\{/)
})

test('sync route never writes subscription periods or activates plans directly', () => {
  assert.doesNotMatch(syncRoute, /\.update\(/)
  assert.doesNotMatch(syncRoute, /\.insert\(/)
  assert.doesNotMatch(syncRoute, /status: 'active'/)
  assert.doesNotMatch(syncRoute, /from\('platform_billing_records'\)/)
})

test('sync route applies missed invoices only through verified captured payments and the restricted RPC', () => {
  assert.match(syncRoute, /matchesCapturedRazorpaySubscriptionPayment/)
  assert.match(syncRoute, /invoice_id !== invoice\.invoiceId/)
  assert.match(syncRoute, /rpc\('apply_platform_subscription_payment'/)
  assert.match(syncRoute, /p_invoice_reference: invoice\.invoiceId/)
  assert.match(syncRoute, /if \(result\.duplicate !== true\) summary\.applied \+= 1/)
  assert.match(syncRoute, /if \(error \|\| result\?\.ok !== true\)/)
})

test('sync route uses only the existing restricted RPCs for status transitions', () => {
  for (const rpc of [
    'set_platform_subscription_cancel_requested',
    'finish_platform_subscription',
    'record_platform_subscription_payment_failure',
    'mark_platform_subscription_attempt_authenticated',
  ]) {
    assert.match(syncRoute, new RegExp(`rpc\\('${rpc}'`))
  }
})

test('billing dashboard refresh is user-triggered, single-flight, and not polled', () => {
  assert.match(billingUi, /Refresh subscription status/)
  assert.match(billingUi, /fetch\('\/api\/platform\/subscriptions\/sync', \{ method: 'POST' \}\)/)
  assert.match(billingUi, /disabled=\{busy \|\| syncing\}/)
  assert.match(billingUi, /router\.refresh\(\)/)
  assert.doesNotMatch(billingUi, /setInterval|setTimeout/)
  assert.doesNotMatch(billingUi, /provider_subscription_id|provider_plan_id/)
})
