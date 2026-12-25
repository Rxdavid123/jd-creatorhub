import { NextResponse } from 'next/server'
import { createClient } from '@/lib/supabase/server'
import { isSameOrigin } from '@/lib/growth/server'

export const dynamic = 'force-dynamic'
const validCategories = new Set(['orders','products','affiliates','collaborations','messages','subscriptions','support','security','announcements'])
const channels = ['in_app', 'email'] as const

export async function GET() {
  const supabase = await createClient()
  const { data: { user }, error: authError } = await supabase.auth.getUser()
  if (authError || !user) return NextResponse.json({ error: 'Authentication required.' }, { status: 401 })
  const { data, error } = await supabase.from('platform_notification_preferences').select('categories,quiet_hours_start,quiet_hours_end,timezone,updated_at').eq('user_id', user.id).maybeSingle()
  if (error) return NextResponse.json({ error: 'Preferences are unavailable. Apply the communications migration.' }, { status: 503 })
  return NextResponse.json({ preferences: data ?? { categories: {}, quiet_hours_start: null, quiet_hours_end: null, timezone: 'UTC' } }, { headers: { 'Cache-Control': 'private, no-store' } })
}

export async function PATCH(request: Request) {
  if (!isSameOrigin(request)) return NextResponse.json({ error: 'Forbidden origin.' }, { status: 403 })
  const supabase = await createClient()
  const { data: { user }, error: authError } = await supabase.auth.getUser()
  if (authError || !user) return NextResponse.json({ error: 'Authentication required.' }, { status: 401 })
  let body: Record<string, unknown>
  try { body = await request.json() } catch { return NextResponse.json({ error: 'Invalid request.' }, { status: 400 }) }
  const existing = await supabase.from('platform_notification_preferences').select('categories,quiet_hours_start,quiet_hours_end,timezone').eq('user_id', user.id).maybeSingle()
  if (existing.error) return NextResponse.json({ error: 'Preferences are unavailable.' }, { status: 503 })
  const storedCategories = existing.data?.categories && typeof existing.data.categories === 'object' && !Array.isArray(existing.data.categories) ? existing.data.categories as Record<string, unknown> : {}
  const categories: Record<string, { in_app: boolean; email: boolean; frequency: 'immediate' | 'daily' | 'weekly' }> = Object.fromEntries([...validCategories].map(category => {
    const raw = storedCategories[category] && typeof storedCategories[category] === 'object' ? storedCategories[category] as Record<string, unknown> : {}
    return [category, { in_app: category === 'security' ? true : typeof raw.in_app === 'boolean' ? raw.in_app : true, email: category === 'security' ? true : typeof raw.email === 'boolean' ? raw.email : false, frequency: ['immediate','daily','weekly'].includes(String(raw.frequency)) ? raw.frequency as 'immediate'|'daily'|'weekly' : 'immediate' }]
  }))
  if (body.categories !== undefined) {
    if (!body.categories || typeof body.categories !== 'object' || Array.isArray(body.categories)) return NextResponse.json({ error: 'Invalid categories.' }, { status: 400 })
    for (const [category, value] of Object.entries(body.categories as Record<string, unknown>)) {
      if (!validCategories.has(category) || !value || typeof value !== 'object' || Array.isArray(value)) return NextResponse.json({ error: 'Invalid category preference.' }, { status: 400 })
      const setting = value as Record<string, unknown>
      if (typeof setting.in_app !== 'boolean' || typeof setting.email !== 'boolean' || !['immediate','daily','weekly'].includes(String(setting.frequency))) return NextResponse.json({ error: 'Invalid channel or frequency preference.' }, { status: 400 })
      categories[category] = { in_app: category === 'security' ? true : setting.in_app, email: category === 'security' ? true : setting.email, frequency: setting.frequency as 'immediate' | 'daily' | 'weekly' }
    }
  }
  const time = (value: unknown) => value === null || value === '' ? null : typeof value === 'string' && /^([01]\d|2[0-3]):[0-5]\d$/.test(value) ? `${value}:00` : undefined
  const quietStart = body.quiet_hours_start === undefined ? existing.data?.quiet_hours_start ?? null : time(body.quiet_hours_start)
  const quietEnd = body.quiet_hours_end === undefined ? existing.data?.quiet_hours_end ?? null : time(body.quiet_hours_end)
  if (quietStart === undefined || quietEnd === undefined || (Boolean(quietStart) !== Boolean(quietEnd))) return NextResponse.json({ error: 'Quiet hours need both a valid start and end time.' }, { status: 400 })
  const timezone = body.timezone === undefined ? existing.data?.timezone ?? 'UTC' : body.timezone
  if (typeof timezone !== 'string' || timezone.length > 80) return NextResponse.json({ error: 'Invalid timezone.' }, { status: 400 })
  try { Intl.DateTimeFormat('en', { timeZone: timezone }) } catch { return NextResponse.json({ error: 'Choose a valid timezone.' }, { status: 400 }) }
  const { data, error } = await supabase.from('platform_notification_preferences').upsert({ user_id: user.id, categories, quiet_hours_start: quietStart, quiet_hours_end: quietEnd, timezone, updated_at: new Date().toISOString() }, { onConflict: 'user_id' }).select('categories,quiet_hours_start,quiet_hours_end,timezone,updated_at').single()
  if (error) return NextResponse.json({ error: 'Unable to save preferences.' }, { status: 503 })
  return NextResponse.json({ preferences: data })
}
