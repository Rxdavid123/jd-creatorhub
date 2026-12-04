import { NextResponse } from 'next/server'
import { getRazorpayTestCredentials } from '@/lib/booking-payment-server'
import { createPlatformSubscriptionAdminClient, getPlatformUserContext } from '@/lib/platform-subscription-server'
import { matchesCapturedRazorpaySubscriptionPayment, requestHasSameOrigin, subscriptionPeriodFromProvider, verifyRazorpaySubscriptionSignature } from '@/lib/platform-subscription-payments'

export const runtime = 'nodejs'

const subscriptionIdPattern = /^sub_[A-Za-z0-9]+$/
const paymentIdPattern = /^pay_[A-Za-z0-9]+$/
const signaturePattern = /^[a-f0-9]{64}$/i

async function fetchProviderEntity<T>(url: string, authorization: string): Promise<T | null> {
  const response = await fetch(url, {
    headers: { Authorization: authorization },
    signal: AbortSignal.timeout(10_000),
    cache: 'no-store',
  })
  const entity = await response.json().catch(() => null)
  return response.ok ? entity as T : null
}

export async function POST(request: Request) {
  if (!requestHasSameOrigin(request)) return NextResponse.json({ error: 'Request origin could not be verified.' }, { status: 403 })
  const { user } = await getPlatformUserContext()
  if (!user) return NextResponse.json({ error: 'Authentication required.' }, { status: 401 })

  const body = await request.json().catch(() => null) as Record<string, unknown> | null
  const subscriptionId = typeof body?.razorpay_subscription_id === 'string' ? body.razorpay_subscription_id : ''
  const paymentId = typeof body?.razorpay_payment_id === 'string' ? body.razorpay_payment_id : ''
  const signature = typeof body?.razorpay_signature === 'string' ? body.razorpay_signature : ''
  if (!subscriptionIdPattern.test(subscriptionId) || !paymentIdPattern.test(paymentId) || !signaturePattern.test(signature)) {
    return NextResponse.json({ error: 'Incomplete payment response.' }, { status: 400 })
  }

  let credentials: ReturnType<typeof getRazorpayTestCredentials>
  try {
    credentials = getRazorpayTestCredentials()
  } catch {
    return NextResponse.json({ error: 'Test Mode verification is temporarily unavailable.' }, { status: 503 })
  }
  if (!verifyRazorpaySubscriptionSignature(subscriptionId, paymentId, signature, credentials.keySecret)) {
    return NextResponse.json({ error: 'Invalid payment signature.' }, { status: 400 })
  }

  try {
    const admin = createPlatformSubscriptionAdminClient()
    const { data: attempt, error: attemptError } = await admin.from('platform_subscription_checkout_attempts')
      .select('id,creator_id,plan_id,billing_interval,provider_plan_id,provider_subscription_id,amount_minor,currency,status')
      .eq('creator_id', user.id)
      .eq('provider_subscription_id', subscriptionId)
      .maybeSingle()
    if (attemptError) return NextResponse.json({ error: 'Payment verification is temporarily unavailable.' }, { status: 503 })
    if (!attempt || !['created', 'authenticated', 'completed'].includes(attempt.status)) {
      return NextResponse.json({ error: 'This checkout is not available for this account.' }, { status: 404 })
    }

    const [payment, subscription] = await Promise.all([
      fetchProviderEntity<Record<string, unknown>>(
        `https://api.razorpay.com/v1/payments/${encodeURIComponent(paymentId)}`,
        credentials.authorization,
      ),
      fetchProviderEntity<Record<string, unknown>>(
        `https://api.razorpay.com/v1/subscriptions/${encodeURIComponent(subscriptionId)}`,
        credentials.authorization,
      ),
    ])

    if (!payment || !matchesCapturedRazorpaySubscriptionPayment(payment, {
      paymentId,
      subscriptionId,
      amountMinor: Number(attempt.amount_minor),
      currency: attempt.currency,
    })) {
      return NextResponse.json({ error: 'The payment is not captured or does not match this subscription.' }, { status: 400 })
    }
    if (!subscription || subscription.id !== subscriptionId || subscription.plan_id !== attempt.provider_plan_id
      || ['cancelled', 'halted', 'completed', 'expired'].includes(String(subscription.status))) {
      return NextResponse.json({ error: 'The provider subscription could not be verified.' }, { status: 400 })
    }

    const period = subscriptionPeriodFromProvider(subscription, null)
    const { data: result, error } = await admin.rpc('apply_platform_subscription_payment', {
      p_provider_subscription_id: subscriptionId,
      p_provider_payment_id: paymentId,
      p_invoice_reference: typeof payment.invoice_id === 'string' ? payment.invoice_id : null,
      p_amount_minor: Number(attempt.amount_minor),
      p_currency: attempt.currency,
      p_period_start: period.start,
      p_period_end: period.end,
    })
    if (error || result?.ok !== true) {
      return NextResponse.json({ error: 'Verified payment could not be applied yet. Please retry shortly.' }, { status: 503 })
    }

    return NextResponse.json({ ok: true })
  } catch {
    return NextResponse.json({ error: 'Payment verification is temporarily unavailable.' }, { status: 503 })
  }
}
