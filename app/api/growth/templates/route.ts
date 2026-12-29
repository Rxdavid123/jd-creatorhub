import { NextResponse } from 'next/server'
import { getGrowthUser, isShortText, jsonError, NO_STORE, readJson } from '@/lib/growth/server'

const columns = 'id,name,subject,body,created_at,updated_at'
function parseTemplate(body: Record<string, unknown>, partial = false) {
  const result: Record<string, string> = {}
  for (const [key, min, max] of [['name', 1, 100], ['subject', 1, 200], ['body', 1, 12_000]] as const) {
    if (partial && !(key in body)) continue
    if (!isShortText(body[key], min, max)) return null
    result[key] = body[key].trim()
  }
  return result
}
export async function GET() {
  const { supabase, user } = await getGrowthUser()
  if (!user) return jsonError('Authentication required.', 401)
  const { data, error } = await supabase.from('creator_growth_email_templates').select(columns).eq('creator_id', user.id).order('updated_at', { ascending: false }).limit(100)
  if (error) return jsonError('Email templates are unavailable. Apply the Creator Growth migration if needed.', 503)
  return NextResponse.json({ templates: data ?? [] }, { headers: NO_STORE })
}
export async function POST(request: Request) {
  const { supabase, user } = await getGrowthUser()
  if (!user) return jsonError('Authentication required.', 401)
  const body = await readJson(request)
  const input = body && parseTemplate(body)
  if (!input) return jsonError('Provide a name, subject, and message body.', 400)
  const { data, error } = await supabase.from('creator_growth_email_templates').insert({ ...input, creator_id: user.id }).select(columns).single()
  if (error || !data) return jsonError('The template could not be saved.', 503)
  return NextResponse.json({ template: data }, { status: 201, headers: NO_STORE })
}
export async function PATCH(request: Request) {
  const { supabase, user } = await getGrowthUser()
  if (!user) return jsonError('Authentication required.', 401)
  const body = await readJson(request)
  const input = body && parseTemplate(body, true)
  if (!body || typeof body.id !== 'string' || !input || !Object.keys(input).length) return jsonError('Review the template fields and try again.', 400)
  const { data, error } = await supabase.from('creator_growth_email_templates').update({ ...input, updated_at: new Date().toISOString() }).eq('id', body.id).eq('creator_id', user.id).select(columns).maybeSingle()
  if (error) return jsonError('The template could not be updated.', 503)
  if (!data) return jsonError('Template not found.', 404)
  return NextResponse.json({ template: data }, { headers: NO_STORE })
}
export async function DELETE(request: Request) {
  const { supabase, user } = await getGrowthUser()
  if (!user) return jsonError('Authentication required.', 401)
  const body = await readJson(request)
  if (!body || typeof body.id !== 'string') return jsonError('Choose a valid template.', 400)
  const { data, error } = await supabase.from('creator_growth_email_templates').delete().eq('id', body.id).eq('creator_id', user.id).select('id').maybeSingle()
  if (error) return jsonError('The template could not be deleted.', 503)
  if (!data) return jsonError('Template not found.', 404)
  return NextResponse.json({ ok: true }, { headers: NO_STORE })
}
