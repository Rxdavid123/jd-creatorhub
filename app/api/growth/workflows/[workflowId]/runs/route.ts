import { NextResponse } from 'next/server'
import { getGrowthUser, isShortText, jsonError, NO_STORE, readJson } from '@/lib/growth/server'

export async function GET(_request: Request, context: { params: Promise<{ workflowId: string }> }) {
  const { supabase, user } = await getGrowthUser()
  if (!user) return jsonError('Authentication required.', 401)
  const { workflowId } = await context.params
  const { data, error } = await supabase.from('creator_growth_workflow_runs')
    .select('id,workflow_id,status,result,created_at').eq('workflow_id', workflowId).eq('creator_id', user.id)
    .order('created_at', { ascending: false }).limit(50)
  if (error) return jsonError('Workflow history is unavailable. Apply the Creator Growth migration if needed.', 503)
  return NextResponse.json({ runs: data ?? [] }, { headers: NO_STORE })
}

export async function POST(request: Request, context: { params: Promise<{ workflowId: string }> }) {
  const { supabase, user } = await getGrowthUser()
  if (!user) return jsonError('Authentication required.', 401)
  const { workflowId } = await context.params
  const body = await readJson(request, 2_000)
  if (!body || !isShortText(body.idempotencyKey, 16, 100) || !/^[a-zA-Z0-9_-]+$/.test(body.idempotencyKey)) return jsonError('Send a valid idempotency key.', 400)
  const { data: runId, error: runError } = await supabase.rpc('execute_creator_growth_workflow', {
    p_workflow_id: workflowId,
    p_idempotency_key: body.idempotencyKey,
  })
  if (runError || typeof runId !== 'string') return jsonError('This workflow is unavailable or paused. No external messages were sent.', 409)
  const { data, error } = await supabase.from('creator_growth_workflow_runs')
    .select('id,workflow_id,status,result,created_at').eq('id', runId).eq('creator_id', user.id).maybeSingle()
  if (error || !data) return jsonError('Execution history could not be loaded.', 503)
  return NextResponse.json({ run: data }, { status: 200, headers: NO_STORE })
}
