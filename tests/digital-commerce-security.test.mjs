import assert from 'node:assert/strict'
import fs from 'node:fs'

const migration = fs.readFileSync('supabase/migrations/20261227100000_digital_commerce_foundation.sql', 'utf8')
const checkout = fs.readFileSync('app/api/payments/razorpay/checkout/route.ts', 'utf8')
const downloads = fs.readFileSync('app/api/purchase-library/downloads/route.ts', 'utf8')
const accountLibrary = fs.readFileSync('app/api/purchase-library/account/route.ts', 'utf8')
const libraryUi = fs.readFileSync('components/account-purchase-library.tsx', 'utf8')
const webhook = fs.readFileSync('app/api/webhooks/razorpay/route.ts', 'utf8')

for (const text of [
  'customer_user_id uuid references auth.users(id)',
  'grant update (status) on public.orders to authenticated',
  'order_items_customer_select',
  'license_version integer not null',
  'regional_prices jsonb',
  'product_file_version_history',
  'max_downloads_per_order',
  "p.status = 'captured'",
  'o.customer_user_id = p_customer_user_id',
  'for update',
  'download_expiry_days',
  'pg_advisory_xact_lock',
  'if v_recent >= 30 then return false',
  'license_version',
  'revoke all on function public.authorize_digital_product_download',
  'to service_role',
]) assert.ok(migration.includes(text), `migration must include: ${text}`)

assert.match(checkout, /auth\.getUser\(\)/)
assert.match(checkout, /user\?\.email_confirmed_at/)
assert.match(checkout, /customer_user_id: user\.id/)
assert.match(downloads, /email_confirmed_at/)
assert.match(downloads, /authorize_digital_product_download/)
assert.match(downloads, /createSignedUrl\(file\.storage_path, SIGNED_URL_SECONDS/)
assert.match(accountLibrary, /customer_user_id', user\.id/)
assert.match(accountLibrary, /status', 'captured'/)
assert.match(libraryUi, /api\/purchase-library\/downloads/)
assert.match(webhook, /valid\(raw, signature\)/)
assert.match(webhook, /entity\.status === 'captured'/)
assert.match(webhook, /if \(markError \|\| marked !== true\) throw new Error\('digital_order_payment_confirmation_failed'\)/)
console.log('digital commerce account, download, and webhook authorization checks passed')
