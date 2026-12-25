import { NextResponse } from 'next/server'
import { getPlatformUserContext, createPlatformSubscriptionAdminClient, userCanManagePlatform } from '@/lib/platform-subscription-server'
import { calculateVerifiedRevenue, parseDateRangeDays, publicAdminUser } from '@/lib/admin/operations'

export const dynamic = 'force-dynamic'

export async function GET(request: Request) {
  const { user } = await getPlatformUserContext()
  if (!user) return NextResponse.json({ error: 'Authentication required.' }, { status: 401 })
  if (!userCanManagePlatform(user)) return NextResponse.json({ error: 'Not found.' }, { status: 404 })

  try {
    const admin = createPlatformSubscriptionAdminClient()
    const limitResult = await admin.rpc('consume_platform_admin_rate_limit', {
      p_bucket_key: `${user.id}:operations-read`, p_limit: 60, p_window_seconds: 60,
    })
    if (limitResult.error) return NextResponse.json({ error: 'Admin rate limit is unavailable; apply the operations migration.' }, { status: 503 })
    if (!limitResult.data) return NextResponse.json({ error: 'Too many admin requests. Try again shortly.' }, { status: 429 })

    const days = parseDateRangeDays(new URL(request.url).searchParams.get('days'))
    const since = new Date(Date.now() - days * 86_400_000).toISOString()
    const [usersPage, stores, products, orders, payments, subscriptions, billing, tickets, incidents, audit, registrations, publishedStores, publishedProducts, activeSubscriptions, cancellations] = await Promise.all([
      admin.auth.admin.listUsers({ page: 1, perPage: 100 }),
      admin.from('stores').select('id', { count: 'exact', head: true }),
      admin.from('products').select('id', { count: 'exact', head: true }),
      admin.from('orders').select('id', { count: 'exact', head: true }),
      admin.from('payments').select('amount_minor,status,currency,captured_at').gte('created_at', since).order('created_at', { ascending: false }).limit(5000),
      admin.from('platform_subscriptions').select('id,status'),
      admin.from('platform_billing_records').select('amount_minor,status,currency,created_at').gte('created_at', since).limit(5000),
      admin.from('platform_admin_tickets').select('id,subject,category,priority,status,created_by,assigned_to,internal_notes,resolution,resolved_at,created_at,updated_at').order('updated_at', { ascending: false }).limit(100),
      admin.from('platform_admin_incidents').select('id,title,summary,severity,status,started_at,resolved_at,created_at').order('started_at', { ascending: false }).limit(50),
      admin.from('platform_admin_audit_logs').select('id,actor_id,action,target_type,target_id,reason,details,created_at').order('created_at', { ascending: false }).limit(100),
      admin.from('stores').select('user_id,created_at').gte('created_at', since).order('created_at', { ascending: false }).limit(200),
      admin.from('stores').select('id', { count: 'exact', head: true }).eq('is_published', true),
      admin.from('products').select('id', { count: 'exact', head: true }).eq('status', 'published'),
      admin.from('platform_subscriptions').select('id', { count: 'exact', head: true }).eq('status', 'active'),
      admin.from('platform_subscriptions').select('id', { count: 'exact', head: true }).not('canceled_at', 'is', null).gte('canceled_at', since),
    ])

    const queryErrors = [stores.error, products.error, orders.error, payments.error, subscriptions.error, billing.error, tickets.error, incidents.error, audit.error, registrations.error, publishedStores.error, publishedProducts.error, activeSubscriptions.error, cancellations.error]
    if (queryErrors.some(Boolean) || usersPage.error) return NextResponse.json({ error: 'Unable to load admin data. Confirm the admin operations migration is applied.' }, { status: 503 })

    const totalUsers = usersPage.data.users.length
    const userRows = usersPage.data.users.map(publicAdminUser)
    const currentUsers = userRows.filter(row => !row.suspended)
    const subscriptionRows = subscriptions.data ?? []
    const billingRows = billing.data ?? []
    const paymentRows = payments.data ?? []
    const revenue = calculateVerifiedRevenue(paymentRows, billingRows)
    const memberships = new Map<string, number>()
    for (const sub of subscriptionRows) memberships.set(sub.status, (memberships.get(sub.status) ?? 0) + 1)
    const registrationBuckets = new Map<string, number>()
    for (const registration of registrations.data ?? []) {
      const key = registration.created_at.slice(0, 10)
      registrationBuckets.set(key, (registrationBuckets.get(key) ?? 0) + 1)
    }
    const paidRows = billingRows.filter(row => row.status === 'paid')
    const failedPayments = paymentRows.filter(row => row.status === 'failed')
    const refunds = billingRows.filter(row => row.status === 'refunded')
    const creatorCurrencies = revenue.map(row => ({ currency: row.currency, creatorGrossMinor: row.creatorGrossMinor }))
    const platformCurrencies = revenue.map(row => ({ currency: row.currency, collectedMinor: row.platformCollectedMinor }))

    return NextResponse.json({
      rangeDays: days,
      generatedAt: new Date().toISOString(),
      dataQuality: { userCountScope: 'first 100 users returned by Supabase Auth; pagination available in Users', paymentRowCap: 5000, telemetry: 'No external telemetry integration is configured' },
      summary: {
        usersReturned: totalUsers, activeUsersReturned: currentUsers.length, suspendedUsersReturned: userRows.length - currentUsers.length,
        creators: stores.count ?? 0, stores: stores.count ?? 0, products: products.count ?? 0, orders: orders.count ?? 0,
        subscriptions: Object.fromEntries(memberships), openTickets: (tickets.data ?? []).filter(ticket => !['resolved', 'closed'].includes(ticket.status)).length,
        publishedStores: publishedStores.count ?? 0, publishedProducts: publishedProducts.count ?? 0,
        activeSubscriptions: activeSubscriptions.count ?? 0, cancellationsInRange: cancellations.count ?? 0,
      },
      revenue: { creatorGrossSales: creatorCurrencies, platformCollected: platformCurrencies, refundsByCurrency: revenue.map(row => ({ currency: row.currency, amountMinor: row.refundsMinor })), failedCreatorPayments: failedPayments.length, paidSubscriptionRecords: paidRows.length, refundedSubscriptionRecords: refunds.length },
      subscriptions: subscriptionRows,
      registrations: [...registrationBuckets.entries()].map(([date, count]) => ({ date, count })).sort((a, b) => a.date.localeCompare(b.date)),
      users: userRows,
      tickets: tickets.data ?? [], incidents: incidents.data ?? [], audit: audit.data ?? [],
    })
  } catch {
    return NextResponse.json({ error: 'Unable to load platform operations.' }, { status: 503 })
  }
}
