# JD CreatorHub — Staging Execution Approval

## Decision

**Do not run this chain against any database until the project identity and clean staging state are confirmed.** Static review supports running the prepared baseline and ordered migration chain on a genuinely new, empty staging project after the checks below. It does **not** establish that the connected remote project is empty, that its ref matches, or that any migration has been applied. No remote query or SQL was executed for this review.

This runbook supersedes the earlier manual-per-file execution plan: use the linked Supabase CLI migration workflow, not pasting each migration into the SQL Editor. CLI manages `supabase_migrations.schema_migrations`; do not create, alter, or populate it yourself. On a truly new project, the first `supabase db push` initializes its migration tracking and applies pending local migrations in timestamp order. If project/schema inspection shows pre-existing application objects or partial migration state, stop and have the history reconciled through the supported CLI workflow before pushing. A missing relation in one SQL Editor role does not prove the remote database is new; it can also mean the schema/table is not visible or the wrong project was inspected.

## Verified from repository files

- `20261008000000_create_core_baseline.sql` is a transaction containing `profiles`, `stores`, and `products`, their Auth/store foreign keys, UUID primary keys, unique constraints, indexes, `auth.uid()`-scoped RLS, and explicit role grants. It creates no Auth or Storage-managed objects. `profiles` has only an `id` FK and no local application caller or signup trigger was found.
- The baseline's public product read requires `status = 'published'` **and** a published store; store public reads require `is_published`. Product writes and reads for creators are through stores owned by `auth.uid()`. The baseline uses `IF NOT EXISTS`, so it is only safe when the target is confirmed empty or its exact existing definitions have been checked; it is not a schema repair tool.
- The product UI creates `draft` products and toggles between `draft` and `published`. Public listing and public checkout query `published`. `active` in the original manual-order RPC was inconsistent with all current product publishing code. The new final migration changes that RPC to accept only owned `published` products with a positive, non-null database price. It computes unit and line totals from the database price, pins an empty search path, and keeps execution limited to authenticated creators. No enum or status check constraint is added.
- `create_public_checkout_order` also derives the price from the database; the payment verification route verifies the provider signature, provider-captured status, amount, and currency before calling the server-only payment RPC. This is static code evidence, not a staging payment test.
- Upload paths from the current UI are `creator-assets`: `<avatars|covers|products>/<store UUID>/<auth user UUID>/<random filename>`; `product-files`: `<auth user UUID>/<product UUID>/<random filename>`. The new Storage prerequisite migration enforces those shapes and product/store ownership for writes. Creator assets are a public bucket because the UI stores and displays public image URLs; do not put deliverables there.
- `product-files` is private, has no object SELECT policy, and can be signed for download only after the server-side purchase/guest-token authorization RPC succeeds. The download API requests 60-second signed URLs only after authorization. `course-files` is created by `20261027000000_link_course_products_and_storage.sql` with `public=false`; its later policies scope reads to the course owner or qualifying enrolled user and writes to the owner. Do not add a public read policy to either private bucket.
- There are no `supabase/config.toml` or earlier migrations defining the core tables. The repository currently has 38 existing timestamped migrations. This reviewed chain adds a baseline, a storage prerequisite immediately after it, and a final manual-order fix, for 41 migrations total.

## Assumptions and unresolved blockers

1. Prior staging notes identify the intended name as `jd-creatorhub-staging`; a prior verification note lists project ref `jkqlpvdauuqlpxcridoc`. **Neither was verified during this review.** Confirm both through the Supabase project list and the staging project settings before linking. Never infer project identity from a label alone.
2. The earlier staging inspection reportedly found none of the core commerce tables and no visible migration ledger. This was not independently re-queried. The SQL Editor's missing-ledger error may be visibility or target mismatch.
3. CLI checks and remote application have not run. The Bash CLI probe was blocked by this environment's Supabase-integration guard; this does not say the user's local CLI is unavailable.
4. SQL files were statically inspected for the core baseline, storage prerequisites, status-dependent commerce functions, download authorization/storage controls, and dependencies. Static review is not equivalent to executing all migrations on a disposable staging database. Do not proceed if the dry-run, first migration, or any later step errors.
5. The browser-based Supabase project has to be staging-only and unused during migration application/validation. Razorpay must remain in Test Mode.

## Exact staging-only procedure

### A. Local setup and identity checks — do not affect the remote database

Run from the repository root, with the Supabase CLI installed and authenticated as an operator allowed to access staging. These commands only inspect or configure the local CLI unless explicitly marked remote below.

```sh
supabase --version
supabase projects list
```

Confirm the project entry is exactly `jd-creatorhub-staging` and record its project ref. Reconcile it against the prior note `jkqlpvdauuqlpxcridoc`; if they differ, stop and identify the correct staging ref. Confirm in the Supabase UI that it is not production, and record the displayed project name/ref. Never use a production ref in any command below.

The repo does not currently contain `supabase/config.toml`. Initialize local CLI config once, preserving all existing SQL files:

```sh
supabase init
```

Inspect the local diff immediately. If init proposes overwriting or changing any existing migration, do not accept it; preserve the migrations and resolve local CLI setup first. Then link only the verified staging project:

```sh
supabase link --project-ref <CONFIRMED_STAGING_PROJECT_REF>
```

`supabase link` stores local project linkage; it does not apply database migrations. Keep the ref substitution literal and verify it before continuing.

### B. Read-only staging prerequisites — remote reads only

1. In the project UI, verify its displayed name and ref again. Confirm it is an empty, newly created staging database, not merely that a role cannot see the migration ledger.
2. Review the existing SQL Editor report in `supabase/diagnostics/staging_migration_audit.sql`: run query 1 first. Only run query 2 if query 1 confirms the ledger is visible. Do not treat filename history as proof that schema objects match. Inspect the relation inventory, policies, Storage buckets and grants before proceeding.
3. Confirm none of the baseline `profiles`, `stores`, or `products` tables already exist; the baseline uses `CREATE TABLE IF NOT EXISTS`, which would otherwise silently retain an unknown schema. Confirm there is no pre-existing migration history or application data that would make this a partial-install repair.
4. Take a restorable staging backup/snapshot using the project’s supported backup facility. Confirm its completion and restore point before moving on. Do not reset or delete existing data to force the fresh-project path.
5. Check that the chain contains exactly the migration filenames in section D and that the dry run reports the expected pending chain. Do not use `migration repair` to force history.

### C. Preview and apply — remote staging database changes

First inspect CLI history and preview the exact pending set:

```sh
supabase migration list --linked
supabase db push --linked --dry-run
```

If history is absent on a verified new project, the read-only list may report no history or fail to find the table; that alone is not authorization to repair anything. Confirm again that the linked ref is the staging ref and the project has no app tables/data. The supported fresh-project initialization is the normal `db push` below, which initializes CLI migration tracking itself. If CLI reports an unexpected version, conflicting object, inaccessible project, or non-empty/partial schema, **stop** instead of using `migration repair`, manual ledger SQL, or the SQL Editor.

After the dry run lists the expected ordered migration chain and all staging-only checks pass, apply once:

```sh
supabase db push --linked
```

This is the one command that changes the **remote staging database**: it applies pending timestamped migrations in order and records them through the Supabase CLI. It includes the baseline, scoped Storage prerequisite policies, the existing migrations, and the final manual-order correction. Do not also paste these files into SQL Editor; that would bypass managed history and risk duplicate/partial changes. No production command belongs in this procedure.

### D. Exact migration order

The CLI orders by the timestamp prefix; the expected 41 files are:

1. `20261008000000_create_core_baseline.sql`
2. `20261008000001_provision_creator_and_product_storage.sql`
3. `20261009000000_create_product_files.sql`
4. `20261011000000_create_orders.sql`
5. `20261013000000_add_manual_order_creation.sql`
6. `20261014000000_add_razorpay_payments.sql`
7. `20261019000000_harden_razorpay_rpc_functions.sql`
8. `20261025000000_add_secure_download_tokens.sql`
9. `20261026000000_add_courses.sql`
10. `20261027000000_link_course_products_and_storage.sql`
11. `20261027100000_fix_course_payment_and_storage_policies.sql`
12. `20261028000000_add_course_product_link_creator_policies.sql`
13. `20261116000000_add_bookings.sql`
14. `20261117000000_repair_booking_slugs.sql`
15. `20261117010000_backfill_booking_availability.sql`
16. `20261117020000_fix_public_booking_validation.sql`
17. `20261117030000_fix_booking_email_constraint.sql`
18. `20261118000000_fix_public_booking_email_validation.sql`
19. `20261118190000_fix_public_booking_token_generation.sql`
20. `20261119100000_booking_email_notifications.sql`
21. `20261120120000_customer_booking_requests.sql`
22. `20261121100000_creator_booking_availability.sql`
23. `20261125120000_paid_appointment_bookings.sql`
24. `20261204120000_creator_memberships.sql`
25. `20261204130000_platform_subscription_foundation.sql`
26. `20261205110000_configure_platform_subscription_pricing_and_limits.sql`
27. `20261205140000_platform_subscription_razorpay_test_mode.sql`
28. `20261209100000_create_ai_studio_generations.sql`
29. `20261209110000_ai_studio_atomic_usage_limits.sql`
30. `20261225120000_creator_ai_assistant.sql`
31. `20261225130000_creator_growth_automation.sql`
32. `20261225140000_creator_affiliate_marketplace.sql`
33. `20261225150000_creator_marketplace_collaboration.sql`
34. `20261225160000_subscription_entitlement_management.sql`
35. `20261226100000_admin_operations_center.sql`
36. `20261226110000_communications_center.sql`
37. `20261227090000_repair_product_files_prerequisite.sql`
38. `20261227100000_digital_commerce_foundation.sql`
39. `20261227110000_digital_commerce_security_repair.sql`
40. `20261228110000_security_abuse_controls.sql`
41. `20261229120000_fix_manual_order_product_status.sql`

### E. Expected results and recovery

- Dry run: CLI reports all expected migrations pending in the order above on a clean project. If it does not, stop and investigate the target/history.
- Apply: each migration succeeds, and CLI records it. The baseline core tables exist; Storage buckets have expected privacy/configuration; final RPC `create_manual_order` accepts only published owned products at a positive database price. `course-files` is private. Any unexpected policy, missing dependency, or SQL error is a stop condition.
- If any migration fails: stop immediately; do not skip it, mark it applied/reverted, retry by pasting SQL, or continue to later files. Save the full CLI error. Re-run `supabase migration list --linked` and the read-only audit to determine which versions were recorded and what objects exist. Compare the failed file and surrounding migrations against the observed remote state. A file's transaction wrapper and the CLI's history are not grounds to assume every earlier statement was rolled back. Preserve the backup and have the partial state reviewed; proceed only with a deliberate forward repair and supported CLI history, never a handmade ledger.
- If the connection drops or the result is ambiguous, do not run push again until `migration list` and the remote audit establish which migrations succeeded.

### F. Post-migration verification — remote reads and staging-only tests

```sh
supabase migration list --linked
```

Verify every expected version through the CLI, then run the read-only queries in `supabase/diagnostics/staging_migration_audit.sql` in order (query 2 only if query 1 says the ledger relation is visible). Inspect full RLS predicates, grants, function definitions and execution privileges, relevant constraints/indexes, and each bucket's `public`, file-size and MIME settings; presence-only checks are insufficient. Confirm `creator-assets` is the only public bucket among these three and is limited to intended image media. Confirm `product-files` and `course-files` are private and no anon/authenticated Storage SELECT policy can read them directly. Confirm creator writes are restricted to the owner and product-file signed URLs are only issued after successful purchase/token authorization.

In staging only, with test accounts and Razorpay Test Mode, test: draft creation; creator publish/unpublish; anonymous storefront listing of published products only; rejection of draft checkout/manual order; manual-order total derived from the stored product price; payment amount/currency verification; allowed signed download after captured payment; rejected download without an eligible captured purchase. Do not use production credentials or Live Mode.

## References

- Supabase database migrations guide: https://supabase.com/docs/guides/deployment/database-migrations
- Supabase CLI `db push`: https://supabase.com/docs/reference/cli/supabase-db-push
- Supabase CLI `migration list`: https://supabase.com/docs/reference/cli/supabase-migration-list
