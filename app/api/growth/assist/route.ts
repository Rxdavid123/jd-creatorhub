import { generateText } from 'ai'
import { NextResponse } from 'next/server'
import { AI_STUDIO_MODEL, AI_STUDIO_SYSTEM_PROMPT } from '@/lib/ai-studio/catalog'
import { classifyAiProviderError } from '@/lib/ai-studio/errors'
import { AI_STUDIO_LIMITS } from '@/lib/ai-studio/limits'
import { reserveGenerationSlot } from '@/lib/ai-studio/reservations'
import { getGrowthUser, isShortText, jsonError, NO_STORE, readJson } from '@/lib/growth/server'

const MAX_INPUT = 3_000
const OUTPUT_LIMIT = 4_000
const TIMEOUT_MS = 30_000
function sameOrigin(request: Request) {
  const origin = request.headers.get('origin')
  return origin !== null && origin === new URL(request.url).origin
}
export async function POST(request: Request) {
  if (!sameOrigin(request)) return jsonError('Open campaign assistance from JD CreatorHub.', 403)
  const { user } = await getGrowthUser()
  if (!user) return jsonError('Authentication required.', 401)
  const body = await readJson(request, 5_000)
  if (!body || !isShortText(body.goal, 1, 1_000) || !isShortText(body.audience, 1, 500) || !isShortText(body.channel, 1, 30)) return jsonError('Add a campaign goal, audience, and channel.', 400)
  const goal = body.goal.trim()
  const audience = body.audience.trim()
  const channel = body.channel.trim()
  if (goal.length + audience.length + channel.length > MAX_INPUT || !['email', 'whatsapp', 'multi'].includes(channel)) return jsonError('Shorten the brief or choose a supported channel.', 400)

  const reservation = await reserveGenerationSlot(user.id, AI_STUDIO_LIMITS)
  if (!reservation) return jsonError('AI draft assistance is unavailable right now.', 503)
  if (!reservation.allowed) {
    return NextResponse.json({ error: 'You have reached your AI Studio limit for now. Try again later.' }, { status: 429, headers: { ...NO_STORE, 'Retry-After': String(reservation.retryAfterSeconds) } })
  }
  try {
    const result = await generateText({
      model: AI_STUDIO_MODEL,
      system: `${AI_STUDIO_SYSTEM_PROMPT} Create a campaign draft in plain text with a subject line (for email only), a short opening, message body, and a review note. Never claim a message was sent or invent discounts, links, offers, customer facts, or performance metrics. Keep WhatsApp drafts concise.`,
      prompt: `Channel: ${channel}\nCampaign goal: ${goal}\nIntended audience: ${audience}\n\nReturn only a draft for the creator to review.`,
      maxOutputTokens: 700,
      reasoning: 'none',
      maxRetries: 1,
      abortSignal: AbortSignal.timeout(TIMEOUT_MS),
    })
    const output = result.text.trim().slice(0, OUTPUT_LIMIT)
    if (!output) return jsonError('The AI provider returned an empty draft. Try again.', 502)
    return NextResponse.json({ output }, { headers: NO_STORE })
  } catch (error) {
    const failure = classifyAiProviderError(error)
    return NextResponse.json({ error: failure.message, code: failure.code }, { status: failure.status, headers: NO_STORE })
  }
}
