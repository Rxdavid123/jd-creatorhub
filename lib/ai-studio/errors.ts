export type AiStudioFailure = {
  code: 'ai_rate_limited' | 'ai_timeout' | 'ai_provider_unavailable'
  status: number
  message: string
}

function isTimeoutError(error: unknown): boolean {
  return error instanceof Error && (error.name === 'TimeoutError' || error.name === 'AbortError')
}

function readStatusCode(error: unknown): number | undefined {
  if (typeof error !== 'object' || error === null || !('statusCode' in error)) return undefined
  return typeof error.statusCode === 'number' ? error.statusCode : undefined
}

// Provider messages are not forwarded: they can include account details or request payloads.
export function classifyAiProviderError(error: unknown): AiStudioFailure {
  if (isTimeoutError(error)) {
    return { code: 'ai_timeout', status: 504, message: 'The AI request took too long. Try again in a moment.' }
  }
  if (readStatusCode(error) === 429) {
    return { code: 'ai_rate_limited', status: 429, message: 'The AI provider is busy right now. Wait a minute and try again.' }
  }
  return { code: 'ai_provider_unavailable', status: 503, message: 'AI generation is unavailable right now. Try again later.' }
}
