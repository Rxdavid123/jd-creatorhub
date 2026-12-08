import assert from 'node:assert/strict'
import { createHmac } from 'node:crypto'
import fs from 'node:fs'
import test from 'node:test'
import {
  matchesCapturedRazorpaySubscriptionPayment,
  razorpayUnixTimeToIso,
  requestHasSameOrigin,
  subscriptionPeriodFromProvider,
  verifyRazorpaySubscriptionSignature,
} from '../lib/platform-subscription-payments.ts'

const subscriptionId = 'sub_testSubscription123'
const paymentId = 'pay_testPayment456'
const secret = 'subscription-test-secret-only'
const signature = createHmac('sha256', secret).update(`${paymentId}|${subscriptionId}`).digest('hex')
const captured = { id: paymentId, subscription_id: subscriptionId, status: 'captured', amount: 49900, currency: 'INR' }
const migration = fs.readFileSync('supabase/migrations/20261205140000_platform_subscription_razorpay_test_mode.sql', 'utf8')
const checkoutRoute = fs.readFileSync('app/api/platform/subscriptions/checkout/route.ts', 'utf8')
const verifyRoute = fs.readFileSync('app/api/platform/subscriptions/verify/route.ts', 'utf8')
const cancelRoute = fs.readFileSync('app/api/platform/subscriptions/cancel/route.ts', 'utf8')
const webhook = fs.readFileSync('app/api/webhooks/razorpay/route.ts', 'utf8')
const checkoutUi = fs.readFileSync('components/platform-subscriptions/razorpay-subscription-checkout.tsx', 'utf8')
const billingUi = fs.readFileSync('components/platform-subscriptions/billing-dashboard.tsx', 'utf8')

function request(url, origin) {
  return new Request(url, { method: 'POST', headers: origin ? { origin } : { 'sec-fetch-site': 'same-origin' } })
}

test('subscription checkout signatures bind the exact subscription and payment IDs', () => {
  assert.equal(verifyRazorpaySubscriptionSignature(subscriptionId, paymentId, signature, secret), true)
  assert.equal(verifyRazorpaySubscriptionSignature(subscriptionId, paymentId, `${signature.slice(0, -1)}0`, secret), false)
  assert.equal(verifyRazorpaySubscriptionSignature('sub_other', paymentId, signature, secret), false)
  assert.equal(verifyRazorpaySubscriptionSignature(subscriptionId, 'pay_other', signature, secret), false)
  assert.equal(verifyRazorpaySubscriptionSignature(subscriptionId, paymentId, 'invalid', secret), false)
  assert.equal(verifyRazorpaySubscriptionSignature(subscriptionId, paymentId, signature, ''), false)
})

test('only a captured provider payment with matching subscription, amount, and currency can activate billing', () => {
  const expected = { paymentId, subscriptionId, amountMinor: 49900, currency: 'INR' }
  assert.equal(matchesCapturedRazorpaySubscriptionPayment(captured, expected), true)
  assert.equal(matchesCapturedRazorpaySubscriptionPayment({ ...captured, status: 'authorized' }, expected), false)
  assert.equal(matchesCapturedRazorpaySubscriptionPayment({ ...captured, subscription_id: 'sub_other' }, expected), false)
  assert.equal(matchesCapturedRazorpaySubscriptionPayment({ ...captured, amount: 49899 }, expected), false)
  assert.equal(matchesCapturedRazorpaySubscriptionPayment({ ...captured, currency: 'USD' }, expected), false)
  assert.equal(matchesCapturedRazorpaySubscriptionPayment({ ...captured, amount: Number.MAX_SAFE_INTEGER + 1 }, expected), false)
})

test('provider billing periods convert only valid Unix seconds and require increasing dates', () => {
  assert.equal(razorpayUnixTimeToIso(1767225600), '2026-01-01T00:00:00.000Z')
  assert.equal(razorpayUnixTimeToIso('0'), null)
  assert.equal(razorpayUnixTimeToIso('1e9'), null)
  assert.deepEqual(subscriptionPeriodFromProvider({ current_start: 1767225600, current_end: 1769904000 }, null), {
    start: '2026-01-01T00:00:00.000Z',
    end: '2026-02-01T00:00:00.000Z',
  })
  assert.deepEqual(subscriptionPeriodFromProvider({ current_start: 20, current_end: 10 }, null), { start: null, end: null })
  assert.deepEqual(subscriptionPeriodFromProvider({}, { billing_start: 1767225600, billing_end: 1769904000 }), {
    start: '2026-01-01T00:00:00.000Z',
    end: '2026-02-01T00:00:00.000Z',
  })
})

const cancelUrl = 'https://jdcreatorhub.vercel.app/api/platform/subscriptions/cancel'
const productionEnv = { NODE_ENV: 'production' }

function originRequest(headers, url = cancelUrl) {
  return new Request(url, { method: 'POST', headers })
}

test('production same-origin requests are accepted', () => {
  assert.equal(requestHasSameOrigin(request(cancelUrl, 'https://jdcreatorhub.vercel.app'), productionEnv), true)
  assert.equal(requestHasSameOrigin(request(cancelUrl), productionEnv), true)
})

test('Vercel preview and branch origins are accepted only from Vercel system variables', () => {
  const previewEnv = { NODE_ENV: 'production', VERCEL_URL: 'jdcreatorhub-abc123-team.vercel.app' }
  const branchEnv = { NODE_ENV: 'production', VERCEL_BRANCH_URL: 'jdcreatorhub-git-feature-team.vercel.app' }
  assert.equal(requestHasSameOrigin(request(cancelUrl, 'https://jdcreatorhub-abc123-team.vercel.app'), previewEnv), true)
  assert.equal(requestHasSameOrigin(request(cancelUrl, 'https://jdcreatorhub-git-feature-team.vercel.app'), branchEnv), true)
  assert.equal(requestHasSameOrigin(request(cancelUrl, 'https://jdcreatorhub-abc123-team.vercel.app'), productionEnv), false)
})

test('reverse-proxy forwarded host and protocol do not change the trust decision', () => {
  const proxied = originRequest({
    origin: 'https://jdcreatorhub.vercel.app',
    'x-forwarded-host': 'jdcreatorhub.vercel.app',
    'x-forwarded-proto': 'https',
  }, 'http://internal-host:3000/api/platform/subscriptions/cancel')
  assert.equal(requestHasSameOrigin(proxied, productionEnv), true)
})

test('cross-origin requests are rejected', () => {
  assert.equal(requestHasSameOrigin(request(cancelUrl, 'https://attacker.example'), productionEnv), false)
  assert.equal(requestHasSameOrigin(originRequest({ 'sec-fetch-site': 'cross-site' }), productionEnv), false)
})

test('requests without Origin are accepted only with same-origin Fetch Metadata', () => {
  assert.equal(requestHasSameOrigin(request(cancelUrl), productionEnv), true)
  assert.equal(requestHasSameOrigin(originRequest({}), productionEnv), false)
})

test('malformed or non-origin Origin values are rejected', () => {
  for (const origin of ['null', 'not a url', 'https://jdcreatorhub.vercel.app/path', 'ftp://jdcreatorhub.vercel.app', 'https://JDCREATORHUB.vercel.app']) {
    assert.equal(requestHasSameOrigin(request(cancelUrl, origin), productionEnv), false, origin)
  }
})

test('spoofed forwarded hosts and untrusted domains are rejected', () => {
  const spoofed = originRequest({
    origin: 'https://evil.example',
    'x-forwarded-host': 'evil.example',
    'x-forwarded-proto': 'https',
  })
  assert.equal(requestHasSameOrigin(spoofed, productionEnv), false)
  assert.equal(requestHasSameOrigin(request(cancelUrl, 'https://jdcreatorhub.vercel.app.evil.example'), productionEnv), false)
  assert.equal(requestHasSameOrigin(request(cancelUrl, 'https://other-project.vercel.app'), productionEnv), false)
})

test('localhost is trusted only outside production', () => {
  assert.equal(requestHasSameOrigin(request(cancelUrl, 'http://localhost:3000'), {}), true)
  assert.equal(requestHasSameOrigin(request(cancelUrl, 'http://localhost:3000'), productionEnv), false)
})

test('checkout creates provider plans and subscriptions only from database-backed prices', () => {
  assert.match(checkoutRoute, /getRazorpayTestCredentials/)
  assert.match(checkoutRoute, /getRazorpayTestCredentials/)
  assert.match(checkoutRoute, /platform_subscription_plans/)
  assert.match(checkoutRoute, /monthly_price_minor|yearly_price_minor/)
  assert.match(checkoutRoute, /begin_platform_subscription_checkout/)
  assert.match(checkoutRoute, /platform_razorpay_test_plans/)
  assert.match(checkoutRoute, /v1\/plans/)
  assert.match(checkoutRoute, /v1\/subscriptions/)
  assert.match(checkoutRoute, /total_count: 100/)
  assert.doesNotMatch(checkoutRoute, /body\?\.amount|body\?\.price|body\?\.currency/)
  assert.doesNotMatch(checkoutRoute, /NEXT_PUBLIC_SUPABASE_SERVICE_ROLE_KEY|SUPABASE_SERVICE_ROLE_KEY[\s\S]{0,100}NextResponse\.json/)
})

test('verification fetches provider payment state and delegates atomic activation to the restricted RPC', () => {
  assert.match(verifyRoute, /verifyRazorpaySubscriptionSignature/)
  assert.match(verifyRoute, /v1\/payments\/\$\{encodeURIComponent\(paymentId\)\}/)
  assert.match(verifyRoute, /v1\/subscriptions\/\$\{encodeURIComponent\(subscriptionId\)\}/)
  assert.match(verifyRoute, /matchesCapturedRazorpaySubscriptionPayment/)
  assert.match(verifyRoute, /apply_platform_subscription_payment/)
  assert.match(verifyRoute, /eq\('creator_id', user\.id\)/)
  assert.doesNotMatch(verifyRoute, /from\('payments'\)|mark_order_paid/)
})

test('webhook verifies the raw body, deduplicates events, and safely dispatches subscription lifecycle events', () => {
  assert.match(webhook, /request\.text\(\)/)
  assert.match(webhook, /createHmac\('sha256'/)
  assert.match(webhook, /payment_webhook_events/)
  assert.match(webhook, /duplicateError\?\.code === '23505'/)
  assert.match(webhook, /processPlatformSubscriptionEvent\(client, body\)/)
  for (const event of ['subscription.authenticated', 'subscription.activated', 'subscription.charged', 'subscription.pending', 'subscription.halted', 'subscription.cancelled', 'subscription.completed']) {
    assert.ok(webhook.includes(event), `missing ${event}`)
  }
  assert.match(webhook, /mark_platform_subscription_attempt_authenticated/)
  assert.match(webhook, /record_platform_subscription_payment_failure/)
  assert.match(webhook, /apply_platform_subscription_payment/)
  assert.match(webhook, /finish_platform_subscription/)
  assert.match(webhook, /delete\(\)\.eq\('event_id', eventId\)/)
})

test('cancellation is owner-scoped and scheduled at the period boundary', () => {
  assert.match(cancelRoute, /getPlatformUserContext/)
  assert.match(cancelRoute, /eq\('creator_id', user\.id\)/)
  assert.match(cancelRoute, /cancel_at_cycle_end: true/)
  assert.match(cancelRoute, /set_platform_subscription_cancel_requested/)
  assert.match(cancelRoute, /requestHasSameOrigin/)
  assert.match(billingUi, /Cancel at period end/)
  assert.match(billingUi, /Razorpay Test Mode/)
})

test('migration isolates platform subscriptions, stores price snapshots, and restricts all mutations to service role', () => {
  assert.match(migration, /create table public\.platform_razorpay_test_plans/)
  assert.match(migration, /create table public\.platform_subscription_checkout_attempts/)
  assert.match(migration, /alter table public\.platform_subscriptions[\s\S]*?add column if not exists amount_minor/)
  assert.match(migration, /platform_subscription_checkout_attempts_one_open_per_creator_idx/)
  assert.match(migration, /platform_billing_records_payment_reference_unique_idx/)
  assert.match(migration, /pg_advisory_xact_lock/)
  assert.match(migration, /begin_platform_subscription_checkout/)
  assert.match(migration, /apply_platform_subscription_payment/)
  assert.match(migration, /record_platform_subscription_payment_failure/)
  assert.match(migration, /set_platform_subscription_cancel_requested/)
  assert.match(migration, /finish_platform_subscription/)
  assert.match(migration, /current_period_end is null or s\.current_period_end > pg_catalog\.now\(\)/)
  assert.match(migration, /revoke all on public\.platform_subscription_checkout_attempts from public, anon, authenticated/)
  assert.match(migration, /grant all on public\.platform_razorpay_test_plans, public\.platform_subscription_checkout_attempts to service_role/)
  assert.match(migration, /grant execute on function public\.apply_platform_subscription_payment[\s\S]*?to service_role/)
  assert.doesNotMatch(migration, /create table public\.(orders|payments|booking_payments|creator_memberships)\b/i)
  assert.doesNotMatch(migration, /update public\.(orders|payments|booking_payments|creator_memberships)\b/i)
})

test('browser checkout sends only plan and interval and confirms activation server-side', () => {
  assert.match(checkoutUi, /subscription_id: checkout\.subscriptionId/)
  assert.match(checkoutUi, /api\/platform\/subscriptions\/verify/)
  assert.match(checkoutUi, /razorpay_subscription_id/)
  assert.match(checkoutUi, /razorpay_payment_id/)
  assert.match(checkoutUi, /razorpay_signature/)
  assert.match(checkoutUi, /JSON\.stringify\(\{ planId, interval \}\)/)
  assert.doesNotMatch(checkoutUi, /service_role|RAZORPAY_KEY_SECRET|amountMinor:/)
})
