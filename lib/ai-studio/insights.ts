export const ORDER_STATS_WINDOW_DAYS = 30

const DAY_MS = 24 * 60 * 60 * 1000

export type OrderRow = {
  status: string
  currency: string
  total_minor: number | string | null
  created_at: string
}

export type RevenueByCurrency = {
  currency: string
  totalMinor: number
  orderCount: number
}

export type OrderStats = {
  orderCount: number
  fulfilledCount: number
  openCount: number
  cancelledCount: number
  revenue: RevenueByCurrency[]
}

export function summarizeOrderStats(rows: OrderRow[], now: Date): OrderStats {
  const windowStart = now.getTime() - ORDER_STATS_WINDOW_DAYS * DAY_MS
  const stats: OrderStats = { orderCount: 0, fulfilledCount: 0, openCount: 0, cancelledCount: 0, revenue: [] }
  const revenueByCurrency = new Map<string, RevenueByCurrency>()

  for (const row of rows) {
    const createdAt = Date.parse(row.created_at)
    if (!Number.isFinite(createdAt) || createdAt < windowStart || createdAt > now.getTime()) continue

    stats.orderCount += 1
    if (row.status === 'cancelled') {
      stats.cancelledCount += 1
      continue
    }
    if (row.status === 'fulfilled') stats.fulfilledCount += 1
    else stats.openCount += 1

    const totalMinor = Number(row.total_minor ?? 0)
    if (!Number.isFinite(totalMinor) || totalMinor < 0) continue

    const entry = revenueByCurrency.get(row.currency) ?? { currency: row.currency, totalMinor: 0, orderCount: 0 }
    entry.totalMinor += totalMinor
    entry.orderCount += 1
    revenueByCurrency.set(row.currency, entry)
  }

  stats.revenue = [...revenueByCurrency.values()].sort((a, b) => a.currency.localeCompare(b.currency))
  return stats
}

// Assumes two minor-unit decimals, which matches the INR and USD amounts used by this app.
function formatMinorUnits(totalMinor: number): string {
  return (totalMinor / 100).toFixed(2)
}

export function formatOrderStatsForPrompt(stats: OrderStats): string {
  if (stats.orderCount === 0) return `No orders in the last ${ORDER_STATS_WINDOW_DAYS} days.`

  const lines = [
    `Orders in the last ${ORDER_STATS_WINDOW_DAYS} days: ${stats.orderCount} (fulfilled ${stats.fulfilledCount}, open ${stats.openCount}, cancelled ${stats.cancelledCount}).`,
  ]

  if (stats.revenue.length === 0) lines.push('Revenue from non-cancelled orders: none recorded.')
  for (const entry of stats.revenue) {
    lines.push(`Revenue (${entry.currency}, excluding cancelled): ${entry.currency} ${formatMinorUnits(entry.totalMinor)} from ${entry.orderCount} orders.`)
  }

  return lines.join('\n')
}
