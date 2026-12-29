'use client'

import { useMemo, useState } from 'react'
import useSWR from 'swr'
import { Activity, ArrowDownToLine, BarChart3, CircleDollarSign, Info, RefreshCw, ShoppingBag, Users } from 'lucide-react'
import { CartesianGrid, Line, LineChart, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts'
import { quoteAnalyticsCsvCell } from '@/lib/creator-analytics'

type CurrencyTotal = { currency: string; amountMinor: number; previousAmountMinor?: number; averageOrderMinor?: number }
type Analytics = {
  summary: { orders: number; paidOrders: number; cancelledOrders: number; newCustomers: number; repeatCustomers: number; customers: number; attributedPaidOrders: number; averageOrderValue: CurrencyTotal[]; grossSales: CurrencyTotal[]; capturedSales: CurrencyTotal[]; netSales: null } | null
  comparison: { current: { currency: string; amountMinor: number }[]; previous: { currency: string; amountMinor: number }[] }
  daily: { date: string; orders: number; captured: { currency: string; amountMinor: number }[] }[]
  products: { productId: string | null; name: string; currency: string; quantity: number; amountMinor: number }[]
  orderStatuses: { status: string; count: number }[]
  forecast: { currency: string; actualMinor: number; conservativeMonthlyMinor: number; expectedMonthlyMinor: number; bestMonthlyMinor: number }[]
  customerRetention: { observedCustomers: number; repeatCustomers: number; repeatPurchaseRate: number | null; lifetimeValue: { currency: string; customerCount: number; averageMinor: number }[]; methodology: string } | null
  marketing: { attributedPaidOrders: number; campaignTracking: string; productViews: string; emailEngagement: string; whatsappEngagement: string } | null
  dataQuality: { timezone: string; refundTracking: string; capped: boolean; paymentBasis?: string }
  productsActive: number
  productsTotal: number
}

const today = () => new Date().toISOString().slice(0, 10)
const monthAgo = () => new Date(Date.now() - 29 * 86_400_000).toISOString().slice(0, 10)
function money(amountMinor: number, currency: string) {
  try { return new Intl.NumberFormat(undefined, { style: 'currency', currency, maximumFractionDigits: 2 }).format(amountMinor / 100) }
  catch { return `${currency} ${(amountMinor / 100).toFixed(2)}` }
}
function exportCsv(filename: string, rows: Record<string, string | number | null>[]) {
  if (!rows.length) return
  const fields = Object.keys(rows[0])
  const blob = new Blob([[fields.map(quoteAnalyticsCsvCell).join(','), ...rows.map(row => fields.map(key => quoteAnalyticsCsvCell(row[key])).join(','))].join('\r\n')], { type: 'text/csv;charset=utf-8' })
  const url = URL.createObjectURL(blob)
  const anchor = document.createElement('a')
  anchor.href = url; anchor.download = filename; anchor.click(); URL.revokeObjectURL(url)
}

export function CreatorAnalyticsDashboard() {
  const [from, setFrom] = useState(monthAgo)
  const [to, setTo] = useState(today)
  const [currency, setCurrency] = useState('')
  const query = `/api/analytics/creator?from=${encodeURIComponent(from)}&to=${encodeURIComponent(to)}`
  const { data, error, isLoading, mutate } = useSWR<Analytics>(query, async (url: string) => {
    const response = await fetch(url, { cache: 'no-store' })
    const result = await response.json()
    if (!response.ok) throw new Error(result.error || 'Unable to load analytics.')
    return result
  })
  const selectedCurrency = currency || data?.summary?.capturedSales[0]?.currency || ''
  const chartData = useMemo(() => (data?.daily ?? []).map(day => ({ date: day.date, amountMinor: day.captured.filter(row => row.currency === selectedCurrency).reduce((sum, row) => sum + row.amountMinor, 0), orders: day.orders })), [data?.daily, selectedCurrency])
  const card = 'rounded-2xl border border-border bg-card p-4 text-card-foreground sm:p-5'

  function exportReport() {
    if (!data) return
    exportCsv(`creatorhub-sales-${from}-to-${to}.csv`, [
      ...data.daily.map(day => ({ type: 'daily_sales', date: day.date, orders: day.orders, currency: selectedCurrency, amount_minor: day.captured.find(row => row.currency === selectedCurrency)?.amountMinor ?? 0 })),
      ...data.products.map(product => ({ type: 'product_performance', date: '', product: product.name, orders: product.quantity, currency: product.currency, amount_minor: product.amountMinor })),
      ...data.orderStatuses.map(row => ({ type: 'order_status', date: '', status: row.status, orders: row.count, currency: '', amount_minor: '' })),
    ])
  }

  return <div className="min-w-0 p-4 text-foreground sm:p-6 lg:p-8">
    <header className="mb-6 flex flex-col justify-between gap-4 border-b border-border pb-5 lg:flex-row lg:items-end">
      <div><p className="flex items-center gap-2 text-xs font-semibold uppercase tracking-[0.15em] text-primary"><Activity size={15} /> Business intelligence</p><h1 className="mt-2 text-2xl font-semibold tracking-tight sm:text-3xl">Analytics overview</h1><p className="mt-2 max-w-2xl text-sm leading-6 text-muted-foreground">A grounded view of your store performance, based on your orders and captured payment records.</p></div>
      <div className="flex flex-wrap items-end gap-2">
        <label className="grid gap-1 text-xs text-muted-foreground">From<input aria-label="Start date" type="date" value={from} max={to} onChange={event => setFrom(event.target.value)} className="h-10 rounded-lg border border-border bg-background px-2 text-sm text-foreground" /></label>
        <label className="grid gap-1 text-xs text-muted-foreground">To<input aria-label="End date" type="date" value={to} min={from} max={today()} onChange={event => setTo(event.target.value)} className="h-10 rounded-lg border border-border bg-background px-2 text-sm text-foreground" /></label>
        <button type="button" onClick={() => void mutate()} disabled={isLoading} className="inline-flex h-10 items-center gap-2 rounded-lg border border-border px-3 text-sm hover:bg-muted disabled:opacity-50"><RefreshCw size={15} /> Refresh</button>
        <button type="button" onClick={exportReport} disabled={!data} className="inline-flex h-10 items-center gap-2 rounded-lg bg-primary px-3 text-sm font-medium text-primary-foreground disabled:opacity-50"><ArrowDownToLine size={15} /> Export CSV</button>
      </div>
    </header>
    {error && <p role="alert" className="mb-4 rounded-xl border border-destructive/30 bg-destructive/5 p-4 text-sm">{error.message || 'Unable to load analytics.'}</p>}
    {isLoading && !data ? <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4" aria-label="Loading analytics">{Array.from({ length: 4 }, (_, index) => <div key={index} className={`${card} h-28 animate-pulse bg-muted`} />)}</div> : data && !data.summary ? <div className={`${card} py-12 text-center`}><h2 className="font-semibold">Your store analytics are ready when you are</h2><p className="mt-2 text-sm text-muted-foreground">Create a storefront to begin recording orders and captured payments.</p></div> : data?.summary && <>
      <section aria-label="Sales summary" className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3">
        {[
          { label: 'Gross sales', value: data.summary.grossSales.length ? data.summary.grossSales.map(row => money(row.amountMinor, row.currency)).join(' · ') : '—', note: 'Non-cancelled order values; not proof of collection', icon: CircleDollarSign },
          { label: 'Verified collected', value: data.summary.capturedSales.length ? data.summary.capturedSales.map(row => money(row.amountMinor, row.currency)).join(' · ') : '—', note: 'Captured payment records only', icon: CircleDollarSign },
          { label: 'Net sales after refunds', value: 'Unavailable', note: 'Refund amounts are not recorded for creator orders', icon: Info },
          { label: 'Paid orders', value: data.summary.paidOrders.toLocaleString(), note: `${data.summary.orders.toLocaleString()} total orders created`, icon: ShoppingBag },
          { label: 'Average order value', value: data.summary.averageOrderValue.length ? data.summary.averageOrderValue.map(row => money(row.averageOrderMinor ?? 0, row.currency)).join(' · ') : '—', note: 'Captured amounts ÷ captured orders', icon: BarChart3 },
          { label: 'Customers', value: data.summary.customers.toLocaleString(), note: `${data.summary.newCustomers} first-time · ${data.summary.repeatCustomers} repeat`, icon: Users },
        ].map(metric => <article key={metric.label} className={card}><div className="flex items-center justify-between gap-2 text-sm text-muted-foreground"><span>{metric.label}</span><metric.icon size={17} aria-hidden="true" /></div><p className="mt-4 break-words text-2xl font-semibold tracking-tight">{metric.value}</p><p className="mt-1 text-xs text-muted-foreground">{metric.note}</p></article>)}
      </section>
      <section className="mt-4 grid gap-4 xl:grid-cols-[1.55fr_1fr]">
        <article className={card}><div className="flex flex-wrap items-start justify-between gap-3"><div><h2 className="font-semibold">Captured sales trend</h2><p className="mt-1 text-xs text-muted-foreground">Daily orders and payments verified as captured · UTC dates</p></div>{data.summary.capturedSales.length > 1 && <label className="text-xs text-muted-foreground">Currency<select value={selectedCurrency} onChange={event => setCurrency(event.target.value)} className="ml-2 h-9 rounded-md border border-border bg-background px-2 text-sm text-foreground">{data.summary.capturedSales.map(row => <option key={row.currency} value={row.currency}>{row.currency}</option>)}</select></label>}</div>
          {chartData.length ? <div className="mt-5 h-64 w-full" role="img" aria-label={`Daily captured sales in ${selectedCurrency}`}><ResponsiveContainer width="100%" height="100%"><LineChart data={chartData} margin={{ top: 5, right: 8, left: 0, bottom: 0 }}><CartesianGrid strokeDasharray="3 3" vertical={false} stroke="var(--border)"/><XAxis dataKey="date" tickFormatter={value => value.slice(5)} minTickGap={28} tick={{ fill: 'var(--muted-foreground)', fontSize: 11 }}/><YAxis width={54} tickFormatter={value => `${Math.round(value / 100)}`} tick={{ fill: 'var(--muted-foreground)', fontSize: 11 }}/><Tooltip labelFormatter={label => String(label)} formatter={(value, name) => name === 'amountMinor' ? [money(Number(value), selectedCurrency), 'Captured'] : [value, 'Orders']} contentStyle={{ background: 'var(--popover)', border: '1px solid var(--border)', borderRadius: 12, color: 'var(--popover-foreground)' }}/><Line type="monotone" dataKey="amountMinor" stroke="var(--primary)" strokeWidth={2.5} dot={false} activeDot={{ r: 4 }}/></LineChart></ResponsiveContainer></div> : <p className="py-16 text-center text-sm text-muted-foreground">No orders were recorded in this date range.</p>}
        </article>
        <article className={card}><h2 className="font-semibold">Order status</h2><p className="mt-1 text-xs text-muted-foreground">Order creation dates in selected period</p><div className="mt-5 flex flex-col gap-3">{data.orderStatuses.length ? data.orderStatuses.map(row => { const percent = data.summary!.orders ? row.count / data.summary!.orders * 100 : 0; return <div key={row.status}><div className="mb-1 flex justify-between text-sm"><span className="capitalize">{row.status.replaceAll('_', ' ')}</span><span className="tabular-nums text-muted-foreground">{row.count}</span></div><div className="h-2 overflow-hidden rounded-full bg-muted"><div className="h-full rounded-full bg-primary" style={{ width: `${percent}%` }}/></div></div> }) : <p className="text-sm text-muted-foreground">No orders recorded.</p>}</div><div className="mt-5 border-t border-border pt-4"><h3 className="text-sm font-medium">Captured sales vs previous period</h3><p className="mt-1 text-xs text-muted-foreground">Same-length preceding UTC window</p>{data.comparison.current.length ? data.comparison.current.map(row => { const previous = data.comparison.previous.find(item => item.currency === row.currency)?.amountMinor ?? 0; const change = previous > 0 ? (row.amountMinor - previous) / previous * 100 : null; return <p key={row.currency} className="mt-2 text-sm">{row.currency}: {money(row.amountMinor, row.currency)} <span className="text-xs text-muted-foreground">vs {money(previous, row.currency)} prior{change === null ? '' : ` · ${change >= 0 ? '+' : ''}${change.toFixed(1)}%`}</span></p> }) : <p className="mt-2 text-sm text-muted-foreground">No captured payments to compare.</p>}</div><p className="mt-5 border-t border-border pt-4 text-xs text-muted-foreground">Cancelled orders: {data.summary.cancelledOrders}. Refunds: not recorded in the available payment schema.</p></article>
      </section>
      <section className="mt-4 grid gap-4 lg:grid-cols-[1.2fr_0.8fr]">
        <article className={`${card} min-w-0`}><div><h2 className="font-semibold">Top products</h2><p className="mt-1 text-xs text-muted-foreground">Lines from orders with captured payments, grouped by product and currency.</p></div><div className="mt-4 overflow-x-auto"><table className="w-full min-w-[440px] text-left text-sm"><thead className="text-xs text-muted-foreground"><tr><th className="pb-3 font-medium">Product</th><th className="pb-3 text-right font-medium">Units</th><th className="pb-3 text-right font-medium">Captured</th></tr></thead><tbody>{data.products.map((row, index) => <tr key={`${row.productId ?? row.name}-${row.currency}`} className="border-t border-border"><td className="py-3 pr-3"><span className="mr-2 text-xs text-muted-foreground">{String(index + 1).padStart(2, '0')}</span>{row.name}</td><td className="py-3 text-right tabular-nums">{row.quantity}</td><td className="py-3 text-right tabular-nums">{money(row.amountMinor, row.currency)}</td></tr>)}</tbody></table>{!data.products.length && <p className="py-8 text-center text-sm text-muted-foreground">Captured product sales will appear here.</p>}</div><p className="mt-3 text-xs text-muted-foreground">Active products: {data.productsActive} of {data.productsTotal} loaded.</p></article>
        <article className={card}><h2 className="font-semibold">Customer and growth signals</h2><div className="mt-4 grid grid-cols-2 gap-3"><div className="rounded-xl bg-muted p-3"><p className="text-xs text-muted-foreground">Repeat purchase rate</p><p className="mt-2 text-xl font-semibold">{data.customerRetention?.repeatPurchaseRate === null || data.customerRetention?.repeatPurchaseRate === undefined ? '—' : `${(data.customerRetention.repeatPurchaseRate * 100).toFixed(1)}%`}</p></div><div className="rounded-xl bg-muted p-3"><p className="text-xs text-muted-foreground">Referral-attributed paid orders</p><p className="mt-2 text-xl font-semibold">{data.marketing?.attributedPaidOrders ?? 0}</p></div></div><p className="mt-3 text-xs leading-5 text-muted-foreground">Observed lifetime captured sales per selected-period customer: {data.customerRetention?.lifetimeValue.length ? data.customerRetention.lifetimeValue.map(row => `${row.currency} ${money(row.averageMinor, row.currency)} (${row.customerCount} customers)`).join(' · ') : '—'}. This is a limited observed estimate, not predictive CLV.</p><div className="mt-4 rounded-xl border border-border p-3"><p className="flex items-center gap-2 text-sm font-medium"><Info size={15} /> Forecast scenarios</p>{data.forecast.map(row => <p key={row.currency} className="mt-2 text-xs leading-5 text-muted-foreground">{row.currency}: conservative {money(row.conservativeMonthlyMinor, row.currency)} · expected {money(row.expectedMonthlyMinor, row.currency)} · best {money(row.bestMonthlyMinor, row.currency)} / month</p>)}<p className="mt-2 text-xs leading-5 text-muted-foreground">Simple 30-day run-rate scenarios from observed captured sales (80% / 100% / 120%); not predictive and not adjusted for seasonality.</p></div></article>
      </section>
      <aside className="mt-4 rounded-xl border border-border bg-muted/50 p-4 text-xs leading-5 text-muted-foreground"><p className="font-medium text-foreground">Data scope and limitations</p><p className="mt-1">Financial totals include captured payment rows only, by payment currency. Creator sales are not platform revenue. Refund tracking, product view/conversion tracking, campaign attribution, and email/WhatsApp engagement events are not available in the connected schema; no metrics are estimated for those stages. Customer counts are private aggregates, never individual identities. Customer repeat rate uses captured order history returned for at most the comparison window.</p>{data.dataQuality.capped && <p className="mt-1 font-medium">The order history reached its 5,000-row query cap; metrics may be incomplete for this range.</p>}</aside>
    </>}
  </div>
}
