export const platformSubscriptionStatuses = [
  'pending',
  'trialing',
  'active',
  'past_due',
  'paused',
  'canceled',
  'expired',
] as const

export type PlatformSubscriptionStatus = (typeof platformSubscriptionStatuses)[number]

const allowedStatusTransitions: Record<PlatformSubscriptionStatus, readonly PlatformSubscriptionStatus[]> = {
  pending: ['trialing', 'active', 'canceled', 'expired'],
  trialing: ['active', 'past_due', 'paused', 'canceled', 'expired'],
  active: ['past_due', 'paused', 'canceled'],
  past_due: ['active', 'paused', 'canceled', 'expired'],
  paused: ['active', 'past_due', 'canceled', 'expired'],
  canceled: [],
  expired: [],
}

export function isPlatformSuperAdmin(appMetadata: unknown): boolean {
  if (!appMetadata || typeof appMetadata !== 'object' || Array.isArray(appMetadata)) return false
  return (appMetadata as Record<string, unknown>).platform_role === 'super_admin'
}

export function featureIsAvailable(value: boolean | null | undefined): boolean {
  return value !== false
}

export function limitAllows(limit: number | null | undefined, current: number, requested = 1): boolean {
  if (limit === null || limit === undefined) return true
  if (!Number.isSafeInteger(limit) || limit < 0) return false
  if (!Number.isSafeInteger(current) || current < 0) return false
  if (!Number.isSafeInteger(requested) || requested < 0) return false
  return current + requested <= limit
}

export function canTransitionSubscriptionStatus(
  current: PlatformSubscriptionStatus,
  next: PlatformSubscriptionStatus,
): boolean {
  return current === next || allowedStatusTransitions[current].includes(next)
}

export type PlatformPlanInput = {
  slug: string
  name: string
  description: string
  monthly_price_minor: number | null
  quarterly_price_minor: number | null
  yearly_price_minor: number | null
  trial_days: number
  currency: string
  max_products: number | null
  max_courses: number | null
  max_booking_services: number | null
  max_membership_plans: number | null
  max_storage_bytes: number | null
  storefront_custom_domain: boolean | null
  storefront_analytics: boolean | null
  storefront_remove_branding: boolean | null
  memberships_enabled: boolean | null
  membership_analytics: boolean | null
  is_active: boolean
  is_published: boolean
  display_order: number
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return Boolean(value) && typeof value === 'object' && !Array.isArray(value)
}

function nullableSafeInteger(value: unknown): value is number | null {
  return value === null || (typeof value === 'number' && Number.isSafeInteger(value) && value >= 0)
}

function nullableBoolean(value: unknown): value is boolean | null {
  return value === null || typeof value === 'boolean'
}

export function parsePlatformPlanInput(body: unknown): { value: PlatformPlanInput } | { error: string } {
  if (!isRecord(body)) return { error: 'Provide plan details.' }

  const slug = typeof body.slug === 'string' ? body.slug.trim().toLowerCase() : ''
  const name = typeof body.name === 'string' ? body.name.trim() : ''
  const description = typeof body.description === 'string' ? body.description.trim() : ''
  const currency = typeof body.currency === 'string' ? body.currency.trim().toUpperCase() : ''

  if (!/^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(slug)) return { error: 'Use a URL-safe plan slug.' }
  if (!name || name.length > 100) return { error: 'Plan names must be 1–100 characters.' }
  if (description.length > 2000) return { error: 'Plan descriptions must be 2,000 characters or fewer.' }
  if (!/^[A-Z]{3}$/.test(currency)) return { error: 'Enter a three-letter currency code.' }

  const integerFields = [
    'monthly_price_minor',
    'quarterly_price_minor',
    'yearly_price_minor',
    'max_products',
    'max_courses',
    'max_booking_services',
    'max_membership_plans',
    'max_storage_bytes',
  ] as const
  for (const key of integerFields) {
    if (!nullableSafeInteger(body[key])) return { error: 'Prices and limits must be non-negative whole numbers or unset.' }
  }
  if (!Number.isSafeInteger(body.trial_days) || Number(body.trial_days) < 0 || Number(body.trial_days) > 365) {
    return { error: 'Trial duration must be a whole number between 0 and 365 days.' }
  }

  const featureFields = [
    'storefront_custom_domain',
    'storefront_analytics',
    'storefront_remove_branding',
    'memberships_enabled',
    'membership_analytics',
  ] as const
  for (const key of featureFields) {
    if (!nullableBoolean(body[key])) return { error: 'Feature settings must be included, excluded, or unconfigured.' }
  }

  if (typeof body.is_active !== 'boolean') return { error: 'Choose whether the plan is active.' }
  if (typeof body.is_published !== 'boolean') return { error: 'Choose whether the plan is published.' }
  if (!Number.isSafeInteger(body.display_order) || Number(body.display_order) < 0 || Number(body.display_order) > 10000) {
    return { error: 'Display order must be a whole number between 0 and 10,000.' }
  }

  if (slug === 'free' && (body.monthly_price_minor !== 0 || body.quarterly_price_minor !== 0 || body.yearly_price_minor !== 0 || body.is_active !== true)) {
    return { error: 'The Free plan must remain active with zero prices for every billing interval.' }
  }

  return {
    value: {
      slug,
      name,
      description,
      monthly_price_minor: body.monthly_price_minor as number | null,
      quarterly_price_minor: body.quarterly_price_minor as number | null,
      yearly_price_minor: body.yearly_price_minor as number | null,
      trial_days: Number(body.trial_days),
      currency,
      max_products: body.max_products as number | null,
      max_courses: body.max_courses as number | null,
      max_booking_services: body.max_booking_services as number | null,
      max_membership_plans: body.max_membership_plans as number | null,
      max_storage_bytes: body.max_storage_bytes as number | null,
      storefront_custom_domain: body.storefront_custom_domain as boolean | null,
      storefront_analytics: body.storefront_analytics as boolean | null,
      storefront_remove_branding: body.storefront_remove_branding as boolean | null,
      memberships_enabled: body.memberships_enabled as boolean | null,
      membership_analytics: body.membership_analytics as boolean | null,
      is_active: body.is_active,
      is_published: body.is_published,
      display_order: Number(body.display_order),
    },
  }
}
