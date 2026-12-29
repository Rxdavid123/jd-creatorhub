import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import test from 'node:test'

const load = (path) => readFile(new URL(`../${path}`, import.meta.url), 'utf8')
const [landing, courseLinks, courses, manualOrders, storefrontPage, productPage, profilePage, dashboard, mobileDashboard, ordersDashboard, pricingMigration, planRenameMigration] = await Promise.all([
  load('components/creatorhub-app.tsx'),
  load('app/api/courses/links/route.ts'),
  load('app/api/courses/route.ts'),
  load('app/api/orders/manual/route.ts'),
  load('app/c/[username]/page.tsx'),
  load('app/p/[slug]/page.tsx'),
  load('app/dashboard/profile/page.tsx'),
  load('components/creatorhub-app.tsx'),
  load('components/dashboard/mobile-dashboard-home.tsx'),
  load('components/orders-dashboard.tsx'),
  load('supabase/migrations/20261205110000_configure_platform_subscription_pricing_and_limits.sql'),
  load('supabase/migrations/20261225160000_subscription_entitlement_management.sql'),
])

test('marketing links to available features and does not present active AI tools as coming soon', () => {
  assert.match(landing, /href="#features" variant="secondary">Explore features/)
  assert.doesNotMatch(landing, /Explore demo/)
  assert.match(landing, /Create content and surface business insights with AI\./)
  assert.doesNotMatch(landing, /Work smarter, coming soon\./)
})

test('public pricing matches the approved INR platform plan catalog', () => {
  for (const [slug, name, price] of [
    ['free', 'Free', '₹0'],
    ['starter', 'Starter', '₹499'],
    ['pro', 'Pro', '₹999'],
    ['business', 'Business', '₹2499'],
  ]) {
    assert.ok(landing.includes(`['${name}','${price}'`), `landing price missing ${name}`)
    if (slug === 'pro') {
      assert.match(planRenameMigration, /set slug = 'pro', name = 'Pro' where slug = 'professional'/)
    } else {
      assert.match(pricingMigration, new RegExp(`\\('${slug}',`))
    }
  }
  assert.match(pricingMigration, /\('starter', 49900::bigint/)
  assert.match(pricingMigration, /\('professional', 99900::bigint/)
  assert.match(planRenameMigration, /set slug = 'pro', name = 'Pro' where slug = 'professional'/)
  assert.match(pricingMigration, /\('business', 249900::bigint/)
})

test('published creator and product pages provide content-specific SEO metadata', () => {
  assert.match(storefrontPage, /generateMetadata/)
  assert.match(storefrontPage, /is_published', true/)
  assert.match(productPage, /generateMetadata/)
  assert.match(productPage, /stores\.is_published', true/)
})

test('legacy profile and customer routes do not show hardcoded creator data or promise an unavailable workspace', () => {
  assert.match(profilePage, /redirect\('\/dashboard\/store'\)/)
  assert.doesNotMatch(landing, /function Profile\(/)
  assert.match(landing, /href="\/dashboard\/store"><Globe2 size=\{15\}\/> Manage store/)
  assert.match(landing, /aria-label="Creator account"/)
  assert.doesNotMatch(landing, /aria-label="James David account"/)
  assert.match(landing, /Customer management isn&apos;t available yet\./)
  assert.match(mobileDashboard, /description: 'Not available yet'/)
  assert.match(ordersDashboard, /customer_name/)
})

test('course and order APIs keep raw database messages out of client responses', () => {
  for (const route of [courseLinks, courses, manualOrders]) {
    assert.doesNotMatch(route, /NextResponse\.json\(\s*\{\s*error:\s*error\.message/)
  }
  assert.match(courseLinks, /Unable to load course links\./)
  assert.match(courses, /Unable to create the course\./)
  assert.match(manualOrders, /Unable to create the manual order\./)
})
