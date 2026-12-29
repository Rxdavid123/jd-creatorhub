import { generateText } from 'ai'
import { NextResponse } from 'next/server'
import { AI_ASSISTANT_SYSTEM_PROMPT, parseAssistantRequest } from '@/lib/ai-assistant/catalog'
import { loadCreatorBusinessSnapshot, summarizeSnapshotForPrompt } from '@/lib/ai-assistant/business-data'
import { AI_STUDIO_MODEL, AI_STUDIO_SYSTEM_PROMPT } from '@/lib/ai-studio/catalog'
import { classifyAiProviderError } from '@/lib/ai-studio/errors'
import { AI_STUDIO_LIMITS } from '@/lib/ai-studio/limits'
import { reserveGenerationSlot } from '@/lib/ai-studio/reservations'
import { createClient } from '@/lib/supabase/server'

const MAX_BODY_CHARS = 4_000
const MAX_OUTPUT_CHARS = 8_000
const MAX_OUTPUT_TOKENS = 1_000
const MAX_CONTEXT_MESSAGES = 12
const PROVIDER_TIMEOUT_MS = 30_000
const NO_STORE = { 'Cache-Control': 'no-store' }

type ChatRow = { role: 'user' | 'assistant'; content: string }

function errorResponse(status: number, code: string, message: string, extraHeaders: Record<string, string> = {}) {
  return NextResponse.json({ error: message, code }, { status, headers: { ...NO_STORE, ...extraHeaders } })
}

function isSameOrigin(request: Request) {
  const origin = request.headers.get('origin')
  return origin !== null && origin === new URL(request.url).origin
}

function isSchemaMissing(error: { code?: string; message?: string } | null) {
  return Boolean(error && (['42P01', 'PGRST202', 'PGRST205'].includes(error.code ?? '') || /does not exist/i.test(error.message ?? '')))
}

export async function POST(request: Request) {
  if (!isSameOrigin(request)) return errorResponse(403, 'forbidden_origin', 'Open the Creator Assistant from JD CreatorHub.')

  const supabase = await createClient()
  const { data: auth } = await supabase.auth.getUser()
  if (!auth.user) return errorResponse(401, 'unauthenticated', 'Log in to use the Creator Assistant.')

  const rawBody = await request.text()
  if (rawBody.length > MAX_BODY_CHARS) return errorResponse(413, 'request_too_large', 'Shorten your message and try again.')

  let body: unknown
  try {
    body = JSON.parse(rawBody)
  } catch {
    return errorResponse(400, 'invalid_json', 'Send the request as JSON.')
  }

  const parsed = parseAssistantRequest(body)
  if (!parsed.ok) return errorResponse(400, 'invalid_input', parsed.error)
  const { module, message, conversationId } = parsed.value

  const reservation = await reserveGenerationSlot(auth.user.id, AI_STUDIO_LIMITS)
  if (!reservation) return errorResponse(500, 'usage_unavailable', 'The Creator Assistant is unavailable right now. Try again later.')
  if (!reservation.allowed) {
    return errorResponse(429, 'usage_limit', 'You have reached your AI Studio limit for now. Try again later.', {
      'Retry-After': String(reservation.retryAfterSeconds),
    })
  }

  const businessResult = await loadCreatorBusinessSnapshot(supabase, auth.user.id)
  if (!businessResult.ok) return errorResponse(503, 'business_data_unavailable', 'Your business data could not be loaded, so no analysis was generated.')

  let conversation: { id: string; title: string; module: string; updated_at: string }
  if (conversationId) {
    const { data, error } = await supabase
      .from('creator_ai_conversations')
      .select('id,title,module,updated_at')
      .eq('id', conversationId)
      .eq('creator_id', auth.user.id)
      .maybeSingle()

    if (error) {
      return errorResponse(isSchemaMissing(error) ? 503 : 500, isSchemaMissing(error) ? 'migration_required' : 'conversation_unavailable', isSchemaMissing(error) ? 'Apply the Creator Assistant migration before using chat history.' : 'That conversation could not be loaded.')
    }
    if (!data) return errorResponse(404, 'conversation_not_found', 'That conversation is not available.')
    conversation = data
    const { data: updated, error: updateError } = await supabase
      .from('creator_ai_conversations')
      .update({ module: module.id, updated_at: new Date().toISOString() })
      .eq('id', conversation.id)
      .eq('creator_id', auth.user.id)
      .select('id,title,module,updated_at')
      .single()
    if (updateError || !updated) return errorResponse(500, 'conversation_unavailable', 'That conversation could not be updated.')
    conversation = updated
  } else {
    const title = message.replace(/\s+/g, ' ').slice(0, 100) || 'New conversation'
    const { data, error } = await supabase
      .from('creator_ai_conversations')
      .insert({ creator_id: auth.user.id, title, module: module.id })
      .select('id,title,module,updated_at')
      .single()

    if (error || !data) {
      return errorResponse(isSchemaMissing(error) ? 503 : 500, isSchemaMissing(error) ? 'migration_required' : 'conversation_unavailable', isSchemaMissing(error) ? 'Apply the Creator Assistant migration before using chat history.' : 'A new conversation could not be started.')
    }
    conversation = data
  }

  const { error: userMessageError } = await supabase.from('creator_ai_messages').insert({
    conversation_id: conversation.id,
    creator_id: auth.user.id,
    role: 'user',
    content: message,
  })
  if (userMessageError) {
    return errorResponse(isSchemaMissing(userMessageError) ? 503 : 500, isSchemaMissing(userMessageError) ? 'migration_required' : 'message_unavailable', isSchemaMissing(userMessageError) ? 'Apply the Creator Assistant migration before using chat history.' : 'Your message could not be saved.')
  }

  const { data: history, error: historyError } = await supabase
    .from('creator_ai_messages')
    .select('role,content')
    .eq('conversation_id', conversation.id)
    .eq('creator_id', auth.user.id)
    .order('created_at', { ascending: false })
    .limit(MAX_CONTEXT_MESSAGES)

  if (historyError) return errorResponse(500, 'history_unavailable', 'Your recent chat history could not be loaded.')

  const context = summarizeSnapshotForPrompt(businessResult.snapshot)
  const transcript = ((history ?? []) as ChatRow[]).reverse()
    .map(row => `${row.role === 'user' ? 'Creator' : 'Assistant'}: ${row.content}`)
    .join('\n\n')

  let answer = ''
  try {
    const result = await generateText({
      model: AI_STUDIO_MODEL,
      system: `${AI_ASSISTANT_SYSTEM_PROMPT}\n\n${module.prompt}\n\n${AI_STUDIO_SYSTEM_PROMPT}`,
      prompt: `Verified business snapshot (database figures are actual; projected values are estimates):\n${JSON.stringify(context)}\n\nConversation:\n${transcript}`,
      maxOutputTokens: MAX_OUTPUT_TOKENS,
      reasoning: 'none',
      maxRetries: 1,
      abortSignal: AbortSignal.timeout(PROVIDER_TIMEOUT_MS),
    })
    answer = result.text.trim().slice(0, MAX_OUTPUT_CHARS)
  } catch (error) {
    const failure = classifyAiProviderError(error)
    return NextResponse.json(
      { error: failure.message, code: failure.code, conversation, userMessage: { role: 'user', content: message } },
      { status: failure.status, headers: NO_STORE },
    )
  }

  if (!answer) return errorResponse(502, 'ai_empty_response', 'The AI provider returned an empty response. Try again.')

  const { data: assistantMessage, error: assistantMessageError } = await supabase
    .from('creator_ai_messages')
    .insert({
      conversation_id: conversation.id,
      creator_id: auth.user.id,
      role: 'assistant',
      content: answer,
    })
    .select('id,role,content,created_at')
    .single()

  if (assistantMessageError || !assistantMessage) {
    return errorResponse(500, 'message_unavailable', 'The answer could not be saved to your chat history.')
  }

  return NextResponse.json({ conversation, assistantMessage, snapshot: businessResult.snapshot }, { headers: NO_STORE })
}
