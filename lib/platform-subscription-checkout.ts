export const checkoutErrorCodes = {
  adminUnavailable: 'checkout_admin_unavailable',
  credentialsUnavailable: 'checkout_credentials_unavailable',
  planLookupFailed: 'checkout_plan_lookup_failed',
  planPriceUnavailable: 'checkout_plan_price_unavailable',
  providerPlanCacheReadFailed: 'checkout_provider_plan_cache_read_failed',
  providerPlanCreateFailed: 'checkout_provider_plan_create_failed',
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
const databaseErrorCodePattern = /^[0-9A-Z]{5}$/
const configurationCodePattern = /^[A-Z][A-Z0-9_]{0,63}$/
const providerDescriptionMaxLength = 160

export type CheckoutErrorDetails = {
  providerStatus?: number
  providerErrorCode?: string
  providerDescription?: string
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

export function providerErrorDetails(providerStatus: number, body: unknown): CheckoutErrorDetails {
  const envelope = typeof body === 'object' && body !== null && 'error' in body ? (body as { error: unknown }).error : null
  const error = typeof envelope === 'object' && envelope !== null ? envelope as { code?: unknown; description?: unknown } : {}
  const providerErrorCode = typeof error.code === 'string' && providerErrorCodePattern.test(error.code) ? error.code : undefined
  const providerDescription = typeof error.description === 'string'
    ? error.description.slice(0, providerDescriptionMaxLength)
    : undefined
  return { providerStatus, providerErrorCode, providerDescription }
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
    ...error.details,
  }))
}
