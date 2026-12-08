import assert from 'node:assert/strict'
import fs from 'node:fs'
import test from 'node:test'
import {
  PlatformCheckoutError,
  checkoutErrorCodes,
  checkoutErrorResponseBody,
  checkoutErrorStatus,
  configurationErrorDetails,
  databaseErrorDetails,
  logCheckoutError,
  providerErrorDetails,
} from '../lib/platform-subscription-checkout.ts'

const checkoutRoute = fs.readFileSync('app/api/platform/subscriptions/checkout/route.ts', 'utf8')

function captureConsoleError(run) {
  const original = console.error
  const lines = []
  console.error = (...args) => lines.push(args.join(' '))
  try {
    run()
  } finally {
    console.error = original
  }
  return lines
}

test('every checkout stage code has an HTTP status and a browser-safe response that names only the code', () => {
  for (const code of Object.values(checkoutErrorCodes)) {
    const status = checkoutErrorStatus(code)
    assert.ok(status >= 400 && status <= 599, `${code} must map to an error status`)
    const body = checkoutErrorResponseBody(code)
    assert.equal(body.code, code)
    assert.match(body.error, new RegExp(`Unable to start Test Mode checkout \\(${code}\\)\\. Please try again\\.`))
  }
})

test('each failure stage is emitted by the route under its own stable code', () => {
  const stageCodes = [
    'adminUnavailable',
    'credentialsUnavailable',
    'planLookupFailed',
    'planPriceUnavailable',
    'providerPlanCacheReadFailed',
    'providerPlanCreateFailed',
    'providerPlanResponseInvalid',
    'providerPlanCacheWriteFailed',
    'attemptBeginFailed',
    'planPricingChanged',
    'providerSubscriptionStatusFailed',
    'providerSubscriptionCreateFailed',
    'providerSubscriptionResponseInvalid',
    'attemptRecordFailed',
    'providerSubscriptionCancelFailed',
    'providerRequestFailed',
    'unexpected',
  ]
  for (const stage of stageCodes) {
    assert.ok(Object.hasOwn(checkoutErrorCodes, stage), `${stage} must be a declared checkout code`)
  }
  assert.equal(new Set(Object.values(checkoutErrorCodes)).size, Object.keys(checkoutErrorCodes).length)
  const referenced = Object.keys(checkoutErrorCodes).filter((key) => checkoutRoute.includes(`checkoutErrorCodes.${key}`))
  assert.deepEqual(
    referenced.sort(),
    ['adminUnavailable', 'attemptBeginFailed', 'attemptRecordFailed', 'credentialsUnavailable', 'planLookupFailed', 'planPricingChanged', 'planPriceUnavailable', 'providerPlanCacheReadFailed', 'providerPlanCacheWriteFailed', 'providerPlanCreateFailed', 'providerPlanResponseInvalid', 'providerRequestFailed', 'providerSubscriptionCancelFailed', 'providerSubscriptionCreateFailed', 'providerSubscriptionResponseInvalid', 'providerSubscriptionStatusFailed', 'unexpected'].sort(),
  )
})

test('provider error details keep only the sanitized code, status and truncated description', () => {
  const details = providerErrorDetails(401, {
    error: {
      code: 'BAD_REQUEST_ERROR',
      description: 'Authentication failed'.padEnd(300, 'x'),
      source: 'business',
      metadata: { key_secret: 'rzp_test_secret_value' },
    },
  })
  assert.equal(details.providerStatus, 401)
  assert.equal(details.providerErrorCode, 'BAD_REQUEST_ERROR')
  assert.equal(details.providerDescription.length, 160)
  assert.deepEqual(Object.keys(details).sort(), ['providerDescription', 'providerErrorCode', 'providerStatus'])
  assert.doesNotMatch(JSON.stringify(details), /rzp_test_secret_value/)
})

test('provider error details drop non-conforming codes and tolerate non-JSON bodies', () => {
  assert.equal(providerErrorDetails(400, { error: { code: 'bad code with spaces' } }).providerErrorCode, undefined)
  assert.equal(providerErrorDetails(500, null).providerErrorCode, undefined)
  assert.equal(providerErrorDetails(500, null).providerStatus, 500)
})

test('database details accept only SQLSTATE codes, never error messages', () => {
  assert.deepEqual(databaseErrorDetails({ code: '42501' }), { databaseErrorCode: '42501' })
  assert.deepEqual(databaseErrorDetails({ code: 'platform_plan_unavailable', message: 'relation secret' }), {})
  assert.deepEqual(databaseErrorDetails(null), {})
})

test('configuration details accept the uppercase Razorpay configuration codes the credential loader emits', () => {
  assert.deepEqual(configurationErrorDetails('RAZORPAY_TEST_KEY_SECRET_MALFORMED'), { configurationCode: 'RAZORPAY_TEST_KEY_SECRET_MALFORMED' })
  assert.deepEqual(configurationErrorDetails('razorpay_key_missing'), {})
  assert.deepEqual(configurationErrorDetails('RZP KEY/SECRET'), {})
  assert.deepEqual(configurationErrorDetails(undefined), {})
})

test('stage log line is structured JSON without credentials, headers or request bodies', () => {
  const error = new PlatformCheckoutError(checkoutErrorCodes.providerPlanCreateFailed, {
    providerStatus: 400,
    providerErrorCode: 'BAD_REQUEST_ERROR',
    providerDescription: 'The plan amount is invalid',
  })
  const lines = captureConsoleError(() => logCheckoutError(error))
  assert.equal(lines.length, 1)
  const logged = JSON.parse(lines[0])
  assert.deepEqual(logged, {
    event: 'platform_checkout_failed',
    code: 'checkout_provider_plan_create_failed',
    providerStatus: 400,
    providerErrorCode: 'BAD_REQUEST_ERROR',
    deploymentEnvironment: process.env.VERCEL_ENV ?? 'unknown',
    providerDescription: 'The plan amount is invalid',
  })
  assert.doesNotMatch(lines[0], /authorization|basic|secret|rzp_test/i)
})

test('a stage failure without provider detail logs only its code', () => {
  const lines = captureConsoleError(() => logCheckoutError(new PlatformCheckoutError(checkoutErrorCodes.attemptBeginFailed)))
  assert.deepEqual(JSON.parse(lines[0]), {
    event: 'platform_checkout_failed',
    code: 'checkout_attempt_begin_failed',
    deploymentEnvironment: process.env.VERCEL_ENV ?? 'unknown',
  })
})

test('route keeps Razorpay failures as errors instead of silently returning null', () => {
  assert.doesNotMatch(checkoutRoute, /response\.ok \? result as T : null/)
  assert.match(checkoutRoute, /if \(!response\.ok\) throw new PlatformCheckoutError\(failureCode, providerErrorDetails\(response\.status, result\)\)/)
  assert.match(checkoutRoute, /catch \{\s*throw new PlatformCheckoutError\(checkoutErrorCodes\.providerRequestFailed\)/)
})

test('route validates provider plan and subscription responses without weakening the checks', () => {
  assert.match(checkoutRoute, /providerPlan\.period !== interval \|\| Number\(providerPlan\.interval\) !== 1/)
  assert.match(checkoutRoute, /Number\(providerPlan\.item\?\.amount\) !== amount \|\| providerPlan\.item\?\.currency !== plan\.currency/)
  assert.match(checkoutRoute, /providerSubscription\.plan_id !== providerPlanId/)
  assert.match(checkoutRoute, /\['created', 'authenticated', 'pending'\]\.includes\(providerSubscription\.status \|\| ''\)/)
})

test('route cancels an unrecorded Razorpay subscription and releases the attempt when recording fails', () => {
  assert.match(checkoutRoute, /if \(recordError \|\| recorded !== true\) \{\s*await cancelUnrecordedSubscription\(credentials\.authorization, providerSubscriptionId\)\s*throw new PlatformCheckoutError\(checkoutErrorCodes\.attemptRecordFailed/)
  assert.match(checkoutRoute, /if \(attemptId\) \{\s*try \{\s*await admin\.rpc\('fail_platform_subscription_checkout_creation'/)
})

test('route keeps the successful checkout response shape', () => {
  assert.match(checkoutRoute, /return NextResponse\.json\(\{\s*keyId: credentials\.keyId,\s*subscriptionId: providerSubscriptionId,\s*planName: plan\.name,\s*interval,\s*amountMinor: amount,\s*currency: plan\.currency,\s*\}\)/)
})

test('route logs only sanitized diagnostics and never the authorization header or request body', () => {
  assert.doesNotMatch(checkoutRoute, /console\.(log|error|warn)\([^)]*(authorization|body|credentials\.keySecret|keySecret)/i)
  assert.doesNotMatch(checkoutRoute, /console\.(log|error|warn)\([^)]*attempt\.|console\.(log|error|warn)\([^)]*error\)/)
})

test('plan creation sends the documented Razorpay Plans payload with the configured interval and paise amount', () => {
  assert.match(checkoutRoute, /period: interval,\s*interval: 1,\s*item: \{/)
  assert.match(checkoutRoute, /name: `JD CreatorHub \$\{plan\.name\} \$\{interval\}`\.slice\(0, 100\)/)
  assert.match(checkoutRoute, /item: \{[\s\S]*?amount,\s*currency: plan\.currency,/)
  assert.match(checkoutRoute, /description: `JD CreatorHub \$\{plan\.name\} \$\{interval\} platform plan`\.slice\(0, 255\)/)
  assert.match(checkoutRoute, /const amount = Number\(rawAmount\)/)
})

test('an existing cached provider plan is reused before any Razorpay plan request is made', () => {
  const cacheHit = checkoutRoute.indexOf('if (cached?.provider_plan_id) return')
  const providerCall = checkoutRoute.indexOf("'https://api.razorpay.com/v1/plans'")
  assert.ok(cacheHit > 0 && providerCall > cacheHit, 'cache lookup must return before the provider plan request')
})

test('Razorpay requests have a bounded timeout and never send an unbounded fetch', () => {
  assert.match(checkoutRoute, /signal: AbortSignal\.timeout\(10_000\)/)
  assert.match(checkoutRoute, /cache: 'no-store'/)
})

test('a non-JSON or empty provider body fails as an invalid response instead of passing through', () => {
  assert.match(checkoutRoute, /const result = await response\.json\(\)\.catch\(\(\) => null\)/)
  assert.match(checkoutRoute, /if \(!providerPlan\?\.id \|\| !razorpayPlanIdPattern\.test\(providerPlan\.id\)/)
})

test('provider 401 responses are parsed into the sanitized 401 detail with the plan-create code', () => {
  const details = providerErrorDetails(401, { error: { code: 'BAD_REQUEST_ERROR', description: 'Authentication failed' } })
  assert.deepEqual(details, {
    providerStatus: 401,
    providerErrorCode: 'BAD_REQUEST_ERROR',
    providerDescription: 'Authentication failed',
  })
  assert.match(checkoutRoute, /'https:\/\/api\.razorpay\.com\/v1\/plans',\s*credentials\.authorization,\s*'POST',\s*checkoutErrorCodes\.providerPlanCreateFailed/)
})
