import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { aggregateCreatorAnalytics, parseDateWindow, quoteAnalyticsCsvCell } from '../lib/creator-analytics.ts'

const window = parseDateWindow('2026-12-01', '2026-12-31', new Date('2027-01-01T12:00:00Z'))
const order = (id, created_at, status = 'processing', currency = 'USD', email = 'buyer@example.com', referral_click_id = null) => ({ id, created_at, status, currency, total_minor: 1200, customer_email: email, referral_click_id })
const payment = (order_id, amount_minor, currency = 'USD', status = 'captured', captured_at = '2026-12-10T12:00:00.000Z') => ({ order_id, amount_minor, currency, status, captured_at })

test('UTC range includes the selected end date and compares equal prior duration', () => {
  assert.equal(window.from.toISOString(), '2026-12-01T00:00:00.000Z')
  assert.equal(window.to.toISOString(), '2027-01-01T00:00:00.000Z')
  assert.equal(window.compareFrom.toISOString(), '2026-10-31T00:00:00.000Z')
  assert.equal(parseDateWindow('2026-02-30', '2026-03-01', new Date('2026-04-01T00:00:00Z')), null)
  assert.equal(parseDateWindow('2026-01-01', '2027-01-02', new Date('2027-02-01T00:00:00Z')), null)
  assert.equal(parseDateWindow('2026-12-02', '2026-12-01', new Date('2027-01-01T00:00:00Z')), null)
})

test('only captured payments count as sales; cancellation status stays separate', () => {
  const orders = [order('a', '2026-12-10T12:00:00Z', 'processing'), order('b', '2026-12-11T12:00:00Z', 'cancelled')]
  const result = aggregateCreatorAnalytics(orders, [payment('a', 1000), payment('b', 3000, 'USD', 'failed')], [], window)
  assert.equal(result.summary.paidOrders, 1)
  assert.equal(result.summary.capturedSales[0].amountMinor, 1000)
  assert.equal(result.summary.cancelledOrders, 1)
  assert.equal(result.summary.orders, 2)
  assert.equal(result.summary.grossSales[0].amountMinor, 1200)
  assert.equal(result.summary.netSales, null)
  assert.equal(result.dataQuality.refundTracking, 'unavailable')
})

test('currency buckets are not combined and product attribution requires captured order', () => {
  const orders = [order('a', '2026-12-10T12:00:00Z'), order('b', '2026-12-11T12:00:00Z', 'processing', 'EUR')]
  const payments = [payment('a', 1000, 'USD'), payment('b', 2500, 'EUR')]
  const items = [
    { order_id: 'a', product_id: 'p1', product_name: 'Guide', quantity: 1, line_total_minor: 1000 },
    { order_id: 'b', product_id: 'p2', product_name: 'Course', quantity: 1, line_total_minor: 2500 },
  ]
  const result = aggregateCreatorAnalytics(orders, payments, items, window)
  assert.deepEqual(result.summary.capturedSales.map(row => row.currency), ['EUR', 'USD'])
  assert.equal(result.products.length, 2)
})

test('repeat customer count uses captured order history and returns aggregates only', () => {
  const orders = [order('a', '2026-12-10T12:00:00Z', 'processing', 'USD', 'private@example.com'), order('b', '2026-12-15T12:00:00Z', 'processing', 'USD', 'private@example.com')]
  const result = aggregateCreatorAnalytics(orders, [payment('a', 1000), payment('b', 2000)], [], window)
  assert.equal(result.customerRetention.repeatCustomers, 1)
  assert.equal(result.customerRetention.repeatPurchaseRate, 1)
  assert.equal(JSON.stringify(result).includes('private@example.com'), false)
})

test('financial amounts reject unsafe integers instead of silently rounding minor units', () => {
  assert.throws(() => aggregateCreatorAnalytics([order('a', '2026-12-10T12:00:00Z')], [payment('a', '9007199254740992')], [], window), /safe integers/)
})

test('CSV export quotes fields and neutralizes spreadsheet formulas', () => {
  assert.equal(quoteAnalyticsCsvCell('Guide, "pro"'), '"Guide, ""pro"""')
  assert.equal(quoteAnalyticsCsvCell('=1+1'), "\"'=1+1\"")
  assert.equal(quoteAnalyticsCsvCell('Normal'), '"Normal"')
})

test('creator analytics API authenticates and scopes all records to the verified creator store', () => {
  const route = readFileSync(new URL('../app/api/analytics/creator/route.ts', import.meta.url), 'utf8')
  assert.match(route, /getGrowthUser\(\)/)
  assert.match(route, /\.eq\('user_id', user\.id\)/)
  assert.match(route, /\.eq\('store_id', store\.id\)/)
  assert.match(route, /\.range\(offset, offset \+ 999\)/)
  assert.match(route, /aggregateCreatorAnalytics\(orders, payments, items, window\)/)
})

test('referral-attributed conversions only count captured orders and forecast assumptions are explicit', () => {
  const orders = [order('a', '2026-12-10T12:00:00Z', 'processing', 'USD', 'buyer@example.com', 'click-1')]
  const result = aggregateCreatorAnalytics(orders, [payment('a', 3100)], [], window)
  assert.equal(result.marketing.attributedPaidOrders, 1)
  assert.equal(result.marketing.campaignTracking, 'unavailable')
  assert.equal(result.forecast[0].expectedMonthlyMinor, 3000)
  assert.equal(result.forecast[0].bestMonthlyMinor, 3600)
})
