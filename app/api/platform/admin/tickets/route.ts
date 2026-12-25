import { NextResponse } from 'next/server'
import { createPlatformSubscriptionAdminClient, getPlatformUserContext, userCanManagePlatform } from '@/lib/platform-subscription-server'
import { parseAdminReason } from '@/lib/admin/operations'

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
  const admin = createPlatformSubscriptionAdminClient()
  const limited = await admin.rpc('consume_platform_admin_rate_limit', { p_bucket_key: `${user.id}:ticket-create`, p_limit: 10, p_window_seconds: 60 })
  if (limited.error) return NextResponse.json({ error: 'Admin rate limit is unavailable; apply the operations migration.' }, { status: 503 })
  if (!limited.data) return NextResponse.json({ error: 'Too many requests. Try again shortly.' }, { status: 429 })
  const result = await admin.from('platform_admin_tickets').insert({ created_by: user.id, subject, description, category, priority }).select('id,subject,category,priority,status,created_at').single()
  if (result.error) return NextResponse.json({ error: 'Unable to create ticket.' }, { status: 400 })
  const audit = await admin.from('platform_admin_audit_logs').insert({ actor_id: user.id, action: 'ticket.created', target_type: 'support_ticket', target_id: result.data.id, reason: parseAdminReason(`Created ticket: ${subject}`) ?? 'Ticket created' })
  if (audit.error) return NextResponse.json({ error: 'Ticket created, but audit recording failed.' }, { status: 503 })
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
    changes.resolved_at = ['resolved', 'closed'].includes(body.status) ? new Date().toISOString() : null
  }
  if (typeof body?.priority === 'string' && allowedPriorities.includes(body.priority)) changes.priority = body.priority
  if (typeof body?.internalNotes === 'string' && body.internalNotes.length <= 5000) changes.internal_notes = body.internalNotes
  if (typeof body?.resolution === 'string' && body.resolution.length <= 3000) changes.resolution = body.resolution
  if (!Object.keys(changes).length) return NextResponse.json({ error: 'No valid ticket changes provided.' }, { status: 400 })

  const admin = createPlatformSubscriptionAdminClient()
  const limited = await admin.rpc('consume_platform_admin_rate_limit', { p_bucket_key: `${user.id}:ticket-update`, p_limit: 30, p_window_seconds: 60 })
  if (limited.error) return NextResponse.json({ error: 'Admin rate limit is unavailable; apply the operations migration.' }, { status: 503 })
  if (!limited.data) return NextResponse.json({ error: 'Too many requests. Try again shortly.' }, { status: 429 })
  const result = await admin.from('platform_admin_tickets').update(changes).eq('id', id).select('id,subject,category,priority,status,created_by,assigned_to,internal_notes,resolution,resolved_at,created_at,updated_at').maybeSingle()
  if (result.error) return NextResponse.json({ error: 'Unable to update ticket.' }, { status: 400 })
  if (!result.data) return NextResponse.json({ error: 'Ticket not found.' }, { status: 404 })
  const audit = await admin.from('platform_admin_audit_logs').insert({ actor_id: user.id, action: 'ticket.updated', target_type: 'support_ticket', target_id: id, reason, details: { changedFields: Object.keys(changes) } })
  if (audit.error) return NextResponse.json({ error: 'Ticket updated, but audit recording failed.' }, { status: 503 })
  return NextResponse.json({ ticket: result.data })
}
