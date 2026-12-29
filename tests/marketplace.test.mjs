import test from 'node:test'
import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'

const load = path => readFile(new URL(`../${path}`, import.meta.url), 'utf8')

test('marketplace schema isolates profiles, workflow records, messages, reports, and moderation', async () => {
  const migration = await load('supabase/migrations/20261225150000_creator_marketplace_collaboration.sql')
  for (const table of ['creator_marketplace_profiles','creator_collaborations','creator_service_listings','creator_service_requests','creator_conversations','creator_messages','creator_reviews','creator_marketplace_reports','creator_user_blocks']) {
    assert.match(migration, new RegExp(`alter table public\\.${table} enable row level security`))
  }
  assert.match(migration, /marketplace_profile_public_read[\s\S]*?using \(is_public or creator_id = \(select auth\.uid\(\)\)\)/)
  assert.match(migration, /collaboration_participant_read[\s\S]*?in \(requester_id, recipient_id\)/)
  assert.match(migration, /message_sender_insert[\s\S]*?sender_id = \(select auth\.uid\(\)\)/)
  assert.match(migration, /creator_reviews_collaboration_once_idx/)
  assert.match(migration, /creator_reviews_service_once_idx/)
  assert.match(migration, /review_insert_verified_collaboration[\s\S]*?c\.status = 'completed'[\s\S]*?r\.status = 'completed'/)
  assert.match(migration, /marketplace_moderation_events_admin_read[\s\S]*?super_admin/)
  assert.match(migration, /revoke all on public\.creator_service_requests from anon, authenticated/)
  assert.match(migration, /creator-private-attachments',false,10485760/)
  assert.match(migration, /creator_attachment_select[\s\S]*?m\.attachment_path=name/)
  assert.match(migration, /limit_creator_marketplace_messages/)
  assert.match(migration, /limit_creator_marketplace_reports/)
  assert.match(migration, /guard_creator_marketplace_profile_moderation/)
  assert.match(migration, /guard_creator_service_listing_moderation/)
})

test('workflow RPCs authenticate participants and enforce allowed transitions', async () => {
  const migration = await load('supabase/migrations/20261225150000_creator_marketplace_collaboration.sql')
  assert.match(migration, /creator_marketplace_create_collaboration\([\s\S]*?v_actor uuid := auth\.uid\(\)/)
  assert.match(migration, /creator_marketplace_transition_collaboration\([\s\S]*?v_actor not in \(v_row\.requester_id,v_row\.recipient_id\)/)
  assert.match(migration, /creator_marketplace_create_service_request\([\s\S]*?where id=p_listing_id and is_published/)
  assert.match(migration, /p_quote_currency=v_currency/)
  assert.match(migration, /creator_marketplace_open_conversation\([\s\S]*?exists \(select 1 from public\.creator_user_blocks/)
  assert.match(migration, /creator_service_request_events/)
  assert.match(migration, /creator_collaboration_events/)
})

test('marketplace API validates inputs and binds writes to the authenticated user', async () => {
  const route = await load('app/api/marketplace/route.ts')
  const messages = await load('app/api/marketplace/messages/route.ts')
  const attachments = await load('app/api/marketplace/attachments/route.ts')
  assert.match(route, /request\.headers\.get\('origin'\) !== new URL\(request\.url\)\.origin/)
  assert.match(route, /if \(!user\) return jsonError\('Authentication required\.'/)
  assert.match(route, /creator_id: user\.id/)
  assert.match(route, /portfolioUrls\.every\(httpsUrl\)/)
  assert.match(route, /images\.every\(httpsUrl\)/)
  assert.match(route, /Number\.isSafeInteger\(price\)/)
  assert.match(messages, /if \(!user\) return fail\('Authentication required\.'/)
  assert.match(messages, /sender_id:user\.id/)
  assert.match(messages, /creator_marketplace_open_conversation/)
  assert.match(messages, /conversation unavailable/i)
  assert.match(attachments, /if\(!user\)return fail\('Authentication required\.'/)
  assert.match(attachments, /file\.size>maxSize/)
  assert.match(attachments, /creator-private-attachments/)
  assert.match(attachments, /createSignedUrl\(path,60\)/)
})

test('moderation endpoints require the existing platform super-admin role', async () => {
  const route = await load('app/api/marketplace/moderation/route.ts')
  const page = await load('app/dashboard/admin/marketplace/page.tsx')
  assert.match(route, /userCanManagePlatform\(user\)/)
  assert.match(route, /moderateProfile/)
  assert.match(route, /if\(!user\)return fail\('Not found\.',404\)/)
  assert.match(route, /origin'\)!==new URL\(request\.url\)\.origin/)
  assert.match(page, /if\(!user\|\|!userCanManagePlatform\(user\)\)notFound\(\)/)
})
