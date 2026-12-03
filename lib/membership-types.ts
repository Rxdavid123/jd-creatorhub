export type MembershipBillingInterval = 'monthly' | 'yearly'
export type MembershipPlanStatus = 'draft' | 'published' | 'unpublished'
export type MembershipStatus = 'active' | 'expired' | 'cancelled' | 'pending'

export interface CreatorMembershipPlan {
  id: string
  store_id: string
  name: string
  description: string
  benefits: string[]
  price_minor: number
  currency: string
  billing_interval: MembershipBillingInterval
  status: MembershipPlanStatus
  created_at: string
  updated_at: string
}

export interface CreatorMembershipRecord {
  id: string
  plan_id: string
  store_id: string
  member_user_id: string
  status: MembershipStatus
  starts_at: string | null
  expires_at: string | null
  created_at: string
  updated_at: string
}

export interface CreatorMembershipMember extends CreatorMembershipRecord {
  plan_name: string
}

export interface CustomerMembership extends CreatorMembershipRecord {
  plan: Pick<CreatorMembershipPlan, 'name' | 'description' | 'benefits' | 'price_minor' | 'currency' | 'billing_interval'>
  creator_name: string
  creator_username: string
}

export interface MembershipStore {
  id: string
  store_name: string
  username: string
  is_published: boolean
}

export function effectiveMembershipStatus(
  status: MembershipStatus,
  expiresAt: string | null,
  now = Date.now(),
): MembershipStatus {
  if (status === 'active' && expiresAt) {
    const expiry = Date.parse(expiresAt)
    if (Number.isFinite(expiry) && expiry <= now) return 'expired'
  }
  return status
}

export function toMinorUnits(value: string): number | null {
  const normalized = value.trim()
  if (!/^\d{1,8}(?:\.\d{1,2})?$/.test(normalized)) return null
  const [major, minor = ''] = normalized.split('.')
  const amount = Number(major) * 100 + Number(minor.padEnd(2, '0'))
  return Number.isSafeInteger(amount) && amount <= 9_999_999_999 ? amount : null
}

export function formatMembershipPrice(
  priceMinor: number,
  currency: string,
  interval: MembershipBillingInterval,
): string {
  if (priceMinor === 0) return 'Free'
  const amount = new Intl.NumberFormat('en-IN', {
    style: 'currency',
    currency,
    maximumFractionDigits: 2,
  }).format(priceMinor / 100)
  return `${amount} / ${interval === 'monthly' ? 'month' : 'year'}`
}

export function formatMembershipDate(value: string | null): string {
  if (!value) return '—'
  const date = new Date(value)
  if (!Number.isFinite(date.getTime())) return '—'
  return new Intl.DateTimeFormat('en-IN', { dateStyle: 'medium' }).format(date)
}
