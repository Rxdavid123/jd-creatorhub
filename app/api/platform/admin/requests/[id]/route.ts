import { NextResponse } from 'next/server'
import { getPlatformUserContext, userCanManagePlatform } from '@/lib/platform-subscription-server'

type RouteContext = { params: Promise<{ id: string }> }

export async function PATCH(request: Request, context: RouteContext) {
  const { supabase, user } = await getPlatformUserContext()
  if (!user) return NextResponse.json({ error: 'Authentication required.' }, { status: 401 })
  if (!userCanManagePlatform(user)) return NextResponse.json({ error: 'Not found.' }, { status: 404 })

  const { id } = await context.params
  if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(id)) {
    return NextResponse.json({ error: 'A valid request id is required.' }, { status: 400 })
  }
  const body = await request.json().catch(() => null) as Record<string, unknown> | null
  if (body?.status !== 'reviewed' && body?.status !== 'declined') {
    return NextResponse.json({ error: 'Choose reviewed or declined.' }, { status: 400 })
  }

  const { data, error } = await supabase
    .from('platform_subscription_change_requests')
    .update({ status: body.status })
    .eq('id', id)
    .eq('status', 'pending')
    .select('id,status,reviewed_at,reviewed_by')
    .maybeSingle()

  if (error) return NextResponse.json({ error: 'Unable to review this request.' }, { status: 400 })
  if (!data) return NextResponse.json({ error: 'This request is no longer pending.' }, { status: 409 })
  return NextResponse.json({ request: data })
}
