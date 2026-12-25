import { NextResponse } from 'next/server'
import { createClient } from '@/lib/supabase/server'
import { isSameOrigin } from '@/lib/growth/server'

export const dynamic = 'force-dynamic'
const categories = ['orders', 'products', 'affiliates', 'collaborations', 'messages', 'subscriptions', 'support', 'security', 'announcements'] as const

export async function GET(request: Request) {
  const supabase = await createClient()
  const { data: { user }, error: authError } = await supabase.auth.getUser()
  if (authError || !user) return NextResponse.json({ error: 'Authentication required.' }, { status: 401 })
  const preference = await supabase.from('platform_notification_preferences').select('categories').eq('user_id', user.id).maybeSingle()
  if (preference.error) return NextResponse.json({ error: 'Notification preferences are unavailable.' }, { status: 503 })
  const disabledCategories = categories.filter(category => category !== 'security' && preference.data?.categories?.[category]?.in_app === false)
  const params = new URL(request.url).searchParams
  const rawLimit = Number(params.get('limit') || 20)
  const limit = Number.isInteger(rawLimit) ? Math.max(1, Math.min(50, rawLimit)) : 20
  const rawOffset = Number(params.get('offset') || 0)
  const offset = Number.isInteger(rawOffset) ? Math.max(0, Math.min(5000, rawOffset)) : 0
  let query = supabase.from('platform_notifications').select('id,event_key,category,title,body,href,read_at,archived_at,created_at', { count: 'exact' }).is('archived_at', null).order('created_at', { ascending: false }).range(offset, offset + limit - 1)
  const category = params.get('category')
  if (category && (categories as readonly string[]).includes(category)) query = query.eq('category', category)
  if (disabledCategories.length) query = query.not('category', 'in', `(${disabledCategories.join(',')})`)
  const state = params.get('state')
  if (state === 'unread') query = query.is('read_at', null)
  if (state === 'read') query = query.not('read_at', 'is', null)
  const term = params.get('q')?.trim().slice(0, 80).replace(/[^\p{L}\p{N} @.-]/gu, ' ')
  if (term) query = query.or(`title.ilike.%${term}%,body.ilike.%${term}%`)
  const { data, error, count } = await query
  if (error) return NextResponse.json({ error: 'Notifications are unavailable. Apply the communications migration.' }, { status: 503 })
  let unreadQuery = supabase.from('platform_notifications').select('id', { count: 'exact', head: true }).is('read_at', null).is('archived_at', null)
  if (disabledCategories.length) unreadQuery = unreadQuery.not('category', 'in', `(${disabledCategories.join(',')})`)
  const unread = await unreadQuery
  if (unread.error) return NextResponse.json({ error: 'Unread count is unavailable.' }, { status: 503 })
  return NextResponse.json({ notifications: data ?? [], total: count ?? 0, unreadCount: unread.count ?? 0 }, { headers: { 'Cache-Control': 'private, no-store' } })
}

export async function PATCH(request: Request) {
  if (!isSameOrigin(request)) return NextResponse.json({ error: 'Forbidden origin.' }, { status: 403 })
  const supabase = await createClient()
  const { data: { user }, error: authError } = await supabase.auth.getUser()
  if (authError || !user) return NextResponse.json({ error: 'Authentication required.' }, { status: 401 })
  let body: { id?: unknown; action?: unknown }
  try { body = await request.json() } catch { return NextResponse.json({ error: 'Invalid request.' }, { status: 400 }) }
  const action = body.action
  if (!['read', 'unread', 'archive', 'delete', 'read_all'].includes(String(action))) return NextResponse.json({ error: 'Choose a supported notification action.' }, { status: 400 })
  let query = supabase.from('platform_notifications')
  if (action === 'read_all') {
    const pending = await query.select('source_id').eq('recipient_id', user.id).eq('source_type', 'announcement').is('read_at', null).is('archived_at', null)
    if (pending.error) return NextResponse.json({ error: 'Unable to load unread notifications.' }, { status: 503 })
    const result = await query.update({ read_at: new Date().toISOString() }).eq('recipient_id', user.id).is('read_at', null).is('archived_at', null)
    if (result.error) return NextResponse.json({ error: 'Unable to mark notifications as read.' }, { status: 503 })
    const announcementIds = [...new Set((pending.data ?? []).map(row => row.source_id).filter((id): id is string => typeof id === 'string'))]
    if (announcementIds.length) {
      const ack = await supabase.from('platform_announcement_recipients').update({ acknowledged_at: new Date().toISOString() }).eq('recipient_id', user.id).in('announcement_id', announcementIds).is('acknowledged_at', null)
      if (ack.error) return NextResponse.json({ error: 'Notifications were read but acknowledgements could not be recorded.' }, { status: 503 })
    }
    return NextResponse.json({ updated: true })
  }
  if (typeof body.id !== 'string' || body.id.length > 80) return NextResponse.json({ error: 'Choose a valid notification.' }, { status: 400 })
  if (action === 'delete') {
    const result = await query.delete().eq('id', body.id).eq('recipient_id', user.id).select('id').maybeSingle()
    if (result.error) return NextResponse.json({ error: 'Unable to delete notification.' }, { status: 503 })
    if (!result.data) return NextResponse.json({ error: 'Notification not found.' }, { status: 404 })
    return NextResponse.json({ updated: true })
  }
  const update = action === 'read' ? { read_at: new Date().toISOString() } : action === 'unread' ? { read_at: null } : { archived_at: new Date().toISOString() }
  const result = await query.update(update).eq('id', body.id).eq('recipient_id', user.id).select('id,source_type,source_id').maybeSingle()
  if (result.error) return NextResponse.json({ error: 'Unable to update notification.' }, { status: 503 })
  if (!result.data) return NextResponse.json({ error: 'Notification not found.' }, { status: 404 })
  if (action === 'read' && result.data.source_type === 'announcement' && result.data.source_id) {
    const ack = await supabase.from('platform_announcement_recipients').update({ acknowledged_at: new Date().toISOString() }).eq('announcement_id', result.data.source_id).eq('recipient_id', user.id).is('acknowledged_at', null)
    if (ack.error) return NextResponse.json({ error: 'Notification was read but its acknowledgement could not be recorded.' }, { status: 503 })
  }
  return NextResponse.json({ updated: true })
}
