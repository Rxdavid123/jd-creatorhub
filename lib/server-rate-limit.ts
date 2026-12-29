import { createHmac } from 'node:crypto'
import { isIP } from 'node:net'
import { createClient } from '@supabase/supabase-js'

export type RateLimitDecision = 'allowed' | 'limited' | 'unavailable'

export function getIpRateLimitBucket(request: Request, scope: string): string | null {
  if (!/^[a-z0-9-]{1,40}$/i.test(scope)) return null
  const suppliedIp = request.headers.get('x-real-ip')?.trim() ?? ''
  const ip = isIP(suppliedIp) ? suppliedIp : process.env.NODE_ENV === 'production' ? '' : 'local-development'
  const secret = process.env.SUPABASE_JWT_SECRET
  if (!ip || !secret) return null
  const digest = createHmac('sha256', secret).update(`${scope}:${ip}`).digest('hex')
  return `${scope}:ip:${digest}`
}

export async function consumeDurableRateLimit(
  bucketKey: string,
  limit: number,
  windowSeconds: number,
): Promise<RateLimitDecision> {
  const url = process.env.SUPABASE_URL || process.env.NEXT_PUBLIC_SUPABASE_URL
  const serviceRoleKey = process.env.SUPABASE_SERVICE_ROLE_KEY
  if (!url || !serviceRoleKey || !bucketKey || bucketKey.length > 160) return 'unavailable'

  try {
    const client = createClient(url, serviceRoleKey, { auth: { autoRefreshToken: false, persistSession: false } })
    const { data, error } = await client.rpc('consume_platform_admin_rate_limit', {
      p_bucket_key: bucketKey,
      p_limit: limit,
      p_window_seconds: windowSeconds,
    })
    if (error || typeof data !== 'boolean') return 'unavailable'
    return data ? 'allowed' : 'limited'
  } catch {
    return 'unavailable'
  }
}
