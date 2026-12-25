import { createClient as createAdminClient } from '@supabase/supabase-js'
import { createClient } from '@/lib/supabase/server'
import { isPlatformSuperAdmin } from '@/lib/platform-subscription-rules'

export const platformPlanFields = 'id,slug,name,description,monthly_price_minor,quarterly_price_minor,yearly_price_minor,trial_days,currency,max_products,max_courses,max_booking_services,max_membership_plans,max_storage_bytes,storefront_custom_domain,storefront_analytics,storefront_remove_branding,memberships_enabled,membership_analytics,is_active,is_published,archived_at,version,display_order,created_at,updated_at'

export type PlatformPlan = {
  id: string
  slug: string
  name: string
  description: string
  monthly_price_minor: number | null
  quarterly_price_minor: number | null
  yearly_price_minor: number | null
  trial_days: number
  is_published: boolean
  archived_at?: string | null
  version?: number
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
  display_order: number
  created_at: string
  updated_at: string
}

export type PlatformSubscription = {
  id: string
  creator_id: string
  plan_id: string
  status: string
  billing_interval: string
  billing_provider?: string | null
  started_at: string
  current_period_start: string
  current_period_end: string | null
  cancel_at_period_end: boolean
  canceled_at: string | null
  created_at: string
  plan: PlatformPlan | null
}

export type PlatformBillingRecord = {
  id: string
  creator_id?: string
  amount_minor: number
  currency: string
  status: string
  invoice_reference: string | null
  payment_reference?: string | null
  billing_period_start: string | null
  billing_period_end: string | null
  invoice_url: string | null
  created_at: string
}

export type PlatformChangeRequest = {
  id: string
  creator_id?: string
  current_plan_id: string | null
  target_plan_id: string | null
  change_type: 'plan_change' | 'cancel'
  status: 'pending' | 'reviewed' | 'declined' | 'withdrawn'
  creator_note: string | null
  reviewed_at: string | null
  reviewed_by?: string | null
  created_at: string
}

export type CreatorPlatformBillingOverview = {
  currentSubscription: PlatformSubscription | null
  currentPlan: PlatformPlan
  plans: PlatformPlan[]
  usage: {
    stores: number
    products: number
    courses: number
    booking_services: number
    membership_plans: number
    storage_bytes: number
  }
  billingHistory: PlatformBillingRecord[]
  changeRequests: PlatformChangeRequest[]
}

export type PlatformAdminOverview = {
  plans: PlatformPlan[]
  subscriptions: PlatformSubscription[]
  billingRecords: PlatformBillingRecord[]
  changeRequests: PlatformChangeRequest[]
}

export async function getPlatformUserContext() {
  const supabase = await createClient()
  const { data, error } = await supabase.auth.getUser()
  return { supabase, user: error ? null : data.user }
}

export function createPlatformSubscriptionAdminClient() {
  const url = process.env.SUPABASE_URL || process.env.NEXT_PUBLIC_SUPABASE_URL
  const serviceRoleKey = process.env.SUPABASE_SERVICE_ROLE_KEY
  if (!url || !serviceRoleKey) throw new Error('Platform billing server configuration is incomplete.')
  return createAdminClient(url, serviceRoleKey, { auth: { autoRefreshToken: false, persistSession: false } })
}

export function userCanManagePlatform(user: { app_metadata?: unknown } | null | undefined): boolean {
  return isPlatformSuperAdmin(user?.app_metadata)
}

export function isPlatformSchemaMissing(error: unknown): boolean {
  if (!error || typeof error !== 'object') return false
  const value = error as { code?: unknown; message?: unknown }
  const code = typeof value.code === 'string' ? value.code : ''
  const message = typeof value.message === 'string' ? value.message.toLowerCase() : ''
  return ['42P01', '42883', 'PGRST202', 'PGRST205'].includes(code) || message.includes('does not exist')
}

export async function getCreatorPlatformBillingOverview(
  supabase: Awaited<ReturnType<typeof createClient>>,
  creatorId: string,
): Promise<{ data: CreatorPlatformBillingOverview; error: null } | { data: null; error: unknown }> {
  const [subscriptionResult, plansResult, billingResult, requestsResult, usageResult] = await Promise.all([
    supabase
      .from('platform_subscriptions')
      .select(`id,creator_id,plan_id,status,billing_interval,billing_provider,started_at,current_period_start,current_period_end,cancel_at_period_end,canceled_at,created_at,plan:platform_subscription_plans(${platformPlanFields})`)
      .eq('creator_id', creatorId)
      .in('status', ['pending', 'trialing', 'active', 'past_due', 'paused'])
      .or(`current_period_end.is.null,current_period_end.gt.${new Date().toISOString()}`)
      .maybeSingle(),

    supabase.from('platform_subscription_plans').select(platformPlanFields).eq('is_active', true).eq('is_published', true).is('archived_at', null).order('display_order'),
    supabase
      .from('platform_billing_records')
      .select('id,amount_minor,currency,status,invoice_reference,billing_period_start,billing_period_end,invoice_url,created_at')
      .eq('creator_id', creatorId)
      .order('created_at', { ascending: false })
      .limit(20),
    supabase
      .from('platform_subscription_change_requests')
      .select('id,current_plan_id,target_plan_id,change_type,status,creator_note,reviewed_at,created_at')
      .eq('creator_id', creatorId)
      .order('created_at', { ascending: false })
      .limit(20),
    supabase.rpc('get_platform_subscription_usage'),
  ])

  const error = subscriptionResult.error || plansResult.error || billingResult.error || requestsResult.error || usageResult.error
  if (error) return { data: null, error }

  const plans = (plansResult.data || []) as unknown as PlatformPlan[]
  const currentSubscription = subscriptionResult.data as unknown as PlatformSubscription | null
  const currentPlan = currentSubscription?.plan || plans.find(plan => plan.slug === 'free')
  if (!currentPlan) return { data: null, error: new Error('Free plan is unavailable.') }

  const rawUsage = usageResult.data as Record<string, unknown> | null
  const usage = {
    stores: Number(rawUsage?.stores || 0),
    products: Number(rawUsage?.products || 0),
    courses: Number(rawUsage?.courses || 0),
    booking_services: Number(rawUsage?.booking_services || 0),
    membership_plans: Number(rawUsage?.membership_plans || 0),
    storage_bytes: Number(rawUsage?.storage_bytes || 0),
  }

  return {
    data: {
      currentSubscription,
      currentPlan,
      plans,
      usage,
      billingHistory: (billingResult.data || []) as unknown as PlatformBillingRecord[],
      changeRequests: (requestsResult.data || []) as unknown as PlatformChangeRequest[],
    },
    error: null,
  }
}

export async function getPlatformAdminOverview(
  supabase: Awaited<ReturnType<typeof createClient>>,
): Promise<{ data: PlatformAdminOverview; error: null } | { data: null; error: unknown }> {
  const [plansResult, subscriptionsResult, billingResult, requestsResult] = await Promise.all([
    supabase.from('platform_subscription_plans').select(platformPlanFields).order('display_order'),
    supabase
      .from('platform_subscriptions')
      .select(`id,creator_id,plan_id,status,billing_interval,started_at,current_period_start,current_period_end,cancel_at_period_end,canceled_at,created_at,plan:platform_subscription_plans(${platformPlanFields})`)
      .order('created_at', { ascending: false })
      .limit(100),
    supabase
      .from('platform_billing_records')
      .select('id,creator_id,subscription_id,amount_minor,currency,status,invoice_reference,payment_reference,billing_period_start,billing_period_end,invoice_url,created_at')
      .order('created_at', { ascending: false })
      .limit(100),
    supabase
      .from('platform_subscription_change_requests')
      .select('id,creator_id,current_plan_id,target_plan_id,change_type,status,creator_note,reviewed_at,reviewed_by,created_at')
      .order('created_at', { ascending: false })
      .limit(100),
  ])

  const error = plansResult.error || subscriptionsResult.error || billingResult.error || requestsResult.error
  if (error) return { data: null, error }

  return {
    data: {
      plans: (plansResult.data || []) as unknown as PlatformPlan[],
      subscriptions: (subscriptionsResult.data || []) as unknown as PlatformSubscription[],
      billingRecords: (billingResult.data || []) as unknown as PlatformBillingRecord[],
      changeRequests: (requestsResult.data || []) as unknown as PlatformChangeRequest[],
    },
    error: null,
  }
}
