import { NextResponse } from 'next/server'
import { createClient } from '@/lib/supabase/server'

const UUID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i
const PLAN_FIELDS = 'id,store_id,name,description,benefits,price_minor,currency,billing_interval,status,created_at,updated_at'

type PlanStatus = 'draft' | 'published' | 'unpublished'
type BillingInterval = 'monthly' | 'yearly'

function parsePlanPayload(value: unknown) {
  const input = value && typeof value === 'object' ? value as Record<string, unknown> : {}
  const name = typeof input.name === 'string' ? input.name.trim() : ''
  const description = typeof input.description === 'string' ? input.description.trim() : ''
  const benefits = input.benefits === undefined ? [] : input.benefits
  const priceMinor = input.priceMinor
  const billingInterval = input.billingInterval
  const status = input.status

  if (!name || name.length > 80) return { error: 'Plan names must be between 1 and 80 characters.' as const }
  if (description.length > 2000) return { error: 'Plan descriptions can be up to 2,000 characters.' as const }
  if (!Array.isArray(benefits) || benefits.length > 10 || benefits.some((item) => typeof item !== 'string' || item.trim().length === 0 || item.trim().length > 120)) {
    return { error: 'Add at most 10 benefits, each between 1 and 120 characters.' as const }
  }
  if (typeof priceMinor !== 'number' || !Number.isSafeInteger(priceMinor) || priceMinor < 0 || priceMinor > 9_999_999_999) {
    return { error: 'Provide a valid non-negative price in paise.' as const }
  }
  if (billingInterval !== 'monthly' && billingInterval !== 'yearly') return { error: 'Choose a monthly or yearly billing interval.' as const }
  if (status !== 'draft' && status !== 'published' && status !== 'unpublished') return { error: 'Choose a valid publication status.' as const }

  return {
    value: {
      name,
      description,
      benefits: benefits.map((item: string) => item.trim()),
      price_minor: priceMinor,
      currency: 'INR',
      billing_interval: billingInterval as BillingInterval,
      status: status as PlanStatus,
    },
  }
}

async function getCreatorStore() {
  const client = await createClient()
  const { data: { user }, error: authError } = await client.auth.getUser()
  if (authError || !user) return { error: 'Authentication required.', status: 401 as const }

  const { data: store, error } = await client.from('stores').select('id').eq('user_id', user.id).maybeSingle()
  if (error) return { error: 'Unable to verify store ownership.', status: 500 as const }
  if (!store) return { error: 'Create a storefront before managing membership plans.', status: 409 as const }

  return { client, store, user }
}

export async function POST(request: Request) {
  const context = await getCreatorStore()
  if ('error' in context) return NextResponse.json({ error: context.error }, { status: context.status })

  const parsed = parsePlanPayload(await request.json().catch(() => null))
  if ('error' in parsed) return NextResponse.json({ error: parsed.error }, { status: 400 })

  const { data, error } = await context.client.from('creator_membership_plans')
    .insert({ ...parsed.value, store_id: context.store.id })
    .select(PLAN_FIELDS)
    .single()
  if (error) {
    console.error('[v0] membership plan creation failed', { userId: context.user.id, code: error.code })
    if (error.code === '23514' && error.message.includes('platform_feature_not_included')) {
      return NextResponse.json({ error: 'Creator memberships are not included in your current plan. Review plans at /dashboard/billing.' }, { status: 409 })
    }
    if (error.code === '23514' && error.message.includes('platform_plan_limit_reached')) {
      return NextResponse.json({ error: 'Your current membership-plan limit has been reached. Review plans at /dashboard/billing.' }, { status: 409 })
    }
    return NextResponse.json({ error: 'Unable to create this membership plan.' }, { status: 500 })
  }

  return NextResponse.json({ plan: data }, { status: 201 })
}

export async function PATCH(request: Request) {
  const context = await getCreatorStore()
  if ('error' in context) return NextResponse.json({ error: context.error }, { status: context.status })

  const body = await request.json().catch(() => null) as Record<string, unknown> | null
  const id = typeof body?.id === 'string' ? body.id : ''
  if (!UUID_PATTERN.test(id)) return NextResponse.json({ error: 'A valid plan id is required.' }, { status: 400 })

  const parsed = parsePlanPayload(body)
  if ('error' in parsed) return NextResponse.json({ error: parsed.error }, { status: 400 })

  const { data, error } = await context.client.from('creator_membership_plans')
    .update(parsed.value)
    .eq('id', id)
    .eq('store_id', context.store.id)
    .select(PLAN_FIELDS)
    .maybeSingle()
  if (error) {
    console.error('[v0] membership plan update failed', { userId: context.user.id, code: error.code })
    return NextResponse.json({ error: 'Unable to update this membership plan.' }, { status: 500 })
  }
  if (!data) return NextResponse.json({ error: 'Membership plan not found.' }, { status: 404 })

  return NextResponse.json({ plan: data })
}
