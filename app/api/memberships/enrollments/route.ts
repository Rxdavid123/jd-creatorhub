import { NextResponse } from 'next/server'
import { createClient } from '@/lib/supabase/server'

const UUID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i

async function authenticatedClient() {
  const client = await createClient()
  const { data: { user }, error } = await client.auth.getUser()
  return { client, user: error ? null : user }
}

export async function POST(request: Request) {
  const { client, user } = await authenticatedClient()
  if (!user) return NextResponse.json({ error: 'Sign in to join a membership plan.' }, { status: 401 })

  const body = await request.json().catch(() => null) as Record<string, unknown> | null
  const planId = typeof body?.planId === 'string' ? body.planId : ''
  if (!UUID_PATTERN.test(planId)) return NextResponse.json({ error: 'A valid membership plan is required.' }, { status: 400 })

  const { data, error } = await client.rpc('create_creator_membership_enrollment', { p_plan_id: planId })
  if (error) {
    if (error.code === '23505' || error.message.includes('membership_already_exists')) {
      return NextResponse.json({ error: 'You already have an open membership for this plan.' }, { status: 409 })
    }
    if (error.code === '42501') return NextResponse.json({ error: 'You cannot join your own membership plan.' }, { status: 403 })
    if (error.code === '28000') return NextResponse.json({ error: 'Sign in to join a membership plan.' }, { status: 401 })
    if (error.code === '22023') return NextResponse.json({ error: 'This membership plan is unavailable.' }, { status: 404 })
    console.error('[v0] membership enrollment failed', { userId: user.id, code: error.code })
    return NextResponse.json({ error: 'Unable to join this membership plan.' }, { status: 500 })
  }

  return NextResponse.json({ membership: data }, { status: 201 })
}

export async function PATCH(request: Request) {
  const { client, user } = await authenticatedClient()
  if (!user) return NextResponse.json({ error: 'Sign in to manage memberships.' }, { status: 401 })

  const body = await request.json().catch(() => null) as Record<string, unknown> | null
  const id = typeof body?.id === 'string' ? body.id : ''
  if (!UUID_PATTERN.test(id) || body?.status !== 'cancelled') {
    return NextResponse.json({ error: 'Provide a valid membership and cancellation status.' }, { status: 400 })
  }

  const { data, error } = await client.from('creator_memberships')
    .update({ status: 'cancelled' })
    .eq('id', id)
    .eq('member_user_id', user.id)
    .in('status', ['active', 'pending'])
    .select('id,status,updated_at')
    .maybeSingle()
  if (error) {
    console.error('[v0] membership cancellation failed', { userId: user.id, code: error.code })
    return NextResponse.json({ error: 'Unable to cancel this membership.' }, { status: 500 })
  }
  if (!data) return NextResponse.json({ error: 'An active or pending membership was not found.' }, { status: 404 })

  return NextResponse.json({ membership: data })
}
