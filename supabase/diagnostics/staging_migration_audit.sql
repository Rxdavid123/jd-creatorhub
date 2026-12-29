-- JD CreatorHub staging audit. Run only in the jd-creatorhub-staging SQL Editor.
-- All executable statements below are SELECT-only metadata inspection.
-- No remote database was queried while preparing this file.
-- Run query 1 first. Run query 2 only if query 1 confirms the ledger relation exists.

-- 1. Migration ledger presence; this query is safe even when the ledger is absent.
SELECT
  'supabase_migrations.schema_migrations' AS ledger,
  to_regclass('supabase_migrations.schema_migrations') IS NOT NULL AS exists_in_current_database,
  CASE WHEN to_regclass('supabase_migrations.schema_migrations') IS NULL
    THEN 'Cannot compare applied versions: migration ledger is absent or not visible to this role.'
    ELSE 'Ledger relation is visible; run query 2.' END AS result;

-- 2. Conditional: run only when query 1 returns exists_in_current_database = true.
-- Compares repository filenames, not file contents, to the Supabase CLI history table.
WITH expected(version, filename) AS (
  VALUES
    ('20261008000000','20261008000000_create_core_baseline.sql'),
    ('20261008000001','20261008000001_provision_creator_and_product_storage.sql'),
    ('20261009000000','20261009000000_create_product_files.sql'),
    ('20261011000000','20261011000000_create_orders.sql'),
    ('20261013000000','20261013000000_add_manual_order_creation.sql'),
    ('20261014000000','20261014000000_add_razorpay_payments.sql'),
    ('20261019000000','20261019000000_harden_razorpay_rpc_functions.sql'),
    ('20261025000000','20261025000000_add_secure_download_tokens.sql'),
    ('20261026000000','20261026000000_add_courses.sql'),
    ('20261027000000','20261027000000_link_course_products_and_storage.sql'),
    ('20261027100000','20261027100000_fix_course_payment_and_storage_policies.sql'),
    ('20261028000000','20261028000000_add_course_product_link_creator_policies.sql'),
    ('20261116000000','20261116000000_add_bookings.sql'),
    ('20261117000000','20261117000000_repair_booking_slugs.sql'),
    ('20261117010000','20261117010000_backfill_booking_availability.sql'),
    ('20261117020000','20261117020000_fix_public_booking_validation.sql'),
    ('20261117030000','20261117030000_fix_booking_email_constraint.sql'),
    ('20261118000000','20261118000000_fix_public_booking_email_validation.sql'),
    ('20261118190000','20261118190000_fix_public_booking_token_generation.sql'),
    ('20261119100000','20261119100000_booking_email_notifications.sql'),
    ('20261120120000','20261120120000_customer_booking_requests.sql'),
    ('20261121100000','20261121100000_creator_booking_availability.sql'),
    ('20261125120000','20261125120000_paid_appointment_bookings.sql'),
    ('20261204120000','20261204120000_creator_memberships.sql'),
    ('20261204130000','20261204130000_platform_subscription_foundation.sql'),
    ('20261205110000','20261205110000_configure_platform_subscription_pricing_and_limits.sql'),
    ('20261205140000','20261205140000_platform_subscription_razorpay_test_mode.sql'),
    ('20261209100000','20261209100000_create_ai_studio_generations.sql'),
    ('20261209110000','20261209110000_ai_studio_atomic_usage_limits.sql'),
    ('20261225120000','20261225120000_creator_ai_assistant.sql'),
    ('20261225130000','20261225130000_creator_growth_automation.sql'),
    ('20261225140000','20261225140000_creator_affiliate_marketplace.sql'),
    ('20261225150000','20261225150000_creator_marketplace_collaboration.sql'),
    ('20261225160000','20261225160000_subscription_entitlement_management.sql'),
    ('20261226100000','20261226100000_admin_operations_center.sql'),
    ('20261226110000','20261226110000_communications_center.sql'),
    ('20261227090000','20261227090000_repair_product_files_prerequisite.sql'),
    ('20261227100000','20261227100000_digital_commerce_foundation.sql'),
    ('20261227110000','20261227110000_digital_commerce_security_repair.sql'),
    ('20261228110000','20261228110000_security_abuse_controls.sql'),
    ('20261229120000','20261229120000_fix_manual_order_product_status.sql')
), recorded AS (
  SELECT version::text AS version
  FROM supabase_migrations.schema_migrations
)
SELECT 'expected_repository_version' AS finding, e.version, e.filename, 'missing_from_staging_history' AS status
FROM expected e LEFT JOIN recorded r USING (version)
WHERE r.version IS NULL
UNION ALL
SELECT 'staging_history_version', r.version, NULL, 'unexpected_in_repository'
FROM recorded r LEFT JOIN expected e USING (version)
WHERE e.version IS NULL
UNION ALL
SELECT 'expected_repository_version', e.version, e.filename, 'recorded_in_staging_history_schema_not_proven'
FROM expected e JOIN recorded r USING (version)
ORDER BY 1, 2;

-- 3. Required and baseline relations, including relations not defined by this migration set.
WITH expected(table_schema, table_name, origin) AS (
  VALUES
    ('public','profiles','external baseline; no local migration creates it'),
    ('public','products','external baseline; no local migration creates it'),
    ('public','stores','external baseline; no local migration creates it'),
    ('public','product_files','local 20261009000000; prerequisite repair 20261227090000'),
    ('public','orders','local 20261011000000'),('public','order_items','local 20261011000000'),
    ('public','payments','local 20261014000000'),('public','payment_webhook_events','local 20261014000000'),
    ('public','download_tokens','local 20261025000000'),
    ('public','courses','local 20261026000000'),('public','course_sections','local 20261026000000'),
    ('public','course_lessons','local 20261026000000'),('public','course_resources','local 20261026000000'),
    ('public','course_enrollments','local 20261026000000'),('public','course_lesson_progress','local 20261026000000'),
    ('public','course_certificates','local 20261026000000'),('public','course_product_links','local 20261027000000'),
    ('public','booking_services','local 20261116000000'),('public','booking_availability','local 20261116000000'),
    ('public','booking_blocked_dates','local 20261116000000'),('public','booking_time_blocks','local 20261116000000'),
    ('public','bookings','local 20261116000000'),('public','booking_notifications','local 20261116000000'),
    ('public','booking_change_requests','local 20261120120000'),('public','booking_payments','local 20261125120000'),
    ('public','creator_membership_plans','local 20261204120000'),('public','creator_memberships','local 20261204120000'),
    ('public','platform_subscription_plans','local 20261204130000'),('public','platform_subscriptions','local 20261204130000'),
    ('public','platform_billing_records','local 20261204130000'),('public','platform_subscription_change_requests','local 20261204130000'),
    ('public','platform_subscription_checkout_attempts','local 20261205140000'),('public','ai_studio_generations','local 20261209100000'),
    ('public','ai_studio_usage_reservations','local 20261209110000'),('public','creator_ai_conversations','local 20261225120000'),
    ('public','creator_ai_messages','local 20261225120000'),('public','creator_growth_campaigns','local 20261225130000'),
    ('public','creator_affiliate_programs','local 20261225140000'),('public','creator_marketplace_profiles','local 20261225150000'),
    ('public','platform_subscription_plan_versions','local 20261225160000'),('public','platform_admin_tickets','local 20261226100000'),
    ('public','platform_notifications','local 20261226110000'),('public','platform_email_outbox','local 20261226110000'),
    ('public','digital_product_details','local 20261227100000'),('public','product_file_version_history','local 20261227100000'),
    ('public','digital_product_download_events','local 20261227100000'),
    ('public','creator_growth_email_templates','local 20261225130000'),('public','creator_growth_segments','local 20261225130000'),
    ('public','creator_growth_abandoned_checkouts','local 20261225130000'),('public','creator_growth_workflows','local 20261225130000'),
    ('public','creator_growth_workflow_runs','local 20261225130000'),('public','creator_growth_notifications','local 20261225130000'),
    ('public','creator_affiliates','local 20261225140000'),('public','creator_affiliate_product_rates','local 20261225140000'),
    ('public','creator_affiliate_links','local 20261225140000'),('public','creator_affiliate_clicks','local 20261225140000'),
    ('public','creator_affiliate_commissions','local 20261225140000'),('public','creator_affiliate_ledger','local 20261225140000'),
    ('public','creator_affiliate_payout_requests','local 20261225140000'),('public','creator_affiliate_payout_audit','local 20261225140000'),
    ('public','creator_collaborations','local 20261225150000'),('public','creator_collaboration_events','local 20261225150000'),
    ('public','creator_service_listings','local 20261225150000'),('public','creator_service_requests','local 20261225150000'),
    ('public','creator_service_request_events','local 20261225150000'),('public','creator_conversations','local 20261225150000'),
    ('public','creator_messages','local 20261225150000'),('public','creator_marketplace_reports','local 20261225150000'),('public','creator_reviews','local 20261225150000'),
    ('public','platform_subscription_audit','local 20261225160000'),
    ('public','platform_entitlement_overrides','local 20261225160000'),('public','platform_usage_events','local 20261225160000'),
    ('public','platform_usage_monthly','local 20261225160000'),('public','platform_billing_profiles','local 20261225160000'),
    ('public','platform_admin_audit_logs','local 20261226100000'),
    ('public','platform_admin_incidents','local 20261226100000'),('public','platform_admin_rate_limits','local 20261226100000'),
    ('public','platform_notification_preferences','local 20261226110000'),
    ('public','platform_email_delivery_logs','local 20261226110000'),
    ('public','platform_announcements','local 20261226110000'),('public','platform_announcement_recipients','local 20261226110000'),
    ('public','platform_communications_audit','local 20261226110000')
)
SELECT e.table_schema, e.table_name, e.origin,
       (c.table_name IS NOT NULL) AS exists_in_staging,
       c.table_type
FROM expected e
LEFT JOIN information_schema.tables c
  ON c.table_schema=e.table_schema AND c.table_name=e.table_name
ORDER BY e.table_schema, e.table_name;

-- 4. Key column shape check. Types are reported exactly as PostgreSQL exposes them.
WITH expected(table_name, column_name, expected_type) AS (
  VALUES
    ('products','id','uuid'),('products','store_id','uuid'),('products','name','text'),('products','price','numeric'),('products','currency','text'),('products','status','text'),
    ('stores','id','uuid'),('stores','user_id','uuid'),('stores','is_published','boolean'),
    ('profiles','id','uuid'),
    ('product_files','id','uuid'),('product_files','product_id','uuid'),('product_files','storage_path','text'),('product_files','original_filename','text'),('product_files','mime_type','text'),('product_files','file_size_bytes','bigint'),('product_files','version_number','integer'),('product_files','is_current','boolean'),
    ('orders','id','uuid'),('orders','store_id','uuid'),('orders','customer_user_id','uuid'),('orders','status','text'),('orders','currency','text'),('orders','subtotal_minor','bigint'),('orders','total_minor','bigint'),('orders','created_at','timestamp with time zone'),
    ('order_items','id','uuid'),('order_items','order_id','uuid'),('order_items','product_id','uuid'),('order_items','quantity','integer'),('order_items','unit_price_minor','bigint'),('order_items','line_total_minor','bigint'),('order_items','license_snapshot','jsonb'),
    ('payments','id','uuid'),('payments','order_id','uuid'),('payments','provider_order_id','text'),('payments','provider_payment_id','text'),('payments','amount_minor','bigint'),('payments','currency','text'),('payments','status','text'),
    ('download_tokens','id','uuid'),('download_tokens','token_hash','text'),('download_tokens','order_id','uuid'),('download_tokens','product_id','uuid'),('download_tokens','expires_at','timestamp with time zone'),('download_tokens','revoked_at','timestamp with time zone'),
    ('digital_product_details','product_id','uuid'),('digital_product_details','license_type','text'),('digital_product_details','download_expiry_days','integer'),
    ('digital_product_download_events','order_id','uuid'),('digital_product_download_events','file_id','uuid'),('digital_product_download_events','customer_user_id','uuid'),('digital_product_download_events','download_token_id','uuid')
)
SELECT e.table_name, e.column_name, e.expected_type,
       c.data_type AS actual_type, c.udt_name AS actual_udt_name,
       CASE WHEN c.column_name IS NULL THEN 'missing'
            WHEN c.data_type=e.expected_type THEN 'type_matches'
            ELSE 'type_mismatch' END AS status,
       c.is_nullable, c.column_default
FROM expected e
LEFT JOIN information_schema.columns c
  ON c.table_schema='public' AND c.table_name=e.table_name AND c.column_name=e.column_name
ORDER BY e.table_name, e.column_name;

-- 5. Full columns and constraints for the commerce baseline and digital product relations.
SELECT c.table_schema, c.table_name, c.ordinal_position, c.column_name, c.data_type,
       c.udt_name, c.is_nullable, c.column_default
FROM information_schema.columns c
WHERE c.table_schema='public'
ORDER BY c.table_name, c.ordinal_position;

SELECT n.nspname AS schema_name, t.relname AS table_name, con.conname AS constraint_name,
       con.contype AS constraint_type, pg_catalog.pg_get_constraintdef(con.oid, true) AS definition
FROM pg_catalog.pg_constraint con
JOIN pg_catalog.pg_class t ON t.oid=con.conrelid
JOIN pg_catalog.pg_namespace n ON n.oid=t.relnamespace
WHERE n.nspname='public'
ORDER BY t.relname, con.contype, con.conname;

SELECT schemaname, tablename, indexname, indexdef
FROM pg_catalog.pg_indexes
WHERE schemaname='public'
ORDER BY tablename, indexname;

-- 6. RLS state, table policies, command and policy roles; broad policy flags are review prompts.
SELECT n.nspname AS schema_name, c.relname AS table_name,
       c.relrowsecurity AS rls_enabled, c.relforcerowsecurity AS rls_forced
FROM pg_catalog.pg_class c
JOIN pg_catalog.pg_namespace n ON n.oid=c.relnamespace
WHERE n.nspname='public' AND c.relkind IN ('r','p')
ORDER BY c.relname;

SELECT schemaname, tablename, policyname, permissive, roles, cmd, qual, with_check,
       CASE WHEN coalesce(qual,'') IN ('true','(true)') OR coalesce(with_check,'') IN ('true','(true)') THEN 'review_unconditional_predicate' ELSE 'inspect_predicate' END AS review_flag
FROM pg_catalog.pg_policies
WHERE schemaname='public' OR (schemaname='storage' AND tablename='objects')
ORDER BY schemaname, tablename, policyname;

-- 7. Expected policy-name presence. Presence is a coarse check; query 6 exposes full predicates for review.
WITH expected(schemaname, tablename, policyname) AS (
  VALUES
    ('public','product_files','product_files_owner_select'),('public','product_files','product_files_owner_insert'),('public','product_files','product_files_owner_update'),('public','product_files','product_files_owner_delete'),
    ('public','orders','orders_owner_select'),('public','order_items','order_items_owner_select'),('public','payments','payments_owner_select'),
    ('public','digital_product_details','digital_details_public_or_owner_read'),('public','digital_product_details','digital_details_owner_insert'),('public','digital_product_details','digital_details_owner_update'),('public','digital_product_details','digital_details_owner_delete'),
    ('storage','objects','product_files_creator_insert'),('storage','objects','product_files_creator_update'),('storage','objects','product_files_creator_delete'),
    ('storage','objects','course_files_declared_read'),('storage','objects','course_files_declared_insert'),('storage','objects','course_files_declared_update'),('storage','objects','course_files_declared_delete')
)
SELECT e.schemaname, e.tablename, e.policyname,
       (p.policyname IS NOT NULL) AS expected_policy_name_present,
       CASE WHEN p.policyname IS NULL THEN 'missing_name_or_different_local_policy_name' ELSE 'present_review_qual_and_with_check' END AS status
FROM expected e
LEFT JOIN pg_catalog.pg_policies p
  ON p.schemaname=e.schemaname AND p.tablename=e.tablename AND p.policyname=e.policyname
ORDER BY e.schemaname, e.tablename, e.policyname;

-- 8. Commerce and security RPCs: signatures, result type, definer/search_path, EXECUTE grants.
WITH expected(function_name) AS (
  VALUES ('create_manual_order'),('create_public_checkout_order'),('mark_order_paid'),('record_payment_created'),('record_payment_failed'),
    ('grant_course_enrollment'),('create_public_booking'),('submit_booking_change_request'),('decide_booking_change_request'),
    ('expire_booking_payment_holds'),('prepare_booking_payment_attempt'),('record_booking_payment_order'),
    ('get_booking_payment_for_verification'),('mark_booking_payment_failed'),('confirm_booking_payment'),
    ('authorize_digital_product_download'),('authorize_guest_digital_product_download'),('get_platform_entitlements'),
    ('record_platform_usage'),('insert_platform_notification'),('consume_platform_admin_rate_limit')
)
SELECT e.function_name, p.oid::regprocedure::text AS signature,
       pg_catalog.pg_get_function_result(p.oid) AS return_type,
       p.prosecdef AS security_definer,
       p.proconfig AS function_settings,
       pg_catalog.pg_get_userbyid(p.proowner) AS owner,
       has_function_privilege('anon',p.oid,'EXECUTE') AS anon_can_execute,
       has_function_privilege('authenticated',p.oid,'EXECUTE') AS authenticated_can_execute,
       has_function_privilege('service_role',p.oid,'EXECUTE') AS service_role_can_execute,
       pg_catalog.pg_get_functiondef(p.oid) AS definition_for_review
FROM expected e
LEFT JOIN pg_catalog.pg_proc p ON p.pronamespace='public'::regnamespace AND p.proname=e.function_name
ORDER BY e.function_name, signature;

-- 9. Supabase Storage bucket settings and storage.objects policy inventory.
WITH expected(id) AS (VALUES ('creator-assets'),('product-files'),('course-files'))
SELECT e.id AS expected_bucket_id, b.name, b.public, b.file_size_limit, b.allowed_mime_types,
       (b.id IS NOT NULL) AS bucket_exists
FROM expected e LEFT JOIN storage.buckets b ON b.id=e.id
ORDER BY e.id;

SELECT policyname, permissive, roles, cmd, qual, with_check,
       CASE WHEN cmd IN ('SELECT','ALL') AND (roles @> ARRAY['anon']::name[] OR roles @> ARRAY['public']::name[])
         THEN 'review_public_read_policy' ELSE 'inspect_scope' END AS review_flag
FROM pg_catalog.pg_policies
WHERE schemaname='storage' AND tablename='objects'
ORDER BY policyname;

-- 9. Digital commerce relationship inventory and required download-security routine availability.
SELECT 'product_files_to_products' AS relationship,
       EXISTS (SELECT 1 FROM pg_catalog.pg_constraint c JOIN pg_catalog.pg_class t ON t.oid=c.conrelid JOIN pg_catalog.pg_namespace n ON n.oid=t.relnamespace
         WHERE n.nspname='public' AND t.relname='product_files' AND c.contype='f' AND c.confrelid=to_regclass('public.products')) AS present
UNION ALL SELECT 'orders_to_stores', EXISTS (SELECT 1 FROM pg_catalog.pg_constraint c JOIN pg_catalog.pg_class t ON t.oid=c.conrelid JOIN pg_catalog.pg_namespace n ON n.oid=t.relnamespace WHERE n.nspname='public' AND t.relname='orders' AND c.contype='f' AND c.confrelid=to_regclass('public.stores'))
UNION ALL SELECT 'order_items_to_orders', EXISTS (SELECT 1 FROM pg_catalog.pg_constraint c JOIN pg_catalog.pg_class t ON t.oid=c.conrelid JOIN pg_catalog.pg_namespace n ON n.oid=t.relnamespace WHERE n.nspname='public' AND t.relname='order_items' AND c.contype='f' AND c.confrelid=to_regclass('public.orders'))
UNION ALL SELECT 'payments_to_orders', EXISTS (SELECT 1 FROM pg_catalog.pg_constraint c JOIN pg_catalog.pg_class t ON t.oid=c.conrelid JOIN pg_catalog.pg_namespace n ON n.oid=t.relnamespace WHERE n.nspname='public' AND t.relname='payments' AND c.contype='f' AND c.confrelid=to_regclass('public.orders'))
UNION ALL SELECT 'download_tokens_to_orders', EXISTS (SELECT 1 FROM pg_catalog.pg_constraint c JOIN pg_catalog.pg_class t ON t.oid=c.conrelid JOIN pg_catalog.pg_namespace n ON n.oid=t.relnamespace WHERE n.nspname='public' AND t.relname='download_tokens' AND c.contype='f' AND c.confrelid=to_regclass('public.orders'))
UNION ALL SELECT 'download_tokens_to_products', EXISTS (SELECT 1 FROM pg_catalog.pg_constraint c JOIN pg_catalog.pg_class t ON t.oid=c.conrelid JOIN pg_catalog.pg_namespace n ON n.oid=t.relnamespace WHERE n.nspname='public' AND t.relname='download_tokens' AND c.contype='f' AND c.confrelid=to_regclass('public.products'))
ORDER BY relationship;
