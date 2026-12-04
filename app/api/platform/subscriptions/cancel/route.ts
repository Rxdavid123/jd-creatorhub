import { NextResponse } from 'next/server'
import { getRazorpayTestCredentials } from '@/lib/booking-payment-server'
import { createPlatformSubscriptionAdminClient, getPlatformUserContext } from '@/lib/platform-subscription-server'
import { requestHasSameOrigin } from '@/lib/platform-subscription-payments'

export const runtime = 'nodejs'

export async function POST(request: Request) {
  if (!requestHasSameOrigin(request)) return NextResponse.json({ error: 'Request origin could not be verified.' }, { status: 403 })
  const { user } = await getPlatformUserContext()
  if (!user) return NextResponse.json({ error: 'Authentication required.' }, { status: 401 })

  let credentials: ReturnType<typeof getRazorpayTestCredentials>
  try {
    credentials = getRazorpayTestCredentials()
  } catch {
    return NextResponse.json({ error: 'Test Mode cancellation is temporarily unavailable.' }, { status: 503 })
  }

  try {
    const admin = createPlatformSubscriptionAdminClient()
    const { data: subscription, error } = await admin.from('platform_subscriptions')
      .select('provider_subscription_id,status,cancel_at_period_end,current_period_end')
      .eq('creator_id', user.id)
      .eq('billing_provider', 'razorpay')
      .in('status', ['active', 'past_due'])
      .maybeSingle()
    if (error) return NextResponse.json({ error: 'Subscription status is temporarily unavailable.' }, { status: 503 })
    if (!subscription || typeof subscription.provider_subscription_id !== 'string') {
      return NextResponse.json({ error: 'No cancellable Razorpay subscription was found.' }, { status: 404 })
    }
    if (subscription.cancel_at_period_end) {
      return NextResponse.json({ ok: true, cancelAtPeriodEnd: true, currentPeriodEnd: subscription.current_period_end })
    }

    const providerResponse = await fetch(`https://api.razorpay.com/v1/subscriptions/${encodeURIComponent(subscription.provider_subscription_id)}/cancel`, {
      method: 'POST',
      headers: { Authorization: credentials.authorization, 'Content-Type': 'application/json' },
      body: JSON.stringify({ cancel_at_cycle_end: true }),
      signal: AbortSignal.timeout(10_000),
      cache: 'no-store',
    })
    const providerSubscription = await providerResponse.json().catch(() => null) as Record<string, unknown> | null
    if (!providerResponse.ok || providerSubscription?.id !== subscription.provider_subscription_id
      || !(providerSubscription.cancel_at_cycle_end === true || providerSubscription.cancel_at_cycle_end === 1)) {
      return NextResponse.json({ error: 'The provider did not confirm the cancellation request.' }, { status: 502 })
    }

    const { data: recorded, error: recordError } = await admin.rpc('set_platform_subscription_cancel_requested', {
      p_creator_id: user.id,
      p_provider_subscription_id: subscription.provider_subscription_id,
      p_cancel_at_period_end: true,
    })
    if (recordError || recorded !== true) {
      return NextResponse.json({ error: 'Cancellation was accepted but could not be reflected yet. Refresh billing shortly.' }, { status: 503 })
    }

    return NextResponse.json({ ok: true, cancelAtPeriodEnd: true, currentPeriodEnd: subscription.current_period_end })
  } catch {
    return NextResponse.json({ error: 'Unable to cancel this subscription right now.' }, { status: 503 })
  }
}
