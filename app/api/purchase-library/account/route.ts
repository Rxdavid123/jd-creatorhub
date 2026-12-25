import { NextResponse } from 'next/server'
import { createClient } from '@/lib/supabase/server'
import { adminClient } from '@/lib/courses'

export async function GET() {
  const { data: { user } } = await (await createClient()).auth.getUser()
  if (!user || !user.email_confirmed_at) return NextResponse.json({ error: 'Sign in with a confirmed email to view your purchases.' }, { status: 401 })

  try {
    const client = adminClient()
    const { data: orders, error } = await client.from('orders')
      .select('id,store_id,status,currency,total_minor,created_at')
      .eq('customer_user_id', user.id).neq('status', 'cancelled').order('created_at', { ascending: false }).limit(100)
    if (error) return NextResponse.json({ error: 'Unable to load your purchase library.' }, { status: 500 })
    const paidOrders = []
    for (const order of orders || []) {
      const { data: payment } = await client.from('payments').select('id')
        .eq('order_id', order.id).eq('provider', 'razorpay').eq('status', 'captured')
        .not('provider_payment_id', 'is', null).maybeSingle()
      if (!payment) continue
      const [{ data: items }, { data: store }] = await Promise.all([
        client.from('order_items').select('id,product_id,product_name,quantity,unit_price_minor,line_total_minor,license_snapshot').eq('order_id', order.id),
        client.from('stores').select('store_name,username').eq('id', order.store_id).maybeSingle(),
      ])
      paidOrders.push({ ...order, storeName: store?.store_name || 'Creator', storeUsername: store?.username || null, items: items || [] })
    }
    return NextResponse.json({ purchases: paidOrders }, { headers: { 'Cache-Control': 'no-store' } })
  } catch {
    return NextResponse.json({ error: 'Unable to load your purchase library.' }, { status: 500 })
  }
}
