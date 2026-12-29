import { NextResponse } from 'next/server'
import { getGrowthUser, jsonError, NO_STORE, readJson } from '@/lib/growth/server'

export async function GET() {
  const { supabase, user } = await getGrowthUser()
  if (!user) return jsonError('Authentication required.', 401)
  const { data, error } = await supabase.from('creator_growth_abandoned_checkouts')
    .select('id,checkout_reference,customer_reference,cart_items,total_minor,currency,started_at,abandoned_at,recovered_order_id,recovered_at')
    .eq('creator_id', user.id).order('abandoned_at', { ascending: false }).limit(200)
  if (error) return jsonError('Checkout recovery data is unavailable. Apply the Creator Growth migration if needed.', 503)
  return NextResponse.json({ checkouts: data ?? [] }, { headers: NO_STORE })
}

export async function PATCH(request: Request) {
  const { supabase, user } = await getGrowthUser()
  if (!user) return jsonError('Authentication required.', 401)
  const body = await readJson(request, 2_000)
  if (!body || typeof body.checkoutId !== 'string' || typeof body.orderId !== 'string') return jsonError('Select an existing checkout and confirmed order.', 400)
  const { data: store, error: storeError } = await supabase.from('stores').select('id').eq('user_id', user.id).maybeSingle()
  if (storeError || !store) return jsonError('Your store could not be verified.', 503)
  const [{ data: checkout, error: checkoutError }, { data: order, error: orderError }] = await Promise.all([
    supabase.from('creator_growth_abandoned_checkouts').select('id,customer_reference,recovered_order_id,recovered_at').eq('id', body.checkoutId).eq('creator_id', user.id).maybeSingle(),
    supabase.from('orders').select('id,customer_email,status').eq('id', body.orderId).eq('store_id', store.id).in('status', ['processing', 'fulfilled']).maybeSingle(),
  ])
  if (checkoutError || orderError) return jsonError('Recovery status could not be verified.', 503)
  if (!checkout || !order) return jsonError('A matching abandoned checkout and confirmed order are required.', 404)
  if (!checkout.customer_reference || !order.customer_email || checkout.customer_reference.trim().toLowerCase() !== order.customer_email.trim().toLowerCase()) {
    return jsonError('The confirmed order must match the checkout customer reference.', 400)
  }
  if (checkout.recovered_order_id === order.id) {
    return NextResponse.json({ checkout }, { headers: NO_STORE })
  }
  if (checkout.recovered_order_id) return jsonError('This checkout is already linked to another order.', 409)
  const { data, error } = await supabase.from('creator_growth_abandoned_checkouts')
    .update({ recovered_order_id: order.id, recovered_at: new Date().toISOString() })
    .eq('id', checkout.id).eq('creator_id', user.id).is('recovered_order_id', null)
    .select('id,recovered_order_id,recovered_at').maybeSingle()
  if (error) return jsonError('The recovery status could not be saved.', 503)
  if (!data) return jsonError('This checkout was linked to another order. Refresh and try again.', 409)
  return NextResponse.json({ checkout: data }, { headers: NO_STORE })
}
