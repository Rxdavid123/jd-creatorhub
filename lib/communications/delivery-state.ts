export function retryDisposition(attemptCount: number, transient: boolean): { status: 'pending'|'dead_letter'|'failed'; delaySeconds: number | null } {
  if (!Number.isInteger(attemptCount) || attemptCount < 1 || attemptCount > 8) return { status: 'dead_letter', delaySeconds: null }
  if (!transient) return { status: 'failed', delaySeconds: null }
  if (attemptCount >= 8) return { status: 'dead_letter', delaySeconds: null }
  return { status: 'pending', delaySeconds: Math.min(3600, 30 * (2 ** (attemptCount - 1))) }
}
