import { createHash, randomBytes } from 'node:crypto'
import { NextResponse } from 'next/server'
import { createClient } from '@/lib/supabase/server'

export const dynamic = 'force-dynamic'
const noStore = { 'Cache-Control': 'no-store' }
const fail = (error: string, status: number) => NextResponse.json({ error }, { status, headers: noStore })

async function readBody(request: Request) {
  const origin = request.headers.get('origin')
  if (!origin || origin !== new URL(request.url).origin) return null
  const raw = await request.text()
  if (raw.length > 12_000) return null
  try {
    const value: unknown = JSON.parse(raw)
    return value !== null && typeof value === 'object' && !Array.isArray(value) ? value as Record<string, unknown> : null
  } catch { return null }
}

export async function GET() {
  const supabase = await createClient()
  const { data: { user } } = await supabase.auth.getUser()
  if (!user) return fail('Authentication required.', 401)

  const [programResult, affiliateResult, linksResult, commissionsResult, payoutsResult, productsResult, ratesResult, ordersResult, paymentsResult] = await Promise.all([
    supabase.from('creator_affiliate_programs').select('creator_id,enabled,program_name,default_rate_type,default_rate_value,attribution_days,minimum_payout_minor,terms,currency').eq('creator_id', user.id).maybeSingle(),
    supabase.from('creator_affiliates').select('id,invite_email,status,rate_type,rate_value,created_at,affiliate_user_id').eq('creator_id', user.id).order('created_at', { ascending: false }).limit(200),
    supabase.from('creator_affiliate_links').select('id,affiliate_id,product_id,code,campaign_name,click_count,created_at').eq('creator_id', user.id).order('created_at', { ascending: false }).limit(200),
    supabase.from('creator_affiliate_commissions').select('id,affiliate_id,order_id,order_item_id,product_id,currency,rate_type,rate_value,amount_minor,status,created_at').eq('creator_id', user.id).order('created_at', { ascending: false }).limit(500),
    supabase.from('creator_affiliate_payout_requests').select('id,affiliate_id,amount_minor,currency,status,payout_reference,decision_reason,requested_at').eq('creator_id', user.id).order('requested_at', { ascending: false }).limit(200),
    supabase.from('products').select('id,name,slug,store_id').eq('status', 'published').limit(500),
    supabase.from('creator_affiliate_product_rates').select('product_id,rate_type,rate_value').eq('creator_id', user.id),
    supabase.from('orders').select('id,status,currency,total_minor,created_at,referral_click_id').in('status', ['fulfilled','cancelled']).not('referral_click_id', 'is', null).order('created_at', { ascending: false }).limit(200),
    supabase.from('payments').select('order_id,amount_minor,currency,provider_payment_id,captured_at').eq('status', 'captured').not('provider_payment_id', 'is', null).not('captured_at', 'is', null).limit(1000),
  ])
  if (programResult.error || affiliateResult.error || linksResult.error || commissionsResult.error || payoutsResult.error || ratesResult.error || ordersResult.error || paymentsResult.error) return fail('Affiliate workspace is unavailable. Apply the affiliate marketplace migration first.', 503)
  const products = (productsResult.data ?? []).filter((product: { store_id: string }) => product.store_id)
  const reconcilableOrders = (ordersResult.data ?? []).filter(order => (paymentsResult.data ?? []).some(payment => payment.order_id === order.id && String(payment.amount_minor) === String(order.total_minor) && payment.currency === order.currency))
  return NextResponse.json({ program: programResult.data, affiliates: affiliateResult.data ?? [], links: linksResult.data ?? [], commissions: commissionsResult.data ?? [], payouts: payoutsResult.data ?? [], products, productRates: ratesResult.data ?? [], reconcilableOrders }, { headers: noStore })
}

export async function POST(request: Request) {
  const supabase = await createClient()
  const { data: { user } } = await supabase.auth.getUser()
  if (!user) return fail('Authentication required.', 401)
  const body = await readBody(request)
  if (!body || typeof body.action !== 'string') return fail('Invalid request.', 400)

  if (body.action === 'reconcileOrder') {
    if (typeof body.orderId !== 'string') return fail('Choose an order to reconcile.', 400)
    const { data, error } = await supabase.rpc('reconcile_creator_affiliate_order', { p_order_id: body.orderId })
    if (error || typeof data !== 'number') return fail('Order reconciliation was not available for that fulfilled order.', 409)
    return NextResponse.json({ createdCommissions: data }, { headers: noStore })
  }

  if (body.action === 'configure') {
    const { programName, enabled, rateType, rateValue, attributionDays, minimumPayoutMinor, terms, currency } = body
    if (typeof programName !== 'string' || programName.trim().length < 1 || programName.trim().length > 120 || typeof enabled !== 'boolean' || !['percent','fixed'].includes(String(rateType)) || !Number.isSafeInteger(rateValue) || Number(rateValue) < 0 || Number(rateValue) > 100000000 || (rateType === 'percent' && Number(rateValue) > 10000) || !Number.isInteger(attributionDays) || Number(attributionDays) < 1 || Number(attributionDays) > 365 || !Number.isSafeInteger(minimumPayoutMinor) || Number(minimumPayoutMinor) < 0 || typeof terms !== 'string' || terms.length > 12000 || typeof currency !== 'string' || !/^[A-Z]{3}$/.test(currency)) return fail('Review the program fields and try again.', 400)
    const { data, error } = await supabase.from('creator_affiliate_programs').upsert({ creator_id: user.id, program_name: programName.trim(), enabled, default_rate_type: rateType, default_rate_value: rateValue, attribution_days: attributionDays, minimum_payout_minor: minimumPayoutMinor, terms, currency, updated_at: new Date().toISOString() }).select('creator_id,enabled,program_name,default_rate_type,default_rate_value,attribution_days,minimum_payout_minor,terms,currency').single()
    if (error) return fail('Program settings could not be saved.', 503)
    return NextResponse.json({ program: data }, { headers: noStore })
  }

  if (body.action === 'setProductRate') {
    if (typeof body.productId !== 'string' || !['percent','fixed',null].includes(body.rateType as never) || (body.rateType === null ? body.rateValue !== null : !Number.isSafeInteger(body.rateValue) || Number(body.rateValue) < 0 || Number(body.rateValue) > 100000000 || (body.rateType === 'percent' && Number(body.rateValue) > 10000))) return fail('Provide a valid product rate.', 400)
    const { data: product } = await supabase.from('products').select('id,store_id').eq('id', body.productId).maybeSingle()
    const { data: store } = product ? await supabase.from('stores').select('id').eq('id', product.store_id).eq('user_id', user.id).maybeSingle() : { data: null }
    if (!store) return fail('Choose one of your own products.', 403)
    if (body.rateType === null) {
      const { error } = await supabase.from('creator_affiliate_product_rates').delete().eq('creator_id', user.id).eq('product_id', body.productId)
      if (error) return fail('Product rate could not be cleared.', 503)
    } else {
      const { error } = await supabase.from('creator_affiliate_product_rates').upsert({ creator_id: user.id, product_id: body.productId, rate_type: body.rateType, rate_value: body.rateValue })
      if (error) return fail('Product rate could not be saved.', 503)
    }
    return NextResponse.json({ ok: true }, { headers: noStore })
  }

  if (body.action === 'invite') {
    const email = typeof body.email === 'string' ? body.email.trim().toLowerCase() : ''
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) || email.length > 320 || email === user.email?.toLowerCase()) return fail('Enter a valid affiliate email other than your own.', 400)
    const { data: program } = await supabase.from('creator_affiliate_programs').select('enabled').eq('creator_id', user.id).maybeSingle()
    if (!program?.enabled) return fail('Enable your affiliate program before inviting affiliates.', 409)
    const token = randomBytes(32).toString('hex')
    const tokenHash = createHash('sha256').update(token).digest('hex')
    const { data, error } = await supabase.from('creator_affiliates').insert({ creator_id: user.id, invite_email: email, invite_token_hash: tokenHash }).select('id,invite_email,status,created_at').single()
    if (error || !data) return fail('An invitation could not be created.', 503)
    const invitationUrl = `${new URL(request.url).origin}/affiliate/accept?token=${token}`
    return NextResponse.json({ affiliate: data, invitationUrl }, { status: 201, headers: noStore })
  }

  if (body.action === 'reviewCommission') {
    if (typeof body.id !== 'string' || !['approved','rejected'].includes(String(body.decision)) || typeof body.reason !== 'string' || body.reason.trim().length < 1 || body.reason.length > 500) return fail('Provide a valid decision and reason.', 400)
    const { error } = await supabase.rpc('review_creator_affiliate_commission', { p_commission_id: body.id, p_decision: body.decision, p_reason: body.reason.trim() })
    if (error) return fail('Commission could not be reviewed.', 409)
    return NextResponse.json({ ok: true }, { headers: noStore })
  }

  if (body.action === 'reviewPayout') {
    if (typeof body.id !== 'string' || !['approved','rejected','paid'].includes(String(body.decision)) || (body.reason !== undefined && (typeof body.reason !== 'string' || body.reason.length > 500)) || (body.reference !== undefined && (typeof body.reference !== 'string' || body.reference.length > 160))) return fail('Invalid payout decision.', 400)
    const { error } = await supabase.rpc('review_creator_affiliate_payout', { p_payout_id: body.id, p_decision: body.decision, p_reason: typeof body.reason === 'string' ? body.reason.trim() : null, p_reference: typeof body.reference === 'string' ? body.reference.trim() : null })
    if (error) return fail('Payout request could not be updated.', 409)
    return NextResponse.json({ ok: true }, { headers: noStore })
  }

  if (body.action === 'setRate') {
    if (typeof body.id !== 'string' || !['percent','fixed',null].includes(body.rateType as never) || (body.rateType === null ? body.rateValue !== null : !Number.isSafeInteger(body.rateValue) || Number(body.rateValue) < 0 || Number(body.rateValue) > 100000000 || (body.rateType === 'percent' && Number(body.rateValue) > 10000))) return fail('Provide a valid rate override.', 400)
    const { data, error } = await supabase.from('creator_affiliates').update({ rate_type: body.rateType, rate_value: body.rateValue, updated_at: new Date().toISOString() }).eq('id', body.id).eq('creator_id', user.id).select('id,rate_type,rate_value').maybeSingle()
    if (error || !data) return fail('Affiliate rate could not be updated.', 409)
    return NextResponse.json({ affiliate: data }, { headers: noStore })
  }

  if (body.action === 'reviewAffiliate') {
    if (typeof body.id !== 'string' || !['approved','rejected','suspended','removed'].includes(String(body.status))) return fail('Invalid affiliate decision.', 400)
    const { error } = await supabase.rpc('review_creator_affiliate_membership', { p_affiliate_id: body.id, p_decision: body.status })
    if (error) return fail('Affiliate could not be updated.', 409)
    return NextResponse.json({ affiliate: { id: body.id, status: body.status } }, { headers: noStore })
  }

  if (body.action === 'createLink') {
    if (typeof body.affiliateId !== 'string' || typeof body.productId !== 'string' || (body.campaignName !== null && typeof body.campaignName !== 'string')) return fail('Choose a product for this referral link.', 400)
    const campaignName = typeof body.campaignName === 'string' ? body.campaignName.trim() : null
    if (campaignName && campaignName.length > 120) return fail('Campaign name is too long.', 400)
    const { data: affiliate } = await supabase.from('creator_affiliates').select('id').eq('id', body.affiliateId).eq('creator_id', user.id).eq('status', 'approved').maybeSingle()
    if (!affiliate) return fail('Choose an approved affiliate.', 409)
    const { data: product } = await supabase.from('products').select('id,slug,store_id').eq('id', body.productId).eq('status', 'published').maybeSingle()
    const { data: store } = product ? await supabase.from('stores').select('id').eq('id', product.store_id).eq('user_id', user.id).maybeSingle() : { data: null }
    if (!product || !store) return fail('Choose one of your own products.', 403)
    const code = randomBytes(8).toString('hex').toUpperCase()
    const { data, error } = await supabase.from('creator_affiliate_links').insert({ creator_id: user.id, affiliate_id: affiliate.id, product_id: body.productId, code, campaign_name: campaignName || null }).select('id,affiliate_id,product_id,code,campaign_name,click_count,created_at').single()
    if (error || !data) return fail('Referral link could not be created.', 503)
    return NextResponse.json({ link: data, url: `${new URL(request.url).origin}/p/${product.slug}?ref=${code}` }, { status: 201, headers: noStore })
  }

  return fail('Unsupported action.', 400)
}
