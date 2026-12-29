# JD CreatorHub staging migration execution plan

> **Superseded:** Use `STAGING-EXECUTION-APPROVAL.md` for the current reviewed chain and supported Supabase CLI procedure. This earlier operator plan predates the baseline, scoped Storage prerequisite, and manual-order correction; do not execute its manual SQL Editor sequence.

## Safety gate

This is an operator plan only. No remote SQL was executed and staging has not been modified. Before applying anything, confirm the target is exactly `jd-creatorhub-staging` (never production), inspect the read-only report in `supabase/diagnostics/staging_migration_audit.sql`, check every statement in the Supabase project dashboard, and take/confirm a restorable staging backup. The user-reported absent `supabase_migrations.schema_migrations` ledger prevents reliable comparison of applied migration versions. Do **not** create that table, mark migrations applied manually, or apply this sequence until the Supabase CLI/dashboard explains the missing ledger and establishes the correct history strategy. A missing relation is not enough evidence to infer the reason.

The baseline filename `20261008000000_create_core_baseline.sql` is unique in this repository and sorts before the first dependent migration `20261009000000_create_product_files.sql`. It creates only the core `profiles`, `stores`, and `products` schema missing from this migration set. It does not create or touch migration history.

## Required safe initialization order

1. **Read-only preflight:** Run query 1 of `supabase/diagnostics/staging_migration_audit.sql`. If no ledger is visible, stop and resolve through the Supabase project/CLI's supported migration-history workflow; do not execute the diagnostic's conditional ledger query 2.
2. **Storage pre-provision:** Configure the three buckets and policies below. In particular, the first migration assumes existing `product-files` creator policies; later security repair hardens them. Keep `product-files` and `course-files` private.
3. **Apply baseline:** `supabase/migrations/20261008000000_create_core_baseline.sql`.
4. Apply each repository migration, strictly in the ordered list below (numbers in list are just for readability; versions are the migration filename prefixes). Stop immediately on any error; do not skip or mark it applied.
5. **Verify:** Run the remaining read-only audit queries only after a supported ledger is visible. Inspect complete columns, constraints, RLS predicates, RPC grants/definitions, relationships, and bucket properties—not just object presence. Resolve any missing/extra history before calling staging ready.

### Existing migrations in execution order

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
38. `20261228110000_security_abuse_controls.sql`

## Storage staging setup

- `creator-assets`: public bucket because current store UI displays uploaded avatar/cover assets using `getPublicUrl`. Set max object size to 10 MiB and allow only `image/png`, `image/jpeg`, `image/webp`, `image/gif`. Permit authenticated INSERT/UPDATE/DELETE only when `bucket_id = 'creator-assets'` and the third folder component of the object name equals `(select auth.uid())::text`. The uploaded path shape is `<avatars-or-covers>/<store UUID>/<user UUID>/<file>`. Public reads expose images by design; never put digital deliverables here.
- `product-files`: private bucket; 25 MiB limit; exactly the MIME allowlist installed in `20261227110000_digital_commerce_security_repair.sql`. Before migration 1, create only owner-scoped policies for paths `<auth.uid()>/<product UUID>/<filename>` (bucket ID included in every predicate); don't create public read policies. The final security-repair migration validates/removes unsafe policies and installs the stronger product-ownership-aware write policies. Downloads are issued by server-side authorization and short-lived signed URLs, not direct public reads.
- `course-files`: private bucket. The existing `20261027000000_link_course_products_and_storage.sql` provisions it with `public=false` and adds policies; do not add public access. No stricter size or MIME values are supported by current repository evidence, so do not invent those restrictions.

If the staging project already has any policies, inspect their full `qual` and `with_check` predicates before adding anything. Never leave a broad `storage.objects` SELECT policy that can match private product/course buckets. Existing `20261227110000` deliberately aborts on unscoped or combined unsafe policies.

## Known migration/application checks before execution

- `20261013000000_add_manual_order_creation.sql` selects products with `status = 'active'`, while the current product UI writes `draft` and public checkout requires `published`. The baseline does not hide this conflict with an invented status check. Validate/fix this discrepancy through a separate reviewed migration or application change before relying on manual order creation.
- `20261009000000_create_product_files.sql` comments that product-files Storage policies already authorize the first UUID path segment; the repository does not supply those legacy policies until the later security repair. That is why a minimal, private, owner-scoped prerequisite policy is required before applying the chronological migration list.
- `20261227090000_repair_product_files_prerequisite.sql` is forward-only and must run after the original product_files migration in the chronological history. It requires products/stores and fails closed on malformed legacy data.
- The 38 migrations do not create `profiles`, `stores`, or `products`; only the baseline does. They do rely on Supabase-managed `auth.users`, `auth.uid()`, `storage.buckets`, and `storage.objects`.
- No profile-creation trigger is present in signup or migrations. Do not add one based on convention; signup writes Auth metadata only.
- The staging schema is not declared ready until migrations have actually been applied by the supported process and the post-apply read-only audit confirms object shape, policies, relationships, functions and buckets.
