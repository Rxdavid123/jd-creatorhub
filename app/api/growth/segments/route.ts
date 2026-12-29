import { NextResponse } from 'next/server'
import { getGrowthUser, isObject, isShortText, jsonError, NO_STORE, readJson } from '@/lib/growth/server'

type CustomerAggregate = { orders: Set<string>; spendMinor: number; lastOrderAt: string; products: Set<string> }
const filterKeys = new Set(['minOrders', 'minSpendMinor', 'inactiveDays', 'productName'])
function validFilters(value: unknown): Record<string, string | number> | null {
  if (!isObject(value) || Object.keys(value).some(key => !filterKeys.has(key))) return null
  const result: Record<string, string | number> = {}
  for (const key of ['minOrders', 'minSpendMinor', 'inactiveDays'] as const) {
    if (key in value) {
      const input = value[key]
      const max = key === 'minSpendMinor' ? 100_000_000_000 : 100_000
      if (!Number.isInteger(input) || Number(input) < 0 || Number(input) > max) return null
      result[key] = Number(input)
    }
  }
  if ('productName' in value) {
    if (!isShortText(value.productName, 1, 120)) return null
    result.productName = value.productName.trim()
  }
  return result
}
function matches(customer: CustomerAggregate, filters: Record<string, string | number>, now: number) {
  if (typeof filters.minOrders === 'number' && customer.orders.size < filters.minOrders) return false
  if (typeof filters.minSpendMinor === 'number' && customer.spendMinor < filters.minSpendMinor) return false
  if (typeof filters.inactiveDays === 'number' && now - Date.parse(customer.lastOrderAt) < filters.inactiveDays * 86_400_000) return false
  if (typeof filters.productName === 'string' && ![...customer.products].some(name => name.toLowerCase().includes(String(filters.productName).toLowerCase()))) return false
  return true
}
async function loadAggregates(supabase: Awaited<ReturnType<typeof getGrowthUser>>['supabase'], userId: string) {
  const { data: store, error: storeError } = await supabase.from('stores').select('id').eq('user_id', userId).maybeSingle()
  if (storeError) return { error: true as const }
  if (!store) return { error: false as const, customers: [] as CustomerAggregate[], productCounts: [] as { name: string; purchases: number }[] }
  const { data: orders, error: orderError } = await supabase.from('orders')
    .select('id,customer_name,customer_email,status,total_minor,created_at')
    .eq('store_id', store.id).in('status', ['processing', 'fulfilled']).not('customer_email', 'is', null)
    .order('created_at', { ascending: false }).limit(5000)
  if (orderError) return { error: true as const }
  const rows = orders ?? []
  const itemsResult = rows.length ? await supabase.from('order_items').select('order_id,product_name,quantity').in('order_id', rows.map(row => row.id)) : { data: [], error: null }
  if (itemsResult.error) return { error: true as const }
  const itemsByOrder = new Map<string, { name: string; quantity: number }[]>()
  for (const item of itemsResult.data ?? []) {
    const list = itemsByOrder.get(item.order_id) ?? []
    list.push({ name: item.product_name, quantity: item.quantity })
    itemsByOrder.set(item.order_id, list)
  }
  const map = new Map<string, CustomerAggregate>()
  const productCounts = new Map<string, number>()
  for (const order of rows) {
    const email = order.customer_email?.trim().toLowerCase()
    if (!email) continue
    const current = map.get(email) ?? { orders: new Set<string>(), spendMinor: 0, lastOrderAt: order.created_at, products: new Set<string>() }
    current.orders.add(order.id)
    current.spendMinor += Number(order.total_minor) || 0
    if (Date.parse(order.created_at) > Date.parse(current.lastOrderAt)) current.lastOrderAt = order.created_at
    for (const item of itemsByOrder.get(order.id) ?? []) {
      current.products.add(item.name)
      productCounts.set(item.name, (productCounts.get(item.name) ?? 0) + item.quantity)
    }
    map.set(email, current)
  }
  return { error: false as const, customers: [...map.values()], productCounts: [...productCounts].map(([name, purchases]) => ({ name, purchases })).sort((a, b) => b.purchases - a.purchases) }
}

export async function GET() {
  const { supabase, user } = await getGrowthUser()
  if (!user) return jsonError('Authentication required.', 401)
  const [segmentsResult, aggregates] = await Promise.all([
    supabase.from('creator_growth_segments').select('id,name,filters,created_at,updated_at').eq('creator_id', user.id).order('updated_at', { ascending: false }).limit(100),
    loadAggregates(supabase, user.id),
  ])
  if (segmentsResult.error || aggregates.error) return jsonError('Customer segments are unavailable.', 503)
  const customers = aggregates.customers
  const now = Date.now()
  const saved = (segmentsResult.data ?? []).map(segment => ({ ...segment, audienceCount: customers.filter(customer => matches(customer, (segment.filters ?? {}) as Record<string, string | number>, now)).length }))
  const inactive = (days: number) => customers.filter(customer => now - Date.parse(customer.lastOrderAt) >= days * 86_400_000).length
  const audiences = {
    all: customers.length,
    newCustomers: customers.filter(customer => customer.orders.size === 1).length,
    repeatCustomers: customers.filter(customer => customer.orders.size >= 2).length,
    highValue: customers.filter(customer => customer.spendMinor >= 50_000).length,
    inactive90Days: inactive(90),
  }
  return NextResponse.json({ audiences, products: aggregates.productCounts, segments: saved }, { headers: NO_STORE })
}

export async function POST(request: Request) {
  const { supabase, user } = await getGrowthUser()
  if (!user) return jsonError('Authentication required.', 401)
  const body = await readJson(request)
  const filters = body && validFilters(body.filters)
  if (!body || !isShortText(body.name, 1, 100) || !filters) return jsonError('Provide a segment name and supported filters.', 400)
  const { data, error } = await supabase.from('creator_growth_segments').insert({ creator_id: user.id, name: body.name.trim(), filters }).select('id,name,filters,created_at,updated_at').single()
  if (error || !data) return jsonError('The segment could not be saved.', 503)
  return NextResponse.json({ segment: data }, { status: 201, headers: NO_STORE })
}

export async function PATCH(request: Request) {
  const { supabase, user } = await getGrowthUser()
  if (!user) return jsonError('Authentication required.', 401)
  const body = await readJson(request)
  const filters = body && ('filters' in body ? validFilters(body.filters) : undefined)
  if (!body || typeof body.id !== 'string' || (!isShortText(body.name, 1, 100) && filters === undefined) || filters === null) return jsonError('Review the segment fields and try again.', 400)
  const values: Record<string, unknown> = { updated_at: new Date().toISOString() }
  if (typeof body.name === 'string') values.name = body.name.trim()
  if (filters) values.filters = filters
  const { data, error } = await supabase.from('creator_growth_segments').update(values).eq('id', body.id).eq('creator_id', user.id).select('id,name,filters,created_at,updated_at').maybeSingle()
  if (error) return jsonError('The segment could not be updated.', 503)
  if (!data) return jsonError('Segment not found.', 404)
  return NextResponse.json({ segment: data }, { headers: NO_STORE })
}

export async function DELETE(request: Request) {
  const { supabase, user } = await getGrowthUser()
  if (!user) return jsonError('Authentication required.', 401)
  const body = await readJson(request)
  if (!body || typeof body.id !== 'string') return jsonError('Choose a valid segment.', 400)
  const { data, error } = await supabase.from('creator_growth_segments').delete().eq('id', body.id).eq('creator_id', user.id).select('id').maybeSingle()
  if (error) return jsonError('The segment could not be deleted.', 503)
  if (!data) return jsonError('Segment not found.', 404)
  return NextResponse.json({ ok: true }, { headers: NO_STORE })
}
