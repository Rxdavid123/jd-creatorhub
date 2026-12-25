import { NextResponse } from 'next/server'
import { getGrowthUser, NO_STORE } from '@/lib/growth/server'
import { aggregateCreatorAnalytics, parseDateWindow, type AnalyticsItem, type AnalyticsOrder, type AnalyticsPayment } from '@/lib/creator-analytics'
import { consumeDurableRateLimit } from '@/lib/server-rate-limit'

export const dynamic = 'force-dynamic'
const fail = (message: string, status: number) => NextResponse.json({ error: message }, { status, headers: NO_STORE })

export async function GET(request: Request) {
  const { supabase, user } = await getGrowthUser()
  if (!user) return fail('Authentication required.', 401)
  const rateLimit = await consumeDurableRateLimit(`${user.id}:creator-analytics`, 10, 60)
  if (rateLimit === 'unavailable') return fail('Analytics are temporarily unavailable.', 503)
  if (rateLimit === 'limited') return fail('Too many analytics requests. Try again shortly.', 429)
  const params = new URL(request.url).searchParams
  const window = parseDateWindow(params.get('from'), params.get('to'))
  if (!window) return fail('Choose a valid UTC date range of up to 366 days.', 400)
  const { data: store, error: storeError } = await supabase.from('stores').select('id').eq('user_id', user.id).maybeSingle()
  if (storeError) return fail('Unable to verify your storefront.', 503)
  if (!store) return NextResponse.json({ summary: null, daily: [], products: [], orderStatuses: [], forecast: [], customerRetention: null, marketing: null, dataQuality: { timezone: 'UTC', refundTracking: 'unavailable', capped: false }, productsActive: 0 }, { headers: NO_STORE })

  const readOrders = async () => {
    const rows: AnalyticsOrder[] = []
    for (let offset = 0; offset < 5000; offset += 1000) {
      const { data, error } = await supabase.from('orders')
        .select('id,status,currency,total_minor,created_at,customer_email,referral_click_id')
        .eq('store_id', store.id).gte('created_at', window.compareFrom.toISOString()).lt('created_at', window.to.toISOString())
        .order('created_at', { ascending: false }).range(offset, offset + 999)
      if (error) throw error
      const batch = (data ?? []) as AnalyticsOrder[]
      rows.push(...batch)
      if (batch.length < 1000) break
    }
    return rows
  }

  try {
    const [orders, productsResult] = await Promise.all([
      readOrders(),
      supabase.from('products').select('id,status').eq('store_id', store.id).limit(1000),
    ])
    if (productsResult.error) return fail('Unable to load your product summary.', 503)
    const payments: AnalyticsPayment[] = []
    const items: AnalyticsItem[] = []
    for (let offset = 0; offset < orders.length; offset += 100) {
      const ids = orders.slice(offset, offset + 100).map(order => order.id)
      const [paymentResult, itemResult] = await Promise.all([
        supabase.from('payments').select('order_id,amount_minor,currency,status,captured_at').in('order_id', ids),
        supabase.from('order_items').select('order_id,product_id,product_name,quantity,line_total_minor').in('order_id', ids),
      ])
      if (paymentResult.error || itemResult.error) return fail('Unable to load verified sales details.', 503)
      payments.push(...(paymentResult.data ?? []) as AnalyticsPayment[])
      items.push(...(itemResult.data ?? []) as AnalyticsItem[])
    }
    const summary = aggregateCreatorAnalytics(orders, payments, items, window)
    return NextResponse.json({ ...summary, productsActive: (productsResult.data ?? []).filter(product => product.status === 'published').length, productsTotal: productsResult.data?.length ?? 0 }, { headers: NO_STORE })
  } catch {
    return fail('Analytics could not be loaded. Please try again.', 503)
  }
}
