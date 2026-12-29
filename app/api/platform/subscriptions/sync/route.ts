import { NextResponse } from 'next/server'
import { getRazorpayTestCredentials } from '@/lib/booking-payment-server'
import { consumeDurableRateLimit } from '@/lib/server-rate-limit'
import { createPlatformSubscriptionAdminClient, getPlatformUserContext } from '@/lib/platform-subscription-server'
import {
  matchesCapturedRazorpaySubscriptionPayment,
  requestHasSameOrigin,
  subscriptionPeriodFromProvider,
  type CapturedRazorpaySubscriptionPayment,
} from '@/lib/platform-subscription-payments'
import {
  describeSyncOutcome,
  planProviderSyncActions,
  providerInvoiceWindow,
  readProviderSubscription,
  selectUnpaidPeriodInvoices,
  type ProviderInvoiceCandidate,
  type ProviderSyncAction,
} from '@/lib/platform-subscription-sync'

export const runtime = 'nodejs'

type AdminClient = ReturnType<typeof createPlatformSubscriptionAdminClient>
type ProviderCredentials = ReturnType<typeof getRazorpayTestCredentials>

type LocalSubscription = {
  status: string
  amount_minor: number
  currency: string
  current_period_end: string | null
}

type SyncTarget = {
  subscription: LocalSubscription | null
  providerSubscriptionId: string
  providerPlanId: string
}

type SyncSummary = { applied: number; blocked: number; truncated: boolean }

class ProviderRequestError extends Error {}

function json(body: Record<string, unknown>, status = 200) {
  return NextResponse.json(body, { status, headers: { 'Cache-Control': 'no-store' } })
}

async function fetchProviderJson(url: string, authorization: string): Promise<unknown> {
  try {
    const response = await fetch(url, {
      headers: { Authorization: authorization },
      signal: AbortSignal.timeout(10_000),
      cache: 'no-store',
    })
    if (!response.ok) throw new ProviderRequestError('provider_request_failed')
    return await response.json()
  } catch {
    throw new ProviderRequestError('provider_request_failed')
  }
}

async function loadSyncTarget(admin: AdminClient, creatorId: string): Promise<SyncTarget | null> {
  const { data: subscription, error: subscriptionError } = await admin.from('platform_subscriptions')
    .select('status,amount_minor,currency,current_period_end,provider_subscription_id')
    .eq('creator_id', creatorId)
    .eq('billing_provider', 'razorpay')
    .in('status', ['pending', 'trialing', 'active', 'past_due'])
    .not('provider_subscription_id', 'is', null)
    .maybeSingle()
  if (subscriptionError) throw subscriptionError

  if (subscription?.provider_subscription_id) {
    const providerSubscriptionId: string = subscription.provider_subscription_id
    const { data: attempt, error: attemptError } = await admin.from('platform_subscription_checkout_attempts')
      .select('provider_plan_id')
      .eq('creator_id', creatorId)
      .eq('provider_subscription_id', providerSubscriptionId)
      .maybeSingle()
    if (attemptError) throw attemptError
    if (!attempt?.provider_plan_id) return null
    return {
      subscription: {
        status: subscription.status,
        amount_minor: Number(subscription.amount_minor),
        currency: subscription.currency,
        current_period_end: subscription.current_period_end,
      },
      providerSubscriptionId,
      providerPlanId: attempt.provider_plan_id,
    }
  }

  const { data: attempt, error: attemptError } = await admin.from('platform_subscription_checkout_attempts')
    .select('provider_subscription_id,provider_plan_id')
    .eq('creator_id', creatorId)
    .in('status', ['created', 'authenticated'])
    .not('provider_subscription_id', 'is', null)
    .order('created_at', { ascending: false })
    .limit(1)
    .maybeSingle()
  if (attemptError) throw attemptError
  if (!attempt?.provider_subscription_id || !attempt.provider_plan_id) return null
  return {
    subscription: null,
    providerSubscriptionId: attempt.provider_subscription_id,
    providerPlanId: attempt.provider_plan_id,
  }
}

async function applyStatusAction(
  admin: AdminClient,
  creatorId: string,
  providerSubscriptionId: string,
  action: ProviderSyncAction,
) {
  switch (action.type) {
    case 'set_cancel_requested': {
      const { error } = await admin.rpc('set_platform_subscription_cancel_requested', {
        p_creator_id: creatorId,
        p_provider_subscription_id: providerSubscriptionId,
        p_cancel_at_period_end: action.cancelAtPeriodEnd,
      })
      if (error) throw error
      return
    }
    case 'finish': {
      const { error } = await admin.rpc('finish_platform_subscription', {
        p_provider_subscription_id: providerSubscriptionId,
        p_final_status: action.finalStatus,
      })
      if (error) throw error
      return
    }
    case 'record_failure': {
      const { error } = await admin.rpc('record_platform_subscription_payment_failure', {
        p_provider_subscription_id: providerSubscriptionId,
        p_provider_payment_id: null,
        p_invoice_reference: null,
        p_amount_minor: null,
        p_currency: null,
        p_final: action.final,
      })
      if (error) throw error
      return
    }
    case 'mark_authenticated': {
      const { error } = await admin.rpc('mark_platform_subscription_attempt_authenticated', {
        p_provider_subscription_id: providerSubscriptionId,
      })
      if (error) throw error
      return
    }
    case 'reconcile_invoices':
      return
  }
}

async function verifyInvoicePayment(
  authorization: string,
  invoice: ProviderInvoiceCandidate,
  providerSubscriptionId: string,
  subscription: LocalSubscription,
): Promise<boolean> {
  const payment = await fetchProviderJson(
    `https://api.razorpay.com/v1/payments/${encodeURIComponent(invoice.paymentId)}`,
    authorization,
  )
  if (!payment || typeof payment !== 'object') return false
  if ((payment as { invoice_id?: unknown }).invoice_id !== invoice.invoiceId) return false
  return matchesCapturedRazorpaySubscriptionPayment(payment as CapturedRazorpaySubscriptionPayment, {
    paymentId: invoice.paymentId,
    subscriptionId: providerSubscriptionId,
    amountMinor: subscription.amount_minor,
    currency: subscription.currency,
  })
}

async function reconcileMissedPayments(
  admin: AdminClient,
  subscription: LocalSubscription,
  providerSubscriptionId: string,
  authorization: string,
  localPeriodEndMs: number,
): Promise<SyncSummary> {
  let invoiceList: unknown
  try {
    invoiceList = await fetchProviderJson(
      `https://api.razorpay.com/v1/invoices?subscription_id=${encodeURIComponent(providerSubscriptionId)}&count=${providerInvoiceWindow}`,
      authorization,
    )
  } catch {
    return { applied: 0, blocked: 1, truncated: false }
  }

  const { candidates, truncated } = selectUnpaidPeriodInvoices(invoiceList, providerSubscriptionId, localPeriodEndMs)
  const summary: SyncSummary = { applied: 0, blocked: 0, truncated }

  for (const invoice of candidates) {
    const period = subscriptionPeriodFromProvider(null, {
      billing_start: invoice.billingStartSeconds,
      billing_end: invoice.billingEndSeconds,
    })
    if (!period.start || !period.end) {
      summary.blocked += 1
      break
    }

    let verified = false
    try {
      verified = await verifyInvoicePayment(authorization, invoice, providerSubscriptionId, subscription)
    } catch {
      verified = false
    }
    if (!verified) {
      summary.blocked += 1
      break
    }

    const { data: result, error } = await admin.rpc('apply_platform_subscription_payment', {
      p_provider_subscription_id: providerSubscriptionId,
      p_provider_payment_id: invoice.paymentId,
      p_invoice_reference: invoice.invoiceId,
      p_amount_minor: subscription.amount_minor,
      p_currency: subscription.currency,
      p_period_start: period.start,
      p_period_end: period.end,
    })
    if (error || result?.ok !== true) {
      summary.blocked += 1
      break
    }
    if (result.duplicate !== true) summary.applied += 1
  }

  return summary
}

export async function POST(request: Request) {
  if (!requestHasSameOrigin(request)) return json({ error: 'Request origin could not be verified.' }, 403)
  const { user } = await getPlatformUserContext()
  if (!user) return json({ error: 'Authentication required.' }, 401)

  let credentials: ProviderCredentials
  try {
    credentials = getRazorpayTestCredentials()
  } catch {
    return json({ error: 'Test Mode status refresh is temporarily unavailable.' }, 503)
  }

  const rateLimit = await consumeDurableRateLimit(`${user.id}:subscription-sync`, 1, 60)
  if (rateLimit === 'unavailable') return json({ error: 'Status refresh is temporarily unavailable.' }, 503)
  if (rateLimit === 'limited') return json({ error: 'Status was refreshed recently. Try again in a minute.' }, 429)

  try {
    const admin = createPlatformSubscriptionAdminClient()
    const target = await loadSyncTarget(admin, user.id)
    if (!target) return json({ error: 'No Razorpay subscription is available to refresh.' }, 404)

    const providerEntity = await fetchProviderJson(
      `https://api.razorpay.com/v1/subscriptions/${encodeURIComponent(target.providerSubscriptionId)}`,
      credentials.authorization,
    )
    const reading = readProviderSubscription(providerEntity, {
      subscriptionId: target.providerSubscriptionId,
      planId: target.providerPlanId,
    })
    if (!reading.ok) {
      if (reading.reason === 'malformed') return json({ error: 'The provider response could not be verified.' }, 502)
      return json({ error: 'The provider subscription does not match this account.' }, 409)
    }

    const localPeriodEndMs = target.subscription?.current_period_end
      ? Date.parse(target.subscription.current_period_end)
      : null
    const actions = planProviderSyncActions(reading.snapshot, {
      hasSubscriptionRow: target.subscription !== null,
      localStatus: target.subscription?.status ?? null,
      localPeriodEndMs,
    }, Date.now())

    const summary: SyncSummary = { applied: 0, blocked: 0, truncated: false }
    for (const action of actions) {
      if (action.type === 'reconcile_invoices') {
        if (!target.subscription || localPeriodEndMs === null) continue
        const outcome = await reconcileMissedPayments(
          admin,
          target.subscription,
          target.providerSubscriptionId,
          credentials.authorization,
          localPeriodEndMs,
        )
        summary.applied += outcome.applied
        summary.blocked += outcome.blocked
        summary.truncated = summary.truncated || outcome.truncated
        continue
      }
      await applyStatusAction(admin, user.id, target.providerSubscriptionId, action)
    }

    return json({ ok: true, message: describeSyncOutcome(summary) })
  } catch (error) {
    if (error instanceof ProviderRequestError) {
      return json({ error: 'Provider status could not be refreshed. Try again shortly.' }, 502)
    }
    return json({ error: 'Subscription status is temporarily unavailable.' }, 503)
  }
}
