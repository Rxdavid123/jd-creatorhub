import { NextResponse } from 'next/server'
import { createClient } from '@/lib/supabase/server'

export const dynamic = 'force-dynamic'
const noStore = { 'Cache-Control': 'no-store' }
const fail = (error: string, status: number) => NextResponse.json({ error }, { status, headers: noStore })

export async function GET() {
  const supabase = await createClient()
  const { data: { user } } = await supabase.auth.getUser()
  if (!user) return fail('Authentication required.', 401)
  const { data: memberships, error } = await supabase.from('creator_affiliates').select('id,creator_id,status,rate_type,rate_value,created_at').eq('affiliate_user_id', user.id).order('created_at', { ascending: false }).limit(100)
  if (error) return fail('Affiliate portal is unavailable. Apply the affiliate marketplace migration first.', 503)
  const ids = (memberships ?? []).map(row => row.id)
  const creatorIds = [...new Set((memberships ?? []).map(row => row.creator_id))]
  if (ids.length === 0) return NextResponse.json({ memberships: [] }, { headers: noStore })
  const [links, commissions, payouts, programs] = await Promise.all([
    supabase.from('creator_affiliate_links').select('id,affiliate_id,code,product_id,campaign_name,click_count,created_at').in('affiliate_id', ids).limit(500),
    supabase.from('creator_affiliate_commissions').select('id,affiliate_id,order_id,product_id,currency,amount_minor,status,created_at').in('affiliate_id', ids).order('created_at', { ascending: false }).limit(500),
    supabase.from('creator_affiliate_payout_requests').select('id,affiliate_id,amount_minor,currency,status,requested_at').in('affiliate_id', ids).order('requested_at', { ascending: false }).limit(300),
    supabase.from('creator_affiliate_programs').select('creator_id,minimum_payout_minor,currency').in('creator_id', creatorIds),
  ])
  if (links.error || commissions.error || payouts.error || programs.error) return fail('Affiliate account data could not be loaded.', 503)
  const productIds = [...new Set((links.data ?? []).map(row => row.product_id).filter((id): id is string => Boolean(id)))]
  const { data: products, error: productsError } = productIds.length ? await supabase.from('products').select('id,slug').in('id', productIds) : { data: [], error: null }
  if (productsError) return fail('Referral destinations could not be loaded.', 503)
  const result = (memberships ?? []).map(membership => {
    const program = programs.data?.find(row => row.creator_id === membership.creator_id)
    const memberLinks = (links.data ?? []).filter(row => row.affiliate_id === membership.id).map(link => {
      const product = products?.find(row => row.id === link.product_id)
      return { ...link, url: product ? `/p/${encodeURIComponent(product.slug)}?ref=${encodeURIComponent(link.code)}` : null }
    })
    return { id: membership.id, status: membership.status, rate_type: membership.rate_type, rate_value: membership.rate_value, created_at: membership.created_at, links: memberLinks, commissions: (commissions.data ?? []).filter(row => row.affiliate_id === membership.id), payouts: (payouts.data ?? []).filter(row => row.affiliate_id === membership.id), minimum_payout_minor: program?.minimum_payout_minor ?? 0, currency: program?.currency ?? 'INR' }
  })
  return NextResponse.json({ memberships: result }, { headers: noStore })
}

export async function POST(request: Request) {
  const origin = request.headers.get('origin')
  if (!origin || origin !== new URL(request.url).origin) return fail('Invalid request origin.', 403)
  const supabase = await createClient()
  const { data: { user } } = await supabase.auth.getUser()
  if (!user) return fail('Authentication required.', 401)
  const raw = await request.text()
  if (raw.length > 4000) return fail('Request is too large.', 413)
  let body: unknown
  try { body = JSON.parse(raw) } catch { return fail('Send valid JSON.', 400) }
  if (!body || typeof body !== 'object' || Array.isArray(body)) return fail('Send valid JSON.', 400)
  const value = body as Record<string, unknown>
  if (typeof value.affiliateId !== 'string' || !Number.isSafeInteger(value.amountMinor) || Number(value.amountMinor) <= 0 || typeof value.methodLabel !== 'string' || value.methodLabel.trim().length < 1 || value.methodLabel.length > 80) return fail('Review the payout amount and method label.', 400)
  const { data, error } = await supabase.rpc('request_creator_affiliate_payout', { p_affiliate_id: value.affiliateId, p_amount_minor: value.amountMinor, p_method_label: value.methodLabel.trim() })
  if (error || !data) return fail('Payout request could not be submitted. Confirm the approved balance and minimum threshold.', 409)
  return NextResponse.json({ payoutRequestId: data }, { status: 201, headers: noStore })
}
