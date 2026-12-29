# JD CreatorHub staging baseline analysis

## Scope and evidence

The pre-existing migration history contains 38 SQL files (the newly prepared baseline is an additional 39th file). None of those 38 creates `public.profiles`, `public.stores`, or `public.products`; the earliest migration, `20261009000000_create_product_files.sql`, immediately references `public.products(id)`, `products.store_id`, `stores.id`, `stores.user_id`, and `auth.uid()`. The next commerce migrations require stores/products for orders, product lookups, and public checkout. This confirms a missing foundational schema prerequisite. A separate read-only staging inspection was reported by the request as finding all six commerce tables absent and `supabase_migrations.schema_migrations` not found.

The absent migration ledger plus absent relations does **not** prove why staging is in that state. The local code cannot determine whether it is a new/reset project, a different Supabase project, migrations applied outside the CLI, or a hidden/inaccessible ledger. Do not create a ledger manually or treat a filename match as proof of successful schema application. Confirm the Supabase project ref before any operator action; this analysis does not connect to or change a remote database.

There are no generated Supabase database TypeScript types in this repository (`next-env.d.ts` is the only `.d.ts`). Supabase clients are `@supabase/ssr` browser/server clients using the public URL and publishable/anon key. Signup sends `full_name` as Auth user metadata, and the callback only exchanges the auth code for a session. No code or migration creates a profile automatically or reads/writes `public.profiles`; therefore the baseline creates only the directly evidenced `profiles.id -> auth.users.id` identity relation and deliberately does not invent profile columns or an auth trigger.

## Core schema evidence

### `public.stores`

`components/supabase-store-features.tsx` creates one store per signed-in user (`maybeSingle()` by `user_id`), inserts `user_id`, and reads/writes `store_name`, `username`, `description`, `avatar_url`, `cover_url`, `website_url`, `instagram_url`, `youtube_url`, `linkedin_url`, and `is_published`. Public storefront queries select by `username` and require `is_published`. Migration RPCs and policies also require `id`, `user_id`, and `is_published`. The baseline therefore includes those columns, UUID PK, Auth FK, unique `user_id` and `username`, and timestamps. Store read/write RLS is owner-scoped; public read is limited to published stores.

### `public.products`

Store management creates products with `store_id`, `name`, `slug`, `description`, `price`, `currency`, `product_type`, `thumbnail_url`, and `status`; reads and orders by `created_at`; public product pages query `slug` and `status = 'published'`. Commerce RPCs require UUID `id`, `store_id`, text `name`/`currency`/`status`, and numeric `price`; later policies require `store_id` ownership. Product pages resolve by slug without store scope, so `slug` must be unique globally for that existing lookup to be unambiguous. `price` is numeric in major currency units (code converts it to minor units by multiplying by 100); it is nullable in the UI. The 20261013 manual-order function filters `status = 'active'`, while the regular product UI and public checkout use `draft`/`published`. The baseline intentionally leaves status as text without a narrow check so it does not make either repository code path impossible; the discrepancy should be resolved in application/migration follow-up, not hidden by an invented enum/check.

Product reads are public only for published products belonging to published stores; creator mutations are authorized through the owning store. Product deletion uses `ON DELETE RESTRICT` on `store_id` to avoid silently removing catalog rows referenced by historical orders. Product-file metadata is separately created by existing migrations.

### Relationships and RLS

- `profiles.id` references `auth.users.id` with cascade; no signup trigger is evidenced.
- `stores.user_id` references `auth.users.id`; one store per user is required by current `maybeSingle()` assumptions.
- `products.store_id` references `stores.id`; each product belongs to one store.
- Owner RLS derives identity from `auth.uid()`; no client-supplied owner id is trusted for store/product updates.
- Public storefront reads require both a published store and a published product. Private order/payment/file data is not made public by the baseline.

## Storage findings

| Bucket | Evidence-derived settings | Access posture |
| --- | --- | --- |
| `creator-assets` | Image UI accepts PNG/JPEG/WEBP/GIF up to 10 MiB and calls `getPublicUrl`; object paths are `<avatars-or-covers>/<store UUID>/<auth user UUID>/<filename>`. | Public image reads are expected by current UI; authenticated writes/deletes must be scoped to the caller UUID in the third path segment. This is a deliberate public-media exception, not a private digital-file bucket. |
| `product-files` | UI accepts the exact document/archive MIME list in `components/product-file-manager.tsx`, up to 25 MiB; object path `<auth user UUID>/<product UUID>/<filename>`. Migration `20261227110000` sets private, 25 MiB, that MIME allowlist, checks and installs creator write policies, and exposes downloads only via server authorization/signed URLs. | Must remain private. The first migration says creator path policies already exist, so provision the private bucket and first-segment owner policies before the legacy `20261009000000` migration unless this is handled by an approved staging setup. The later security repair replaces/scopes policies more tightly. |
| `course-files` | Migration `20261027000000` creates it with `public=false`; resources are served only to course owners/enrolled users by RLS. No size/MIME cap is specified by application or that migration. | Private; preserve later migration policies. Do not add public reads. |

The exact product-file MIME list is recorded in `20261227110000_digital_commerce_security_repair.sql` and `components/product-file-manager.tsx`; keep them aligned. The app's image component also accepts the `product-files` bucket in its TypeScript prop, but product-file uploads use the dedicated private manager and the security repair controls that bucket. Do not make the bucket public to support images.

Storage provisioning order and non-secret SQL/policy details are in `STAGING-MIGRATION-EXECUTION-PLAN.md`. The baseline migration deliberately contains only relational core tables and policies; it does not duplicate later product-file/course bucket migrations or create a potentially broad Storage policy.

## Migration dependency findings

- `20261009000000` requires baseline products/stores and pre-provisioned `product-files` bucket policies; creates `product_files` and creator RLS.
- `20261011000000` requires stores/products for `orders`, `order_items`, ownership RLS, and update trigger.
- `20261013000000` adds manual order RPC; `20261014000000` adds payment/webhook tables and payment RPCs; `20261019000000` hardens those RPCs.
- `20261025000000` creates guest download tokens; courses (`20261026000000`) depend on orders/payments/auth; course linking and policies follow in `20261027000000`/`20261027100000`/`20261028000000`.
- Booking migrations (`20261116000000` through `20261125120000`) depend on stores/auth, and paid bookings also depend on orders/payments/webhook events. The later booking fixes are forward updates to functions/constraints/data.
- Creator memberships depend on stores/auth; platform subscription foundation additionally depends on stores, products, courses, booking services, and membership plans. Pricing, Razorpay test-mode, AI, growth, affiliate, collaboration, entitlement, admin, communications, and digital-commerce files then follow their timestamp order and prior-created objects.
- `20261227090000` is an explicit forward-only repair for `product_files`, but itself requires baseline products and stores. `20261227100000` requires the full commerce relations and storage objects. `20261227110000` explicitly requires those prerequisites plus Supabase Storage. The last security-abuse-controls migration depends on admin operations relations and rate-limit function.

The exact file sequence is enumerated in the execution plan. This is the repository's chronological execution order, not evidence that any file has run in staging. Some migrations contain non-idempotent DDL/data changes and forward-only repairs; do not blindly replay them against an unverified partially initialized project. First establish the target project, ledger state, schema inventory, and Storage policies using the read-only diagnostics.
