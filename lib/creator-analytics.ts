export type DateWindow = { from: Date; to: Date; compareFrom: Date; compareTo: Date }
export type AnalyticsOrder = { id: string; status: string; currency: string; total_minor: number | string; created_at: string; customer_email: string | null; referral_click_id?: string | null }
export type AnalyticsPayment = { order_id: string; amount_minor: number | string; currency: string; status: string; captured_at: string | null }
export type AnalyticsItem = { order_id: string; product_id: string | null; product_name: string; quantity: number; line_total_minor: number | string }

export function quoteAnalyticsCsvCell(value: string | number | null) {
  const text = String(value ?? '')
  const protectedText = ['=', '+', '-', '@', '\t', '\r'].includes(text[0]) ? `'${text}` : text
  return `"${protectedText.replaceAll('"', '""')}"`
}

export function parseDateWindow(fromInput: unknown, toInput: unknown, now = new Date()): DateWindow | null {
  const isDate = (value: unknown): value is string => typeof value === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(value) && new Date(`${value}T00:00:00.000Z`).toISOString().slice(0, 10) === value
  const fallbackTo = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate()))
  const fallbackFrom = new Date(fallbackTo.getTime() - 29 * 86_400_000)
  const fromText = fromInput === null ? fallbackFrom.toISOString().slice(0, 10) : fromInput
  const toText = toInput === null ? fallbackTo.toISOString().slice(0, 10) : toInput
  if (!isDate(fromText) || !isDate(toText)) return null
  const from = new Date(`${fromText}T00:00:00.000Z`)
  const to = new Date(new Date(`${toText}T00:00:00.000Z`).getTime() + 86_400_000)
  const days = (to.getTime() - from.getTime()) / 86_400_000
  if (days < 1 || days > 366 || to.getTime() > fallbackTo.getTime() + 86_400_000) return null
  return { from, to, compareFrom: new Date(from.getTime() - days * 86_400_000), compareTo: from }
}

function minorUnits(value: number | string) {
  const amount = Number(value)
  if (!Number.isSafeInteger(amount) || amount < 0) throw new RangeError('Financial amounts must be non-negative safe integers in minor units.')
  return amount
}

function safeAdd(left: number, right: number) {
  const sum = left + right
  if (!Number.isSafeInteger(sum)) throw new RangeError('Financial total exceeds the safe minor-unit range.')
  return sum
}

function safeForecast(amountMinor: number, days: number, multiplier: number) {
  const projected = Math.round(amountMinor / Math.max(1, days) * multiplier)
  if (!Number.isSafeInteger(projected) || projected < 0) throw new RangeError('Forecast exceeds the safe minor-unit range.')
  return projected
}

function groupMoney(rows: { currency: string; amount: number }[]) {
  const totals = new Map<string, number>()
  for (const row of rows) totals.set(row.currency, safeAdd(totals.get(row.currency) ?? 0, minorUnits(row.amount)))
  return [...totals.entries()].map(([currency, amountMinor]) => ({ currency, amountMinor })).sort((a, b) => a.currency.localeCompare(b.currency))
}

export function aggregateCreatorAnalytics(orders: AnalyticsOrder[], payments: AnalyticsPayment[], items: AnalyticsItem[], window: DateWindow) {
  const orderMap = new Map(orders.map(order => [order.id, order]))
  const capturedPayments = payments.filter(payment => payment.status === 'captured' && payment.captured_at !== null && orderMap.has(payment.order_id))
  const currentPayments = capturedPayments.filter(payment => {
    const capturedAt = Date.parse(payment.captured_at!)
    return capturedAt >= window.from.getTime() && capturedAt < window.to.getTime()
  })
  const previousPayments = capturedPayments.filter(payment => {
    const capturedAt = Date.parse(payment.captured_at!)
    return capturedAt >= window.compareFrom.getTime() && capturedAt < window.compareTo.getTime()
  })
  const sumByCurrency = (rows: AnalyticsPayment[]) => groupMoney(rows.map(payment => ({ currency: payment.currency, amount: minorUnits(payment.amount_minor) })))
  const currentIds = new Set(currentPayments.map(payment => payment.order_id))
  const periodOrders = orders.filter(order => {
    const createdAt = Date.parse(order.created_at)
    return createdAt >= window.from.getTime() && createdAt < window.to.getTime()
  })
  const paidOrders = periodOrders.filter(order => currentIds.has(order.id))
  const customerCaptured = new Map<string, Set<string>>()
  const customerSpending = new Map<string, Map<string, number>>()
  for (const payment of capturedPayments) {
    const order = orderMap.get(payment.order_id)
    const email = order?.customer_email?.trim().toLowerCase()
    if (!order || !email) continue
    const bucket = customerCaptured.get(email) ?? new Set<string>()
    bucket.add(order.id)
    customerCaptured.set(email, bucket)
    const spending = customerSpending.get(email) ?? new Map<string, number>()
    spending.set(payment.currency, safeAdd(spending.get(payment.currency) ?? 0, minorUnits(payment.amount_minor)))
    customerSpending.set(email, spending)
  }
  const daily = new Map<string, { orders: number; capturedMinorByCurrency: Map<string, number> }>()
  for (const order of periodOrders) {
    const date = new Date(order.created_at).toISOString().slice(0, 10)
    const row = daily.get(date) ?? { orders: 0, capturedMinorByCurrency: new Map<string, number>() }
    row.orders += 1
    daily.set(date, row)
  }
  const paymentByOrder = new Map<string, AnalyticsPayment[]>()
  for (const payment of currentPayments) {
    const order = orderMap.get(payment.order_id)!
    const date = new Date(payment.captured_at!).toISOString().slice(0, 10)
    const row = daily.get(date) ?? { orders: 0, capturedMinorByCurrency: new Map<string, number>() }
    row.capturedMinorByCurrency.set(payment.currency, safeAdd(row.capturedMinorByCurrency.get(payment.currency) ?? 0, minorUnits(payment.amount_minor)))
    daily.set(date, row)
    const list = paymentByOrder.get(payment.order_id) ?? []
    list.push(payment)
    paymentByOrder.set(payment.order_id, list)
  }
  const productTotals = new Map<string, { productId: string | null; name: string; currency: string; quantity: number; amountMinor: number }>()
  for (const item of items) {
    const paid = paymentByOrder.get(item.order_id)
    if (!paid?.length) continue
    const currency = paid[0].currency
    const key = `${item.product_id ?? item.product_name}:${currency}`
    const row = productTotals.get(key) ?? { productId: item.product_id, name: item.product_name, currency, quantity: 0, amountMinor: 0 }
    const quantity = Number(item.quantity)
    if (!Number.isSafeInteger(quantity) || quantity <= 0) throw new RangeError('Product quantities must be positive safe integers.')
    row.quantity = safeAdd(row.quantity, quantity)
    row.amountMinor = safeAdd(row.amountMinor, minorUnits(item.line_total_minor))
    productTotals.set(key, row)
  }
  const previousByCurrency = new Map(sumByCurrency(previousPayments).map(row => [row.currency, row.amountMinor]))
  const paidOrderCountsByCurrency = new Map<string, Set<string>>()
  for (const payment of currentPayments) {
    const ids = paidOrderCountsByCurrency.get(payment.currency) ?? new Set<string>()
    ids.add(payment.order_id)
    paidOrderCountsByCurrency.set(payment.currency, ids)
  }
  const totals = sumByCurrency(currentPayments).map(row => { const count = paidOrderCountsByCurrency.get(row.currency)?.size ?? 0; return { ...row, previousAmountMinor: previousByCurrency.get(row.currency) ?? 0, averageOrderMinor: count ? Math.round(row.amountMinor / count) : 0 } })
  const customers = [...customerCaptured.entries()]
  const currentCustomers = customers.filter(([, ids]) => [...ids].some(id => currentIds.has(id)))
  const currentNew = currentCustomers.filter(([, ids]) => ids.size === 1).length
  const currentRepeat = currentCustomers.filter(([, ids]) => ids.size > 1).length
  const lifetimeValue = [...new Set(currentCustomers.flatMap(([email]) => [...(customerSpending.get(email)?.keys() ?? [])]))].map(currency => {
    const observedAmounts = currentCustomers.map(([email]) => customerSpending.get(email)?.get(currency)).filter((amount): amount is number => amount !== undefined)
    const totalMinor = observedAmounts.reduce((total, amount) => safeAdd(total, amount), 0)
    return { currency, customerCount: observedAmounts.length, averageMinor: Math.round(totalMinor / observedAmounts.length) }
  })
  const statuses = new Map<string, number>()
  for (const order of periodOrders) statuses.set(order.status, (statuses.get(order.status) ?? 0) + 1)
  const attributedOrders = paidOrders.filter(order => Boolean(order.referral_click_id)).length
  const dayRows = [...daily.entries()].sort(([a], [b]) => a.localeCompare(b)).map(([date, row]) => ({ date, orders: row.orders, captured: [...row.capturedMinorByCurrency].map(([currency, amountMinor]) => ({ currency, amountMinor })) }))
  const paidOrderCount = new Set(currentPayments.map(payment => payment.order_id)).size
  const grossSales = groupMoney(periodOrders.filter(order => order.status !== 'cancelled').map(order => ({ currency: order.currency, amount: minorUnits(order.total_minor) })))
  const days = (window.to.getTime() - window.from.getTime()) / 86_400_000
  const avgDailyByCurrency = totals.map(row => ({ currency: row.currency, actualMinor: row.amountMinor, expectedMonthlyMinor: safeForecast(row.amountMinor, days, 30), conservativeMonthlyMinor: safeForecast(row.amountMinor, days, 24), bestMonthlyMinor: safeForecast(row.amountMinor, days, 36) }))
  return {
    summary: { orders: periodOrders.length, paidOrders: paidOrderCount, cancelledOrders: statuses.get('cancelled') ?? 0, newCustomers: currentNew, repeatCustomers: currentRepeat, customers: currentCustomers.length, attributedPaidOrders: attributedOrders, averageOrderValue: totals, grossSales, capturedSales: totals, netSales: null },
    comparison: { current: sumByCurrency(currentPayments), previous: sumByCurrency(previousPayments) },
    daily: dayRows,
    products: [...productTotals.values()].sort((a, b) => b.amountMinor - a.amountMinor).slice(0, 20),
    orderStatuses: [...statuses.entries()].map(([status, count]) => ({ status, count })),
    forecast: avgDailyByCurrency,
    customerRetention: { observedCustomers: currentCustomers.length, repeatCustomers: currentRepeat, repeatPurchaseRate: currentCustomers.length ? currentRepeat / currentCustomers.length : null, lifetimeValue, methodology: 'Average captured payment total per customer among customers active in the selected period, using only available captured orders from the selected and comparison windows.' },
    marketing: { attributedPaidOrders: attributedOrders, campaignTracking: 'unavailable', productViews: 'unavailable', emailEngagement: 'unavailable', whatsappEngagement: 'unavailable' },
    dataQuality: { orderLimit: 5000, capped: orders.length >= 5000, refundTracking: 'unavailable', timezone: 'UTC', paymentBasis: 'Captured payment rows only.' },
  }
}
