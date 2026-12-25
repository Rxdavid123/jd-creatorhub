import { NextResponse } from 'next/server'
import { createPlatformSubscriptionAdminClient, getPlatformUserContext } from '@/lib/platform-subscription-server'
import { canManageCommunications } from '@/lib/communications/policies'
import { isSameOrigin } from '@/lib/growth/server'

export const dynamic = 'force-dynamic'
const responseError = (message: string, status = 400) => NextResponse.json({ error: message }, { status, headers: { 'Cache-Control': 'no-store' } })
const validId = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i
const deliveryStatuses = ['pending','processing','delivered','failed','cancelled','dead_letter'] as const

async function adminAccess() {
  const { user } = await getPlatformUserContext()
  if (!user) return { error: responseError('Authentication required.', 401) }
  if (!canManageCommunications(user.app_metadata)) return { error: responseError('Not found.', 404) }
  const admin = createPlatformSubscriptionAdminClient()
  const rate = await admin.rpc('consume_platform_admin_rate_limit', { p_bucket_key: `${user.id}:communications`, p_limit: 30, p_window_seconds: 60 })
  if (rate.error) return { error: responseError('Admin rate limiting is unavailable; apply the admin operations migration.', 503) }
  if (!rate.data) return { error: responseError('Too many requests. Try again shortly.', 429) }
  return { user, admin }
}

async function recipientsFor(admin: ReturnType<typeof createPlatformSubscriptionAdminClient>, group: string, selected: string[]) {
  if (group === 'selected') return [...new Set(selected)]
  if (group === 'creators' || group === 'affiliates') {
    const table = group === 'creators' ? 'stores' : 'creator_affiliates'
    const column = group === 'creators' ? 'user_id' : 'affiliate_user_id'
    const ids: string[] = []
    for (let page = 0; page < 100; page += 1) {
      let query = admin.from(table).select(column)
      if (group === 'affiliates') query = query.eq('status', 'approved')
      const { data, error } = await query.not(column, 'is', null).range(page * 1000, page * 1000 + 999)
      if (error) throw error
      const rows = (data ?? []) as Array<Record<string,string|null>>
      for (const row of rows) {
        const id = row[column]
        if (typeof id === 'string') ids.push(id)
      }
      if (rows.length < 1000) return [...new Set(ids)]
    }
    throw new Error('Audience exceeds the safe fanout limit.')
  }
  const ids: string[] = []
  for (let page = 1; page <= 200; page += 1) {
    const result = await admin.auth.admin.listUsers({ page, perPage: 100 })
    if (result.error) throw result.error
    ids.push(...result.data.users.map(row => row.id))
    if (result.data.users.length < 100) return [...new Set(ids)]
  }
  throw new Error('Audience exceeds the safe fanout limit.')
}

async function writeAnnouncementRecipients(admin: ReturnType<typeof createPlatformSubscriptionAdminClient>, row: { id: string; title: string; body: string; target_group: string; target_user_ids: string[] }, actorId: string) {
  const ids = await recipientsFor(admin, row.target_group, row.target_user_ids)
  for (let index = 0; index < ids.length; index += 500) {
    const batch = ids.slice(index, index + 500)
    const recipientRows = batch.map(recipient_id => ({ announcement_id: row.id, recipient_id }))
    const noticeRows = batch.map(recipient_id => ({ recipient_id, event_key: `announcement:${row.id}`, category: 'announcements', title: row.title, body: row.body, href: '/dashboard/communications', source_type: 'announcement', source_id: row.id }))
    const recipients = await admin.from('platform_announcement_recipients').upsert(recipientRows, { onConflict: 'announcement_id,recipient_id', ignoreDuplicates: true })
    if (recipients.error) throw recipients.error
    const notices = await admin.from('platform_notifications').upsert(noticeRows, { onConflict: 'recipient_id,event_key', ignoreDuplicates: true })
    if (notices.error) throw notices.error
  }
  const update = await admin.from('platform_announcements').update({ status: 'published', published_at: new Date().toISOString(), updated_by: actorId }).eq('id', row.id).select('id').single()
  if (update.error) throw update.error
  return ids.length
}

export async function GET(request: Request) {
  const access = await adminAccess()
  if (access.error) return access.error
  const { admin } = access
  const params = new URL(request.url).searchParams
  if (params.get('view') === 'queue') {
    const [queue, logs, counts] = await Promise.all([
      admin.from('platform_email_outbox').select('id,recipient_email,category,template_key,status,attempt_count,next_attempt_at,provider_message_id,failure_reason,created_at,updated_at').order('created_at', { ascending: false }).limit(100),
      admin.from('platform_email_delivery_logs').select('id,outbox_id,attempt,outcome,provider_name,provider_message_id,failure_reason,created_at').order('created_at', { ascending: false }).limit(100),
      Promise.all(deliveryStatuses.map(async status => {
        const result = await admin.from('platform_email_outbox').select('id', { count: 'exact', head: true }).eq('status', status)
        return { status, count: result.count ?? 0, error: result.error }
      })),
    ])
    if (queue.error || logs.error || counts.some(row => row.error)) return responseError('Delivery operations are unavailable. Apply the communications migration.', 503)
    return NextResponse.json({ queue: queue.data ?? [], logs: logs.data ?? [], counts: Object.fromEntries(counts.map(row => [row.status, row.count])), deliveryEnabled: false }, { headers: { 'Cache-Control': 'no-store' } })
  }
  const [announcements, audit] = await Promise.all([
    admin.from('platform_announcements').select('id,title,body,announcement_type,target_group,target_user_ids,status,scheduled_for,published_at,created_at,updated_at').order('created_at', { ascending: false }).limit(100),
    admin.from('platform_communications_audit').select('id,actor_id,action,entity_id,details,created_at', { count: 'exact' }).order('created_at', { ascending: false }).limit(100),
  ])
  if (announcements.error || audit.error) return responseError('Communications administration is unavailable. Apply the communications migration.', 503)
  const counts = await Promise.all((announcements.data ?? []).map(async row => {
    const [recipients, acknowledged] = await Promise.all([
      admin.from('platform_announcement_recipients').select('recipient_id', { count: 'exact', head: true }).eq('announcement_id', row.id),
      admin.from('platform_announcement_recipients').select('recipient_id', { count: 'exact', head: true }).eq('announcement_id', row.id).not('acknowledged_at', 'is', null),
    ])
    return { id: row.id, recipients: recipients.count ?? 0, acknowledged: acknowledged.count ?? 0, error: recipients.error || acknowledged.error }
  }))
  if (counts.some(row => row.error)) return responseError('Announcement recipient counts are unavailable.', 503)
  const countByAnnouncement = Object.fromEntries(counts.map(row => [row.id, { recipients: row.recipients, acknowledged: row.acknowledged }]))
  return NextResponse.json({ announcements: (announcements.data ?? []).map(row => ({ ...row, recipient_count: countByAnnouncement[row.id]?.recipients ?? 0, acknowledged_count: countByAnnouncement[row.id]?.acknowledged ?? 0 })), audit: audit.data ?? [], auditCount: audit.count ?? 0 }, { headers: { 'Cache-Control': 'no-store' } })
}

export async function POST(request: Request) {
  if (!isSameOrigin(request)) return responseError('Forbidden origin.', 403)
  const access = await adminAccess()
  if (access.error) return access.error
  const { user, admin } = access
  let body: Record<string, unknown>
  try {
    const raw = await request.text()
    if (raw.length > 20_000) return responseError('Request is too large.')
    body = JSON.parse(raw)
  } catch { return responseError('Invalid request.') }
  if (body.action === 'queue_retry' || body.action === 'queue_cancel') {
    if (typeof body.id !== 'string' || !validId.test(body.id)) return responseError('Choose a valid delivery record.')
    const current = await admin.from('platform_email_outbox').select('id,status,attempt_count').eq('id', body.id).maybeSingle()
    if (current.error || !current.data) return responseError('Delivery record not found.', 404)
    if (body.action === 'queue_retry') return responseError('Email delivery is disabled until a legitimate provider is configured; no retry was queued.', 409)
    if (!['pending','failed','dead_letter'].includes(current.data.status)) return responseError('Only pending or failed messages can be cancelled.', 409)
    const update = await admin.from('platform_email_outbox').update({ status: 'cancelled', failure_reason: null }).eq('id', body.id).in('status', ['pending','failed','dead_letter']).select('id').maybeSingle()
    if (update.error || !update.data) return responseError('Delivery record could not be cancelled.', 409)
    const audit = await admin.from('platform_communications_audit').insert({ actor_id: user.id, action: 'email.cancelled', entity_id: body.id, details: {} })
    if (audit.error) return responseError('Delivery was cancelled, but audit confirmation failed. Contact an administrator.', 503)
    return NextResponse.json({ updated: true })
  }
  if (body.action === 'publish_due') {
    const due = await admin.from('platform_announcements').select('id,title,body,target_group,target_user_ids').eq('status', 'scheduled').lte('scheduled_for', new Date().toISOString()).limit(25)
    if (due.error) return responseError('Unable to load scheduled announcements.', 503)
    const published: string[] = []
    for (const row of due.data ?? []) {
      try { await writeAnnouncementRecipients(admin, row, user.id); published.push(row.id) } catch { return responseError('A scheduled announcement could not be published. No email was sent.', 503) }
    }
    return NextResponse.json({ published })
  }
  if (body.action !== 'create_announcement') return responseError('Choose a supported administration action.')
  const title = typeof body.title === 'string' ? body.title.trim() : ''
  const content = typeof body.body === 'string' ? body.body.trim() : ''
  const kind = body.announcement_type
  const group = body.target_group
  const userIds = Array.isArray(body.target_user_ids) ? body.target_user_ids : []
  const scheduledFor = body.scheduled_for
  if (title.length < 3 || title.length > 180 || content.length < 3 || content.length > 5000) return responseError('Title or announcement body is outside the allowed length.')
  if (!['product_update','maintenance','important'].includes(String(kind)) || !['all_users','creators','affiliates','selected'].includes(String(group))) return responseError('Choose a valid announcement type and audience.')
  if ((group === 'selected' && (userIds.length < 1 || userIds.length > 200 || userIds.some(id => typeof id !== 'string' || !validId.test(id)))) || (group !== 'selected' && userIds.length)) return responseError('Selected audiences must contain 1–200 valid account IDs; other audiences do not accept account IDs.')
  const isScheduled = typeof scheduledFor === 'string' && Number.isFinite(Date.parse(scheduledFor)) && Date.parse(scheduledFor) > Date.now()
  if (scheduledFor !== null && scheduledFor !== undefined && !isScheduled) return responseError('Choose a future schedule time.')
  const inserted = await admin.from('platform_announcements').insert({ created_by: user.id, updated_by: user.id, title, body: content, announcement_type: kind, target_group: group, target_user_ids: userIds, status: isScheduled ? 'scheduled' : 'draft', scheduled_for: isScheduled ? new Date(scheduledFor as string).toISOString() : null }).select('id,title,status,scheduled_for').single()
  if (inserted.error) return responseError('Announcement could not be saved.', 503)
  return NextResponse.json({ announcement: inserted.data }, { status: 201 })
}

export async function PATCH(request: Request) {
  if (!isSameOrigin(request)) return responseError('Forbidden origin.', 403)
  const access = await adminAccess()
  if (access.error) return access.error
  const { user, admin } = access
  let body: Record<string, unknown>
  try { body = await request.json() } catch { return responseError('Invalid request.') }
  if (typeof body.id !== 'string' || !validId.test(body.id)) return responseError('Choose a valid announcement.')
  const current = await admin.from('platform_announcements').select('id,title,body,target_group,target_user_ids,status,scheduled_for').eq('id', body.id).maybeSingle()
  if (current.error || !current.data) return responseError('Announcement not found.', 404)
  if (body.action === 'edit') {
    if (!['draft','scheduled'].includes(current.data.status)) return responseError('Only draft or scheduled announcements can be edited.', 409)
    const title = typeof body.title === 'string' ? body.title.trim() : ''
    const content = typeof body.body === 'string' ? body.body.trim() : ''
    const kind = body.announcement_type
    const group = body.target_group
    const userIds = Array.isArray(body.target_user_ids) ? body.target_user_ids : []
    const scheduledFor = body.scheduled_for
    if (title.length < 3 || title.length > 180 || content.length < 3 || content.length > 5000) return responseError('Title or announcement body is outside the allowed length.')
    if (!['product_update','maintenance','important'].includes(String(kind)) || !['all_users','creators','affiliates','selected'].includes(String(group))) return responseError('Choose a valid announcement type and audience.')
    if ((group === 'selected' && (userIds.length < 1 || userIds.length > 200 || userIds.some(id => typeof id !== 'string' || !validId.test(id)))) || (group !== 'selected' && userIds.length)) return responseError('Selected audiences must contain 1–200 valid account IDs; other audiences do not accept account IDs.')
    const scheduleIsValid = typeof scheduledFor === 'string' && Number.isFinite(Date.parse(scheduledFor)) && Date.parse(scheduledFor) > Date.now()
    if (scheduledFor && !scheduleIsValid) return responseError('Choose a future schedule time.')
    const updated = await admin.from('platform_announcements').update({ title, body: content, announcement_type: kind, target_group: group, target_user_ids: userIds, status: scheduleIsValid ? 'scheduled' : 'draft', scheduled_for: scheduleIsValid ? new Date(scheduledFor as string).toISOString() : null, updated_by: user.id }).eq('id', body.id).in('status', ['draft','scheduled']).select('id,status,scheduled_for').maybeSingle()
    if (updated.error || !updated.data) return responseError('Announcement could not be updated.', 409)
    return NextResponse.json({ announcement: updated.data })
  }
  if (body.action === 'publish') {
    if (!['draft','scheduled'].includes(current.data.status)) return responseError('Only draft or scheduled announcements can be published.', 409)
    try {
      const recipientCount = await writeAnnouncementRecipients(admin, current.data, user.id)
      return NextResponse.json({ published: true, recipientCount })
    } catch { return responseError('Announcement could not be published; it is safe to retry. No email was sent.', 503) }
  }
  if (body.action === 'cancel') {
    if (!['draft','scheduled'].includes(current.data.status)) return responseError('Only draft or scheduled announcements can be cancelled.', 409)
    const update = await admin.from('platform_announcements').update({ status: 'cancelled', updated_by: user.id }).eq('id', body.id).in('status', ['draft','scheduled']).select('id').maybeSingle()
    if (update.error || !update.data) return responseError('Announcement could not be cancelled.', 409)
    return NextResponse.json({ updated: true })
  }
  return responseError('Only publish and cancel actions are supported for saved announcements.')
}
