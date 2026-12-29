# JD CreatorHub — Staging Migration Verification

## Scope and findings

Static inspection of all local migration files in filename/timestamp order found **38** `.sql` files with unique timestamp prefixes. No SQL, migration, migration-ledger query, reset, or remote schema inspection was performed. The connected Supabase schema lookup errored, and staging-project inspection was deliberately limited to metadata.

**Blocking prerequisite:** the local chain begins with `product_files` and `orders`, both referencing `public.products` and `public.stores`. No local migration creates baseline `public.products`, `public.stores`, or the Supabase-managed `auth.users` schema. An authorized operator must inspect how those baseline objects are provisioned in staging. `20261227090000_repair_product_files_prerequisite.sql` only repairs/validates `product_files` after `products` and `stores` exist; it is not a baseline migration.

**Remote state is unknown:** the Supabase MCP context did not provide staging schema/migration data, and no staging migration registry was queried. Do not assume local history matches staging. Existing repository notes describe historical ledger drift; they are not evidence about the staging project.

## Ordered local migration inventory

| # | Timestamped file | Main dependency/role | Review note |
| ---: | --- | --- | --- |
| 1 | `20261009000000_create_product_files.sql` | `public.products`, `public.stores`, `auth.uid()` | Requires externally provisioned product/store baseline; creates owner-scoped file metadata. |
| 2 | `20261011000000_create_orders.sql` | `public.stores`, `public.products` | Creates orders/items and creator policies; no customer checkout insert at this stage. |
| 3 | `20261013000000_add_manual_order_creation.sql` | Orders, products, stores | Adds manual/server order behavior; compare current definitions/grants before applying. |
| 4 | `20261014000000_add_razorpay_payments.sql` | Orders, products, stores, Supabase Auth/Storage | Adds payments, webhook event deduplication, checkout and payment RPCs. |
| 5 | `20261019000000_harden_razorpay_rpc_functions.sql` | Payment/order RPCs | Replaces/hardens payment functions; review current signatures and grants. |
| 6 | `20261025000000_add_secure_download_tokens.sql` | Orders, products, Supabase Auth | Creates service-role-only hashed download capabilities. |
| 7 | `20261026000000_add_courses.sql` | `auth.users` | Creates courses, lessons, enrollments, progress and certificates. |
| 8 | `20261027000000_link_course_products_and_storage.sql` | Courses, products, orders, payments, Storage | Links course products; creates private `course-files` bucket/policies and enrollment RPC. |
| 9 | `20261027100000_fix_course_payment_and_storage_policies.sql` | Course/payment/storage objects | Revises payment and Storage policies; inspect existing policies first. |
| 10 | `20261028000000_add_course_product_link_creator_policies.sql` | Course/product link | Adds creator-management policy; depends on earlier link table. |
| 11 | `20261116000000_add_bookings.sql` | Stores/users, Supabase Auth | Creates booking services, availability, blocked dates, bookings and notifications. |
| 12 | `20261117000000_repair_booking_slugs.sql` | Booking services | Data repair; inspect existing rows and retry behavior before approval. |
| 13 | `20261117010000_backfill_booking_availability.sql` | Booking services/availability | Data backfill; check existing rows and rerun behavior. |
| 14 | `20261117020000_fix_public_booking_validation.sql` | Booking schema/RPCs | Revises public booking validation. |
| 15 | `20261117030000_fix_booking_email_constraint.sql` | Booking email columns/constraints | Revises email constraint; compare current definition. |
| 16 | `20261118000000_fix_public_booking_email_validation.sql` | Booking validation | Revises email validation logic. |
| 17 | `20261118190000_fix_public_booking_token_generation.sql` | Booking token generation | Replaces token generation; review uniqueness/collision behavior. |
| 18 | `20261119100000_booking_email_notifications.sql` | Bookings/notifications | Adds booking email notification schema/functions. |
| 19 | `20261120120000_customer_booking_requests.sql` | Bookings/users | Adds customer booking-change requests. |
| 20 | `20261121100000_creator_booking_availability.sql` | Booking availability | Adds creator-controlled availability behavior. |
| 21 | `20261125120000_paid_appointment_bookings.sql` | Bookings, payments, Razorpay | Adds booking payment records and confirmation RPCs; app requires Test Mode. |
| 22 | `20261204120000_creator_memberships.sql` | Stores/users | Adds creator membership plans and memberships. |
| 23 | `20261204130000_platform_subscription_foundation.sql` | `auth.users`, `public.stores` | Creates platform plans/subscriptions/billing/change requests; seeds plans and store trigger. |
| 24 | `20261205110000_configure_platform_subscription_pricing_and_limits.sql` | Subscription foundation | Extends plan config/limits; inspect seeded plan state. |
| 25 | `20261205140000_platform_subscription_razorpay_test_mode.sql` | Subscription foundation/payment functions | Adds Test Mode plan/checkout/payment-sync RPCs and resource limits. |
| 26 | `20261209100000_create_ai_studio_generations.sql` | `auth.users` | Creates AI Studio generation history. |
| 27 | `20261209110000_ai_studio_atomic_usage_limits.sql` | AI Studio generations | Adds atomic usage reservations and server-only RPC. |
| 28 | `20261225120000_creator_ai_assistant.sql` | `auth.users` | Creates creator conversations/messages with ownership constraints. |
| 29 | `20261225130000_creator_growth_automation.sql` | Stores/users, order/customer data | Creates campaigns, segments, workflows and automation RPC. |
| 30 | `20261225140000_creator_affiliate_marketplace.sql` | Stores/products/orders/payments/Auth | Creates affiliate programs, clicks, commissions, payout ledger/RPCs. |
| 31 | `20261225150000_creator_marketplace_collaboration.sql` | `auth.users`, conversations, Storage | Creates marketplace/collaboration objects and private `creator-private-attachments` bucket. |
| 32 | `20261225160000_subscription_entitlement_management.sql` | Subscription foundation, stores, Storage, products, courses/bookings | Extends billing/entitlements, updates/seeds plans and adds resource/storage enforcement; broad dependencies require preflight. |
| 33 | `20261226100000_admin_operations_center.sql` | Platform admin helper/Auth | Creates tickets, incidents, audit logs and initial rate-limit RPC. |
| 34 | `20261226110000_communications_center.sql` | Admin, growth/order/marketplace/subscription tables | Creates notifications, email outbox/logs, announcements and audit functions. |
| 35 | `20261227090000_repair_product_files_prerequisite.sql` | Existing products/stores and possible legacy product_files | Forward repair/validation; fails on missing baseline or invalid existing rows. Do not replay blindly. |
| 36 | `20261227100000_digital_commerce_foundation.sql` | Orders/items/payments/products/stores/product files/download tokens/Storage | Adds customer linking, digital product details, file history and download authorization; all listed objects must exist. |
| 37 | `20261227110000_digital_commerce_security_repair.sql` | Digital commerce objects, `auth.users`, Storage | Guarded security repair; validates prerequisites/policies and creates private `product-files` bucket/policies. Stop on unsafe/unscoped policies or data mismatch. |
| 38 | `20261228110000_security_abuse_controls.sql` | Admin rate-limit table, tickets, audit logs | Replaces `consume_platform_admin_rate_limit` and adds atomic ticket/audit RPCs; same function signature is initially defined in #33. |

## Dependency and conflict scan

- No duplicate filename timestamp prefixes were found. Timestamp gaps do not by themselves prove missing migrations.
- The local chain does **not** provide base `products`/`stores` or Supabase-managed `auth.users`. These are hard preflight dependencies.
- `20261227090000` and `20261227110000` are explicit repairs, not substitutes for a clean baseline. The latter aborts if prerequisites are missing or Storage policies appear unsafe.
- `consume_platform_admin_rate_limit` is initially defined in #33 and replaced by #38. This is an ordered function replacement; verify final signature and execution grants after the later migration.
- Local migrations create Storage buckets `course-files`, `creator-private-attachments`, and `product-files`. `creator-assets` is referenced by subscription storage-quota logic but no local migration creates it; verify its separate provisioning dependency and policies. Confirm actual bucket privacy, MIME/size settings, and every object policy. A migration file alone does not prove deployed policy state.
- The chain includes data backfills, `CREATE OR REPLACE` functions, constraints, policy changes and guarded repairs. Compare current objects, function definitions/grants, triggers, RLS, Storage policies, and data assumptions before applying.
- This static review cannot prove semantic compatibility with staging or absence of runtime SQL errors. No staging schema, migration registry, grants, RLS, or Storage audit has been claimed.

## Staging-only operator checklist

Before executing anything:

- [ ] Verify the target project reference is `jkqlpvdauuqlpxcridoc`; confirm it is not Production.
- [ ] Read the staging migration registry and schema. Record applied versions and exact definitions for baseline products, stores, profiles (if present), orders, order items, payments, product files, download tokens and relevant RPCs.
- [ ] Confirm the provisioning source for baseline `products` and `stores`; inspect required columns, constraints, grants and RLS. The local chain does not create them.
- [ ] Compare every listed local version with staging. Resolve drift deliberately; do not infer current state from old audit notes.
- [ ] Review each candidate file’s prerequisites, existing objects, function replacement/grants, data updates, policy drops/creates, bucket privacy and retry/idempotency behavior.
- [ ] Produce an approved staging-only sequence with rollback/backup considerations. Do not reset or delete staging data to force a clean state.
- [ ] Apply only individually approved migrations through the established migration workflow, one at a time. Record the exact version/result and verify expected objects after each. Stop immediately on any error or unexpected state.
- [ ] After approved migrations, verify checkout/payment and booking RPCs, subscriptions, secure-download authorization, rate-limit RPC, RLS/grants and private Storage behavior.
- [ ] Test checkout, signed/duplicate webhook and protected download only with staging test data and Razorpay Test Mode.

This checklist is not approval to apply SQL or a migration execution script.
