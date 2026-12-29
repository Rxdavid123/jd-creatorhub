const DAY_MS = 24 * 60 * 60 * 1000
const PAGE_SIZE = 1000
const MAX_ORDER_ROWS = 10_000
const ITEM_BATCH_SIZE = 100

export type CreatorOrderRow = {
  id: string
  status: string
  currency: string
  total_minor: number | string
  customer_email: string | null
  created_at: string
}

type ProductRow = {
  id: string
  name: string
  description: string | null
  price: number | null
  currency: string
  status: string
}

type OrderItemRow = {
  order_id: string
  product_id: string | null
  quantity: number
}

export type CurrencyMetric = { currency: string; totalMinor: number; orderCount: number }
export type CreatorBusinessSnapshot = {
  hasStore: boolean
  generatedAt: string
  windowDays: 90
  customerWindowDays: 365
  ordersLast90Days: number
  fulfilledOrdersLast90Days: number
  openOrdersLast90Days: number
  cancelledOrdersLast90Days: number
  fulfilledRevenueLast90Days: CurrencyMetric[]
  customersLast365Days: number
  repeatCustomersLast365Days: number
  averageOrdersPerCustomerLast365Days: number | null
  projectedRevenueNext30Days: CurrencyMetric[]
  products: Array<{
    id: string
    name: string
    description: string | null
    price: number | null
    currency: string
    status: string
    fulfilledUnitsLast90Days: number
  }>
  dataLimited: boolean
}

export type CreatorBusinessSnapshotResult =
  | { ok: true; snapshot: CreatorBusinessSnapshot }
  | { ok: false }

function emptySnapshot(hasStore: boolean, now: Date): CreatorBusinessSnapshot {
  return {
    hasStore,
    generatedAt: now.toISOString(),
    windowDays: 90,
    customerWindowDays: 365,
    ordersLast90Days: 0,
    fulfilledOrdersLast90Days: 0,
    openOrdersLast90Days: 0,
    cancelledOrdersLast90Days: 0,
    fulfilledRevenueLast90Days: [],
    customersLast365Days: 0,
    repeatCustomersLast365Days: 0,
    averageOrdersPerCustomerLast365Days: null,
    projectedRevenueNext30Days: [],
    products: [],
    dataLimited: false,
  }
}

async function readRecentOrders(supabase: any, storeId: string, since: string) {
  const rows: CreatorOrderRow[] = []
  let dataLimited = false

  for (let from = 0; from < MAX_ORDER_ROWS; from += PAGE_SIZE) {
    const { data, error } = await supabase
      .from('orders')
      .select('id,status,currency,total_minor,customer_email,created_at')
      .eq('store_id', storeId)
      .gte('created_at', since)
      .order('created_at', { ascending: false })
      .range(from, from + PAGE_SIZE - 1)

    if (error) return null
    const page = (data ?? []) as CreatorOrderRow[]
    rows.push(...page)
    if (page.length < PAGE_SIZE) return { rows, dataLimited }
    if (rows.length >= MAX_ORDER_ROWS) {
      dataLimited = true
      break
    }
  }

  return { rows, dataLimited }
}

export async function loadCreatorBusinessSnapshot(
  supabase: any,
  creatorId: string,
  now = new Date(),
): Promise<CreatorBusinessSnapshotResult> {
  const { data: store, error: storeError } = await supabase
    .from('stores')
    .select('id')
    .eq('user_id', creatorId)
    .maybeSingle()

  if (storeError) return { ok: false }
  if (!store) return { ok: true, snapshot: emptySnapshot(false, now) }

  const yearStart = new Date(now.getTime() - 365 * DAY_MS).toISOString()
  const [{ data: productRows, error: productsError }, orderResult] = await Promise.all([
    supabase
      .from('products')
      .select('id,name,description,price,currency,status')
      .eq('store_id', store.id)
      .order('created_at', { ascending: false })
      .limit(500),
    readRecentOrders(supabase, store.id, yearStart),
  ])

  if (productsError || !orderResult) return { ok: false }
  const products = (productRows ?? []) as ProductRow[]
  const orders = orderResult.rows
  const ninetyDayOrders = orders.filter(row => Date.parse(row.created_at) >= now.getTime() - 90 * DAY_MS && Date.parse(row.created_at) <= now.getTime())
  const fulfilledOrders = ninetyDayOrders.filter(row => row.status === 'fulfilled')
  const orderCountsByCurrency = new Map<string, CurrencyMetric>()

  for (const order of fulfilledOrders) {
    const amount = Number(order.total_minor)
    if (!Number.isFinite(amount) || amount < 0) continue
    const metric = orderCountsByCurrency.get(order.currency) ?? { currency: order.currency, totalMinor: 0, orderCount: 0 }
    metric.totalMinor += amount
    metric.orderCount += 1
    orderCountsByCurrency.set(order.currency, metric)
  }

  const revenue = [...orderCountsByCurrency.values()].sort((a, b) => a.currency.localeCompare(b.currency))
  const projectedRevenue = revenue.map(entry => ({
    currency: entry.currency,
    totalMinor: Math.round(entry.totalMinor / 3),
    orderCount: entry.orderCount,
  }))

  const customerOrders = new Map<string, number>()
  for (const order of orders) {
    if (order.status === 'cancelled' || !order.customer_email) continue
    const normalizedEmail = order.customer_email.trim().toLowerCase()
    if (!normalizedEmail) continue
    customerOrders.set(normalizedEmail, (customerOrders.get(normalizedEmail) ?? 0) + 1)
  }

  const repeatCustomers = [...customerOrders.values()].filter(count => count > 1).length
  const orderById = new Map(orders.map(order => [order.id, order]))
  const unitsByProduct = new Map<string, number>()
  const ids = orders.map(order => order.id)

  for (let start = 0; start < ids.length; start += ITEM_BATCH_SIZE) {
    const orderIds = ids.slice(start, start + ITEM_BATCH_SIZE)
    const { data: itemRows, error: itemsError } = await supabase
      .from('order_items')
      .select('order_id,product_id,quantity')
      .in('order_id', orderIds)

    if (itemsError) return { ok: false }
    for (const item of (itemRows ?? []) as OrderItemRow[]) {
      const order = orderById.get(item.order_id)
      if (!item.product_id || order?.status !== 'fulfilled' || !order) continue
      if (Date.parse(order.created_at) < now.getTime() - 90 * DAY_MS) continue
      unitsByProduct.set(item.product_id, (unitsByProduct.get(item.product_id) ?? 0) + Math.max(0, Number(item.quantity) || 0))
    }
  }

  return {
    ok: true,
    snapshot: {
      hasStore: true,
      generatedAt: now.toISOString(),
      windowDays: 90,
      customerWindowDays: 365,
      ordersLast90Days: ninetyDayOrders.length,
      fulfilledOrdersLast90Days: fulfilledOrders.length,
      openOrdersLast90Days: ninetyDayOrders.filter(row => row.status === 'pending' || row.status === 'processing').length,
      cancelledOrdersLast90Days: ninetyDayOrders.filter(row => row.status === 'cancelled').length,
      fulfilledRevenueLast90Days: revenue,
      customersLast365Days: customerOrders.size,
      repeatCustomersLast365Days: repeatCustomers,
      averageOrdersPerCustomerLast365Days: customerOrders.size
        ? Number(([...customerOrders.values()].reduce((total, count) => total + count, 0) / customerOrders.size).toFixed(2))
        : null,
      projectedRevenueNext30Days: projectedRevenue,
      products: products.map(product => ({
        ...product,
        fulfilledUnitsLast90Days: unitsByProduct.get(product.id) ?? 0,
      })),
      dataLimited: orderResult.dataLimited || products.length >= 500,
    },
  }
}

export function summarizeSnapshotForPrompt(snapshot: CreatorBusinessSnapshot) {
  return {
    storeConnected: snapshot.hasStore,
    windows: { salesDays: 90, customersDays: 365 },
    actual: {
      ordersLast90Days: snapshot.ordersLast90Days,
      fulfilledOrdersLast90Days: snapshot.fulfilledOrdersLast90Days,
      openOrdersLast90Days: snapshot.openOrdersLast90Days,
      cancelledOrdersLast90Days: snapshot.cancelledOrdersLast90Days,
      fulfilledRevenueLast90Days: snapshot.fulfilledRevenueLast90Days,
      identifiableCustomersLast365Days: snapshot.customersLast365Days,
      repeatCustomersLast365Days: snapshot.repeatCustomersLast365Days,
      averageOrdersPerIdentifiableCustomerLast365Days: snapshot.averageOrdersPerCustomerLast365Days,
      products: snapshot.products.map(({ name, description, price, currency, status, fulfilledUnitsLast90Days }) => ({
        name,
        description: description?.slice(0, 500) ?? null,
        price,
        currency,
        status,
        fulfilledUnitsLast90Days,
      })),
    },
    estimate: {
      label: 'Estimated next 30 days, not actual revenue',
      formula: '90-day fulfilled revenue divided by 3; assumes the same daily pace continues.',
      projectedRevenueNext30Days: snapshot.projectedRevenueNext30Days,
    },
    dataLimited: snapshot.dataLimited,
  }
}
