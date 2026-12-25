import { NextResponse } from 'next/server'
import { getGrowthUser, jsonError, NO_STORE, readJson } from '@/lib/growth/server'

export async function GET() {
  const { supabase, user } = await getGrowthUser()
  if (!user) return jsonError('Authentication required.', 401)
  const { data, error } = await supabase.from('creator_growth_notifications')
    .select('id,title,message,created_at,read_at').eq('creator_id', user.id)
    .order('created_at', { ascending: false }).limit(50)
  if (error) return jsonError('Notifications are unavailable. Apply the Creator Growth migration if needed.', 503)
  return NextResponse.json({ notifications: data ?? [] }, { headers: NO_STORE })
}

export async function PATCH(request: Request) {
  const { supabase, user } = await getGrowthUser()
  if (!user) return jsonError('Authentication required.', 401)
  const body = await readJson(request, 2_000)
  if (!body || typeof body.id !== 'string') return jsonError('Choose a valid notification.', 400)
  const { data, error } = await supabase.from('creator_growth_notifications')
    .update({ read_at: new Date().toISOString() }).eq('id', body.id).eq('creator_id', user.id)
    .select('id,title,message,created_at,read_at').maybeSingle()
  if (error) return jsonError('The notification could not be updated.', 503)
  if (!data) return jsonError('Notification not found.', 404)
  return NextResponse.json({ notification: data }, { headers: NO_STORE })
}
