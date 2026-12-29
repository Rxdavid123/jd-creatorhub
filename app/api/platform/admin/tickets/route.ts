import { NextResponse } from 'next/server'
import { createPlatformSubscriptionAdminClient, getPlatformUserContext, userCanManagePlatform } from '@/lib/platform-subscription-server'
import { parseAdminReason } from '@/lib/admin/operations'
import { consumeDurableRateLimit } from '@/lib/server-rate-limit'

export async function POST(request: Request) {
  const { user } = await getPlatformUserContext()
  if (!user) return NextResponse.json({ error: 'Authentication required.' }, { status: 401 })
  if (!userCanManagePlatform(user)) return NextResponse.json({ error: 'Not found.' }, { status: 404 })
  const body = await request.json().catch(() => null) as Record<string, unknown> | null
  const subject = typeof body?.subject === 'string' ? body.subject.trim() : ''
  const description = typeof body?.description === 'string' ? body.description.trim() : ''
  const category = body?.category
  const priority = body?.priority ?? 'normal'
  if (subject.length < 3 || subject.length > 180 || description.length < 3 || description.length > 5000) return NextResponse.json({ error: 'Enter a subject and description within the allowed lengths.' }, { status: 400 })
  if (!['support', 'creator_complaint', 'user_report', 'service_dispute', 'collaboration_dispute'].includes(String(category))) return NextResponse.json({ error: 'Choose a valid ticket category.' }, { status: 400 })
  if (!['low', 'normal', 'high', 'urgent'].includes(String(priority))) return NextResponse.json({ error: 'Choose a valid priority.' }, { status: 400 })
  const limit = await consumeDurableRateLimit(`${user.id}:ticket-create`, 10, 60)
  if (limit === 'unavailable') return NextResponse.json({ error: 'Admin rate limiting is temporarily unavailable.' }, { status: 503 })
  if (limit === 'limited') return NextResponse.json({ error: 'Too many requests. Try again shortly.' }, { status: 429 })
  const admin = createPlatformSubscriptionAdminClient()
  const result = await admin.rpc('create_platform_admin_ticket_with_audit', {
    p_actor_id: user.id,
    p_subject: subject,
    p_description: description,
    p_category: category,
    p_priority: priority,
  })
  if (result.error || !result.data) return NextResponse.json({ error: 'Unable to create and audit ticket.' }, { status: 503 })
  return NextResponse.json({ ticket: result.data }, { status: 201 })
}

export async function PATCH(request: Request) {
  const { user } = await getPlatformUserContext()
  if (!user) return NextResponse.json({ error: 'Authentication required.' }, { status: 401 })
  if (!userCanManagePlatform(user)) return NextResponse.json({ error: 'Not found.' }, { status: 404 })
  const body = await request.json().catch(() => null) as Record<string, unknown> | null
  const id = typeof body?.id === 'string' ? body.id : ''
  const reason = parseAdminReason(body?.reason)
  const allowedStatuses = ['open', 'in_progress', 'waiting', 'resolved', 'closed']
  const allowedPriorities = ['low', 'normal', 'high', 'urgent']
  if (!/^[0-9a-f-]{36}$/i.test(id) || !reason) return NextResponse.json({ error: 'A valid ticket and administrative reason are required.' }, { status: 400 })
  const changes: Record<string, unknown> = {}
  if (typeof body?.status === 'string' && allowedStatuses.includes(body.status)) {
    changes.status = body.status
  }
  if (typeof body?.priority === 'string' && allowedPriorities.includes(body.priority)) changes.priority = body.priority
  if (typeof body?.internalNotes === 'string' && body.internalNotes.length <= 5000) changes.internal_notes = body.internalNotes
  if (typeof body?.resolution === 'string' && body.resolution.length <= 3000) changes.resolution = body.resolution
  if (!Object.keys(changes).length) return NextResponse.json({ error: 'No valid ticket changes provided.' }, { status: 400 })

  const limit = await consumeDurableRateLimit(`${user.id}:ticket-update`, 30, 60)
  if (limit === 'unavailable') return NextResponse.json({ error: 'Admin rate limiting is temporarily unavailable.' }, { status: 503 })
  if (limit === 'limited') return NextResponse.json({ error: 'Too many requests. Try again shortly.' }, { status: 429 })
  const admin = createPlatformSubscriptionAdminClient()
  const result = await admin.rpc('update_platform_admin_ticket_with_audit', {
    p_actor_id: user.id,
    p_ticket_id: id,
    p_changes: changes,
    p_reason: reason,
  })
  if (result.error) return NextResponse.json({ error: 'Unable to update and audit ticket.' }, { status: 503 })
  if (!result.data) return NextResponse.json({ error: 'Ticket not found.' }, { status: 404 })
  return NextResponse.json({ ticket: result.data })
}
