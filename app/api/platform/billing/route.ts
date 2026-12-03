import { NextResponse } from 'next/server'
import { getPlatformUserContext } from '@/lib/platform-subscription-server'

const uuidPattern = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i

export async function POST(request: Request) {
  const { supabase, user } = await getPlatformUserContext()
  if (!user) return NextResponse.json({ error: 'Authentication required.' }, { status: 401 })

  const body = await request.json().catch(() => null) as Record<string, unknown> | null
  const changeType = body?.change_type
  const targetPlanId = body?.target_plan_id
  const note = typeof body?.creator_note === 'string' ? body.creator_note.trim() : null

  if (changeType !== 'plan_change' && changeType !== 'cancel') {
    return NextResponse.json({ error: 'Choose a valid plan request.' }, { status: 400 })
  }
  if (changeType === 'plan_change' && (typeof targetPlanId !== 'string' || !uuidPattern.test(targetPlanId))) {
    return NextResponse.json({ error: 'Choose an available plan.' }, { status: 400 })
  }
  if (changeType === 'cancel' && targetPlanId !== null && targetPlanId !== undefined) {
    return NextResponse.json({ error: 'Cancellation requests cannot include a target plan.' }, { status: 400 })
  }
  if (note && note.length > 1000) return NextResponse.json({ error: 'Notes must be 1,000 characters or fewer.' }, { status: 400 })

  const { data, error } = await supabase.rpc('request_platform_subscription_change', {
    p_change_type: changeType,
    p_target_plan_id: changeType === 'plan_change' ? targetPlanId as string : null,
    p_creator_note: note,
  })

  if (error) {
    if (error.code === '23505' || error.message.includes('pending_change_request_exists')) {
      return NextResponse.json({ error: 'You already have a request waiting for review.' }, { status: 409 })
    }
    if (error.message.includes('already_on_target_plan')) {
      return NextResponse.json({ error: 'This is already your current plan.' }, { status: 409 })
    }
    if (error.message.includes('free_plan_cannot_be_canceled')) {
      return NextResponse.json({ error: 'The Free plan does not have a paid renewal to cancel.' }, { status: 400 })
    }
    if (error.message.includes('target_plan_unavailable')) {
      return NextResponse.json({ error: 'That plan is no longer available.' }, { status: 400 })
    }
    return NextResponse.json({ error: 'Unable to submit your plan request.' }, { status: 400 })
  }

  return NextResponse.json({ requestId: data }, { status: 201 })
}
