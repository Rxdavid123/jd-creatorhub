import { generateText } from 'ai'
import { NextResponse } from 'next/server'
import { AI_STUDIO_MODEL, buildGenerationPrompt, parseGenerationRequest } from '@/lib/ai-studio/catalog'
import { classifyAiProviderError } from '@/lib/ai-studio/errors'
import { generationSelectFields, type GenerationRecord, type NewGenerationRecord } from '@/lib/ai-studio/history'
import { evaluateGenerationLimit, type AiStudioUsageCounts } from '@/lib/ai-studio/limits'
import { createClient } from '@/lib/supabase/server'

const MAX_BODY_CHARS = 12_000
const MAX_OUTPUT_CHARS = 8_000
const MAX_OUTPUT_TOKENS = 1_200
const PROVIDER_TIMEOUT_MS = 30_000
const NO_STORE = { 'Cache-Control': 'no-store' }

type SupabaseServerClient = Awaited<ReturnType<typeof createClient>>

function jsonError(status: number, code: string, message: string, extraHeaders: Record<string, string> = {}) {
  return NextResponse.json({ error: message, code }, { status, headers: { ...NO_STORE, ...extraHeaders } })
}

function isSameOrigin(request: Request): boolean {
  const origin = request.headers.get('origin')
  return origin !== null && origin === new URL(request.url).origin
}

async function readUsageCounts(supabase: SupabaseServerClient, creatorId: string): Promise<AiStudioUsageCounts | null> {
  const now = Date.now()
  const minuteStart = new Date(now - 60 * 1000).toISOString()
  const dayStart = new Date(now - 24 * 60 * 60 * 1000).toISOString()

  const [minute, day] = await Promise.all([
    supabase
      .from('ai_studio_generations')
      .select('id', { count: 'exact', head: true })
      .eq('creator_id', creatorId)
      .gte('created_at', minuteStart),
    supabase
      .from('ai_studio_generations')
      .select('id', { count: 'exact', head: true })
      .eq('creator_id', creatorId)
      .gte('created_at', dayStart),
  ])

  if (minute.error || day.error) {
    console.error('AI Studio usage lookup failed', minute.error?.code ?? day.error?.code)
    return null
  }
  return { lastMinute: minute.count ?? 0, lastDay: day.count ?? 0 }
}

async function saveGeneration(supabase: SupabaseServerClient, record: NewGenerationRecord): Promise<GenerationRecord | null> {
  const { data, error } = await supabase
    .from('ai_studio_generations')
    .insert(record)
    .select(generationSelectFields)
    .single()

  if (error) {
    console.error('AI Studio history write failed', error.code)
    return null
  }
  return data as GenerationRecord
}

export async function POST(request: Request) {
  if (!isSameOrigin(request)) {
    return jsonError(403, 'forbidden_origin', 'Open AI Studio from JD CreatorHub to generate drafts.')
  }

  const supabase = await createClient()
  const { data: auth } = await supabase.auth.getUser()
  if (!auth.user) return jsonError(401, 'unauthenticated', 'Log in to use AI Studio.')

  const rawBody = await request.text()
  if (rawBody.length > MAX_BODY_CHARS) {
    return jsonError(413, 'request_too_large', 'Your input is too long. Shorten it and try again.')
  }

  let body: unknown
  try {
    body = JSON.parse(rawBody)
  } catch {
    return jsonError(400, 'invalid_json', 'Send the request as JSON.')
  }

  const parsed = parseGenerationRequest(body)
  if (!parsed.ok) return jsonError(400, 'invalid_input', parsed.error)
  const { tool, values } = parsed.value

  const counts = await readUsageCounts(supabase, auth.user.id)
  if (!counts) return jsonError(500, 'usage_unavailable', 'AI Studio is not available right now. Try again later.')

  const limit = evaluateGenerationLimit(counts)
  if (!limit.allowed) {
    return jsonError(429, 'usage_limit', 'You have reached your AI Studio limit for now. Try again later.', {
      'Retry-After': String(limit.retryAfterSeconds),
    })
  }

  const { system, prompt } = buildGenerationPrompt(tool, values)
  const attempt = {
    creator_id: auth.user.id,
    tool_id: tool.id,
    model: AI_STUDIO_MODEL,
    input_chars: Object.values(values).reduce((total, value) => total + value.length, 0),
  }

  let output: string
  try {
    const result = await generateText({
      model: AI_STUDIO_MODEL,
      system,
      prompt,
      maxOutputTokens: MAX_OUTPUT_TOKENS,
      maxRetries: 1,
      abortSignal: AbortSignal.timeout(PROVIDER_TIMEOUT_MS),
    })
    output = result.text.trim().slice(0, MAX_OUTPUT_CHARS)
  } catch (error) {
    const failure = classifyAiProviderError(error)
    await saveGeneration(supabase, { ...attempt, status: 'failed', error_code: failure.code, output_text: null })
    return jsonError(failure.status, failure.code, failure.message)
  }

  if (!output) {
    await saveGeneration(supabase, { ...attempt, status: 'failed', error_code: 'ai_empty_response', output_text: null })
    return jsonError(502, 'ai_empty_response', 'The AI provider returned an empty draft. Try again.')
  }

  const generation = await saveGeneration(supabase, {
    ...attempt,
    status: 'succeeded',
    error_code: null,
    output_text: output,
  })

  return NextResponse.json(
    { toolId: tool.id, output, generation, historySaved: generation !== null },
    { headers: NO_STORE },
  )
}
