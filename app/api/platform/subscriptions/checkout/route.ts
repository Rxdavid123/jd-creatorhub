import { NextResponse } from 'next/server'
import { createPlatformSubscriptionAdminClient, getPlatformUserContext } from '@/lib/platform-subscription-server'
import { RazorpayConfigurationError, getRazorpayTestCredentials } from '@/lib/booking-payment-server'
import { requestHasSameOrigin } from '@/lib/platform-subscription-payments'
import {
  PlatformCheckoutError,
  checkoutErrorCodes,
  checkoutErrorResponseBody,
  checkoutErrorStatus,
  classifyPlanCreateFailure,
  configurationErrorDetails,
  databaseErrorDetails,
  isSuccessStatus,
  logCheckoutError,
  maskRazorpayKeyId,
  parseProviderJson,
  providerErrorDetails,
  type CheckoutErrorCode,
  type CheckoutErrorDetails,
} from '@/lib/platform-subscription-checkout'

export const runtime = 'nodejs'

const uuidPattern = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i
const razorpayPlanIdPattern = /^plan_[A-Za-z0-9]+$/
const razorpaySubscriptionIdPattern = /^sub_[A-Za-z0-9]+$/

type CheckoutAdminClient = ReturnType<typeof createPlatformSubscriptionAdminClient>
type RazorpayCredentials = ReturnType<typeof getRazorpayTestCredentials>

type ProviderResponse = {
  status: number
  body: unknown
  errorDetails: CheckoutErrorDetails
}

// Status 0 means no HTTP response was received (network failure or timeout). Body text is never logged.
async function callRazorpay(
  url: string,
  authorization: string,
  method: 'GET' | 'POST',
  payload?: unknown,
): Promise<ProviderResponse> {
  let response: Response
  try {
    response = await fetch(url, {
      method,
      headers: { Authorization: authorization, 'Content-Type': 'application/json' },
      ...(payload === undefined ? {} : { body: JSON.stringify(payload) }),
      signal: AbortSignal.timeout(10_000),
      cache: 'no-store',
    })
  } catch {
    return { status: 0, body: null, errorDetails: {} }
  }

  const bodyText = await response.text().catch(() => '')
  return {
    status: response.status,
    body: parseProviderJson(bodyText).value,
    errorDetails: providerErrorDetails(response.status, bodyText, response.headers.get('x-razorpay-request-id') ?? undefined),
  }
}

async function razorpayRequest<T>(
  url: string,
  authorization: string,
  method: 'GET' | 'POST',
  failureCode: CheckoutErrorCode,
  payload?: unknown,
): Promise<T> {
  const response = await callRazorpay(url, authorization, method, payload)
  if (response.status === 0) throw new PlatformCheckoutError(checkoutErrorCodes.providerRequestFailed)
  if (!isSuccessStatus(response.status)) throw new PlatformCheckoutError(failureCode, response.errorDetails)
  return response.body as T
}

async function cancelUnrecordedSubscription(authorization: string, providerSubscriptionId: string) {
  await razorpayRequest(
    `https://api.razorpay.com/v1/subscriptions/${encodeURIComponent(providerSubscriptionId)}/cancel`,
    authorization,
    'POST',
    checkoutErrorCodes.providerSubscriptionCancelFailed,
    { cancel_at_cycle_end: false },
  ).catch((error: unknown) => {
    logCheckoutError(error instanceof PlatformCheckoutError
      ? error
      : new PlatformCheckoutError(checkoutErrorCodes.unexpected))
  })
}

async function getOrCreateProviderPlan(
  admin: CheckoutAdminClient,
  credentials: RazorpayCredentials,
  plan: { id: string; name: string; monthly_price_minor: number | string | null; yearly_price_minor: number | string | null; currency: string },
  interval: 'monthly' | 'yearly',
) {
  const rawAmount = interval === 'monthly' ? plan.monthly_price_minor : plan.yearly_price_minor
  const amount = Number(rawAmount)
  if (!Number.isSafeInteger(amount) || amount <= 0 || !/^[A-Z]{3}$/.test(plan.currency)) {
    throw new PlatformCheckoutError(checkoutErrorCodes.planPriceUnavailable)
  }

  const lookup = () => admin.from('platform_razorpay_test_plans')
    .select('provider_plan_id')
    .eq('platform_plan_id', plan.id)
    .eq('billing_interval', interval)
    .eq('amount_minor', amount)
    .eq('currency', plan.currency)
    .maybeSingle()

  const { data: cached, error: lookupError } = await lookup()
  if (lookupError) {
    throw new PlatformCheckoutError(checkoutErrorCodes.providerPlanCacheReadFailed, databaseErrorDetails(lookupError))
  }
  if (cached?.provider_plan_id) return { providerPlanId: cached.provider_plan_id as string, amount }

  // Read-only authentication probe with the same credentials, sent before the plan request so a failure can be attributed.
  const authProbe = await callRazorpay('https://api.razorpay.com/v1/payments?count=1', credentials.authorization, 'GET')
  const planCreate = await callRazorpay(
    'https://api.razorpay.com/v1/plans',
    credentials.authorization,
    'POST',
    {
      period: interval,
      interval: 1,
      item: {
        name: `JD CreatorHub ${plan.name} ${interval}`.slice(0, 100),
        amount,
        currency: plan.currency,
        description: `JD CreatorHub ${plan.name} ${interval} platform plan`.slice(0, 255),
      },
      notes: { flow: 'jd_creatorhub_platform_subscription', platform_plan_id: plan.id, billing_interval: interval },
    },
  )

  if (!isSuccessStatus(planCreate.status)) {
    throw new PlatformCheckoutError(classifyPlanCreateFailure(authProbe.status, planCreate.status), {
      ...planCreate.errorDetails,
      authProbeStatus: authProbe.status,
      authProbeErrorCode: authProbe.errorDetails.providerErrorCode,
      keyIdMasked: maskRazorpayKeyId(credentials.keyId),
    })
  }

  const providerPlan = planCreate.body as {
    id?: string
    period?: string
    interval?: number
    item?: { amount?: number; currency?: string }
  } | null

  if (!providerPlan?.id || !razorpayPlanIdPattern.test(providerPlan.id)
    || providerPlan.period !== interval || Number(providerPlan.interval) !== 1
    || Number(providerPlan.item?.amount) !== amount || providerPlan.item?.currency !== plan.currency) {
    throw new PlatformCheckoutError(checkoutErrorCodes.providerPlanResponseInvalid)
  }

  const { error: insertError } = await admin.from('platform_razorpay_test_plans').insert({
    platform_plan_id: plan.id,
    billing_interval: interval,
    amount_minor: amount,
    currency: plan.currency,
    provider_plan_id: providerPlan.id,
  })
  if (insertError && insertError.code !== '23505') {
    throw new PlatformCheckoutError(checkoutErrorCodes.providerPlanCacheWriteFailed, databaseErrorDetails(insertError))
  }

  const { data: winner, error: winnerError } = await lookup()
  if (winnerError) {
    throw new PlatformCheckoutError(checkoutErrorCodes.providerPlanCacheWriteFailed, databaseErrorDetails(winnerError))
  }
  if (!winner?.provider_plan_id) throw new PlatformCheckoutError(checkoutErrorCodes.providerPlanCacheWriteFailed)
  return { providerPlanId: winner.provider_plan_id as string, amount }
}

export async function POST(request: Request) {
  if (!requestHasSameOrigin(request)) return NextResponse.json({ error: 'Request origin could not be verified.' }, { status: 403 })
  const { user } = await getPlatformUserContext()
  if (!user) return NextResponse.json({ error: 'Authentication required.' }, { status: 401 })

  const body = await request.json().catch(() => null) as Record<string, unknown> | null
  const planId = typeof body?.planId === 'string' ? body.planId : ''
  const interval = body?.interval
  if (!uuidPattern.test(planId) || (interval !== 'monthly' && interval !== 'yearly')) {
    return NextResponse.json({ error: 'Choose an available plan and billing interval.' }, { status: 400 })
  }

  let credentials: RazorpayCredentials
  try {
    credentials = getRazorpayTestCredentials()
  } catch (error) {
    const configurationCode = error instanceof RazorpayConfigurationError ? error.code : undefined
    logCheckoutError(new PlatformCheckoutError(checkoutErrorCodes.credentialsUnavailable, configurationErrorDetails(configurationCode)))
    return NextResponse.json(checkoutErrorResponseBody(checkoutErrorCodes.credentialsUnavailable), { status: 503 })
  }

  let admin: CheckoutAdminClient
  try {
    admin = createPlatformSubscriptionAdminClient()
  } catch {
    logCheckoutError(new PlatformCheckoutError(checkoutErrorCodes.adminUnavailable))
    return NextResponse.json(checkoutErrorResponseBody(checkoutErrorCodes.adminUnavailable), { status: 503 })
  }

  let attemptId = ''
  let providerSubscriptionId = ''
  try {
    const { data: plan, error: planError } = await admin.from('platform_subscription_plans')
      .select('id,slug,name,monthly_price_minor,yearly_price_minor,currency,is_active')
      .eq('id', planId)
      .eq('is_active', true)
      .maybeSingle()
    if (planError) throw new PlatformCheckoutError(checkoutErrorCodes.planLookupFailed, databaseErrorDetails(planError))
    if (!plan || plan.slug === 'free') {
      return NextResponse.json({ error: 'That paid plan is no longer available.' }, { status: 400 })
    }

    const { providerPlanId, amount } = await getOrCreateProviderPlan(admin, credentials, plan, interval)
    const { data: attempt, error: attemptError } = await admin.rpc('begin_platform_subscription_checkout', {
      p_creator_id: user.id,
      p_plan_id: planId,
      p_billing_interval: interval,
      p_provider_plan_id: providerPlanId,
    })
    if (attemptError || !attempt?.attempt_id) {
      const message = attemptError?.message || ''
      const conflict = message.includes('already_current') || message.includes('already_in_progress')
      logCheckoutError(new PlatformCheckoutError(checkoutErrorCodes.attemptBeginFailed, databaseErrorDetails(attemptError)))
      return NextResponse.json({
        error: conflict ? 'A paid subscription or checkout is already in progress for this account.' : 'This plan cannot be checked out right now.',
      }, { status: conflict ? 409 : 400 })
    }

    attemptId = attempt.attempt_id
    if (Number(attempt.amount_minor) !== amount || attempt.currency !== plan.currency) {
      await admin.rpc('fail_platform_subscription_checkout_creation', { p_attempt_id: attemptId })
      logCheckoutError(new PlatformCheckoutError(checkoutErrorCodes.planPricingChanged))
      return NextResponse.json({ error: 'Plan pricing changed. Refresh and try again.' }, { status: 409 })
    }

    providerSubscriptionId = typeof attempt.provider_subscription_id === 'string' ? attempt.provider_subscription_id : ''
    if (attempt.should_create !== true) {
      if (!razorpaySubscriptionIdPattern.test(providerSubscriptionId)) {
        return NextResponse.json({ error: 'Checkout is being prepared. Try again in a few seconds.' }, { status: 409 })
      }
      let existing: { id?: string; plan_id?: string; status?: string } | null = null
      try {
        existing = await razorpayRequest<{ id?: string; plan_id?: string; status?: string }>(
          `https://api.razorpay.com/v1/subscriptions/${encodeURIComponent(providerSubscriptionId)}`,
          credentials.authorization,
          'GET',
          checkoutErrorCodes.providerSubscriptionStatusFailed,
        )
      } catch (error) {
        logCheckoutError(error instanceof PlatformCheckoutError
          ? error
          : new PlatformCheckoutError(checkoutErrorCodes.unexpected))
      }
      if (existing?.id !== providerSubscriptionId || existing.plan_id !== providerPlanId
        || !['created', 'authenticated', 'pending'].includes(existing.status || '')) {
        return NextResponse.json({ error: 'Checkout status is being updated. Refresh billing shortly.' }, { status: 409 })
      }
    } else {
      const providerSubscription = await razorpayRequest<{
        id?: string
        plan_id?: string
        status?: string
      }>(
        'https://api.razorpay.com/v1/subscriptions',
        credentials.authorization,
        'POST',
        checkoutErrorCodes.providerSubscriptionCreateFailed,
        {
          plan_id: providerPlanId,
          total_count: 100,
          customer_notify: 1,
          notes: { flow: 'jd_creatorhub_platform_subscription', checkout_attempt_id: attemptId },
        },
      )

      if (!providerSubscription?.id || !razorpaySubscriptionIdPattern.test(providerSubscription.id)
        || providerSubscription.plan_id !== providerPlanId
        || !['created', 'authenticated', 'pending'].includes(providerSubscription.status || '')) {
        throw new PlatformCheckoutError(checkoutErrorCodes.providerSubscriptionResponseInvalid)
      }

      providerSubscriptionId = providerSubscription.id
      const { data: recorded, error: recordError } = await admin.rpc('record_platform_subscription_checkout_created', {
        p_attempt_id: attemptId,
        p_provider_subscription_id: providerSubscriptionId,
      })
      if (recordError || recorded !== true) {
        await cancelUnrecordedSubscription(credentials.authorization, providerSubscriptionId)
        throw new PlatformCheckoutError(checkoutErrorCodes.attemptRecordFailed, databaseErrorDetails(recordError))
      }
    }

    return NextResponse.json({
      keyId: credentials.keyId,
      subscriptionId: providerSubscriptionId,
      planName: plan.name,
      interval,
      amountMinor: amount,
      currency: plan.currency,
    })
  } catch (error) {
    const checkoutError = error instanceof PlatformCheckoutError
      ? error
      : new PlatformCheckoutError(checkoutErrorCodes.unexpected)
    logCheckoutError(checkoutError)

    if (attemptId) {
      try {
        await admin.rpc('fail_platform_subscription_checkout_creation', { p_attempt_id: attemptId })
      } catch {
        logCheckoutError(new PlatformCheckoutError(checkoutErrorCodes.attemptRecordFailed))
      }
    }
    return NextResponse.json(checkoutErrorResponseBody(checkoutError.code), { status: checkoutErrorStatus(checkoutError.code) })
  }
}
