# JD CreatorHub — Staging Environment Status

Preparation only: no Vercel variable values or scopes were changed, no deployment was triggered, and no SQL or migration was executed. Do not regard staging as launch-ready until the operator checks in the setup guide are complete.

## What was inspected

- Repository: Next.js App Router, TypeScript, `pnpm@12.3.4`, Next.js 16.5.2; Vercel project is `jd-creatorhub-` (project ID matches this repository’s Vercel connection), root directory `.`, Node.js 24.x, framework preset Next.js. Vercel reports its default install command and `npm run build`/`next build`; use the repo package manager and `pnpm build`.
- App config: public Supabase client uses `NEXT_PUBLIC_SUPABASE_URL` and `NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY` (fallback `NEXT_PUBLIC_SUPABASE_ANON_KEY`). Server/admin operations use `SUPABASE_URL` (fallback to public URL) and `SUPABASE_SERVICE_ROLE_KEY`. Referral attribution also needs `SUPABASE_JWT_SECRET`.
- Auth: email/password signup uses `NEXT_PUBLIC_DEV_SUPABASE_REDIRECT_URL` if set, otherwise the current browser origin plus `/auth/callback`. Password reset redirects through `/auth/callback?next=/dashboard/profile`. Logout is an in-app redirect to `/login`; there is no separate Supabase logout redirect setting in the current flow.
- Payments: app obtains credentials from `RAZORPAY_KEY_ID` and `RAZORPAY_KEY_SECRET` through a Test-Mode-only guard. Webhooks require `RAZORPAY_WEBHOOK_SECRET`. Checkout, verification and the webhook are implemented; no real transaction was made.
- Active code also references optional booking-email settings `RESEND_API_KEY`, `RESEND_FROM_EMAIL`, and `RESEND_EMAIL_DOMAIN`. `API_KEY` and the `POSTGRES_*` variables shown in the Vercel inventory were not found in active application runtime code (the super-admin local script separately uses `SUPABASE_URL` and `SUPABASE_SERVICE_ROLE_KEY`).
- The repository contains **38** timestamped SQL migration files, not 37. See [STAGING-MIGRATION-VERIFICATION.md](./STAGING-MIGRATION-VERIFICATION.md) for the ordered inventory and dependency blockers.

## Staging Supabase project

The requested project already exists:

- Name: `jd-creatorhub-staging`
- Project reference: `jkqlpvdauuqlpxcridoc`
- Region: `eu-west-1`
- Metadata status: `ACTIVE_HEALTHY` (metadata checked 2026-12-29)
- API URL format: `https://jkqlpvdauuqlpxcridoc.supabase.co`

Only project metadata was inspected. No staging schema, migration ledger, Auth settings, buckets, policies, keys, or data were inspected. A connected Supabase schema lookup did not return a schema. Therefore database readiness and whether this project has the expected isolated state are **unverified**. Do not assume an active/healthy project has been initialized for this application.

## Vercel environment inventory (names/scopes only)

A read-only Vercel inspection found the project `jd-creatorhub-` and the following relevant scope facts. Values were not intentionally inspected or copied into this document:

- `NEXT_PUBLIC_SUPABASE_URL`, `NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY`, `NEXT_PUBLIC_SUPABASE_ANON_KEY`, `SUPABASE_URL`, `SUPABASE_SERVICE_ROLE_KEY`, and `SUPABASE_JWT_SECRET` are each listed with **Production, Preview, and Development** scope. No distinct staging-only Preview entry was visible for these names. Treat Preview as **not proven isolated** until an authorized operator inspects the actual environment-specific bindings and separates them.
- `RAZORPAY_KEY_ID` and `RAZORPAY_KEY_SECRET` are listed for **Preview**. `RAZORPAY_WEBHOOK_SECRET` is listed for **Production and Preview**. The values and whether each matches the same Test Mode account were not checked.
- `RESEND_API_KEY`, `RESEND_EMAIL_DOMAIN`, and `API_KEY` are listed for all three environments. `RESEND_FROM_EMAIL` was not present in the listing, although the application reads it for booking email delivery.
- `NEXT_PUBLIC_DEV_SUPABASE_REDIRECT_URL` was not present in the Vercel environment listing. Current code falls back to the current origin when it is unset.

This inventory does **not** establish whether the configured Supabase URL/keys point to staging or production. Before enabling a Preview deployment, an authorized maintainer must inspect the values privately and ensure every Preview Supabase setting points only to the staging project. No values or scopes were changed because explicit approval to modify existing Vercel settings was not given. Preserve Production entries.

## Exact environment-variable contract

| Variable | Required for | Browser-visible? | Staging/Preview value policy |
| --- | --- | --- | --- |
| `NEXT_PUBLIC_SUPABASE_URL` | Browser Supabase client | Yes | Staging API URL above |
| `NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY` | Browser Supabase client (preferred) | Yes | Staging publishable key |
| `NEXT_PUBLIC_SUPABASE_ANON_KEY` | Optional fallback if publishable key is not used | Yes | Staging anon key only; prefer one public key |
| `SUPABASE_URL` | Server/admin Supabase operations | No | Same staging URL as public URL |
| `SUPABASE_SERVICE_ROLE_KEY` | Server-side privileged DB/storage work | **Never** | Staging project service-role key only |
| `SUPABASE_JWT_SECRET` | Referral cookie signing and IP bucket hashing | **Never** | Staging project JWT secret only |
| `RAZORPAY_KEY_ID` | Checkout and provider verification | Sent to checkout client as public key ID | Test key ID beginning `rzp_test_` only |
| `RAZORPAY_KEY_SECRET` | Server-side Razorpay API/signature operations | **Never** | Matching Test Mode key secret |
| `RAZORPAY_WEBHOOK_SECRET` | Webhook signature verification | **Never** | Secret for the staging Test Mode webhook endpoint |
| `RESEND_API_KEY` | Optional booking email delivery | **Never** | Separate/approved Preview credential if email is tested |
| `RESEND_FROM_EMAIL` | Optional booking email sender | No | A verified sender identity, if email is enabled |
| `RESEND_EMAIL_DOMAIN` | Optional booking email validation | No | Approved sender domain, if email is enabled |
| `NEXT_PUBLIC_DEV_SUPABASE_REDIRECT_URL` | Optional signup callback override | Yes | Prefer unset; otherwise exact Preview origin plus `/auth/callback` |

Vercel-provided values such as `VERCEL_ENV`, `VERCEL_URL`, `VERCEL_GIT_COMMIT_SHA`, and `NEXT_RUNTIME` are runtime metadata, not hand-maintained app secrets. The local `.env.example` documents only app variables; do not add real values to it. `API_KEY` and `POSTGRES_*` are not part of this app’s current runtime environment contract.

Local migrations create `product-files`, `course-files`, and `creator-private-attachments`. Subscription storage-quota logic also references `creator-assets`, but no local migration creates that bucket; its provisioning and policies are an external prerequisite to verify.

## Required manual setup and verification

1. Follow [STAGING-SETUP-GUIDE.md](./STAGING-SETUP-GUIDE.md). It covers the separate Vercel Preview values, Supabase Auth callback allow-list, Test Mode webhook, migration approval, and safe application checks.
2. Use [STAGING-MIGRATION-VERIFICATION.md](./STAGING-MIGRATION-VERIFICATION.md) to reconcile all 38 local files with the **staging** schema and migration ledger. A local file order is not proof of the remote migration state.
3. Keep Production variable values and scope intact. Do not use staging secrets in Production or production credentials in Preview.
4. Do not apply migrations until baseline dependencies and staging drift have been reviewed. No `supabase db push`, reset, ledger repair, or remote SQL was run in this preparation.
5. Do not enable Razorpay Live Mode. The current payment helper explicitly rejects a non-test key ID.

## Safe health check

There is no dedicated public health endpoint in the repository. Do not add one that exposes database or configuration detail. For a Preview URL, use the browser for the landing page and signup; expect unauthenticated access to protected account APIs to return an appropriate 401, not credentials or stack traces. After a staging test user is confirmed, verify a scoped read/write workflow and private file authorization using test data. Use server/deployment logs for configuration diagnosis and inspect only redacted status/error messages. Never make a public endpoint return environment values, project keys, raw SQL errors, database credentials, webhook secrets, or service-role data.

## Readiness

**Not yet verified as isolated or operational.** The separate Supabase project exists and is active, but Preview Supabase environment separation, schema/migrations, Auth URLs, Storage buckets/policies, webhook match, and end-to-end workflows remain unverified. No deployment or payment was performed.
