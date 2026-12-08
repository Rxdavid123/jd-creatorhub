export const AI_STUDIO_LIMITS = {
  perMinute: 6,
  perDay: 40,
} as const

export type AiStudioUsageCounts = {
  lastMinute: number
  lastDay: number
}

export type AiStudioLimitDecision =
  | { allowed: true }
  | { allowed: false; retryAfterSeconds: number }

export function evaluateGenerationLimit(counts: AiStudioUsageCounts): AiStudioLimitDecision {
  if (counts.lastMinute >= AI_STUDIO_LIMITS.perMinute) return { allowed: false, retryAfterSeconds: 60 }
  if (counts.lastDay >= AI_STUDIO_LIMITS.perDay) return { allowed: false, retryAfterSeconds: 60 * 60 }
  return { allowed: true }
}
