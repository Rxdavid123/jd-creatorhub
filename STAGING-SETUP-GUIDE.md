# JD CreatorHub — Staging Setup Guide

This guide prepares an isolated Preview environment. It does not authorize a Production change, remote SQL execution, migration push/reset, live payment, or deployment. The project settings inventory must be reviewed privately; do not copy secret values into tickets, chat, source control, or browser-visible settings.

## 1. Confirm the staging resources

The staging Supabase project is already present:

- Project: `jd-creatorhub-staging`
- Reference: `jkqlpvdauuqlpxcridoc`
- Region: `eu-west-1`
- Metadata status: `ACTIVE_HEALTHY`
- API URL: `https://jkqlpvdauuqlpxcridoc.supabase.co`

Only project metadata was inspected. Schema, migration history, Auth settings, buckets, policies, keys and data remain unverified.

The Vercel project is `jd-creatorhub-`, project ID `prj_bTE0osTLBAQWgJJVcBZ9pnacHKs9`, Production URL `https://jdcreatorhub.vercel.app`, root directory `.`, Node.js 24.x. Preview Supabase values are currently not proven separate from Production. Do not deploy Preview until an authorized operator has privately checked the bindings.

If this project is unavailable or a new separate one is intentionally needed, create/select a project named `jd-creatorhub-staging` in an organization you control, choose a region appropriate for your test users, and record the generated project reference/API URL. Supabase generates keys; never invent them. This preparation did not create or alter a project.

## 2. Configure Vercel Preview without changing Production

In Vercel Project Settings → Environment Variables, an authorized maintainer should inspect each existing variable and its environment scope before editing. For **Preview only**, set the staging values for:

- `NEXT_PUBLIC_SUPABASE_URL`
- `NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY` (preferred) or `NEXT_PUBLIC_SUPABASE_ANON_KEY` (fallback)
- `SUPABASE_URL` (same staging URL)
- `SUPABASE_SERVICE_ROLE_KEY` (staging service-role secret; server-only)
- `SUPABASE_JWT_SECRET` (staging JWT secret; server-only)
- `RAZORPAY_KEY_ID` (must start with `rzp_test_`)
- `RAZORPAY_KEY_SECRET` (matching Test Mode key pair; server-only)
- `RAZORPAY_WEBHOOK_SECRET` (separate signing secret for the staging webhook; server-only)

Optional booking email only:

- `RESEND_API_KEY` (server-only; only if staging email sends are explicitly desired)
- `RESEND_FROM_EMAIL`
- `RESEND_EMAIL_DOMAIN`

Leave `NEXT_PUBLIC_DEV_SUPABASE_REDIRECT_URL` unset unless there is a stable staging origin; if set, it must equal that Preview origin plus `/auth/callback`. Otherwise signup derives the active origin in the browser.

Verify that `SUPABASE_URL` and `NEXT_PUBLIC_SUPABASE_URL` identify the same **staging** project and that no Preview runtime receives Production-only database credentials. Keep Production values unchanged; do not select “all environments” for a staging-only secret. The current Vercel variable listing showed several Supabase variables attached to Production, Preview, and Development and did not reveal their actual values. This guide does not authorize overwriting them. If isolated Preview values cannot be configured without changing the Production binding, pause and get the project owner’s approval first.

Use the repository package manager (`pnpm@12.3.4`): install from the lockfile with a frozen install; build with `pnpm build`. Vercel reports Next.js, Node.js 24.x and allows the package manager’s detected install command. The project does not define a separate test or TypeScript build step in Vercel settings.

## 3. Configure Supabase Auth for Preview

In the **staging Supabase project only**, set Authentication → URL Configuration:

1. Site URL: the actual stable staging Preview hostname (prefer a staging branch alias/domain).
2. Redirect URL allow-list: the exact `https://<staging-host>/auth/callback` used by signup and password recovery.
3. If Vercel generates per-deployment hostnames, add only the narrow wildcard matching the actual team/project Preview hostname and `/auth/callback`, after confirming Supabase wildcard behavior. Do not use a broad all-host wildcard.
4. For local development only, optionally allow `http://localhost:3000/auth/callback`.
5. Do not add the Production host to staging unless there is an explicitly approved cross-environment use case. Configure Production callbacks in the Production Supabase project separately.

Signup honors `NEXT_PUBLIC_DEV_SUPABASE_REDIRECT_URL`, then falls back to `window.location.origin + '/auth/callback'`. Password reset goes to the same origin’s `/auth/callback?next=/dashboard/profile`. Logout calls Supabase sign-out then navigates locally to `/login`; there is no separate provider logout redirect setting in the current implementation. Test confirmation and password recovery only from the staging origin. Email confirmation is part of the intended test; configure email delivery limits before using external test mailboxes.

## 4. Configure Razorpay Test Mode only

1. Keep Razorpay in Test Mode. Use a matching Test Mode key ID and secret; the application refuses a key ID not beginning `rzp_test_`.
2. In Razorpay Test Mode, register `https://<staging-host>/api/webhooks/razorpay` and select the event set required by checkout/subscription flows, including captured and failed payments plus the subscription events enabled by the app/account.
3. Put that Test Mode webhook’s generated signing secret in Preview `RAZORPAY_WEBHOOK_SECRET`. It is distinct from `RAZORPAY_KEY_SECRET`.
4. Keep the signing secret and API secret server-only. Checkout may return the public key ID, not the API secret.
5. Do not use live credentials, create live transactions, or enable Live Mode. No transaction was created during this preparation.

Code review found checkout/order creation at `/api/payments/razorpay/checkout`, client verification at `/api/payments/razorpay/verify`, and webhook processing at `/api/webhooks/razorpay`. Verification retrieves provider payment state and requires a captured payment matching the expected order, amount and currency before calling the paid-order RPC. Webhooks validate the HMAC signature, require an event ID, record unique event IDs for deduplication, validate payment data, and remove the event claim when processing fails so the provider can retry. A successful Test Mode workflow still needs to be exercised in Preview after credentials and schema are ready.

## 5. Approve and apply staging migrations

Do not execute SQL from this guide. First compare all 38 local files with the staging schema and migration ledger using [STAGING-MIGRATION-VERIFICATION.md](./STAGING-MIGRATION-VERIFICATION.md). The local chain does not define baseline `public.products`, `public.stores`, or `auth.users`; the first product/order migrations depend on those. Resolve that prerequisite and historical drift before approval.

After an authorized operator explicitly approves a per-file staging plan, use the established migration workflow against the staging project only, one reviewed migration at a time. Record the exact version and result, then verify tables, RPCs, grants/RLS and buckets before continuing. Stop at any missing prerequisite, unexpected object, unsafe policy, SQL error or mismatch. Never reset staging data as a shortcut; never point a migration tool at Production.

## 6. Verify Storage, purchase and download safely

After approved schema setup, an authorized operator should verify Storage policies in the staging project. Local migrations create private `product-files`, `course-files`, and `creator-private-attachments`; confirm each bucket exists and each object policy is scoped to its intended path/owner. The subscription storage-quota logic also references `creator-assets`, but no local migration creates that bucket, so verify its approved provisioning and policies separately before testing any feature that uses it. Paid product assets must not be public. Bucket names alone do not prove private authorization.

Use a dedicated staging creator and test customer with non-sensitive files:

1. Sign up and confirm email on Preview, then sign in and create a test store/product.
2. Upload a harmless test file to private `product-files`.
3. Use Razorpay Test Mode checkout and its test payment method only.
4. Confirm browser verification does not grant access before server verification; confirm order/payment records and the purchase library after verified capture.
5. Download through the protected app route. Confirm a different account, expired/revoked token, unpaid order, wrong product and direct public Storage URL cannot retrieve the asset.
6. Send a signed test webhook and a duplicate event; verify one fulfillment and idempotent duplicate handling.
7. Never use real customer records, production products, live payment methods or production asset URLs.

## 7. Safe health checks and release gate

There is no public health endpoint in this repository. Do not expose a service-role test query, environment dump, SQL error or secret through an unauthenticated route. Verify safely:

- Preview home page loads over HTTPS and build logs show a successful build.
- Signup callback and password reset return to Preview, never Production.
- A confirmed staging user can sign in and perform a scoped read against staging test data.
- Anonymous access to protected account endpoints is rejected (for example, a 401 from the purchase-library route), while public pages remain available.
- The staging creator’s upload, Test Mode checkout, captured-payment verification, duplicate webhook, purchase-library read and protected download work.
- Missing credentials produce generic errors and no credentials in response bodies/logs; inspect logs with values redacted.
- Every Preview Supabase setting targets the staging project before any Preview deploy; Production settings remain unchanged.

Do not declare staging operational until isolated variables, migrations, Auth URLs, Storage/RLS policies and end-to-end Test Mode purchase/download have all been verified. No deployment was triggered by this preparation.
