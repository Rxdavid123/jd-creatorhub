import { createHmac, timingSafeEqual } from 'node:crypto'

const PRODUCTION_APP_ORIGIN = 'https://jdcreatorhub.vercel.app'

function parseHttpOrigin(value: string): string | null {
  try {
    const url = new URL(value)
    if (url.protocol !== 'https:' && url.protocol !== 'http:') return null
    return url.origin === value ? value : null
  } catch {
    return null
  }
}

function trustedAppOrigins(env: NodeJS.ProcessEnv): Set<string> {
  const origins = new Set([PRODUCTION_APP_ORIGIN])
  for (const host of [env.VERCEL_URL, env.VERCEL_BRANCH_URL, env.VERCEL_PROJECT_PRODUCTION_URL]) {
    if (host) origins.add(`https://${host}`)
  }
  if (env.NODE_ENV !== 'production') origins.add('http://localhost:3000')
  return origins
}

// The request URL is not compared: behind Vercel's proxy it can differ from the public origin. A browser's Origin header
// cannot be forged by a cross-site page, so membership in the trusted allowlist is the check. Forwarded headers are ignored.
export function requestHasSameOrigin(request: Request, env: NodeJS.ProcessEnv = process.env): boolean {
  const origin = request.headers.get('origin')
  if (!origin) return request.headers.get('sec-fetch-site') === 'same-origin'
  const parsedOrigin = parseHttpOrigin(origin)
  return parsedOrigin !== null && trustedAppOrigins(env).has(parsedOrigin)
}

export type CapturedRazorpaySubscriptionPayment = {
  id?: unknown
  subscription_id?: unknown
  status?: unknown
  amount?: unknown
  currency?: unknown
}

export function verifyRazorpaySubscriptionSignature(
  subscriptionId: string,
  paymentId: string,
  providedSignature: string,
  secret: string,
): boolean {
  if (!/^sub_[A-Za-z0-9]+$/.test(subscriptionId)
    || !/^pay_[A-Za-z0-9]+$/.test(paymentId)
    || !/^[a-f0-9]{64}$/i.test(providedSignature)
    || !secret) return false

  const expected = createHmac('sha256', secret).update(`${paymentId}|${subscriptionId}`).digest()
  const received = Buffer.from(providedSignature, 'hex')
  return received.length === expected.length && timingSafeEqual(expected, received)
}

export function matchesCapturedRazorpaySubscriptionPayment(
  payment: CapturedRazorpaySubscriptionPayment,
  expected: { paymentId: string; subscriptionId: string; amountMinor: number; currency: string },
): boolean {
  const amount = Number(payment.amount)
  return payment.id === expected.paymentId
    && payment.subscription_id === expected.subscriptionId
    && payment.status === 'captured'
    && Number.isSafeInteger(amount)
    && amount === expected.amountMinor
    && payment.currency === expected.currency
}

export function razorpayUnixTimeToIso(value: unknown): string | null {
  if ((typeof value !== 'number' && typeof value !== 'string') || !/^\d{1,12}$/.test(String(value))) return null
  const seconds = Number(value)
  if (!Number.isSafeInteger(seconds) || seconds <= 0) return null
  const date = new Date(seconds * 1000)
  return Number.isNaN(date.getTime()) ? null : date.toISOString()
}

export function subscriptionPeriodFromProvider(
  subscription: Record<string, unknown> | null | undefined,
  invoice: Record<string, unknown> | null | undefined,
): { start: string | null; end: string | null } {
  const start = razorpayUnixTimeToIso(invoice?.billing_start) ?? razorpayUnixTimeToIso(subscription?.current_start)
  const end = razorpayUnixTimeToIso(invoice?.billing_end) ?? razorpayUnixTimeToIso(subscription?.current_end)
  if (!start || !end || new Date(end).getTime() <= new Date(start).getTime()) return { start: null, end: null }
  return { start, end }
}
