export const checkoutErrorCodes = {
  adminUnavailable: 'checkout_admin_unavailable',
  credentialsUnavailable: 'checkout_credentials_unavailable',
  planLookupFailed: 'checkout_plan_lookup_failed',
  planPriceUnavailable: 'checkout_plan_price_unavailable',
  providerPlanCacheReadFailed: 'checkout_provider_plan_cache_read_failed',
  providerPlanCreateFailed: 'checkout_provider_plan_create_failed',
  providerAuthFailed: 'checkout_provider_auth_failed',
  providerPlansUnauthorized: 'checkout_provider_plans_unauthorized',
  providerPlanRequestRejected: 'checkout_provider_plan_request_rejected',
  providerPlanResponseInvalid: 'checkout_provider_plan_response_invalid',
  providerPlanCacheWriteFailed: 'checkout_provider_plan_cache_write_failed',
  attemptBeginFailed: 'checkout_attempt_begin_failed',
  planPricingChanged: 'checkout_plan_pricing_changed',
  providerSubscriptionStatusFailed: 'checkout_provider_subscription_status_failed',
  providerSubscriptionCreateFailed: 'checkout_provider_subscription_create_failed',
  providerSubscriptionResponseInvalid: 'checkout_provider_subscription_response_invalid',
  attemptRecordFailed: 'checkout_attempt_record_failed',
  providerSubscriptionCancelFailed: 'checkout_provider_subscription_cancel_failed',
  providerRequestFailed: 'checkout_provider_request_failed',
  unexpected: 'checkout_unexpected_error',
} as const

export type CheckoutErrorCode = (typeof checkoutErrorCodes)[keyof typeof checkoutErrorCodes]

const statusByCode: Record<CheckoutErrorCode, number> = {
  checkout_admin_unavailable: 503,
  checkout_credentials_unavailable: 503,
  checkout_plan_lookup_failed: 503,
  checkout_plan_price_unavailable: 503,
  checkout_provider_plan_cache_read_failed: 503,
  checkout_provider_plan_create_failed: 502,
  checkout_provider_auth_failed: 502,
  checkout_provider_plans_unauthorized: 502,
  checkout_provider_plan_request_rejected: 502,
  checkout_provider_plan_response_invalid: 502,
  checkout_provider_plan_cache_write_failed: 503,
  checkout_attempt_begin_failed: 503,
  checkout_plan_pricing_changed: 409,
  checkout_provider_subscription_status_failed: 409,
  checkout_provider_subscription_create_failed: 502,
  checkout_provider_subscription_response_invalid: 502,
  checkout_attempt_record_failed: 503,
  checkout_provider_subscription_cancel_failed: 502,
  checkout_provider_request_failed: 503,
  checkout_unexpected_error: 503,
}

const providerErrorCodePattern = /^[A-Z][A-Z0-9_]{0,63}$/
const providerRequestIdPattern = /^[A-Za-z0-9_-]{1,80}$/
const databaseErrorCodePattern = /^[0-9A-Z]{5}$/
const configurationCodePattern = /^[A-Z][A-Z0-9_]{0,63}$/
const razorpayKeyIdPattern = /^rzp_test_[A-Za-z0-9]+$/
const razorpayKeyIdInTextPattern = /rzp_(?:test|live)_[A-Za-z0-9]+/g
const basicAuthorizationInTextPattern = /Basic\s+[A-Za-z0-9+/=]+/gi
const providerDescriptionMaxLength = 160
const expectedPlanCreateClientErrorStatuses = new Set([400, 404, 422])

export type ProviderBodyShape = 'json' | 'non_json' | 'empty'

export type CheckoutErrorDetails = {
  providerStatus?: number
  providerErrorCode?: string
  providerDescription?: string
  providerRequestId?: string
  providerBodyShape?: ProviderBodyShape
  authProbeStatus?: number
  authProbeErrorCode?: string
  keyIdMasked?: string
  databaseErrorCode?: string
  configurationCode?: string
}

export class PlatformCheckoutError extends Error {
  readonly code: CheckoutErrorCode
  readonly details: CheckoutErrorDetails

  constructor(code: CheckoutErrorCode, details: CheckoutErrorDetails = {}) {
    super(code)
    this.name = 'PlatformCheckoutError'
    this.code = code
    this.details = details
  }
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

function firstString(...values: unknown[]): string | undefined {
  return values.find((value): value is string => typeof value === 'string' && value.length > 0)
}

function sanitizeProviderDescription(value: string | undefined): string | undefined {
  const cleaned = value?.replace(/\s+/g, ' ')
    .replace(basicAuthorizationInTextPattern, 'Basic [redacted]')
    .replace(razorpayKeyIdInTextPattern, 'rzp_[redacted]')
    .trim()
  return cleaned ? cleaned.slice(0, providerDescriptionMaxLength) : undefined
}

export function isSuccessStatus(status: number) {
  return status >= 200 && status < 300
}

export function parseProviderJson(bodyText: string): { value: unknown; shape: ProviderBodyShape } {
  const trimmed = bodyText.trim()
  if (!trimmed) return { value: null, shape: 'empty' }
  try {
    return { value: JSON.parse(trimmed), shape: 'json' }
  } catch {
    return { value: null, shape: 'non_json' }
  }
}

// Razorpay nests failures under `error`; top-level `code`/`description` and a string `error` are accepted as fallbacks.
export function providerErrorDetails(providerStatus: number, bodyText: string, requestId?: string): CheckoutErrorDetails {
  const { value, shape } = parseProviderJson(bodyText)
  const details: CheckoutErrorDetails = { providerStatus, providerBodyShape: shape }
  if (requestId && providerRequestIdPattern.test(requestId)) details.providerRequestId = requestId
  if (!isRecord(value)) return details

  const nested = isRecord(value.error) ? value.error : undefined
  const providerErrorCode = firstString(nested?.code, value.code)
  if (providerErrorCode && providerErrorCodePattern.test(providerErrorCode)) details.providerErrorCode = providerErrorCode
  const providerDescription = sanitizeProviderDescription(
    firstString(nested?.description, value.description, typeof value.error === 'string' ? value.error : undefined),
  )
  if (providerDescription) details.providerDescription = providerDescription
  return details
}

export function classifyPlanCreateFailure(authProbeStatus: number, planCreateStatus: number): CheckoutErrorCode {
  if (authProbeStatus === 0 || planCreateStatus === 0) return checkoutErrorCodes.providerRequestFailed
  if (!isSuccessStatus(authProbeStatus)) return checkoutErrorCodes.providerAuthFailed
  if (planCreateStatus === 401 || planCreateStatus === 403) return checkoutErrorCodes.providerPlansUnauthorized
  if (expectedPlanCreateClientErrorStatuses.has(planCreateStatus)) return checkoutErrorCodes.providerPlanRequestRejected
  return checkoutErrorCodes.providerPlanCreateFailed
}

export function maskRazorpayKeyId(keyId: string | undefined): string {
  if (!keyId) return 'missing'
  if (!razorpayKeyIdPattern.test(keyId)) return 'malformed'
  return `rzp_test_...${keyId.slice(-4)}`
}

export function databaseErrorDetails(error: { code?: unknown } | null | undefined): CheckoutErrorDetails {
  const code = error?.code
  return typeof code === 'string' && databaseErrorCodePattern.test(code) ? { databaseErrorCode: code } : {}
}

export function configurationErrorDetails(code: unknown): CheckoutErrorDetails {
  return typeof code === 'string' && configurationCodePattern.test(code) ? { configurationCode: code } : {}
}

export function checkoutErrorStatus(code: CheckoutErrorCode) {
  return statusByCode[code]
}

export function checkoutErrorResponseBody(code: CheckoutErrorCode) {
  return {
    error: `Unable to start Test Mode checkout (${code}). Please try again.`,
    code,
  }
}

export function logCheckoutError(error: PlatformCheckoutError) {
  console.error(JSON.stringify({
    event: 'platform_checkout_failed',
    code: error.code,
    deploymentEnvironment: process.env.VERCEL_ENV ?? 'unknown',
    deploymentCommit: process.env.VERCEL_GIT_COMMIT_SHA ?? 'unknown',
    ...error.details,
  }))
}
