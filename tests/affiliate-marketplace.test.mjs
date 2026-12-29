import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import test from 'node:test'

const load = (path) => readFile(new URL(`../${path}`, import.meta.url), 'utf8')
const [migration, manage, portal, click, acceptance, attribution] = await Promise.all([
  load('supabase/migrations/20261225140000_creator_affiliate_marketplace.sql'),
  load('app/api/affiliates/manage/route.ts'),
  load('app/api/affiliates/portal/route.ts'),
  load('app/api/affiliates/click/route.ts'),
  load('app/api/affiliates/invites/accept/route.ts'),
  load('lib/affiliates/attribution.ts'),
])

test('affiliate records are RLS scoped and financial ledgers are browser read-only', () => {
  for (const table of ['programs', 'product_rates', 'links', 'clicks', 'commissions', 'ledger', 'payout_requests', 'payout_audit']) {
    assert.match(migration, new RegExp(`alter table public\\.creator_affiliate_${table} enable row level security`))
  }
  assert.match(migration, /alter table public\.creator_affiliates enable row level security/)
  assert.match(migration, /grant select on public\.creator_affiliate_clicks, public\.creator_affiliate_commissions, public\.creator_affiliate_ledger, public\.creator_affiliate_payout_requests, public\.creator_affiliate_payout_audit to authenticated/)
  assert.doesNotMatch(migration, /grant (?:insert|update|delete)[^;]*creator_affiliate_(?:commissions|ledger|payout_audit)/)
  assert.match(migration, /affiliates_self_select[\s\S]*?affiliate_user_id = \(select auth\.uid\(\)\)/)
  assert.match(migration, /grant update \(rate_type, rate_value, updated_at\) on public\.creator_affiliates to authenticated/)
  assert.match(migration, /affiliates_creator_insert[\s\S]*?affiliate_user_id is null and status = 'invited'/)
  assert.match(migration, /review_creator_affiliate_membership\(p_affiliate_id uuid, p_decision text\)/)
  assert.doesNotMatch(migration, /grant select, insert, update, delete on public\.creator_affiliates/)
})

test('commission reconciliation is explicit, owner-scoped, fulfilled-order-only, and idempotent', () => {
  assert.match(migration, /create or replace function public\.reconcile_creator_affiliate_order\(p_order_id uuid\)/)
  assert.match(migration, /where o\.id = p_order_id and s\.user_id = auth\.uid\(\) for update of o/)
  assert.match(migration, /if v_order\.status <> 'fulfilled' or v_order\.referral_click_id is null then return 0/)
  assert.match(migration, /cl\.attribution_expires_at >= v_order\.created_at/)
  assert.match(migration, /pay\.status = 'captured'[\s\S]*?pay\.amount_minor = v_order\.total_minor and pay\.currency = v_order\.currency/)
  assert.match(migration, /revoke update on public\.orders from anon, authenticated;\s*grant update \(status\) on public\.orders to authenticated/)
  assert.match(migration, /on conflict \(order_item_id\) do nothing returning id into v_id/)
  assert.doesNotMatch(migration, /create trigger creator_affiliate_order_commissions/)
  assert.match(migration, /grant execute on function public\.reconcile_creator_affiliate_order\(uuid\) to authenticated/)
})

test('click attribution is signed, validated, and only accepted for active approved links', () => {
  assert.match(migration, /record_creator_affiliate_click\(p_code text\)/)
  assert.match(migration, /a\.status = 'approved'/)
  assert.match(migration, /p\.creator_id = l\.creator_id and p\.enabled/)
  assert.match(migration, /set click_count = l\.click_count \+ 1/)
  assert.match(click, /createHmac\('sha256', secret\)/)
  assert.match(click, /httpOnly: true, secure: process\.env\.NODE_ENV === 'production', sameSite: 'lax'/)
  assert.match(attribution, /timingSafeEqual\(supplied, expected\)/)
  assert.match(attribution, /SUPABASE_JWT_SECRET/)
})

test('payout requests derive available funds from approved commissions and are serialized', () => {
  assert.match(migration, /where a\.id = p_affiliate_id and a\.affiliate_user_id = v_user_id and a\.status = 'approved' for update/)
  assert.match(migration, /c\.status = 'approved'/)
  assert.match(migration, /r\.status in \('requested','approved','paid'\)/)
  assert.match(migration, /p_amount_minor > v_available/)
  assert.match(migration, /p_decision = 'paid' and \(p_reference is null/)
})

test('creator and affiliate APIs require a session and same-origin writes', () => {
  assert.match(manage, /if \(!user\) return fail\('Authentication required\.', 401\)/)
  assert.match(manage, /origin !== new URL\(request\.url\)\.origin/)
  assert.match(manage, /p_order_id: body\.orderId/)
  assert.match(portal, /if \(!user\) return fail\('Authentication required\.', 401\)/)
  assert.match(portal, /p_affiliate_id: value\.affiliateId/)
  assert.match(portal, /origin !== new URL\(request\.url\)\.origin/)
})

test('invitation acceptance binds the one-time token to the authenticated email', () => {
  assert.match(acceptance, /createHash\('sha256'\)/)
  assert.match(acceptance, /accept_creator_affiliate_invite/)
  assert.match(migration, /invite_expires_at > now\(\) and lower\(a\.invite_email\) = v_email/)
  assert.match(migration, /a\.affiliate_user_id is null and a\.status = 'invited'/)
})
