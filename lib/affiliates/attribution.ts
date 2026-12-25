import { createHmac, timingSafeEqual } from 'node:crypto'

export function verifyReferralClickCookie(value: string | undefined, secret = process.env.SUPABASE_JWT_SECRET): string | null {
  if (!value || !secret) return null
  const [clickId, signature, extra] = value.split('.')
  if (extra !== undefined || !/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(clickId) || !/^[a-f0-9]{64}$/.test(signature)) return null
  const expected = createHmac('sha256', secret).update(clickId).digest()
  const supplied = Buffer.from(signature, 'hex')
  return supplied.length === expected.length && timingSafeEqual(supplied, expected) ? clickId : null
}
