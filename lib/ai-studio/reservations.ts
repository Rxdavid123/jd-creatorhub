import { createClient, type SupabaseClient } from '@supabase/supabase-js'

export type AiStudioLimits = { perMinute: number; perDay: number }

export type AiStudioReservation = { allowed: true } | { allowed: false; retryAfterSeconds: number }

const RESERVE_RPC = 'reserve_ai_studio_generation'

export function parseReservationPayload(data: unknown): AiStudioReservation | null {
  if (typeof data !== 'object' || data === null) return null
  const payload = data as Record<string, unknown>
  if (payload.allowed === true) return { allowed: true }

  const retryAfterSeconds = payload.retryAfterSeconds
  if (payload.allowed === false && typeof retryAfterSeconds === 'number' && Number.isInteger(retryAfterSeconds) && retryAfterSeconds > 0) {
    return { allowed: false, retryAfterSeconds }
  }
  return null
}

export async function reserveGenerationSlotWith(
  client: Pick<SupabaseClient, 'rpc'>,
  creatorId: string,
  limits: AiStudioLimits,
): Promise<AiStudioReservation | null> {
  const { data, error } = await client.rpc(RESERVE_RPC, {
    p_creator_id: creatorId,
    p_per_minute: limits.perMinute,
    p_per_day: limits.perDay,
  })

  if (error) {
    console.error('AI Studio usage reservation failed', error.code)
    return null
  }

  const reservation = parseReservationPayload(data)
  if (!reservation) console.error('AI Studio usage reservation returned an unexpected payload')
  return reservation
}

function createReservationClient(): SupabaseClient {
  const url = process.env.SUPABASE_URL || process.env.NEXT_PUBLIC_SUPABASE_URL
  const serviceRoleKey = process.env.SUPABASE_SERVICE_ROLE_KEY
  if (!url || !serviceRoleKey) throw new Error('AI Studio usage reservations are not configured')
  return createClient(url, serviceRoleKey, { auth: { autoRefreshToken: false, persistSession: false } })
}

/**
 * Returns null when the reservation cannot be confirmed, so the caller fails closed.
 */
export async function reserveGenerationSlot(creatorId: string, limits: AiStudioLimits): Promise<AiStudioReservation | null> {
  try {
    return await reserveGenerationSlotWith(createReservationClient(), creatorId, limits)
  } catch {
    console.error('AI Studio usage reservation is not configured')
    return null
  }
}
