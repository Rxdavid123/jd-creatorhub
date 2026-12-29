import { NextResponse } from 'next/server'
import { getGrowthUser, isObject, isShortText, jsonError, NO_STORE, readJson, workflowActions, workflowTriggers } from '@/lib/growth/server'

const columns = 'id,name,trigger_type,conditions,actions,status,created_at,updated_at'
function parseWorkflow(body: Record<string, unknown>, partial = false) {
  const result: Record<string, unknown> = {}
  if (!partial || 'name' in body) { if (!isShortText(body.name, 1, 120)) return null; result.name = body.name.trim() }
  if (!partial || 'trigger_type' in body) { if (!workflowTriggers.includes(body.trigger_type as never)) return null; result.trigger_type = body.trigger_type }
  if (!partial || 'conditions' in body) {
    if (!isObject(body.conditions) || Object.keys(body.conditions).some(key => !['minOrderCount', 'inactiveDays', 'minimumOrderMinor'].includes(key))) return null
    if (Object.values(body.conditions).some(value => !Number.isInteger(value) || Number(value) < 0 || Number(value) > 100_000_000_000)) return null
    result.conditions = body.conditions
  }
  if (!partial || 'actions' in body) {
    if (!Array.isArray(body.actions) || body.actions.length < 1 || body.actions.length > 8 || body.actions.some(action => !isObject(action) || !workflowActions.includes(action.type as never))) return null
    result.actions = body.actions.map(action => ({ type: action.type }))
  }
  if ('status' in body) { if (body.status !== 'active' && body.status !== 'paused') return null; result.status = body.status }
  return result
}
export async function GET() {
  const { supabase, user } = await getGrowthUser()
  if (!user) return jsonError('Authentication required.', 401)
  const { data, error } = await supabase.from('creator_growth_workflows').select(columns).eq('creator_id', user.id).order('updated_at', { ascending: false }).limit(100)
  if (error) return jsonError('Workflows are unavailable. Apply the Creator Growth migration if needed.', 503)
  return NextResponse.json({ workflows: data ?? [] }, { headers: NO_STORE })
}
export async function POST(request: Request) {
  const { supabase, user } = await getGrowthUser()
  if (!user) return jsonError('Authentication required.', 401)
  const body = await readJson(request)
  const input = body && parseWorkflow(body)
  if (!input) return jsonError('Provide a workflow name, trigger, and at least one supported action.', 400)
  const { data, error } = await supabase.from('creator_growth_workflows').insert({ ...input, creator_id: user.id }).select(columns).single()
  if (error || !data) return jsonError('The workflow could not be saved.', 503)
  return NextResponse.json({ workflow: data }, { status: 201, headers: NO_STORE })
}
export async function PATCH(request: Request) {
  const { supabase, user } = await getGrowthUser()
  if (!user) return jsonError('Authentication required.', 401)
  const body = await readJson(request)
  const input = body && parseWorkflow(body, true)
  if (!body || typeof body.id !== 'string' || !input || !Object.keys(input).length) return jsonError('Review the workflow fields and try again.', 400)
  const { data, error } = await supabase.from('creator_growth_workflows').update({ ...input, updated_at: new Date().toISOString() }).eq('id', body.id).eq('creator_id', user.id).select(columns).maybeSingle()
  if (error) return jsonError('The workflow could not be updated.', 503)
  if (!data) return jsonError('Workflow not found.', 404)
  return NextResponse.json({ workflow: data }, { headers: NO_STORE })
}
export async function DELETE(request: Request) {
  const { supabase, user } = await getGrowthUser()
  if (!user) return jsonError('Authentication required.', 401)
  const body = await readJson(request)
  if (!body || typeof body.id !== 'string') return jsonError('Choose a valid workflow.', 400)
  const { data, error } = await supabase.from('creator_growth_workflows').delete().eq('id', body.id).eq('creator_id', user.id).select('id').maybeSingle()
  if (error) return jsonError('The workflow could not be deleted.', 503)
  if (!data) return jsonError('Workflow not found.', 404)
  return NextResponse.json({ ok: true }, { headers: NO_STORE })
}
