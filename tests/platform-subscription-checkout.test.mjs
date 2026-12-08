import assert from 'node:assert/strict'
import fs from 'node:fs'
import test from 'node:test'
import {
  PlatformCheckoutError,
  checkoutErrorCodes,
  checkoutErrorResponseBody,
  checkoutErrorStatus,
  classifyPlanCreateFailure,
  configurationErrorDetails,
  databaseErrorDetails,
  logCheckoutError,
  maskRazorpayKeyId,
  parseProviderJson,
  providerErrorDetails,
} from '../lib/platform-subscription-checkout.ts'
import { getRazorpayTestConfigurationErrorCode } from '../lib/razorpay-booking-security.ts'

const checkoutRoute = fs.readFileSync('app/api/platform/subscriptions/checkout/route.ts', 'utf8')
const checkoutLib = fs.readFileSync('lib/platform-subscription-checkout.ts', 'utf8')
const bookingPaymentServer = fs.readFileSync('lib/booking-payment-server.ts', 'utf8')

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

test('every declared checkout code is emitted by the route or the diagnostics module', () => {
  assert.equal(new Set(Object.values(checkoutErrorCodes)).size, Object.keys(checkoutErrorCodes).length)
  for (const key of Object.keys(checkoutErrorCodes)) {
    const emitted = checkoutRoute.includes(`checkoutErrorCodes.${key}`) || checkoutLib.includes(`checkoutErrorCodes.${key}`)
    assert.ok(emitted, `${key} must be emitted by the checkout route or diagnostics module`)
  }
})

test('the Razorpay plan-create failure codes are the new auth, permission and request-rejected stages', () => {
  assert.equal(checkoutErrorCodes.providerAuthFailed, 'checkout_provider_auth_failed')
  assert.equal(checkoutErrorCodes.providerPlansUnauthorized, 'checkout_provider_plans_unauthorized')
  assert.equal(checkoutErrorCodes.providerPlanRequestRejected, 'checkout_provider_plan_request_rejected')
})

test('provider error details keep only the sanitized code, status and truncated description', () => {
  const details = providerErrorDetails(401, JSON.stringify({
    error: {
      code: 'BAD_REQUEST_ERROR',
      description: 'Authentication failed'.padEnd(300, 'x'),
      source: 'business',
      metadata: { key_secret: 'rzp_test_secret_value' },
    },
  }))
  assert.equal(details.providerStatus, 401)
  assert.equal(details.providerErrorCode, 'BAD_REQUEST_ERROR')
  assert.equal(details.providerDescription.length, 160)
  assert.deepEqual(Object.keys(details).sort(), ['providerBodyShape', 'providerDescription', 'providerErrorCode', 'providerStatus'])
  assert.doesNotMatch(JSON.stringify(details), /rzp_test_secret_value/)
})

test('provider error parsing supports nested errors, top-level fields and a string error', () => {
  const nested = providerErrorDetails(400, JSON.stringify({ code: 'TOP', description: 'top', error: { code: 'BAD_REQUEST_ERROR', description: 'nested' } }))
  assert.equal(nested.providerErrorCode, 'BAD_REQUEST_ERROR')
  assert.equal(nested.providerDescription, 'nested')

  const topLevel = providerErrorDetails(400, JSON.stringify({ code: 'TOP_LEVEL', description: 'top level' }))
  assert.equal(topLevel.providerErrorCode, 'TOP_LEVEL')
  assert.equal(topLevel.providerDescription, 'top level')

  const stringError = providerErrorDetails(401, JSON.stringify({ error: 'Authentication failed' }))
  assert.equal(stringError.providerDescription, 'Authentication failed')
})

test('provider error parsing records non-JSON and empty bodies instead of discarding them', () => {
  const html = providerErrorDetails(502, '<html>bad gateway</html>')
  assert.equal(html.providerStatus, 502)
  assert.equal(html.providerBodyShape, 'non_json')
  assert.equal(html.providerErrorCode, undefined)

  const empty = providerErrorDetails(500, '')
  assert.equal(empty.providerBodyShape, 'empty')
  assert.equal(empty.providerErrorCode, undefined)
  assert.deepEqual(parseProviderJson('   '), { value: null, shape: 'empty' })
  assert.equal(parseProviderJson('{bad').shape, 'non_json')
})

test('provider error details drop non-conforming codes and keep only well-formed request identifiers', () => {
  assert.equal(providerErrorDetails(400, JSON.stringify({ error: { code: 'bad code with spaces' } })).providerErrorCode, undefined)
  assert.equal(providerErrorDetails(401, '{}', 'req_abc-123').providerRequestId, 'req_abc-123')
  assert.equal(providerErrorDetails(401, '{}', 'bad id with spaces').providerRequestId, undefined)
})

test('provider descriptions never echo a Razorpay key id or a Basic authorization token', () => {
  const details = providerErrorDetails(401, JSON.stringify({
    error: { description: 'Key rzp_test_ABC123 with Basic cnpwX3Rlc3RfQUJDMTIzOnNlY3JldA== is invalid' },
  }))
  assert.doesNotMatch(details.providerDescription, /ABC123|cnpwX3Rlc3|secret/)
  assert.match(details.providerDescription, /rzp_\[redacted\]/)
  assert.match(details.providerDescription, /Basic \[redacted\]/)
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

test('missing and malformed Razorpay credentials are classified before any provider request', () => {
  assert.equal(getRazorpayTestConfigurationErrorCode(undefined, 'secret'), 'RAZORPAY_TEST_KEY_ID_MISSING')
  assert.equal(getRazorpayTestConfigurationErrorCode('   ', 'secret'), 'RAZORPAY_TEST_KEY_ID_MISSING')
  assert.equal(getRazorpayTestConfigurationErrorCode('rzp_test_abc\n', 'secret'), 'RAZORPAY_TEST_KEY_ID_MALFORMED')
  assert.equal(getRazorpayTestConfigurationErrorCode('rzp_live_abc', 'secret'), 'RAZORPAY_KEY_ID_NOT_TEST_MODE')
  assert.equal(getRazorpayTestConfigurationErrorCode('rzp_test_abc', undefined), 'RAZORPAY_TEST_KEY_SECRET_MISSING')
  assert.equal(getRazorpayTestConfigurationErrorCode('rzp_test_abc', 'sec"ret'), 'RAZORPAY_TEST_KEY_SECRET_MALFORMED')
  assert.equal(getRazorpayTestConfigurationErrorCode('rzp_test_abc', 'secret'), null)
})

test('Razorpay Basic authorization is base64 of key id and secret, built the same way for every request', () => {
  const keyId = 'rzp_test_abc123'
  const keySecret = 'secretvalue'
  const header = `Basic ${Buffer.from(`${keyId}:${keySecret}`).toString('base64')}`
  assert.equal(Buffer.from(header.slice('Basic '.length), 'base64').toString(), `${keyId}:${keySecret}`)
  assert.match(bookingPaymentServer, /authorization: `Basic \$\{Buffer\.from\(`\$\{keyId\}:\$\{keySecret\}`\)\.toString\('base64'\)\}`/)
})

test('the authentication probe and the plan request both send the same loaded credential header, probe first', () => {
  assert.match(checkoutRoute, /const authProbe = await callRazorpay\(\s*'https:\/\/api\.razorpay\.com\/v1\/payments\?count=1',\s*credentials\.authorization,\s*'GET',?\s*\)/)
  assert.match(checkoutRoute, /const planCreate = await callRazorpay\(\s*'https:\/\/api\.razorpay\.com\/v1\/plans',\s*credentials\.authorization,\s*'POST'/)
  assert.ok(checkoutRoute.indexOf('const authProbe') < checkoutRoute.indexOf('const planCreate'))
})

test('an authentication probe that returns 401 is classified as a credential failure', () => {
  assert.equal(classifyPlanCreateFailure(401, 401), checkoutErrorCodes.providerAuthFailed)
  assert.equal(classifyPlanCreateFailure(401, 400), checkoutErrorCodes.providerAuthFailed)
  assert.equal(classifyPlanCreateFailure(403, 401), checkoutErrorCodes.providerAuthFailed)
})

test('an authentication probe that returns 200 with a Plans 401 is classified as a Plans permission failure', () => {
  assert.equal(classifyPlanCreateFailure(200, 401), checkoutErrorCodes.providerPlansUnauthorized)
  assert.equal(classifyPlanCreateFailure(200, 403), checkoutErrorCodes.providerPlansUnauthorized)
})

test('a Plans 400 with a passing probe is classified as a rejected payload, and other failures stay generic', () => {
  assert.equal(classifyPlanCreateFailure(200, 400), checkoutErrorCodes.providerPlanRequestRejected)
  assert.equal(classifyPlanCreateFailure(200, 422), checkoutErrorCodes.providerPlanRequestRejected)
  assert.equal(classifyPlanCreateFailure(200, 404), checkoutErrorCodes.providerPlanRequestRejected)
  assert.equal(classifyPlanCreateFailure(200, 500), checkoutErrorCodes.providerPlanCreateFailed)
  assert.equal(classifyPlanCreateFailure(200, 429), checkoutErrorCodes.providerPlanCreateFailed)
})

test('a network failure on either request is classified as a provider request failure', () => {
  assert.equal(classifyPlanCreateFailure(0, 401), checkoutErrorCodes.providerRequestFailed)
  assert.equal(classifyPlanCreateFailure(200, 0), checkoutErrorCodes.providerRequestFailed)
})

test('masked Razorpay key ids expose only the last four characters', () => {
  assert.equal(maskRazorpayKeyId('rzp_test_ABCD1234'), 'rzp_test_...1234')
  assert.equal(maskRazorpayKeyId(undefined), 'missing')
  assert.equal(maskRazorpayKeyId('rzp_live_ABCD1234'), 'malformed')
})

test('a stage failure log carries the masked key, probe status and provider error without secrets or headers', () => {
  const providerDetails = providerErrorDetails(401, JSON.stringify({
    error: { code: 'BAD_REQUEST_ERROR', description: 'Basic cnpwX3Rlc3RfQUJDMTIzOnNlY3JldA== rzp_test_ABC123 is not permitted' },
  }))
  const error = new PlatformCheckoutError(checkoutErrorCodes.providerPlansUnauthorized, {
    ...providerDetails,
    authProbeStatus: 200,
    keyIdMasked: maskRazorpayKeyId('rzp_test_ABC123'),
  })
  const lines = captureConsoleError(() => logCheckoutError(error))
  assert.equal(lines.length, 1)
  const logged = JSON.parse(lines[0])
  assert.equal(logged.code, 'checkout_provider_plans_unauthorized')
  assert.equal(logged.authProbeStatus, 200)
  assert.equal(logged.providerStatus, 401)
  assert.equal(logged.keyIdMasked, 'rzp_test_...C123')
  assert.ok(logged.deploymentCommit)
  assert.doesNotMatch(lines[0], /Basic [A-Za-z0-9+/=]{8,}/)
  assert.doesNotMatch(lines[0], /cnpwX3|rzp_test_ABC123/)
  assert.match(lines[0], /Basic \[redacted\]/)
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
    deploymentCommit: process.env.VERCEL_GIT_COMMIT_SHA ?? 'unknown',
    providerDescription: 'The plan amount is invalid',
  })
  assert.doesNotMatch(lines[0], /authorization|basic|secret|rzp_test/i)
})

test('a stage failure without provider detail logs only its code and environment', () => {
  const lines = captureConsoleError(() => logCheckoutError(new PlatformCheckoutError(checkoutErrorCodes.attemptBeginFailed)))
  assert.deepEqual(JSON.parse(lines[0]), {
    event: 'platform_checkout_failed',
    code: 'checkout_attempt_begin_failed',
    deploymentEnvironment: process.env.VERCEL_ENV ?? 'unknown',
    deploymentCommit: process.env.VERCEL_GIT_COMMIT_SHA ?? 'unknown',
  })
})

test('route keeps Razorpay failures as errors instead of silently returning null', () => {
  assert.doesNotMatch(checkoutRoute, /response\.ok \? result as T : null/)
  assert.match(checkoutRoute, /if \(!isSuccessStatus\(response\.status\)\) throw new PlatformCheckoutError\(failureCode, response\.errorDetails\)/)
  assert.match(checkoutRoute, /if \(response\.status === 0\) throw new PlatformCheckoutError\(checkoutErrorCodes\.providerRequestFailed\)/)
  assert.match(checkoutRoute, /catch \{\s*return \{ status: 0, body: null, errorDetails: \{\} \}/)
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

test('route and diagnostics never log the authorization header, secret or raw request body', () => {
  assert.doesNotMatch(checkoutRoute, /console\.(log|error|warn)/)
  assert.doesNotMatch(checkoutLib, /console\.(log|warn)\(/)
  assert.doesNotMatch(checkoutLib, /authorization|keySecret/)
})

test('plan creation sends the documented Razorpay Plans payload with the configured interval and paise amount', () => {
  assert.match(checkoutRoute, /period: interval,\s*interval: 1,\s*item: \{/)
  assert.match(checkoutRoute, /name: `JD CreatorHub \$\{plan\.name\} \$\{interval\}`\.slice\(0, 100\)/)
  assert.match(checkoutRoute, /item: \{[\s\S]*?amount,\s*currency: plan\.currency,/)
  assert.match(checkoutRoute, /description: `JD CreatorHub \$\{plan\.name\} \$\{interval\} platform plan`\.slice\(0, 255\)/)
  assert.match(checkoutRoute, /const amount = Number\(rawAmount\)/)
})

test('an existing cached provider plan is reused before any Razorpay probe or plan request is made', () => {
  const cacheHit = checkoutRoute.indexOf('if (cached?.provider_plan_id) return')
  const probe = checkoutRoute.indexOf('https://api.razorpay.com/v1/payments?count=1')
  const providerCall = checkoutRoute.indexOf("'https://api.razorpay.com/v1/plans'")
  assert.ok(cacheHit > 0 && probe > cacheHit && providerCall > cacheHit, 'cache lookup must return before any provider call')
})

test('Razorpay requests have a bounded timeout and never send an unbounded fetch', () => {
  assert.match(checkoutRoute, /signal: AbortSignal\.timeout\(10_000\)/)
  assert.match(checkoutRoute, /cache: 'no-store'/)
})

test('a non-JSON or empty provider plan body fails as an invalid response instead of passing through', () => {
  assert.match(checkoutRoute, /body: parseProviderJson\(bodyText\)\.value/)
  assert.match(checkoutRoute, /if \(!providerPlan\?\.id \|\| !razorpayPlanIdPattern\.test\(providerPlan\.id\)/)
})

test('a failed plan request carries the probe status, masked key and sanitized provider detail into its error', () => {
  assert.match(checkoutRoute, /throw new PlatformCheckoutError\(classifyPlanCreateFailure\(authProbe\.status, planCreate\.status\), \{\s*\.\.\.planCreate\.errorDetails,\s*authProbeStatus: authProbe\.status,\s*authProbeErrorCode: authProbe\.errorDetails\.providerErrorCode,\s*keyIdMasked: maskRazorpayKeyId\(credentials\.keyId\),/)
})

test('provider 401 responses parse into sanitized details that the classifier maps to a credential or Plans failure', () => {
  const details = providerErrorDetails(401, JSON.stringify({ error: { code: 'BAD_REQUEST_ERROR', description: 'Authentication failed' } }))
  assert.deepEqual(details, {
    providerStatus: 401,
    providerBodyShape: 'json',
    providerErrorCode: 'BAD_REQUEST_ERROR',
    providerDescription: 'Authentication failed',
  })
  assert.equal(classifyPlanCreateFailure(401, details.providerStatus), checkoutErrorCodes.providerAuthFailed)
  assert.equal(classifyPlanCreateFailure(200, details.providerStatus), checkoutErrorCodes.providerPlansUnauthorized)
})
