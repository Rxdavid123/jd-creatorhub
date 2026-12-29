import { createHash } from 'node:crypto'
import { NextResponse } from 'next/server'
import { createClient } from '@/lib/supabase/server'

export const dynamic = 'force-dynamic'
export async function POST(request: Request) {
  const origin = request.headers.get('origin')
  if (!origin || origin !== new URL(request.url).origin) return NextResponse.json({ error: 'Invalid request origin.' }, { status: 403 })
  const supabase = await createClient()
  const { data: { user } } = await supabase.auth.getUser()
  if (!user) return NextResponse.json({ error: 'Sign in with the invited email address to continue.' }, { status: 401 })
  const raw = await request.text()
  if (raw.length > 1024) return NextResponse.json({ error: 'Invalid invitation.' }, { status: 400 })
  let token: unknown
  try { token = (JSON.parse(raw) as { token?: unknown }).token } catch { return NextResponse.json({ error: 'Invalid invitation.' }, { status: 400 }) }
  if (typeof token !== 'string' || !/^[a-f0-9]{64}$/.test(token)) return NextResponse.json({ error: 'Invalid invitation.' }, { status: 400 })
  const tokenHash = createHash('sha256').update(token).digest('hex')
  const { data, error } = await supabase.rpc('accept_creator_affiliate_invite', { p_token_hash: tokenHash })
  if (error || !data) return NextResponse.json({ error: 'Invitation is invalid, expired, already used, or belongs to a different email.' }, { status: 409 })
  return NextResponse.json({ affiliateId: data }, { status: 201, headers: { 'Cache-Control': 'no-store' } })
}
