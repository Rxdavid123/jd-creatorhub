import { NextResponse } from 'next/server'
import { getPlatformUserContext, userCanManagePlatform } from '@/lib/platform-subscription-server'
import { parsePlatformPlanInput } from '@/lib/platform-subscription-rules'
import { platformPlanFields } from '@/lib/platform-subscription-server'

export async function POST(request: Request) {
  const { supabase, user } = await getPlatformUserContext()
  if (!user) return NextResponse.json({ error: 'Authentication required.' }, { status: 401 })
  if (!userCanManagePlatform(user)) return NextResponse.json({ error: 'Not found.' }, { status: 404 })

  const parsed = parsePlatformPlanInput(await request.json().catch(() => null))
  if ('error' in parsed) return NextResponse.json({ error: parsed.error }, { status: 400 })

  const { data, error } = await supabase
    .from('platform_subscription_plans')
    .insert(parsed.value)
    .select(platformPlanFields)
    .single()

  if (error) {
    if (error.code === '23505') return NextResponse.json({ error: 'A plan with this slug already exists.' }, { status: 409 })
    return NextResponse.json({ error: 'Unable to create this plan.' }, { status: 400 })
  }
  return NextResponse.json({ plan: data }, { status: 201 })
}

export async function PATCH(request: Request) {
  const { supabase, user } = await getPlatformUserContext()
  if (!user) return NextResponse.json({ error: 'Authentication required.' }, { status: 401 })
  if (!userCanManagePlatform(user)) return NextResponse.json({ error: 'Not found.' }, { status: 404 })

  const body = await request.json().catch(() => null) as Record<string, unknown> | null
  const id = typeof body?.id === 'string' ? body.id : ''
  if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(id)) {
    return NextResponse.json({ error: 'A valid plan id is required.' }, { status: 400 })
  }

  const parsed = parsePlatformPlanInput(body)
  if ('error' in parsed) return NextResponse.json({ error: parsed.error }, { status: 400 })
  const { data: existing, error: lookupError } = await supabase
    .from('platform_subscription_plans')
    .select('id,slug')
    .eq('id', id)
    .maybeSingle()
  if (lookupError || !existing) return NextResponse.json({ error: 'Plan not found.' }, { status: 404 })
  if (existing.slug === 'free' && parsed.value.slug !== 'free') {
    return NextResponse.json({ error: 'The Free plan slug cannot be changed.' }, { status: 400 })
  }

  const { data, error } = await supabase
    .from('platform_subscription_plans')
    .update(parsed.value)
    .eq('id', id)
    .select(platformPlanFields)
    .single()

  if (error) {
    if (error.code === '23505') return NextResponse.json({ error: 'A plan with this slug already exists.' }, { status: 409 })
    return NextResponse.json({ error: 'Unable to update this plan.' }, { status: 400 })
  }
  return NextResponse.json({ plan: data }, { status: 200 })
}
