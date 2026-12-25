import { NextResponse } from 'next/server'
import { createClient } from '@supabase/supabase-js'
import { createClient as createSessionClient } from '@/lib/supabase/server'
import { getRazorpayTestCredentials } from '@/lib/booking-payment-server'
import { consumeDurableRateLimit, getIpRateLimitBucket } from '@/lib/server-rate-limit'

function admin() {
  const url = process.env.SUPABASE_URL || process.env.NEXT_PUBLIC_SUPABASE_URL
  const key = process.env.SUPABASE_SERVICE_ROLE_KEY
  if (!url || !key) throw new Error('Supabase server configuration is incomplete.')
  return createClient(url, key, { auth: { autoRefreshToken: false, persistSession: false } })
}

function razorpayAuth() {
  const credentials = getRazorpayTestCredentials()
  return { id: credentials.keyId, header: credentials.authorization }
}

export async function POST(request: Request) {
  try {
    const body = await request.json().catch(() => null)
    const productId = typeof body?.productId === 'string' ? body.productId : ''
    const quantity = Number(body?.quantity)
    const customerName = typeof body?.customerName === 'string' ? body.customerName.slice(0, 160) : null
    const customerEmail = typeof body?.customerEmail === 'string' ? body.customerEmail.trim().slice(0, 320) : null
    if (!productId || !Number.isInteger(quantity) || quantity < 1 || quantity > 100) return NextResponse.json({ error: 'Invalid product or quantity.' }, { status: 400 })
    if (customerEmail && (!customerEmail.includes('@') || customerEmail.length > 320)) return NextResponse.json({ error: 'Enter a valid email address.' }, { status: 400 })
    const bucketKey = getIpRateLimitBucket(request, 'razorpay-checkout')
    if (!bucketKey) return NextResponse.json({ error: 'Checkout is temporarily unavailable.' }, { status: 503 })
    const minuteLimit = await consumeDurableRateLimit(bucketKey, 6, 60)
    if (minuteLimit === 'unavailable') return NextResponse.json({ error: 'Checkout is temporarily unavailable.' }, { status: 503 })
    if (minuteLimit === 'limited') return NextResponse.json({ error: 'Too many checkout requests. Try again shortly.' }, { status: 429 })
    const hourLimit = await consumeDurableRateLimit(`${bucketKey}:hour`, 30, 3600)
    if (hourLimit === 'unavailable') return NextResponse.json({ error: 'Checkout is temporarily unavailable.' }, { status: 503 })
    if (hourLimit === 'limited') return NextResponse.json({ error: 'Too many checkout requests. Try again shortly.' }, { status: 429 })
    const { data: { user } } = await (await createSessionClient()).auth.getUser()
    const client = admin()
    const { data: checkout, error } = await client.rpc('create_public_checkout_order', { p_product_id: productId, p_quantity: quantity, p_customer_name: customerName, p_customer_email: user?.email || customerEmail })
    if (error || !checkout?.[0]) return NextResponse.json({ error: error?.message || 'Product is unavailable.' }, { status: 400 })
    const row = checkout[0]
    if (user?.email_confirmed_at) {
      const { data: linkedOrder, error: linkError } = await client.from('orders')
        .update({ customer_user_id: user.id, customer_email: user.email })
        .eq('id', row.order_id).eq('status', 'pending').select('id').maybeSingle()
      if (linkError || !linkedOrder) return NextResponse.json({ error: 'Unable to associate this order with your account.' }, { status: 500 })
    }
    const razorpay = razorpayAuth()
    const response = await fetch('https://api.razorpay.com/v1/orders', { method: 'POST', headers: { Authorization: razorpay.header, 'Content-Type': 'application/json' }, body: JSON.stringify({ amount: row.amount_minor, currency: row.currency, receipt: row.order_id, notes: { internal_order_id: row.order_id } }) })
    const providerOrder = await response.json()
    if (!response.ok || !providerOrder.id) return NextResponse.json({ error: 'Unable to start payment.' }, { status: 502 })
    const recorded = await client.rpc('record_payment_created', { p_order_id: row.order_id, p_provider_order_id: providerOrder.id, p_amount_minor: row.amount_minor, p_currency: row.currency })
    if (recorded.error || recorded.data !== true) return NextResponse.json({ error: 'Unable to record payment.' }, { status: 500 })
    return NextResponse.json({ keyId: razorpay.id, orderId: providerOrder.id, internalOrderId: row.order_id, amount: row.amount_minor, currency: row.currency, name: row.product_name })
  } catch (error) {
    const message = error instanceof Error ? error.message : 'Payment setup failed.'
    return NextResponse.json({ error: message.includes('credentials') ? message : 'Payment setup failed.' }, { status: 500 })
  }
}
