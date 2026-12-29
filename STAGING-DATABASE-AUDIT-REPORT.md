# JD CreatorHub — Staging Database Migration Audit

**Audit type:** repository review plus a user-run, read-only diagnostic script.  
**Requested staging project:** `jd-creatorhub-staging`  
**Staging project reference actually checked:** None. The environment did not provide authenticated dashboard inspection, and this task explicitly prohibits remote SQL execution.  
**As-of:** 2026-12-29  
**Repository source:** `supabase/migrations/` as present in the working branch.

## Executive result

The migration directory contains **38 SQL migrations**. The repository files and their SQL were inspected locally, in timestamp/filename order. No query was run against staging, no project was linked, and no staging setting or database was changed. Therefore **none of the 38 migrations can honestly be called applied, absent, or schema-verified in staging yet**; all 38 have individual status `Cannot be verified` below. Do not interpret filename presence, a migration-ledger row, or the requested project name as proof of application or correct objects.

The repository is **not a self-contained empty-database bootstrap**. In particular `products` and `stores` are referenced from the first migration onward and neither is created by any of these 38 files. `profiles` is also not created locally. A pre-existing Supabase auth/storage foundation and the application's baseline schema must be available before replaying these migrations. Do not manufacture those baseline objects or manually edit the migration ledger.

## Evidence boundaries

### Verified from repository files

- Exactly 38 `*.sql` files are present in `supabase/migrations/`; versions below were read from the actual sorted filenames.
- The local SQL defines `product_files`, `orders`, `order_items`, `payments`, and `download_tokens` in the files identified below.
- No local migration creates `public.products`, `public.stores`, or `public.profiles`; there is also no dedicated purchase-library table in this migration set. Customer purchase history/access is modeled with orders and order items unless a separate library is externally provisioned.
- `product_files` creation/repair appears in the initial migration and the later prerequisite-repair migration; digital-commerce migrations then extend its columns and Storage policies.
- Dependencies and potential blockers described here are static facts visible in local SQL, not observations of staging.

### Not verified from staging dashboard

Applied migration versions, missing/unexpected ledger entries, actual tables/columns/constraints/indexes/policies/functions/grants, Storage bucket configuration, and whether any deployment-specific baseline objects exist. These remain **unknown** until the owner runs the provided read-only SQL in the staging SQL Editor and reviews its result sets.

## Migration inventory and individual status

Status key: `Cannot be verified` means repository inspection alone cannot establish the migration's staging-ledger state or schema outcome. Every row has this status because no remote database was queried. The dependency note is a repository-level prerequisite, not a claim that staging lacks it.

| Version | Filename | Repository impact (objects/operations and notable dependencies) | Individual staging status |
|---|---|---|---|
| 20261009000000 | `20261009000000_create_product_files.sql` | Creates `product_files`, index, RLS and owner policies; requires external `products`, `stores`, `auth.uid()` and a compatible `product-files` Storage policy/bucket context. | Cannot be verified |
| 20261011000000 | `20261011000000_create_orders.sql` | Creates `orders`, `order_items`, indexes, RLS/policies and updated-at trigger; requires external `stores`, `products`. | Cannot be verified |
| 20261013000000 | `20261013000000_add_manual_order_creation.sql` | Adds `create_manual_order(jsonb)` RPC; relies on products/stores/orders/order_items and grants it to authenticated. | Cannot be verified |
| 20261014000000 | `20261014000000_add_razorpay_payments.sql` | Creates `payments`, webhook event ledger, payment/checkout RPCs and payment triggers; depends on orders/products/stores and Supabase roles. | Cannot be verified |
| 20261019000000 | `20261019000000_harden_razorpay_rpc_functions.sql` | Replaces payment RPC bodies and changes execute grants; requires the prior payment schema and function signatures. | Cannot be verified |
| 20261025000000 | `20261025000000_add_secure_download_tokens.sql` | Creates service-role-only `download_tokens` plus indexes and RLS; depends on orders/products. | Cannot be verified |
| 20261026000000 | `20261026000000_add_courses.sql` | Creates courses, sections, lessons, resources, enrollments, progress, certificates with FKs/indexes/RLS; depends on auth, orders, payments. | Cannot be verified |
| 20261027000000 | `20261027000000_link_course_products_and_storage.sql` | Adds course/product link, enrollment-grant RPC and `course-files` bucket/policies; depends on courses, products, orders, payments and Storage. | Cannot be verified |
| 20261027100000 | `20261027100000_fix_course_payment_and_storage_policies.sql` | Repairs enrollment FK/RPC and replaces course Storage policies; expects earlier course/storage objects. | Cannot be verified |
| 20261028000000 | `20261028000000_add_course_product_link_creator_policies.sql` | Adds owner management RLS/grants for course-product links; depends on course links, products, stores. | Cannot be verified |
| 20261116000000 | `20261116000000_add_bookings.sql` | Creates booking service, availability, block, booking and notification tables; `create_public_booking` RPC and policies; depends on stores/auth and extensions. | Cannot be verified |
| 20261117000000 | `20261117000000_repair_booking_slugs.sql` | Data repair for blank/duplicate booking slugs; depends on booking services. | Cannot be verified |
| 20261117010000 | `20261117010000_backfill_booking_availability.sql` | Inserts default weekday availability only where absent; depends on booking services/availability. | Cannot be verified |
| 20261117020000 | `20261117020000_fix_public_booking_validation.sql` | Replaces public booking RPC email validation and execute grants; depends on booking tables. | Cannot be verified |
| 20261117030000 | `20261117030000_fix_booking_email_constraint.sql` | Replaces booking email check constraint; depends on bookings. | Cannot be verified |
| 20261118000000 | `20261118000000_fix_public_booking_email_validation.sql` | Replaces booking RPC and constraint with corrected literal-dot validation; depends on booking schema and extension functions. | Cannot be verified |
| 20261118190000 | `20261118190000_fix_public_booking_token_generation.sql` | Replaces booking RPC with schema-qualified random token generation; depends on extensions schema and booking schema. | Cannot be verified |
| 20261119100000 | `20261119100000_booking_email_notifications.sql` | Extends booking notifications and adds queue/status triggers; depends on bookings/notifications and role grants. | Cannot be verified |
| 20261120120000 | `20261120120000_customer_booking_requests.sql` | Creates booking change requests, notification link/indexes, submit/decision RPCs; depends on booking services, bookings and notifications. | Cannot be verified |
| 20261121100000 | `20261121100000_creator_booking_availability.sql` | Adds booking interval behavior and replaces booking/change-request RPCs; depends on booking change requests and availability. | Cannot be verified |
| 20261125120000 | `20261125120000_paid_appointment_bookings.sql` | Adds booking payment state/price, booking payment attempts and payment RPCs; depends on booking schema, `payment_webhook_events`, pgcrypto/extensions. | Cannot be verified |
| 20261204120000 | `20261204120000_creator_memberships.sql` | Creates creator membership plans/enrollments, RLS, timestamp triggers and membership RPCs; depends on stores/auth. | Cannot be verified |
| 20261204130000 | `20261204130000_platform_subscription_foundation.sql` | Creates platform plans/subscriptions/billing/change-request tables, seed data, admin helper, triggers, storage quota/resource-limit functions; depends on stores/products/courses/bookings/membership and Storage schema. | Cannot be verified |
| 20261205110000 | `20261205110000_configure_platform_subscription_pricing_and_limits.sql` | Validates plan catalog and writes subscription pricing/limits; depends on seeded platform plan rows. | Cannot be verified |
| 20261205140000 | `20261205140000_platform_subscription_razorpay_test_mode.sql` | Adds test plan/checkout tables and payment lifecycle RPCs, indexes and grants; depends on platform subscription foundation and plan prices. | Cannot be verified |
| 20261209100000 | `20261209100000_create_ai_studio_generations.sql` | Creates append-only AI generation history with creator RLS; depends on auth users. | Cannot be verified |
| 20261209110000 | `20261209110000_ai_studio_atomic_usage_limits.sql` | Creates usage reservations and atomic reservation RPC; depends on auth users and advisory-lock support. | Cannot be verified |
| 20261225120000 | `20261225120000_creator_ai_assistant.sql` | Creates creator AI conversation/message tables, owner RLS and composite ownership FK; depends on auth users. | Cannot be verified |
| 20261225130000 | `20261225130000_creator_growth_automation.sql` | Creates campaign/template/segment/checkout/workflow/run/notification tables, RLS and workflow RPC; depends on auth users. | Cannot be verified |
| 20261225140000 | `20261225140000_creator_affiliate_marketplace.sql` | Creates affiliate, rate/link/click/commission/ledger/payout tables, alters orders, adds RLS and affiliate RPCs; depends on products, stores, orders, order_items, payments. | Cannot be verified |
| 20261225150000 | `20261225150000_creator_marketplace_collaboration.sql` | Creates marketplace profiles, collaboration, listing/request, messaging, reports/reviews tables and related RLS/triggers; depends on auth users and `is_platform_super_admin()`. | Cannot be verified |
| 20261225160000 | `20261225160000_subscription_entitlement_management.sql` | Extends subscription plan/billing schemas; creates entitlement/usage/audit tables and RPCs; depends on platform subscription migrations and auth. | Cannot be verified |
| 20261226100000 | `20261226100000_admin_operations_center.sql` | Creates admin audit/tickets/incidents/rate-limit tables and RPCs; depends on `is_platform_super_admin()` and `set_platform_subscription_updated_at()`. | Cannot be verified |
| 20261226110000 | `20261226110000_communications_center.sql` | Creates notifications/preferences/outbox/delivery/announcement/audit tables and capture triggers; calls `insert_platform_notification` and depends on growth/orders/messages/affiliate/subscription objects. | Cannot be verified |
| 20261227090000 | `20261227090000_repair_product_files_prerequisite.sql` | Forward-only product_files repair/validation, columns/constraints/policies; explicitly requires externally provisioned products/stores. | Cannot be verified |
| 20261227100000 | `20261227100000_digital_commerce_foundation.sql` | Adds customer ownership, license snapshots, digital product details/version history/download events, download authorization RPCs and private `product-files` bucket/policies; requires products/stores/orders/items/payments/tokens/product_files and Storage. | Cannot be verified |
| 20261227110000 | `20261227110000_digital_commerce_security_repair.sql` | Forward-only repair of commerce objects and guest/user download authorization/Storage policy scope; depends on all named commerce and Supabase Storage prerequisites. | Cannot be verified |
| 20261228110000 | `20261228110000_security_abuse_controls.sql` | Adds rate-limit index/revised RPC and audited admin ticket create/update RPCs; depends on admin operations center. | Cannot be verified |

## Baseline and object ownership findings

| Object | Local creator/owner | Statically observed prerequisite or issue |
|---|---|---|
| `public.products` | No migration in this 38-file directory creates it. | External baseline must provide at least the referenced fields (`id`, `store_id`, `name`, `price`, `currency`, `status`) and compatible key/ownership relationships. Exact actual types must be checked. |
| `public.stores` | No migration in this 38-file directory creates it. | External baseline must provide at least `id`, `user_id`, `is_published` and compatible product ownership; platform subscription migration adds an insert trigger on it. |
| `public.profiles` | No migration in this directory creates it or references it in these migration bodies. | If the application expects profiles, they must be provisioned outside this migration set; presence/type are unknown until diagnostics. |
| `public.orders` | `20261011000000_create_orders.sql` | Creation itself depends on externally provisioned stores/products. `customer_user_id` is added later by commerce foundation/security repair. |
| `public.order_items` | `20261011000000_create_orders.sql` | FK dependencies on orders and products; later receives `license_snapshot`. |
| `public.payments` | `20261014000000_add_razorpay_payments.sql` | Depends on orders and payment migration functions assume products/stores. |
| `public.download_tokens` | `20261025000000_add_secure_download_tokens.sql` | Depends on orders/products; intended service-role only. |
| `public.product_files` | Initial definition `20261009000000_create_product_files.sql`; later repair `20261227090000_repair_product_files_prerequisite.sql`; further extensions in digital-commerce migrations. | Original creation already requires external products/stores; repeated definitions are not equivalent to proof of successful repair. Inspect actual shape and constraints. |
| `creator-assets` Storage bucket | Not created in the 38 local migrations reviewed. | External dashboard/provisioning prerequisite; owner-path conventions are referenced by platform storage attribution. Public/private, size and MIME settings are unknown. |
| `product-files` Storage bucket | `20261227100000_digital_commerce_foundation.sql`; security repair handles/safeguards policies. | Must exist with private access; foundation sets private, 25 MiB cap and a MIME allowlist. Current staging settings remain unknown. |
| `course-files` Storage bucket | `20261027000000_link_course_products_and_storage.sql`. | Created as private in that migration; staging status unknown. |
| Auth and Storage schemas | Supabase-managed/external baseline. | `auth.users`, `auth.uid()`, `storage.buckets`, `storage.objects`, roles and extensions must exist and be accessible to the migration executor. |

## Static dependency graph and execution order

The repository's intended linear order is the ascending timestamp order in the inventory table. Material prerequisite edges include:

1. External Supabase baseline (auth/users, roles, `storage` schema, required extensions) and application baseline `stores` + `products` (and any expected `profiles`) must exist first.
2. `20261009000000` product files and `20261011000000` orders/order_items both require the external product/store schema. `20261013000000` follows orders; `20261014000000` follows orders and provides payment schema; `20261019000000` hardens those RPCs; `20261025000000` adds download tokens.
3. Courses: `20261026000000` → `20261027000000` → `20261027100000` → `20261028000000`.
4. Bookings: `20261116000000` → slug/availability/email/token repairs (`20261117000000`, `20261117010000`, `20261117020000`, `20261117030000`, `20261118000000`, `20261118190000`) → `20261119100000` notifications → `20261120120000` change requests → `20261121100000` interval/availability replacement → `20261125120000` payment lifecycle.
5. Creator membership `20261204120000` precedes subscription foundation `20261204130000`. Platform pricing `20261205110000` precedes checkout `20261205140000`; AI usage migration `20261209110000` follows AI generations `20261209100000`.
6. Creator AI, growth, affiliate, creator marketplace, entitlement management follow their timestamp order: `20261225120000` → `20261225130000` → `20261225140000` → `20261225150000` → `20261225160000`. Admin operations `20261226100000` precedes communications `20261226110000`, then security controls `20261228110000` follows admin operations.
7. Digital-commerce chain: `20261227090000_repair_product_files_prerequisite.sql` → `20261227100000_digital_commerce_foundation.sql` → `20261227110000_digital_commerce_security_repair.sql`. The repair migration itself says apply before the foundation; both depend on baseline and prior orders/payments/tokens/storage.

**Important:** This is an order for reviewing/applying the files on a database whose prerequisites and current state have first been verified. It is not an instruction to replay any migration on staging. Most files include non-idempotent `CREATE TABLE`, policy, constraint, or trigger operations; a previously applied/partially applied migration should not be blindly rerun. Use migration history and actual schema evidence, investigate mismatches, and have an authorized operator plan any repair separately.

## Structural concerns identified from repository files

- Empty-database execution cannot begin successfully with this migration directory alone: the first migration references `public.products` and later local SQL depends on both `products` and `stores`; neither is created here.
- Repeated `product_files` definitions exist in the initial migration and later repair/commerce files. The latter are purposeful forward repairs/extensions but do not make the original migration independently bootstrap-safe.
- `creator-assets` bucket provisioning is absent from the inspected migration set although later quota logic recognizes that bucket. Its external provisioning/settings are an explicit unknown.
- Several migrations contain data backfills, bucket upserts, and schema repairs. A repository-level dependency order does not prove they ran or that existing rows satisfy newly added constraints.
- Many later migrations refer to platform functions created earlier, triggers on external baseline tables, and Supabase-managed schemas. These prerequisites must be confirmed against the staging schema before interpreting any missing objects as a simple migration omission.
- A recorded version establishes only a ledger entry. It does not prove the migration's tables, policies, functions, grants or Storage configuration still match. Conversely, a present object does not prove which migration produced it.

## Diagnostic SQL and safe execution

The read-only file is [`supabase/diagnostics/staging_migration_audit.sql`](supabase/diagnostics/staging_migration_audit.sql). It consists of SELECT-based metadata/catalog inspections for history, relations, column shape, constraints/indexes, RLS/policies, function signatures/definitions and privileges, Storage buckets/policies, and digital commerce relationships.

1. Open the **`jd-creatorhub-staging`** Supabase project yourself and open its **SQL Editor**. Verify the project name/reference in the dashboard before running anything; do not use production.
2. Open the repository diagnostic file and paste it into the SQL Editor. Run query 1 first. It only checks whether `supabase_migrations.schema_migrations` is visible.
3. Run query 2 only if query 1 confirms the history relation exists. If it is absent, stop at that limitation; do not create it or infer migration state from filenames.
4. Run the remaining SELECT queries and save/export every result set for review. They are metadata inspection only; no rows of application/customer data are selected.
5. Compare `recorded_in_staging_history_schema_not_proven` versions with the structural findings. A ledger row is not independent schema verification. Resolve `unexpected_in_repository`, missing columns, incorrect policies/grants, absent functions, and bucket setting differences through a separate, reviewed change process—this diagnostic file never repairs them.

The script compares history versions to the 38 filenames embedded when it was prepared. Before execution, confirm the migration directory still has those same filenames; if it has changed, regenerate the expected-version list from the current repository rather than treating stale diagnostics as a current inventory.
