# JD CreatorHub — Staging Environment Runbook

This is a preparation guide only. No SQL, migration, Supabase project, Razorpay account, Vercel setting, deployment, or pull request was changed during this work.

## Environment variables found in application code

| Variable | Purpose | Preview | Production |
| --- | --- | --- | --- |
| `NEXT_PUBLIC_SUPABASE_URL` | Browser/server Supabase project URL | **Required; staging project URL** | **Required; production project URL** |
| `NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY` | Public Supabase client key (preferred) | Required unless anon key is used | Required unless anon key is used |
| `NEXT_PUBLIC_SUPABASE_ANON_KEY` | Legacy public client key fallback | Set only if publishable key is not used | Set only if publishable key is not used |
| `SUPABASE_URL` | Server-side Supabase project URL; admin code falls back to public URL | Required by convention; same staging project | Required by convention; same production project |
| `SUPABASE_SERVICE_ROLE_KEY` | Server-only privileged Supabase access for admin routes, storage, and payment fulfillment | Required; staging project service-role key only | Required; production project service-role key only |
| `SUPABASE_JWT_SECRET` | Server-side signing/verification for affiliate attribution cookies | Required for affiliate click tracking | Required for affiliate click tracking |
| `RAZORPAY_KEY_ID` | Razorpay API key ID | Required; must be `rzp_test_...` | Current application also requires `rzp_test_...`; do not use live credentials without a separate approved code/release change |
| `RAZORPAY_KEY_SECRET` | Server-side Razorpay API secret | Required; Test Mode pair only | Required for current test-only payment behavior; keep server-only |
| `RAZORPAY_WEBHOOK_SECRET` | HMAC verification secret configured on the Razorpay webhook | Required for webhook handling; use the staging Test Mode webhook secret | Required for webhook handling; because current code rejects live key IDs, use a Test Mode webhook secret until live mode is explicitly supported |
| `RESEND_API_KEY` | Server-side email delivery for booking notifications | Required only to send those emails | Required only to send those emails |
| `RESEND_FROM_EMAIL` | Sender address used by booking notifications | Required when email delivery is enabled | Required when email delivery is enabled |
| `RESEND_EMAIL_DOMAIN` | Sender-domain configuration passed to email validation | Required when email delivery is enabled | Required when email delivery is enabled |
| `NEXT_PUBLIC_DEV_SUPABASE_REDIRECT_URL` | Optional signup email redirect override; when absent signup uses the current browser origin plus `/auth/callback` | Prefer unset; if set, use the exact Preview callback URL | Prefer unset; if set, use the exact Production callback URL |
| `NODE_ENV`, `VERCEL_ENV`, `NEXT_RUNTIME`, `VERCEL_GIT_COMMIT_SHA` | Framework/deployment diagnostics and cookie behavior | Vercel/framework supplied; do not hand-copy | Vercel/framework supplied; do not hand-copy |

There is no separate Storage credential or application-base-URL environment variable in active app code. Storage uses the corresponding Supabase project and its client credentials. `SUPABASE_URL` and `NEXT_PUBLIC_SUPABASE_URL` must identify the same environment. `API_KEY` is not referenced by active source code and is not part of this app configuration list.

The application’s public Supabase client references only `NEXT_PUBLIC_SUPABASE_URL`, `NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY`, and `NEXT_PUBLIC_SUPABASE_ANON_KEY`. No browser code references `SUPABASE_SERVICE_ROLE_KEY`, `RAZORPAY_KEY_SECRET`, `RAZORPAY_WEBHOOK_SECRET`, or `SUPABASE_JWT_SECRET`. Never rename a secret with a `NEXT_PUBLIC_` prefix or pass it in a client component/response.

## Separate Supabase projects in Vercel

1. Create or select a **dedicated staging Supabase project**. Do not reuse the Production project URL, keys, Storage buckets, Auth users, or payment data.
2. In Vercel Project Settings → Environment Variables, create the variables above with **Preview-only** scope and staging values. Scope Preview variables to Preview deployments, not Production. If branch-specific scopes are available, scope the staging values to the intended staging branch as well.
3. In the **Production** scope, set the same variable names to the separate Production project values. Do not copy staging secrets into Production or production secrets into Preview.
4. Prefer `NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY`; the client supports `NEXT_PUBLIC_SUPABASE_ANON_KEY` as a fallback. Do not set both unless you have a deliberate rotation/compatibility reason.
5. Keep `SUPABASE_SERVICE_ROLE_KEY`, Razorpay secrets, and Resend credentials server-only. Verify the Vercel variable’s scope and sensitivity before saving.
6. Confirm the Storage buckets and policies in each project independently. The migrations name `product-files`, `course-files`, and `creator-assets`; paid product files must remain private. The repository does not prove that either remote project currently has the expected buckets or policies.
7. Redeploy the relevant Preview after changing environment variables. Validate Preview using only staging Supabase data and test payments.

## Supabase Auth redirect configuration

The app’s OAuth/email code-exchange endpoint is `GET /auth/callback`. Signup uses `NEXT_PUBLIC_DEV_SUPABASE_REDIRECT_URL` if set; otherwise it derives the callback origin from the current browser. Password-reset mail uses the current origin and redirects through `/auth/callback?next=/dashboard/profile`.

For Supabase **Authentication → URL Configuration** in the staging project:

- Set **Site URL** to the canonical staging Preview deployment URL, e.g. `https://<staging-preview-host>`.
- Add the exact allowed redirect URL `https://<staging-preview-host>/auth/callback`.
- If each deployment gets a changing preview hostname, add an appropriately restricted Preview wildcard supported by Supabase, e.g. `https://*-<team-or-project-preview-suffix>.vercel.app/auth/callback`; use the actual Vercel hostname pattern, not a broad `https://**` wildcard.
- Add `http://localhost:3000/auth/callback` only if local development is needed.
- Add the Production canonical domain and its `/auth/callback` only to the Production Supabase project. Do not point staging Auth redirects at Production.

If setting `NEXT_PUBLIC_DEV_SUPABASE_REDIRECT_URL` explicitly, Preview must use `https://<staging-preview-host>/auth/callback` and Production must use `https://<production-domain>/auth/callback`. Leaving it unset is safer for multiple Preview hostnames because the app derives the actual current origin.

## Razorpay Test Mode and webhook

- Use Razorpay **Test Mode** credentials for Preview. `RAZORPAY_KEY_ID` must start with `rzp_test_`; the runtime rejects a live key ID. Checkout, server verification, and webhook processing use this test-only configuration.
- Set `RAZORPAY_KEY_SECRET` from the same Test Mode key pair. Do not expose it to browser code.
- In Razorpay Test Mode, register the webhook URL `https://<staging-preview-host>/api/webhooks/razorpay` and subscribe to the events required by digital purchases, bookings, and subscriptions (at minimum `payment.captured` and `payment.failed`, plus the subscription events enabled by the account flow).
- Use the webhook signing secret generated for that exact Test Mode webhook as `RAZORPAY_WEBHOOK_SECRET` in Vercel **Preview**. Do not substitute `RAZORPAY_KEY_SECRET`; these are different secrets.
- Configure the same endpoint path against the Production domain only if required, but keep it in Razorpay Test Mode while the deployed code only accepts `rzp_test_` keys. Do not activate live collection as part of this staging runbook.
- Missing webhook secret now returns a generic `503 Webhook verification is not configured.`; invalid signatures remain rejected. No secret values are returned to clients.

## Migration history review and staging-only sequence

The checked-out repository contains **37** local migration files. The existing README’s earlier count of 25 is stale. Its migration-registry comparison is a previous audit snapshot, not a current remote inspection. This work did not connect to Supabase or query either project, so remote applied versions and schema state remain **unverified**. Do not assume the migration registry is a complete account of the schema.

The repository’s lexical/timestamp order is:

1. `20261009000000_create_product_files.sql`
2. `20261011000000_create_orders.sql`
3. `20261013000000_add_manual_order_creation.sql`
4. `20261014000000_add_razorpay_payments.sql`
5. `20261019000000_harden_razorpay_rpc_functions.sql`
6. `20261025000000_add_secure_download_tokens.sql`
7. `20261026000000_add_courses.sql`
8. `20261027000000_link_course_products_and_storage.sql`
9. `20261027100000_fix_course_payment_and_storage_policies.sql`
10. `20261028000000_add_course_product_link_creator_policies.sql`
11. `20261116000000_add_bookings.sql`
12. `20261117000000_repair_booking_slugs.sql`
13. `20261117010000_backfill_booking_availability.sql`
14. `20261117020000_fix_public_booking_validation.sql`
15. `20261117030000_fix_booking_email_constraint.sql`
16. `20261118000000_fix_public_booking_email_validation.sql`
17. `20261118190000_fix_public_booking_token_generation.sql`
18. `20261119100000_booking_email_notifications.sql`
19. `20261120120000_customer_booking_requests.sql`
20. `20261121100000_creator_booking_availability.sql`
21. `20261125120000_paid_appointment_bookings.sql`
22. `20261204120000_creator_memberships.sql`
23. `20261204130000_platform_subscription_foundation.sql`
24. `20261205110000_configure_platform_subscription_pricing_and_limits.sql`
25. `20261205140000_platform_subscription_razorpay_test_mode.sql`
26. `20261209100000_create_ai_studio_generations.sql`
27. `20261209110000_ai_studio_atomic_usage_limits.sql`
28. `20261225120000_creator_ai_assistant.sql`
29. `20261225130000_creator_growth_automation.sql`
30. `20261225140000_creator_affiliate_marketplace.sql`
31. `20261225150000_creator_marketplace_collaboration.sql`
32. `20261225160000_subscription_entitlement_management.sql`
33. `20261226100000_admin_operations_center.sql`
34. `20261226110000_communications_center.sql`
35. `20261227090000_repair_product_files_prerequisite.sql`
36. `20261227100000_digital_commerce_foundation.sql`
37. `20261227110000_digital_commerce_security_repair.sql`

This list is an ordering inventory, **not approval to apply all 37**. Historical migrations include repairs/backfills, and the existing README documents mismatch between local history and the remote registry. Before execution, an authorized operator must review the staging database’s actual schema and migration registry against every local file, resolve pre-existing drift without editing historical registry rows, and approve a per-migration plan. Never run `supabase db push`, `supabase db reset`, or a full migration repair for this preparation task.

For an approved, isolated staging run, use only the project’s approved `apply_migration` workflow, one reviewed migration at a time in the listed dependency order. Inspect each migration before applying it, record the exact version and outcome, verify the expected schema/policies/buckets after each step, and stop immediately on any mismatch or SQL error. The final digital-commerce foundation/security migrations (items 35–37) must not be treated as safe to apply until their prerequisite state and current storage policies have been audited. No SQL was executed for this report.

## GitHub pull request ancestry

PR heads and current bases were inspected read-only:

- #27 (`jd-business-intelligence`) is based on `jd-mobile-pwa`.
- #28 (`jd-digital-commerce`) is based on `jd-business-intelligence`.
- #29 (`jd-launch-ready`) currently targets `main`.
- #30 (`jd-commerce-security`) is based on `jd-launch-ready`.

GitHub compare results confirm each successive head is one commit ahead of and contains its predecessor: #27 → #28 → #29 → #30. Therefore the clean stacked base for **PR #29 is PR #28’s `jd-digital-commerce` branch**, not `main`. This is a recommendation only; no PR settings were changed and nothing was merged.

## Staging readiness checklist

- [ ] Dedicated staging Supabase project exists and is separate from Production.
- [ ] Vercel Preview has only staging Supabase URL/public key/service-role key/JWT secret and Preview-specific optional mail settings.
- [ ] Vercel Production has its own Production Supabase values; no Preview secrets are shared into Production.
- [ ] Public keys are limited to publishable/anon; service-role, Razorpay secret, webhook secret, and Resend API key are server-only.
- [ ] Supabase Auth Site URL and allowed callback URLs match the real staging Preview hostname(s); reset callback is also allowed.
- [ ] `product-files` is private and its storage policies are verified; `course-files` and `creator-assets` are separately checked as needed.
- [ ] Preview Razorpay key ID has the `rzp_test_` prefix, matching Test Mode secret is set, and the Test Mode webhook uses `https://<staging-preview-host>/api/webhooks/razorpay` with its own signing secret.
- [ ] The staging migration audit compares all 37 local files with actual staging schema and migration registry; no full push/reset/repair is used.
- [ ] Each approved migration is applied individually with `apply_migration`, reviewed in order, and verified before the next.
- [ ] A test checkout, server-side payment verification, signed webhook delivery, and private download are validated using test data only.
- [ ] PR #29’s base change is made only by an authorized maintainer after review; this report did not modify GitHub state.
