export const ADMIN_USER_ID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i

export type AdminPayment = { amount_minor: number | string; status: string; currency: string }
export type AdminBillingRecord = { amount_minor: number | string; status: string; currency: string }

export function calculateVerifiedRevenue(payments: AdminPayment[], billingRecords: AdminBillingRecord[]) {
  const byCurrency = new Map<string, { creatorGrossMinor: number; platformCollectedMinor: number; refundsMinor: number; failedCreatorPayments: number }>()
  const bucket = (currency: string) => {
    const current = byCurrency.get(currency) ?? { creatorGrossMinor: 0, platformCollectedMinor: 0, refundsMinor: 0, failedCreatorPayments: 0 }
    byCurrency.set(currency, current)
    return current
  }

  for (const payment of payments) {
    const row = bucket(payment.currency)
    if (payment.status === 'captured') row.creatorGrossMinor += Number(payment.amount_minor) || 0
    if (payment.status === 'failed') row.failedCreatorPayments += 1
  }
  for (const record of billingRecords) {
    const row = bucket(record.currency)
    if (record.status === 'paid') row.platformCollectedMinor += Number(record.amount_minor) || 0
    if (record.status === 'refunded') row.refundsMinor += Number(record.amount_minor) || 0
  }
  return [...byCurrency.entries()].map(([currency, values]) => ({ currency, ...values }))
}

export function parseAdminReason(value: unknown): string | null {
  if (typeof value !== 'string') return null
  const reason = value.trim()
  return reason.length >= 3 && reason.length <= 1000 ? reason : null
}

export function parseDateRangeDays(value: string | null): number {
  if (value === '7' || value === '30' || value === '90') return Number(value)
  return 30
}

export function publicAdminUser(user: {
  id: string
  email?: string
  created_at?: string
  last_sign_in_at?: string
  banned_until?: string
  app_metadata?: Record<string, unknown>
  user_metadata?: Record<string, unknown>
}) {
  const meta = user.user_metadata ?? {}
  const fullName = [meta.first_name, meta.last_name].filter(value => typeof value === 'string').join(' ')
  return {
    id: user.id,
    email: user.email ?? '',
    displayName: fullName || (typeof meta.display_name === 'string' ? meta.display_name : ''),
    createdAt: user.created_at ?? null,
    lastSignInAt: user.last_sign_in_at ?? null,
    suspended: Boolean(user.banned_until && new Date(user.banned_until).getTime() > Date.now()),
    isSuperAdmin: user.app_metadata?.platform_role === 'super_admin',
  }
}
