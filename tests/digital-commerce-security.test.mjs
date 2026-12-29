import assert from 'node:assert/strict'
import fs from 'node:fs'
import path from 'node:path'
import { test } from 'node:test'

const migrationsDir = 'supabase/migrations'
const files = fs.readdirSync(migrationsDir).filter(name => name.endsWith('.sql')).sort()
const prerequisiteName = '20261227090000_repair_product_files_prerequisite.sql'
const foundationName = '20261227100000_digital_commerce_foundation.sql'
const repairName = '20261227110000_digital_commerce_security_repair.sql'
const prerequisite = fs.readFileSync(path.join(migrationsDir, prerequisiteName), 'utf8')
const foundation = fs.readFileSync(path.join(migrationsDir, foundationName), 'utf8')
const repair = fs.readFileSync(path.join(migrationsDir, repairName), 'utf8')
const legacy = fs.readFileSync('app/api/download/route.ts', 'utf8')
const accountDownloads = fs.readFileSync('app/api/purchase-library/downloads/route.ts', 'utf8')
const accountLibrary = fs.readFileSync('app/api/purchase-library/account/route.ts', 'utf8')
const webhook = fs.readFileSync('app/api/webhooks/razorpay/route.ts', 'utf8')
const verify = fs.readFileSync('app/api/payments/razorpay/verify/route.ts', 'utf8')
const fileManager = fs.readFileSync('components/product-file-manager.tsx', 'utf8')

test('migration sequence repairs product_files before the historical foundation without replaying history', () => {
  assert.ok(files.indexOf(prerequisiteName) >= 0)
  assert.ok(files.indexOf(prerequisiteName) < files.indexOf(foundationName))
  assert.ok(files.indexOf(foundationName) < files.indexOf(repairName))
  assert.match(prerequisite, /CREATE TABLE IF NOT EXISTS public\.product_files/)
  assert.match(prerequisite, /information_schema\.columns/)
  assert.match(prerequisite, /missing required columns/)
  assert.match(prerequisite, /pg_constraint/)
  assert.match(prerequisite, /ENABLE ROW LEVEL SECURITY/)
  assert.match(prerequisite, /s\.user_id = \(SELECT auth\.uid\(\)\)/)
  assert.match(prerequisite, /never replays the historical 20261009000000/)
  assert.match(foundation, /alter table public\.product_files/i)
})

test('forward repair detects prerequisites and restores required schema objects idempotently', () => {
  for (const relation of ['products', 'stores', 'orders', 'order_items', 'payments', 'product_files', 'download_tokens']) {
    assert.match(repair, new RegExp(`public\\.${relation}`))
  }
  assert.match(repair, /ADD COLUMN IF NOT EXISTS customer_user_id/)
  assert.match(repair, /ADD COLUMN IF NOT EXISTS license_snapshot/)
  assert.match(repair, /CREATE TABLE IF NOT EXISTS public\.digital_product_details/)
  assert.match(repair, /CREATE TABLE IF NOT EXISTS public\.product_file_version_history/)
  assert.match(repair, /CREATE TABLE IF NOT EXISTS public\.digital_product_download_events/)
  assert.match(repair, /ALTER COLUMN customer_user_id DROP NOT NULL/)
  assert.match(repair, /ON DELETE RESTRICT/)
  assert.match(repair, /CREATE INDEX IF NOT EXISTS/)
})

test('guest and account downloads use server authorization before short-lived signing', () => {
  assert.match(legacy, /authorize_guest_digital_product_download/)
  assert.match(legacy, /hashToken\(token\)/)
  assert.match(legacy, /\.eq\('is_current', true\)/)
  assert.match(legacy, /createSignedUrl\(file\.storage_path, SIGNED_URL_SECONDS/)
  assert.match(accountDownloads, /authorize_digital_product_download/)
  assert.match(accountDownloads, /createSignedUrl\(file\.storage_path, SIGNED_URL_SECONDS/)
  assert.match(accountLibrary, /customer_user_id', user\.id/)
  assert.match(accountLibrary, /status', 'captured'/)
  assert.match(repair, /p\.status='captured'/)
  assert.match(repair, /download_expiry_days/)
  assert.match(repair, /max_downloads_per_order/)
  assert.match(repair, /v_recent>=30/)
  assert.match(repair, /INSERT INTO public\.digital_product_download_events/)
  assert.match(repair, /GRANT EXECUTE ON FUNCTION public\.authorize_guest_digital_product_download\(text,uuid,uuid\) TO service_role/)
  assert.match(legacy, /Cache-Control': 'no-store'/)
  assert.match(legacy, /SIGNED_URL_SECONDS = 60/)
  assert.match(repair, /p\.order_id=v_capability\.order_id/)
  assert.match(repair, /o\.customer_user_id=p_customer_user_id/)
  assert.match(repair, /e\.order_id=v_capability\.order_id AND e\.file_id=p_file_id/)
  assert.match(repair, /e\.customer_user_id=p_customer_user_id AND e\.requested_at/)
  assert.match(accountDownloads, /email_confirmed_at/)
})

test('invalid and expired guest capability never reaches signing', () => {
  assert.match(legacy, /\/\^\[a-f0-9\]\{64\}\$\/i/)
  assert.match(repair, /t\.expires_at>pg_catalog\.now\(\)/)
  assert.match(repair, /t\.revoked_at IS NULL/)
  assert.match(repair, /missing required columns/)
  assert.match(legacy, /Download authorization is invalid, expired, or exhausted/)
  assert.match(repair, /t\.product_id=p_product_id/)
  assert.match(repair, /REVOKE ALL ON FUNCTION public\.authorize_guest_digital_product_download/)
  assert.match(repair, /FROM public, anon, authenticated/)
})

test('private Storage and creator ownership rules are declared without public object reads', () => {
  assert.match(repair, /VALUES \('product-files','product-files',false,26214400/)
  assert.match(repair, /product_files_creator_insert/)
  assert.match(repair, /product_files_creator_update/)
  assert.match(repair, /product_files_creator_delete/)
  assert.match(repair, /s\.user_id=\(SELECT auth\.uid\(\)\)/)
  assert.doesNotMatch(repair, /CREATE POLICY product_files_creator_select/)
  assert.match(fileManager, /\$\{userData\.user\.id\}\/\$\{productId\}\//)
  assert.match(repair, /combined storage\.objects policy references product-files/)
})

test('captured webhook confirms only a matching payment and failures stay retryable', () => {
  assert.match(webhook, /valid\(raw, signature\)/)
  assert.match(webhook, /eventId/)
  assert.match(webhook, /duplicate: true/)
  assert.match(webhook, /payment_webhook_events'\)\.delete\(\)\.eq\('event_id', eventId\)/)
  assert.match(webhook, /digital_order_payment_lookup_failed/)
  assert.match(webhook, /digital_order_payment_validation_failed/)
  assert.match(webhook, /if \(markError \|\| marked !== true\) throw new Error\('digital_order_payment_confirmation_failed'\)/)
  assert.match(webhook, /status: 500/)
  assert.match(verify, /providerPayment\.status !== 'captured'/)
  assert.match(verify, /Payment could not be verified/)
  assert.match(verify, /createHmac\('sha256', capabilitySecret\)/)
  assert.match(verify, /onConflict: 'token_hash', ignoreDuplicates: true/)
  assert.doesNotMatch(verify, /randomBytes\(32\)/)
  assert.match(webhook, /getRazorpayTestCredentials\(\)/)
  assert.match(verify, /getRazorpayTestCredentials\(\)/)
  assert.match(fs.readFileSync('app/api/payments/razorpay/checkout/route.ts', 'utf8'), /getRazorpayTestCredentials\(\)/)
})
