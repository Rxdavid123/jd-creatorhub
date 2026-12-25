import { after, NextResponse } from 'next/server'
import { createClient } from '@supabase/supabase-js'
import crypto from 'node:crypto'
import { deliverBookingNotificationsForBooking } from '@/lib/booking-email-delivery'
import { getRazorpayTestCredentials } from '@/lib/booking-payment-server'
import { matchesCapturedRazorpaySubscriptionPayment, subscriptionPeriodFromProvider } from '@/lib/platform-subscription-payments'

function admin() {
  const url = process.env.SUPABASE_URL || process.env.NEXT_PUBLIC_SUPABASE_URL
  const key = process.env.SUPABASE_SERVICE_ROLE_KEY
  if (!url || !key) throw new Error('Server configuration is incomplete.')
  return createClient(url, key, { auth: { autoRefreshToken: false, persistSession: false } })
}

function valid(raw: string, provided: string) {
  const secret = process.env.RAZORPAY_WEBHOOK_SECRET
  if (!secret || !/^[a-f0-9]{64}$/i.test(provided)) return false
  const expected = crypto.createHmac('sha256', secret).update(raw).digest()
  const received = Buffer.from(provided, 'hex')
  return expected.length === received.length && crypto.timingSafeEqual(expected, received)
}

function schedulePaidBookingEmails(bookingId: unknown) {
  if (typeof bookingId !== 'string') return
  after(async () => {
    try {
      await deliverBookingNotificationsForBooking(bookingId, ['confirmation', 'new_booking', 'creator_confirmation'])
    } catch {
      console.error('[booking-email] webhook dispatch failed', { bookingId })
    }
  })
}

function objectValue(value: unknown): Record<string, unknown> | null {
  return value && typeof value === 'object' && !Array.isArray(value) ? value as Record<string, unknown> : null
}

async function platformSubscriptionPaymentExpected(client: ReturnType<typeof admin>, subscriptionId: string) {
  const { data: subscription, error: subscriptionError } = await client.from('platform_subscriptions')
    .select('id,creator_id,amount_minor,currency,status,current_period_end')
    .eq('billing_provider', 'razorpay')
    .eq('provider_subscription_id', subscriptionId)
    .maybeSingle()
  if (subscriptionError) throw new Error('platform_subscription_lookup_failed')
  if (subscription) return { source: 'subscription' as const, ...subscription }

  const { data: attempt, error: attemptError } = await client.from('platform_subscription_checkout_attempts')
    .select('id,creator_id,amount_minor,currency,status,provider_plan_id')
    .eq('provider_subscription_id', subscriptionId)
    .maybeSingle()
  if (attemptError) throw new Error('platform_checkout_lookup_failed')
  return attempt ? { source: 'attempt' as const, ...attempt } : null
}

async function processPlatformSubscriptionEvent(client: ReturnType<typeof admin>, body: Record<string, unknown>) {
  const event = typeof body.event === 'string' ? body.event : ''
  const payload = objectValue(body.payload)
  const subscriptionEnvelope = objectValue(payload?.subscription)
  const paymentEnvelope = objectValue(payload?.payment)
  const invoiceEnvelope = objectValue(payload?.invoice)
  const subscription = objectValue(subscriptionEnvelope?.entity)
  const payment = objectValue(paymentEnvelope?.entity)
  const invoice = objectValue(invoiceEnvelope?.entity)
  const paymentSubscriptionId = typeof payment?.subscription_id === 'string' ? payment.subscription_id : ''
  const subscriptionId = typeof subscription?.id === 'string' ? subscription.id : paymentSubscriptionId
  if (!event.startsWith('subscription.') && !paymentSubscriptionId) return
  if (!/^sub_[A-Za-z0-9]+$/.test(subscriptionId)) throw new Error('platform_subscription_event_invalid')

  getRazorpayTestCredentials()
  const expected = await platformSubscriptionPaymentExpected(client, subscriptionId)
  if (!expected) throw new Error('platform_subscription_event_unmatched')

  if (event === 'subscription.authenticated' || event === 'subscription.activated') {
    const { data: marked, error } = await client.rpc('mark_platform_subscription_attempt_authenticated', {
      p_provider_subscription_id: subscriptionId,
    })
    if (error) throw new Error('platform_subscription_authentication_update_failed')
    if (marked === true || expected.source === 'subscription') return
    throw new Error('platform_subscription_attempt_not_found')
  }

  if (event === 'subscription.charged' || (event === 'payment.captured' && paymentSubscriptionId)) {
    if (!payment || paymentSubscriptionId !== subscriptionId
      || !matchesCapturedRazorpaySubscriptionPayment(payment, {
        paymentId: typeof payment.id === 'string' ? payment.id : '',
        subscriptionId,
        amountMinor: Number(expected.amount_minor),
        currency: expected.currency,
      })) {
      throw new Error('platform_subscription_payment_mismatch')
    }
    if (subscription && (subscription.id !== subscriptionId
      || (expected.source === 'attempt' && subscription.plan_id !== expected.provider_plan_id))) {
      throw new Error('platform_subscription_plan_mismatch')
    }
    const period = subscriptionPeriodFromProvider(subscription, invoice)
    const invoiceId = typeof invoice?.id === 'string' ? invoice.id : typeof payment.invoice_id === 'string' ? payment.invoice_id : null
    const { data: result, error } = await client.rpc('apply_platform_subscription_payment', {
      p_provider_subscription_id: subscriptionId,
      p_provider_payment_id: payment.id,
      p_invoice_reference: invoiceId,
      p_amount_minor: Number(expected.amount_minor),
      p_currency: expected.currency,
      p_period_start: period.start,
      p_period_end: period.end,
    })
    if (error || result?.ok !== true) throw new Error('platform_subscription_payment_apply_failed')
    return
  }

  if (event === 'payment.failed' && paymentSubscriptionId) {
    const paymentId = typeof payment?.id === 'string' && /^pay_[A-Za-z0-9]+$/.test(payment.id) ? payment.id : null
    const amount = Number(payment?.amount)
    const currency = typeof payment?.currency === 'string' ? payment.currency : null
    if (paymentId && (!Number.isSafeInteger(amount) || amount <= 0 || currency !== expected.currency)) {
      throw new Error('platform_subscription_failure_mismatch')
    }
    const { error } = await client.rpc('record_platform_subscription_payment_failure', {
      p_provider_subscription_id: subscriptionId,
      p_provider_payment_id: paymentId,
      p_invoice_reference: typeof payment?.invoice_id === 'string' ? payment.invoice_id : null,
      p_amount_minor: paymentId ? amount : null,
      p_currency: paymentId ? currency : null,
      p_final: false,
    })
    if (error) throw new Error('platform_subscription_failure_record_failed')
    return
  }

  if (event === 'subscription.pending' || event === 'subscription.halted') {
    const paymentId = typeof payment?.id === 'string' && /^pay_[A-Za-z0-9]+$/.test(payment.id) ? payment.id : null
    const amount = Number(payment?.amount)
    const currency = typeof payment?.currency === 'string' ? payment.currency : null
    if (paymentId && (!Number.isSafeInteger(amount) || amount <= 0 || currency !== expected.currency)) {
      throw new Error('platform_subscription_failure_mismatch')
    }
    const { error } = await client.rpc('record_platform_subscription_payment_failure', {
      p_provider_subscription_id: subscriptionId,
      p_provider_payment_id: paymentId,
      p_invoice_reference: typeof invoice?.id === 'string' ? invoice.id : null,
      p_amount_minor: paymentId ? amount : null,
      p_currency: paymentId ? currency : null,
      p_final: event === 'subscription.halted',
    })
    if (error) throw new Error('platform_subscription_failure_record_failed')
    if (event === 'subscription.halted' && expected.source === 'subscription'
      && expected.current_period_end && new Date(expected.current_period_end).getTime() <= Date.now()) {
      const { error: finishError } = await client.rpc('finish_platform_subscription', {
        p_provider_subscription_id: subscriptionId,
        p_final_status: 'expired',
      })
      if (finishError) throw new Error('platform_subscription_expiry_update_failed')
    }
    return
  }

  if (event === 'subscription.cancelled' || event === 'subscription.completed') {
    const cycleEnd = Number(subscription?.current_end)
    const cancellationScheduled = subscription?.cancel_at_cycle_end === true || subscription?.cancel_at_cycle_end === 1
    if (event === 'subscription.cancelled' && cancellationScheduled && Number.isSafeInteger(cycleEnd)
      && cycleEnd * 1000 > Date.now() && expected.source === 'subscription') {
      const { data: recorded, error } = await client.rpc('set_platform_subscription_cancel_requested', {
        p_creator_id: expected.creator_id,
        p_provider_subscription_id: subscriptionId,
        p_cancel_at_period_end: true,
      })
      if (error || recorded !== true) throw new Error('platform_subscription_cancel_update_failed')
      return
    }
    const { error } = await client.rpc('finish_platform_subscription', {
      p_provider_subscription_id: subscriptionId,
      p_final_status: event === 'subscription.completed' ? 'expired' : 'canceled',
    })
    if (error) throw new Error('platform_subscription_terminal_update_failed')
    return
  }

  if (event === 'subscription.updated' && expected.source === 'subscription'
    && typeof subscription?.cancel_at_cycle_end === 'boolean') {
    const { data: recorded, error } = await client.rpc('set_platform_subscription_cancel_requested', {
      p_creator_id: expected.creator_id,
      p_provider_subscription_id: subscriptionId,
      p_cancel_at_period_end: subscription.cancel_at_cycle_end,
    })
    if (error || recorded !== true) throw new Error('platform_subscription_cancel_update_failed')
  }
}

export async function POST(request: Request) {
  if (!process.env.RAZORPAY_WEBHOOK_SECRET?.trim()) {
    return NextResponse.json({ error: 'Webhook verification is not configured.' }, { status: 503 })
  }

  const raw = await request.text()
  const signature = request.headers.get('x-razorpay-signature') || ''
  if (!valid(raw, signature)) return NextResponse.json({ error: 'Invalid webhook signature.' }, { status: 400 })
  const eventId = request.headers.get('x-razorpay-event-id') || ''
  if (!/^evt_[A-Za-z0-9]+$/.test(eventId)) return NextResponse.json({ error: 'Invalid event ID.' }, { status: 400 })

  let body: any
  try {
    body = JSON.parse(raw)
  } catch {
    return NextResponse.json({ error: 'Invalid webhook body.' }, { status: 400 })
  }

  try {
    getRazorpayTestCredentials()
  } catch {
    return NextResponse.json({ error: 'Razorpay Test Mode is not configured.' }, { status: 503 })
  }

  let client: ReturnType<typeof admin>
  try {
    client = admin()
  } catch {
    return NextResponse.json({ error: 'Webhook processing is temporarily unavailable.' }, { status: 500 })
  }

  const { error: duplicateError } = await client.from('payment_webhook_events').insert({ event_id: eventId })
  if (duplicateError?.code === '23505') return NextResponse.json({ ok: true, duplicate: true })
  if (duplicateError) return NextResponse.json({ error: 'Webhook event could not be recorded.' }, { status: 500 })

  try {
    await processPlatformSubscriptionEvent(client, body)
    const entity = body?.payload?.payment?.entity
    const providerOrderId = typeof entity?.order_id === 'string' ? entity.order_id : ''
    if (body.event === 'payment.captured' && providerOrderId && typeof entity?.id === 'string') {
      const { data: bookingPayment, error: bookingLookupError } = await client
        .from('booking_payments')
        .select('amount_minor,currency')
        .eq('provider', 'razorpay')
        .eq('provider_order_id', providerOrderId)
        .maybeSingle()
      if (bookingLookupError) throw new Error('booking_payment_lookup_failed')

      if (bookingPayment) {
        if (entity.status !== 'captured'
          || !/^pay_[A-Za-z0-9]+$/.test(entity.id)
          || Number(entity.amount) !== Number(bookingPayment.amount_minor)
          || entity.currency !== bookingPayment.currency) {
          throw new Error('booking_payment_validation_failed')
        }
        const { data: result, error } = await client.rpc('confirm_booking_payment', {
          p_provider_order_id: providerOrderId,
          p_provider_payment_id: entity.id,
          p_amount_minor: Number(bookingPayment.amount_minor),
          p_currency: bookingPayment.currency,
        })
        if (error || !result) throw new Error('booking_payment_confirmation_failed')
        if (result.confirmed === true) schedulePaidBookingEmails(result.booking_id)
        else if (!['payment_captured_after_expiry', 'payment_captured_but_slot_unavailable'].includes(result.reason)) {
          throw new Error('booking_payment_confirmation_failed')
        }
      } else {
        const { data: payment, error: paymentLookupError } = await client.from('payments')
          .select('order_id,amount_minor,currency')
          .eq('provider', 'razorpay')
          .eq('provider_order_id', providerOrderId)
          .maybeSingle()
        if (paymentLookupError || !payment) throw new Error('digital_order_payment_lookup_failed')
        if (entity.status !== 'captured'
          || !/^pay_[A-Za-z0-9]+$/.test(entity.id)
          || !Number.isSafeInteger(Number(entity.amount))
          || Number(entity.amount) !== Number(payment.amount_minor)
          || entity.currency !== payment.currency) {
          throw new Error('digital_order_payment_validation_failed')
        }
        const { data: marked, error: markError } = await client.rpc('mark_order_paid', {
          p_order_id: payment.order_id,
          p_provider_payment_id: entity.id,
          p_provider_order_id: providerOrderId,
          p_amount_minor: payment.amount_minor,
          p_currency: payment.currency,
        })
        if (markError || marked !== true) throw new Error('digital_order_payment_confirmation_failed')
      }
    }

    if (body.event === 'payment.failed' && providerOrderId) {
      const { data: bookingPayment, error: bookingLookupError } = await client
        .from('booking_payments')
        .select('amount_minor,currency')
        .eq('provider', 'razorpay')
        .eq('provider_order_id', providerOrderId)
        .maybeSingle()
      if (bookingLookupError) throw new Error('booking_payment_lookup_failed')

      if (bookingPayment) {
        if (entity.status !== 'failed'
          || !/^pay_[A-Za-z0-9]+$/.test(entity.id || '')
          || Number(entity.amount) !== Number(bookingPayment.amount_minor)
          || entity.currency !== bookingPayment.currency) {
          throw new Error('booking_payment_validation_failed')
        }
        const { error } = await client.rpc('mark_booking_payment_failed', {
          p_provider_order_id: providerOrderId,
          p_provider_payment_id: typeof entity.id === 'string' ? entity.id : null,
          p_reason: typeof entity.error_description === 'string' ? entity.error_description : 'payment_failed',
        })
        if (error) throw new Error('booking_payment_failure_record_failed')
      } else {
        await client.rpc('record_payment_failed', {
          p_provider_order_id: providerOrderId,
          p_provider_payment_id: entity?.id || null,
          p_reason: entity?.error_description || 'Payment failed',
        })
      }
    }

    return NextResponse.json({ ok: true })
  } catch {
    await client.from('payment_webhook_events').delete().eq('event_id', eventId)
    return NextResponse.json({ error: 'Webhook processing failed. The provider may retry this event.' }, { status: 500 })
  }
}
