import { NextResponse } from 'next/server'
import { campaignChannels, campaignStatuses, campaignTypes, getGrowthUser, isOptionalDate, isShortText, jsonError, NO_STORE, readJson } from '@/lib/growth/server'

const selectColumns = 'id,name,campaign_type,channel,objective,audience,budget_minor,start_date,end_date,status,subject,content,metrics,created_at,updated_at'
type CampaignInput = {
  name: string; campaign_type: typeof campaignTypes[number]; channel: typeof campaignChannels[number]; objective: string
  audience?: string; budget_minor?: number; start_date?: string | null; end_date?: string | null; status?: typeof campaignStatuses[number]
  subject?: string | null; content?: string
}
function validateCampaign(value: Record<string, unknown>, partial = false): CampaignInput | null {
  const fields: Record<string, unknown> = {}
  if (!partial || 'name' in value) { if (!isShortText(value.name, 1, 120)) return null; fields.name = value.name.trim() }
  if (!partial || 'campaign_type' in value) { if (!campaignTypes.includes(value.campaign_type as never)) return null; fields.campaign_type = value.campaign_type }
  if (!partial || 'channel' in value) { if (!campaignChannels.includes(value.channel as never)) return null; fields.channel = value.channel }
  if (!partial || 'objective' in value) { if (!isShortText(value.objective, 1, 500)) return null; fields.objective = value.objective.trim() }
  if ('audience' in value) { if (!isShortText(value.audience, 1, 160)) return null; fields.audience = value.audience.trim() }
  if ('budget_minor' in value) { if (!Number.isSafeInteger(value.budget_minor) || Number(value.budget_minor) < 0 || Number(value.budget_minor) > 100_000_000_000) return null; fields.budget_minor = value.budget_minor }
  if ('start_date' in value) { if (!isOptionalDate(value.start_date)) return null; fields.start_date = value.start_date }
  if ('end_date' in value) { if (!isOptionalDate(value.end_date)) return null; fields.end_date = value.end_date }
  if ('status' in value) { if (!campaignStatuses.includes(value.status as never)) return null; fields.status = value.status }
  if ('subject' in value) { if (value.subject !== null && !isShortText(value.subject, 1, 200)) return null; fields.subject = value.subject === null ? null : (value.subject as string).trim() }
  if ('content' in value) { if (typeof value.content !== 'string' || value.content.length > 12_000) return null; fields.content = value.content }
  if (fields.start_date && fields.end_date && Date.parse(`${fields.end_date}T00:00:00Z`) < Date.parse(`${fields.start_date}T00:00:00Z`)) return null
  return fields as CampaignInput
}

export async function GET() {
  const { supabase, user } = await getGrowthUser()
  if (!user) return jsonError('Authentication required.', 401)
  const { data, error } = await supabase.from('creator_growth_campaigns').select(selectColumns).eq('creator_id', user.id).order('updated_at', { ascending: false }).limit(200)
  if (error) return jsonError('Campaigns are unavailable. Apply the Creator Growth migration if needed.', 503)
  return NextResponse.json({ campaigns: data ?? [] }, { headers: NO_STORE })
}

export async function POST(request: Request) {
  const { supabase, user } = await getGrowthUser()
  if (!user) return jsonError('Authentication required.', 401)
  const body = await readJson(request)
  if (!body) return jsonError('Send a valid campaign as JSON.', 400)
  const input = validateCampaign(body)
  if (!input) return jsonError('Review the campaign fields and try again.', 400)
  const { data, error } = await supabase.from('creator_growth_campaigns').insert({ ...input, creator_id: user.id }).select(selectColumns).single()
  if (error || !data) return jsonError('The campaign could not be saved.', 503)
  return NextResponse.json({ campaign: data }, { status: 201, headers: NO_STORE })
}

export async function PATCH(request: Request) {
  const { supabase, user } = await getGrowthUser()
  if (!user) return jsonError('Authentication required.', 401)
  const body = await readJson(request)
  if (!body || typeof body.id !== 'string') return jsonError('Choose a valid campaign.', 400)
  const input = validateCampaign(body, true)
  if (!input || Object.keys(input).length === 0) return jsonError('Review the campaign fields and try again.', 400)
  const { data, error } = await supabase.from('creator_growth_campaigns').update({ ...input, updated_at: new Date().toISOString() }).eq('id', body.id).eq('creator_id', user.id).select(selectColumns).maybeSingle()
  if (error) return jsonError('The campaign could not be updated.', 503)
  if (!data) return jsonError('Campaign not found.', 404)
  return NextResponse.json({ campaign: data }, { headers: NO_STORE })
}

export async function DELETE(request: Request) {
  const { supabase, user } = await getGrowthUser()
  if (!user) return jsonError('Authentication required.', 401)
  const body = await readJson(request)
  if (!body || typeof body.id !== 'string') return jsonError('Choose a valid campaign.', 400)
  const { data, error } = await supabase.from('creator_growth_campaigns').delete().eq('id', body.id).eq('creator_id', user.id).select('id').maybeSingle()
  if (error) return jsonError('The campaign could not be deleted.', 503)
  if (!data) return jsonError('Campaign not found.', 404)
  return NextResponse.json({ ok: true }, { headers: NO_STORE })
}
