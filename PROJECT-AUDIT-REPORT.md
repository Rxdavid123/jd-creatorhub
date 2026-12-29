# JD CreatorHub — Project Audit Report

**Audit date:** 2026-12-25  
**Branch:** `jd-commerce-security`  
**Scope:** Static repository review, the current branch changes, test suite, local Next.js build, local browser preview. No production deployment or remote database/provider mutation was performed.

## Executive assessment

**Not launch-certified.** The final local checks pass, and the production build enumerates the current Next.js routes. The strongest verification limits are intentional: no remote SQL was run, no staging schema or RLS state was inspected, no authenticated test account was used, and Razorpay/Resend flows were not exercised against external providers. DeepSec reported six remaining items (five request-volume/capacity controls and one atomic audit-write issue); see Security findings.

Confirmed defects fixed on this branch include misleading marketing links/copy and pricing, fabricated profile fields, an inaccurate customer workspace state, raw database-error exposure, a checkout-recovery race, and replay-dependent guest download tokens. The public price cards now match the repository’s approved INR catalog and later `professional` → `pro` rename. Prices remain duplicated in frontend code, so admin changes can still make the marketing page stale.

## Verification performed

| Check | Result | Evidence / limits |
|---|---|---|
| `pnpm test` | **Pass — 200/200** | Includes booking, commerce, checkout, analytics, growth, marketplace, membership, communications, admin, and audit regressions. Tests include static/source invariants; this is not equivalent to end-to-end testing of every workflow. |
| `pnpm exec tsc --noEmit` | **Pass** | TypeScript check completed with exit code 0. |
| `pnpm build` | **Pass** | Next.js 16.5.2 production build completed; 82 static-generation work units completed and routes listed below. |
| `pnpm audit` | **Pass** | No known vulnerabilities found. |
| `pnpm audit --prod` | **Pass** | No known production dependency vulnerabilities found. |
| `git diff --check` | **Pass** | No whitespace errors. |
| Browser: `/` | **Pass, limited** | Landing rendered; “Explore features” navigated to `#features`; public price labels were visible. |
| Browser: `/signup`, `/login` | **Pass, limited** | Forms and labels rendered. No credential submission or account creation was performed. |
| Browser: `/dashboard/profile` unauthenticated | **Pass, limited** | Protected route redirected to `/login`; signed-in behavior was not tested. |
| Browser: mobile landing at 390×844 | **Pass, limited** | `document.documentElement.scrollWidth` equaled 390; no horizontal overflow. This does not verify every dashboard screen or tablet width. |

Node test runs emit non-blocking `MODULE_TYPELESS_PACKAGE_JSON` warnings for several existing `.ts` modules. An expected simulated AI Studio reservation failure is logged by a fail-closed test; it did not fail the suite. No separate lint command, automated accessibility scan, or Web Vitals run was performed.

## Page and route inventory

This inventory is from the production build route table. Dynamic pages require the relevant real database records to render meaningful content.

### Public and account pages

- `/`
- `/affiliate`
- `/affiliate/accept`
- `/book/[username]/[service-slug]`
- `/booking/[token]`
- `/c/[username]`
- `/courses/[slug]`
- `/courses/[slug]/learn`
- `/forgot-password`
- `/learn`
- `/legal`
- `/legal/[slug]` (static legal entries include contact support, copyright/IP, digital-product license, privacy, refund/cancellation, and terms of service)
- `/login`
- `/marketplace`
- `/memberships`
- `/p/[slug]`
- `/purchase-library`
- `/signup`
- `/manifest.webmanifest`
- `/auth/callback` (auth callback handler)

### Creator dashboard pages

- `/dashboard`
- `/dashboard/affiliates`
- `/dashboard/ai-assistant`
- `/dashboard/ai-studio`
- `/dashboard/analytics`
- `/dashboard/billing`
- `/dashboard/bookings`
- `/dashboard/bookings/availability`
- `/dashboard/communications`
- `/dashboard/courses`
- `/dashboard/customers`
- `/dashboard/growth`
- `/dashboard/marketplace`
- `/dashboard/memberships`
- `/dashboard/orders`
- `/dashboard/products`
- `/dashboard/profile`
- `/dashboard/settings`
- `/dashboard/store`

### Platform-admin pages

- `/dashboard/admin`
- `/dashboard/admin/marketplace`
- `/dashboard/admin/subscriptions`

### API routes

- `/api/affiliates/click`
- `/api/affiliates/invites/accept`
- `/api/affiliates/manage`
- `/api/affiliates/portal`
- `/api/ai-assistant/chat`
- `/api/ai-assistant/history`
- `/api/ai-studio/generate`
- `/api/analytics/creator`
- `/api/bookings`
- `/api/bookings/availability`
- `/api/bookings/blocks`
- `/api/bookings/customer/[token]`
- `/api/bookings/notifications/retry`
- `/api/bookings/payments/checkout`
- `/api/bookings/payments/verify`
- `/api/bookings/public`
- `/api/bookings/services`
- `/api/bookings/slots`
- `/api/communications/admin`
- `/api/communications/notifications`
- `/api/communications/preferences`
- `/api/courses`
- `/api/courses/[slug]/certificate`
- `/api/courses/[slug]/lessons/[lessonId]`
- `/api/courses/links`
- `/api/courses/reconcile`
- `/api/courses/students`
- `/api/download`
- `/api/growth/assist`
- `/api/growth/campaigns`
- `/api/growth/checkouts`
- `/api/growth/notifications`
- `/api/growth/segments`
- `/api/growth/templates`
- `/api/growth/workflows`
- `/api/growth/workflows/[workflowId]/runs`
- `/api/marketplace`
- `/api/marketplace/attachments`
- `/api/marketplace/messages`
- `/api/marketplace/moderation`
- `/api/memberships/enrollments`
- `/api/memberships/plans`
- `/api/orders/manual`
- `/api/payments/razorpay/checkout`
- `/api/payments/razorpay/verify`
- `/api/platform/admin/operations`
- `/api/platform/admin/overview`
- `/api/platform/admin/plans`
- `/api/platform/admin/requests/[id]`
- `/api/platform/admin/tickets`
- `/api/platform/admin/users`
- `/api/platform/billing`
- `/api/platform/subscriptions/cancel`
- `/api/platform/subscriptions/checkout`
- `/api/platform/subscriptions/sync`
- `/api/platform/subscriptions/verify`
- `/api/products/owned`
- `/api/purchase-library`
- `/api/purchase-library/account`
- `/api/purchase-library/downloads`
- `/api/webhooks/razorpay`

The build and route inventory confirm route definitions exist; they do **not** prove that each route succeeds against live data, provider credentials, or an authenticated account.

## Interactive-element audit

| Surface / flow | What was checked | Status |
|---|---|---|
| Public header and CTA | Link targets and `#features` behavior in browser | Verified for the landing page. |
| Pricing cards | Four plan labels and INR monthly amounts compared to migrations and rendered in browser | Verified against repository migration values; not dynamically sourced from the plans table. |
| Login and signup | Rendered forms, required fields, visible labels, navigation between forms | Rendered and inspected only; no credentials submitted. |
| Protected dashboard navigation | Unauthenticated direct access to `/dashboard/profile` | Redirects to login. Authenticated navigation was not exercised. |
| Profile editing | Removed fabricated creator values and save affordance; `/dashboard/profile` redirects to `/dashboard/store` | The profile editor itself is not implemented/verified. Store editing is a separate route. |
| Customer workspace | Replaced success-like placeholder with explicit unavailable state pointing to Orders | No separate customer-management workflow is available to test. |
| Products, orders, courses, bookings, memberships, AI, growth, affiliates, marketplace, communications, billing, admin, purchase library | Route/source and existing feature-specific automated tests reviewed | Not manually exercised end-to-end because no seeded signed-in creator/admin account or live provider/database test was used. See staging actions. |
| File uploads and downloads | Source and digital-commerce tests cover private-object authorization paths | No live Storage bucket, upload, guest checkout, or download was exercised. |
| Razorpay checkout/webhooks | Code and tests cover Test Mode configuration, signature/state matching, idempotency, and server-side fulfillment conditions | No external Test Mode payment or webhook delivery was performed. Live Mode was not enabled. |
| Accessibility and responsive behavior | Form labels and public landing at mobile width inspected | No complete keyboard-only, screen-reader, axe, tablet, or dashboard responsive pass was performed. |

### Content, duplicate data, and dead-code observations

- The marketing “Explore demo” link was replaced with a working features anchor, and stale “coming soon” AI copy was corrected.
- The public plan cards were corrected from a mismatched three-plan set to Free ₹0, Starter ₹499, Pro ₹999, and Business ₹2499 per month, matching the repository’s INR seed/configuration migration and later plan rename. The cards are still hardcoded in `components/creatorhub-app.tsx`; admin edits do not automatically update them.
- The dashboard header no longer identifies every account as “James David” and its store-management link points to `/dashboard/store` rather than a public creator URL.
- A fake profile form with default personal details was removed. `/dashboard/profile` redirects to the real store route rather than pretending profile changes persist.
- Customer management is now clearly marked unavailable and points to order records for customer details.
- The older `DashboardHome`, `LegacyAuthPage`, `Storefront`, `ProductCard`, `ProductPage`, and `AuthPage` implementations remain in `components/creatorhub-app.tsx`. Actual App Router pages exist for their corresponding paths; the old root `RoutedApp` branches appear unreachable for those separate routes. They were identified but not removed in this pass to avoid a broad cleanup with no user-visible benefit. They contain stale sample/demo content and should be consolidated or deleted after confirming no out-of-repository consumer relies on their exported components.

## Backend, Supabase, and migration findings

- The repository contains **37 SQL migration files**. They cover product files, orders, Razorpay payments, secure downloads, courses, bookings, creator memberships, platform subscriptions, AI Studio and Assistant, growth automation, affiliate/creator marketplace, subscription entitlements, admin operations, communications, and digital-commerce security repairs.
- The sequence includes forward repair migrations for `product_files` prerequisites and digital-commerce security; the automated suite asserts the repair sequence and idempotent prerequisite restoration.
- Automated tests inspect owner scoping, RLS declarations, service-role-only mutation functions, and fail-closed API behavior in multiple feature areas. Those are repository-level checks, not proof that the remote staging database has applied the migrations or has matching RLS/bucket configuration.
- No SQL was executed against a remote database; no remote settings were changed. The actual live table definitions, policies, storage bucket privacy, migration ledger, and service-role configuration remain unverified by design.
- Route-level ownership and validation are present in the reviewed server code and tested invariants, but live cross-user denial tests require staging identities and data.

### Migration inventory

```text
supabase/migrations/20261009000000_create_product_files.sql
supabase/migrations/20261011000000_create_orders.sql
supabase/migrations/20261013000000_add_manual_order_creation.sql
supabase/migrations/20261014000000_add_razorpay_payments.sql
supabase/migrations/20261019000000_harden_razorpay_rpc_functions.sql
supabase/migrations/20261025000000_add_secure_download_tokens.sql
supabase/migrations/20261026000000_add_courses.sql
supabase/migrations/20261027000000_link_course_products_and_storage.sql
supabase/migrations/20261027100000_fix_course_payment_and_storage_policies.sql
supabase/migrations/20261028000000_add_course_product_link_creator_policies.sql
supabase/migrations/20261116000000_add_bookings.sql
supabase/migrations/20261117000000_repair_booking_slugs.sql
supabase/migrations/20261117010000_backfill_booking_availability.sql
supabase/migrations/20261117020000_fix_public_booking_validation.sql
supabase/migrations/20261117030000_fix_booking_email_constraint.sql
supabase/migrations/20261118000000_fix_public_booking_email_validation.sql
supabase/migrations/20261118190000_fix_public_booking_token_generation.sql
supabase/migrations/20261119100000_booking_email_notifications.sql
supabase/migrations/20261120120000_customer_booking_requests.sql
supabase/migrations/20261121100000_creator_booking_availability.sql
supabase/migrations/20261125120000_paid_appointment_bookings.sql
supabase/migrations/20261204120000_creator_memberships.sql
supabase/migrations/20261204130000_platform_subscription_foundation.sql
supabase/migrations/20261205110000_configure_platform_subscription_pricing_and_limits.sql
supabase/migrations/20261205140000_platform_subscription_razorpay_test_mode.sql
supabase/migrations/20261209100000_create_ai_studio_generations.sql
supabase/migrations/20261209110000_ai_studio_atomic_usage_limits.sql
supabase/migrations/20261225120000_creator_ai_assistant.sql
supabase/migrations/20261225130000_creator_growth_automation.sql
supabase/migrations/20261225140000_creator_affiliate_marketplace.sql
supabase/migrations/20261225150000_creator_marketplace_collaboration.sql
supabase/migrations/20261225160000_subscription_entitlement_management.sql
supabase/migrations/20261226100000_admin_operations_center.sql
supabase/migrations/20261226110000_communications_center.sql
supabase/migrations/20261227090000_repair_product_files_prerequisite.sql
supabase/migrations/20261227100000_digital_commerce_foundation.sql
supabase/migrations/20261227110000_digital_commerce_security_repair.sql
```

## Digital commerce and payments

- Tests and source review cover server-side payment-state verification, amount/currency/order matching, webhook signature verification and event deduplication, fulfillment idempotency, guest capability validation, and private download authorization.
- Guest download token issuance was changed so a verified replay does not create/extend a new capability; checkout recovery now uses a compare-and-set condition to avoid overwriting a concurrent recovery order.
- Razorpay remains constrained to Test Mode in the relevant code paths/migrations; no real-money transaction or Live Mode test occurred.
- The private Storage bucket’s live privacy, object policies, upload MIME/size restrictions, and end-to-end signed-download behavior still require staging verification.
- Platform plans and product payments are INR-only in the inspected migration/configuration. Do not market global payment support until provider region/currency configuration is confirmed.

## Security findings

DeepSec reported 11 items in its reviewed scope: five were dismissed because the branch now has the corresponding mitigation; six remain confirmed and were recorded separately in the chat.

### Dismissed after checking the current implementation

- Course-link, course-create, and manual-order routes no longer return raw database messages; client responses are generic and diagnostic logs are restricted.
- Payment verification derives a stable guest capability from verified order/payment context and inserts it idempotently, preventing replay from extending the stored token lifetime.
- Checkout recovery performs a conditional update and handles concurrent winners instead of overwriting a recovery order.

### Confirmed and unresolved

| Finding | Severity | Why unresolved |
|---|---|---|
| Public affiliate click endpoint has no durable rate limit/deduplication | Medium | Repeated calls can distort click data and consume database capacity. |
| Creator analytics has no per-user request quota | Medium | Repeated authenticated reads can trigger repeated bounded multi-query work. |
| Public Razorpay checkout has no request quota | Medium | Repeated valid requests can create pending orders and consume provider quota. |
| Subscription status sync has no durable cooldown | Medium | Repeated user-triggered sync can consume provider and reconciliation capacity. |
| Purchase-library account endpoint performs per-order lookups without a quota | Medium | Up to 100 base orders can cause repeated payment/item/store reads. |
| Admin ticket mutation and audit insert are not atomic | Bug | Ticket changes can commit while the separate audit insert fails, producing an unaudited mutation and ambiguous retry result. |

These need a shared/durable rate-limit strategy and a database transaction/RPC for ticket-plus-audit writes. The latter needs a migration and staging validation; neither remote SQL nor infrastructure changes were authorized or performed here.

`next.config.mjs` contains baseline `nosniff`, referrer, HSTS, frame, and permissions headers. No CSP is configured; treat CSP as a follow-up defense-in-depth item, not as a tested control. No secret values were read or printed. The project environment-variable names were available, but the validity of external credentials was not tested.

## SEO, internationalization, accessibility, and performance

- `/c/[username]` and `/p/[slug]` have route-specific metadata generation, with published-store/product constraints covered by regression tests. Runtime metadata against live records was not verified.
- Prices are INR and displayed with `/month`; the UI copy is English. There is no verified locale/currency negotiation or international payment coverage.
- Booking time-zone and calendar-boundary rules have automated tests; no full multi-time-zone browser flow was executed.
- The landing page has no mobile horizontal overflow at 390 px. Other screens were not browser-measured at mobile/tablet/desktop widths.
- Form controls rendered with visible labels in the preview. Full keyboard, screen-reader, contrast, and automated accessibility audits remain outstanding.
- No Web Vitals, load test, or slow-network profiling was performed. Next image optimization is configured as unoptimized; this warrants review before scaling image-heavy storefronts.

## Fixes and files changed on the task branch

The task branch contains earlier audit commits plus the final report and regression updates. The main audited code changes are:

- `app/api/courses/links/route.ts`, `app/api/courses/route.ts`, `app/api/orders/manual/route.ts` — sanitize database failures and client-facing messages.
- `app/api/growth/checkouts/route.ts` — make recovery updates concurrency-safe.
- `app/api/payments/razorpay/verify/route.ts` — stabilize replayed guest capability issuance.
- `app/c/[username]/page.tsx`, `app/p/[slug]/page.tsx` — provide route-specific metadata for published content.
- `app/dashboard/profile/page.tsx` — stop rendering fabricated profile fields and route to the actual store editor.
- `components/creatorhub-app.tsx`, `components/dashboard/mobile-dashboard-home.tsx` — correct CTA/copy, remove fake profile/product forms, use a generic creator identity, correct plan names/prices, and clearly label the unavailable customer workspace.
- `proxy.ts` (formerly `middleware.ts`) — use the Next.js 16 proxy convention while preserving the session gate.
- `next.config.mjs` — remove the build-error suppression and retain baseline security headers.
- `package.json`, `pnpm-lock.yaml`, `pnpm-workspace.yaml` — dependency/security resolution and lockfile/policy updates; both full and production dependency audits pass.
- `tests/course-creation.test.mjs`, `tests/course-product-linking.test.mjs`, `tests/digital-commerce-security.test.mjs`, `tests/growth.test.mjs`, `tests/project-audit-regressions.test.mjs` — add regression coverage for the verified fixes.
- `PROJECT-AUDIT-REPORT.md` — this evidence-based report.

## Staging verification checklist

See `STAGING-ENVIRONMENT.md` for the existing environment checklist. Before launch:

1. Confirm the staging Supabase project, auth redirect URLs, RLS policies, migration ledger, and storage buckets match the repository. Apply migrations only through the approved staging workflow and verify prerequisites before advancing; do not replay or edit production history.
2. Seed two creator accounts, one platform admin, published/unpublished products, paid and unpaid orders, and guest purchases. Verify each creator can read only their own records and an unauthorized account is denied.
3. Verify `product_files` is private. Exercise upload, replacement, removal, owner authorization, guest-token expiry, download limits, and denied cross-user object access.
4. Use Razorpay **Test Mode only** to exercise checkout, captured/failed payments, forged/mismatched signatures, duplicate webhooks, retry behavior, cancellation, and purchase-library fulfillment. Confirm that no client redirect alone grants paid access.
5. Exercise Resend test delivery and notification retries with stable idempotency keys; verify no credential or personal data appears in logs.
6. Add durable quotas for public referral clicks, creator analytics, public checkout, subscription sync, and purchase-library reads; batch purchase-library queries. Implement ticket mutation plus audit insertion atomically, then test duplicate/concurrent attempts.
7. Test all dashboard flows with a signed-in creator and admin in browser at mobile, tablet, and desktop widths. Cover keyboard/focus paths, loading/error/empty/success states, direct nested-route refresh, logout, and cross-creator denial.
8. Confirm marketing plan prices are synchronized with the editable platform plan catalog; do not rely on the current hardcoded copy if admins may change prices.
9. Run accessibility automation and Web Vitals/performance checks on the authenticated dashboard and public storefront. Verify English/INR-only limitations are explicit until international currencies and payment regions are supported.

## Final status

Local tests, type-check, production build, dependency audits, and the limited public-browser checks pass. The app is **not 100% verified**: authenticated workflows, remote Supabase state/RLS/storage, and external provider testing remain unverified, and the six DeepSec findings remain open. No production deployment, remote SQL, production-setting change, or Live Mode payment was performed.
