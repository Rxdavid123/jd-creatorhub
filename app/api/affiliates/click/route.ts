import { createHmac } from 'node:crypto'
import { NextResponse } from 'next/server'
import { createClient } from '@/lib/supabase/server'
import { consumeDurableRateLimit, getIpRateLimitBucket } from '@/lib/server-rate-limit'

export const dynamic = 'force-dynamic'
const cookieName = 'creator_referral'
const noStore = { 'Cache-Control': 'no-store' }

export async function POST(request: Request) {
  const origin = request.headers.get('origin')
  if (!origin || origin !== new URL(request.url).origin) return NextResponse.json({ error: 'Invalid request origin.' }, { status: 403, headers: noStore })
  const raw = await request.text()
  if (raw.length > 512) return NextResponse.json({ error: 'Invalid referral code.' }, { status: 400, headers: noStore })
  let code: unknown
  try { code = (JSON.parse(raw) as { code?: unknown }).code } catch { return NextResponse.json({ error: 'Invalid referral code.' }, { status: 400, headers: noStore }) }
  if (typeof code !== 'string' || !/^[A-Z0-9]{6,24}$/.test(code)) return NextResponse.json({ error: 'Invalid referral code.' }, { status: 400, headers: noStore })
  const secret = process.env.SUPABASE_JWT_SECRET
  if (!secret) return NextResponse.json({ error: 'Referral tracking is not configured.' }, { status: 503, headers: noStore })
  const bucketKey = getIpRateLimitBucket(request, 'affiliate-click')
  if (!bucketKey) return NextResponse.json({ error: 'Referral tracking is temporarily unavailable.' }, { status: 503, headers: noStore })
  const rateLimit = await consumeDurableRateLimit(bucketKey, 20, 60)
  if (rateLimit === 'unavailable') return NextResponse.json({ error: 'Referral tracking is temporarily unavailable.' }, { status: 503, headers: noStore })
  if (rateLimit === 'limited') return NextResponse.json({ error: 'Too many referral requests. Try again shortly.' }, { status: 429, headers: noStore })
  const supabase = await createClient()
  const { data: clickId, error } = await supabase.rpc('record_creator_affiliate_click', { p_code: code })
  if (error || typeof clickId !== 'string' || !/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(clickId)) return NextResponse.json({ error: 'Referral code is unavailable.' }, { status: 404, headers: noStore })
  const signature = createHmac('sha256', secret).update(clickId).digest('hex')
  const response = NextResponse.json({ ok: true }, { headers: noStore })
  response.cookies.set(cookieName, `${clickId}.${signature}`, { httpOnly: true, secure: process.env.NODE_ENV === 'production', sameSite: 'lax', path: '/', maxAge: 365 * 24 * 60 * 60 })
  return response
}

