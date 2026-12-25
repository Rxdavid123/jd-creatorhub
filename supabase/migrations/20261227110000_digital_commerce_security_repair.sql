-- Forward-only repair after 20261227100000_digital_commerce_foundation.sql.
-- Requires public.products, stores, orders, order_items, payments, product_files,
-- download_tokens, auth.users, and Supabase Storage. No historical migration is replayed.
-- Apply on a disposable/non-production database first; never repair the migration ledger manually.
BEGIN;

DO $$
BEGIN
  IF to_regclass('public.products') IS NULL OR to_regclass('public.stores') IS NULL
    OR to_regclass('public.orders') IS NULL OR to_regclass('public.order_items') IS NULL
    OR to_regclass('public.payments') IS NULL OR to_regclass('public.product_files') IS NULL
    OR to_regclass('public.download_tokens') IS NULL OR to_regclass('storage.buckets') IS NULL
    OR to_regclass('storage.objects') IS NULL THEN
    RAISE EXCEPTION 'digital commerce prerequisites missing; apply base product, order, payment, token, storage, and product_files migrations first';
  END IF;
END $$;

ALTER TABLE public.orders ADD COLUMN IF NOT EXISTS customer_user_id uuid REFERENCES auth.users(id) ON DELETE SET NULL;
ALTER TABLE public.order_items ADD COLUMN IF NOT EXISTS license_snapshot jsonb NOT NULL DEFAULT '{}'::jsonb;
ALTER TABLE public.product_files
  ADD COLUMN IF NOT EXISTS version_number integer NOT NULL DEFAULT 1,
  ADD COLUMN IF NOT EXISTS is_current boolean NOT NULL DEFAULT true,
  ADD COLUMN IF NOT EXISTS max_downloads_per_order integer,
  ADD COLUMN IF NOT EXISTS replaced_at timestamptz;

DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conrelid = 'public.orders'::regclass AND contype='f'
    AND conkey=ARRAY[(SELECT attnum FROM pg_attribute WHERE attrelid='public.orders'::regclass AND attname='customer_user_id')]::smallint[]
    AND confrelid='auth.users'::regclass) THEN
    ALTER TABLE public.orders ADD CONSTRAINT orders_customer_user_id_fkey FOREIGN KEY (customer_user_id) REFERENCES auth.users(id) ON DELETE SET NULL;
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conrelid = 'public.order_items'::regclass AND contype = 'c' AND pg_get_constraintdef(oid) ILIKE '%jsonb_typeof(license_snapshot)%') THEN
    ALTER TABLE public.order_items ADD CONSTRAINT order_items_license_snapshot_object_check CHECK (jsonb_typeof(license_snapshot) = 'object');
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conrelid = 'public.product_files'::regclass AND conname = 'product_files_version_number_check') THEN
    ALTER TABLE public.product_files ADD CONSTRAINT product_files_version_number_check CHECK (version_number > 0);
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conrelid = 'public.product_files'::regclass AND conname = 'product_files_max_downloads_per_order_check') THEN
    ALTER TABLE public.product_files ADD CONSTRAINT product_files_max_downloads_per_order_check CHECK (max_downloads_per_order IS NULL OR max_downloads_per_order BETWEEN 1 AND 1000);
  END IF;
END $$;

CREATE INDEX IF NOT EXISTS orders_customer_user_created_idx ON public.orders(customer_user_id, created_at DESC) WHERE customer_user_id IS NOT NULL;
CREATE INDEX IF NOT EXISTS product_files_current_product_idx ON public.product_files(product_id, created_at DESC) WHERE is_current;

CREATE TABLE IF NOT EXISTS public.digital_product_details (
  product_id uuid PRIMARY KEY REFERENCES public.products(id) ON DELETE CASCADE,
  category text NOT NULL DEFAULT 'other' CHECK (category IN ('canva_graphic_templates','digital_planners','ebooks_workbooks','notion_templates','ai_prompt_packs','resume_templates','social_media_kits','website_assets','courses_learning','business_tools','stock_assets','bundles','other')),
  tags text[] NOT NULL DEFAULT '{}',
  preview_gallery jsonb NOT NULL DEFAULT '[]'::jsonb CHECK (jsonb_typeof(preview_gallery) = 'array' AND jsonb_array_length(preview_gallery) <= 20),
  license_type text NOT NULL DEFAULT 'personal' CHECK (license_type IN ('personal','commercial','extended_commercial','creator_defined')),
  license_terms text NOT NULL DEFAULT '',
  license_version integer NOT NULL DEFAULT 1 CHECK (license_version > 0),
  copyright_notice text NOT NULL DEFAULT '',
  customer_instructions text NOT NULL DEFAULT '',
  seo_title text,
  seo_description text,
  localized_content jsonb NOT NULL DEFAULT '{}'::jsonb CHECK (jsonb_typeof(localized_content) = 'object'),
  available_countries text[] NOT NULL DEFAULT ARRAY['*']::text[],
  regional_prices jsonb NOT NULL DEFAULT '{}'::jsonb CHECK (jsonb_typeof(regional_prices) = 'object'),
  tax_category text NOT NULL DEFAULT 'digital_general',
  download_expiry_days integer CHECK (download_expiry_days IS NULL OR download_expiry_days BETWEEN 1 AND 3650),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CHECK (cardinality(tags) <= 40 AND cardinality(available_countries) <= 250),
  CHECK (seo_title IS NULL OR char_length(seo_title) <= 160),
  CHECK (seo_description IS NULL OR char_length(seo_description) <= 320)
);

CREATE TABLE IF NOT EXISTS public.product_file_version_history (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  product_id uuid NOT NULL REFERENCES public.products(id) ON DELETE RESTRICT,
  version_number integer NOT NULL CHECK (version_number > 0),
  storage_path text NOT NULL,
  original_filename text NOT NULL,
  mime_type text NOT NULL,
  file_size_bytes bigint NOT NULL CHECK (file_size_bytes > 0),
  archived_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE(product_id, version_number, storage_path)
);

CREATE TABLE IF NOT EXISTS public.digital_product_download_events (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  order_id uuid NOT NULL REFERENCES public.orders(id) ON DELETE RESTRICT,
  product_id uuid NOT NULL REFERENCES public.products(id) ON DELETE RESTRICT,
  file_id uuid NOT NULL REFERENCES public.product_files(id) ON DELETE RESTRICT,
  customer_user_id uuid REFERENCES auth.users(id) ON DELETE CASCADE,
  requested_at timestamptz NOT NULL DEFAULT now()
);
ALTER TABLE public.digital_product_download_events ALTER COLUMN customer_user_id DROP NOT NULL;
ALTER TABLE public.digital_product_download_events ADD COLUMN IF NOT EXISTS download_token_id uuid REFERENCES public.download_tokens(id) ON DELETE SET NULL;
DO $$
DECLARE missing_columns text;
BEGIN
  SELECT string_agg(required.table_name || '.' || required.column_name, ', ' ORDER BY required.table_name, required.column_name)
    INTO missing_columns
  FROM (VALUES
    ('digital_product_details','product_id'),('digital_product_details','category'),('digital_product_details','tags'),('digital_product_details','preview_gallery'),('digital_product_details','license_type'),('digital_product_details','license_terms'),('digital_product_details','license_version'),('digital_product_details','copyright_notice'),('digital_product_details','customer_instructions'),('digital_product_details','seo_title'),('digital_product_details','seo_description'),('digital_product_details','localized_content'),('digital_product_details','available_countries'),('digital_product_details','regional_prices'),('digital_product_details','tax_category'),('digital_product_details','download_expiry_days'),('digital_product_details','updated_at'),
    ('product_file_version_history','id'),('product_file_version_history','product_id'),('product_file_version_history','version_number'),('product_file_version_history','storage_path'),('product_file_version_history','original_filename'),('product_file_version_history','mime_type'),('product_file_version_history','file_size_bytes'),('product_file_version_history','archived_at'),
    ('digital_product_download_events','id'),('digital_product_download_events','order_id'),('digital_product_download_events','product_id'),('digital_product_download_events','file_id'),('digital_product_download_events','customer_user_id'),('digital_product_download_events','requested_at'),('digital_product_download_events','download_token_id')
  ) AS required(table_name,column_name)
  WHERE NOT EXISTS (SELECT 1 FROM information_schema.columns c WHERE c.table_schema='public' AND c.table_name=required.table_name AND c.column_name=required.column_name);
  IF missing_columns IS NOT NULL THEN
    RAISE EXCEPTION 'digital commerce tables have missing required columns (%); inspect and backfill deliberately before retrying', missing_columns;
  END IF;
END $$;

DO $$
DECLARE t text; c text; target regclass;
BEGIN
  FOR t,c,target IN SELECT * FROM (VALUES
    ('digital_product_details','product_id','public.products'::regclass),
    ('product_file_version_history','product_id','public.products'::regclass),
    ('digital_product_download_events','order_id','public.orders'::regclass),
    ('digital_product_download_events','product_id','public.products'::regclass),
    ('digital_product_download_events','file_id','public.product_files'::regclass),
    ('digital_product_download_events','customer_user_id','auth.users'::regclass),
    ('digital_product_download_events','download_token_id','public.download_tokens'::regclass)
  ) AS refs(table_name,column_name,target_table)
  LOOP
    IF NOT EXISTS (SELECT 1 FROM pg_constraint pc WHERE pc.conrelid=to_regclass('public.'||t) AND pc.contype='f'
      AND pc.conkey=ARRAY[(SELECT a.attnum FROM pg_attribute a WHERE a.attrelid=to_regclass('public.'||t) AND a.attname=c)]::smallint[]
      AND pc.confrelid=target) THEN
      EXECUTE format('ALTER TABLE public.%I ADD CONSTRAINT %I FOREIGN KEY (%I) REFERENCES %s',t,t||'_'||c||'_fkey',c,target);
    END IF;
  END LOOP;
END $$;

CREATE INDEX IF NOT EXISTS digital_download_events_limit_idx ON public.digital_product_download_events(order_id, file_id, requested_at DESC);
CREATE INDEX IF NOT EXISTS digital_download_events_user_time_idx ON public.digital_product_download_events(customer_user_id, requested_at DESC) WHERE customer_user_id IS NOT NULL;
CREATE INDEX IF NOT EXISTS digital_download_events_guest_limit_idx ON public.digital_product_download_events(order_id, requested_at DESC) WHERE customer_user_id IS NULL;

ALTER TABLE public.digital_product_details ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.product_file_version_history ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.digital_product_download_events ENABLE ROW LEVEL SECURITY;
GRANT SELECT, INSERT, UPDATE, DELETE ON public.digital_product_details TO authenticated;
GRANT SELECT ON public.digital_product_details TO anon;
REVOKE ALL ON public.product_file_version_history, public.digital_product_download_events FROM public, anon, authenticated;
GRANT SELECT, INSERT ON public.product_file_version_history, public.digital_product_download_events TO service_role;
GRANT SELECT, UPDATE ON public.orders TO service_role;
GRANT SELECT ON public.order_items, public.payments, public.product_files, public.products, public.stores TO service_role;
REVOKE UPDATE ON public.orders FROM authenticated;
GRANT UPDATE (status) ON public.orders TO authenticated;

DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_policies WHERE schemaname='public' AND tablename='digital_product_details' AND policyname='digital_details_public_or_owner_read') THEN
    CREATE POLICY digital_details_public_or_owner_read ON public.digital_product_details FOR SELECT TO anon, authenticated USING (
      EXISTS (SELECT 1 FROM public.products p JOIN public.stores s ON s.id=p.store_id WHERE p.id=digital_product_details.product_id AND ((p.status='published' AND s.is_published) OR s.user_id=(SELECT auth.uid()))));
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_policies WHERE schemaname='public' AND tablename='digital_product_details' AND policyname='digital_details_owner_insert') THEN
    CREATE POLICY digital_details_owner_insert ON public.digital_product_details FOR INSERT TO authenticated WITH CHECK (
      EXISTS (SELECT 1 FROM public.products p JOIN public.stores s ON s.id=p.store_id WHERE p.id=digital_product_details.product_id AND s.user_id=(SELECT auth.uid())));
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_policies WHERE schemaname='public' AND tablename='digital_product_details' AND policyname='digital_details_owner_update') THEN
    CREATE POLICY digital_details_owner_update ON public.digital_product_details FOR UPDATE TO authenticated USING (
      EXISTS (SELECT 1 FROM public.products p JOIN public.stores s ON s.id=p.store_id WHERE p.id=digital_product_details.product_id AND s.user_id=(SELECT auth.uid()))) WITH CHECK (
      EXISTS (SELECT 1 FROM public.products p JOIN public.stores s ON s.id=p.store_id WHERE p.id=digital_product_details.product_id AND s.user_id=(SELECT auth.uid())));
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_policies WHERE schemaname='public' AND tablename='digital_product_details' AND policyname='digital_details_owner_delete') THEN
    CREATE POLICY digital_details_owner_delete ON public.digital_product_details FOR DELETE TO authenticated USING (
      EXISTS (SELECT 1 FROM public.products p JOIN public.stores s ON s.id=p.store_id WHERE p.id=digital_product_details.product_id AND s.user_id=(SELECT auth.uid())));
  END IF;
END $$;

-- Keep version snapshots and download events server-only even when repairing a partial install.
REVOKE ALL ON public.product_file_version_history, public.digital_product_download_events FROM public, anon, authenticated;
GRANT SELECT, INSERT ON public.product_file_version_history, public.digital_product_download_events TO service_role;

CREATE OR REPLACE FUNCTION public.authorize_digital_product_download(
  p_order_id uuid, p_product_id uuid, p_file_id uuid, p_customer_user_id uuid
) RETURNS boolean LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE v_order public.orders; v_limit integer; v_used bigint; v_recent bigint;
BEGIN
  IF p_order_id IS NULL OR p_product_id IS NULL OR p_file_id IS NULL OR p_customer_user_id IS NULL THEN RETURN false; END IF;
  PERFORM pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended(p_customer_user_id::text, 0));
  SELECT count(*) INTO v_recent FROM public.digital_product_download_events e WHERE e.customer_user_id=p_customer_user_id AND e.requested_at>pg_catalog.now()-interval '10 minutes';
  IF v_recent>=30 THEN RETURN false; END IF;
  SELECT o.* INTO v_order FROM public.orders o WHERE o.id=p_order_id AND o.customer_user_id=p_customer_user_id AND o.status<>'cancelled' FOR UPDATE;
  IF NOT FOUND OR NOT EXISTS (SELECT 1 FROM public.payments p WHERE p.order_id=p_order_id AND p.provider='razorpay' AND p.status='captured' AND p.provider_payment_id IS NOT NULL)
    OR NOT EXISTS (SELECT 1 FROM public.order_items i WHERE i.order_id=p_order_id AND i.product_id=p_product_id) THEN RETURN false; END IF;
  SELECT f.max_downloads_per_order INTO v_limit FROM public.product_files f WHERE f.id=p_file_id AND f.product_id=p_product_id AND f.is_current FOR UPDATE;
  IF NOT FOUND THEN RETURN false; END IF;
  IF EXISTS (SELECT 1 FROM public.digital_product_details d WHERE d.product_id=p_product_id AND d.download_expiry_days IS NOT NULL AND v_order.created_at+pg_catalog.make_interval(days=>d.download_expiry_days)<=pg_catalog.now()) THEN RETURN false; END IF;
  IF v_limit IS NOT NULL THEN SELECT count(*) INTO v_used FROM public.digital_product_download_events e WHERE e.order_id=p_order_id AND e.file_id=p_file_id; IF v_used>=v_limit THEN RETURN false; END IF; END IF;
  INSERT INTO public.digital_product_download_events(order_id,product_id,file_id,customer_user_id) VALUES (p_order_id,p_product_id,p_file_id,p_customer_user_id);
  RETURN true;
END; $$;
REVOKE ALL ON FUNCTION public.authorize_digital_product_download(uuid,uuid,uuid,uuid) FROM public, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.authorize_digital_product_download(uuid,uuid,uuid,uuid) TO service_role;

CREATE OR REPLACE FUNCTION public.authorize_guest_digital_product_download(
  p_token_hash text, p_product_id uuid, p_file_id uuid
) RETURNS boolean LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE v_capability public.download_tokens; v_order public.orders; v_limit integer; v_used bigint; v_recent bigint;
BEGIN
  IF p_token_hash IS NULL OR p_token_hash !~ '^[a-f0-9]{64}$' OR p_product_id IS NULL OR p_file_id IS NULL THEN RETURN false; END IF;
  SELECT t.* INTO v_capability FROM public.download_tokens t WHERE t.token_hash=p_token_hash AND t.product_id=p_product_id AND t.revoked_at IS NULL AND t.expires_at>pg_catalog.now() FOR UPDATE;
  IF NOT FOUND THEN RETURN false; END IF;
  PERFORM pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended(v_capability.order_id::text, 0));
  SELECT count(*) INTO v_recent FROM public.digital_product_download_events e WHERE e.order_id=v_capability.order_id AND e.requested_at>pg_catalog.now()-interval '10 minutes';
  IF v_recent>=30 THEN RETURN false; END IF;
  SELECT o.* INTO v_order FROM public.orders o WHERE o.id=v_capability.order_id AND o.status<>'cancelled' FOR UPDATE;
  IF NOT FOUND OR NOT EXISTS (SELECT 1 FROM public.payments p WHERE p.order_id=v_capability.order_id AND p.provider='razorpay' AND p.status='captured' AND p.provider_payment_id IS NOT NULL)
    OR NOT EXISTS (SELECT 1 FROM public.order_items i WHERE i.order_id=v_capability.order_id AND i.product_id=p_product_id) THEN RETURN false; END IF;
  SELECT f.max_downloads_per_order INTO v_limit FROM public.product_files f WHERE f.id=p_file_id AND f.product_id=p_product_id AND f.is_current FOR UPDATE;
  IF NOT FOUND THEN RETURN false; END IF;
  IF EXISTS (SELECT 1 FROM public.digital_product_details d WHERE d.product_id=p_product_id AND d.download_expiry_days IS NOT NULL AND v_order.created_at+pg_catalog.make_interval(days=>d.download_expiry_days)<=pg_catalog.now()) THEN RETURN false; END IF;
  IF v_limit IS NOT NULL THEN SELECT count(*) INTO v_used FROM public.digital_product_download_events e WHERE e.order_id=v_capability.order_id AND e.file_id=p_file_id; IF v_used>=v_limit THEN RETURN false; END IF; END IF;
  INSERT INTO public.digital_product_download_events(order_id,product_id,file_id,customer_user_id,download_token_id)
    VALUES (v_capability.order_id,p_product_id,p_file_id,v_order.customer_user_id,v_capability.id);
  RETURN true;
END; $$;
REVOKE ALL ON FUNCTION public.authorize_guest_digital_product_download(text,uuid,uuid) FROM public, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.authorize_guest_digital_product_download(text,uuid,uuid) TO service_role;

-- Product files are private; direct SELECT is intentionally absent. Signed URLs are
-- issued only after the server authorization RPC. Creator writes require ownership
-- of the product encoded in <creator UUID>/<product UUID>/<filename>.
INSERT INTO storage.buckets(id,name,public,file_size_limit,allowed_mime_types)
VALUES ('product-files','product-files',false,26214400,ARRAY[
  'application/pdf','application/zip','application/x-zip-compressed','application/vnd.rar','application/x-7z-compressed',
  'text/plain','text/csv','application/rtf','application/msword',
  'application/vnd.openxmlformats-officedocument.wordprocessingml.document','application/vnd.ms-excel',
  'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet','application/vnd.ms-powerpoint',
  'application/vnd.openxmlformats-officedocument.presentationml.presentation'
])
ON CONFLICT (id) DO UPDATE SET public=false,file_size_limit=EXCLUDED.file_size_limit,allowed_mime_types=EXCLUDED.allowed_mime_types;
DO $$
DECLARE p record;
BEGIN
  IF EXISTS (SELECT 1 FROM pg_policies WHERE schemaname='storage' AND tablename='objects'
    AND cmd IN ('SELECT','ALL') AND (roles @> ARRAY['anon']::name[] OR roles @> ARRAY['public']::name[] OR roles @> ARRAY['authenticated']::name[])
    AND (qual IS NULL OR (qual NOT ILIKE '%product-files%' AND qual NOT ILIKE '%bucket_id%' AND qual NOT ILIKE '%bucket_id%course-files%' AND qual NOT ILIKE '%bucket_id%creator-assets%'))) THEN
    RAISE EXCEPTION 'An unscoped Storage read policy may expose product-files; inspect and explicitly scope it before applying this migration';
  END IF;
  IF EXISTS (SELECT 1 FROM pg_policies WHERE schemaname='storage' AND tablename='objects'
    AND cmd IN ('INSERT','UPDATE','DELETE','ALL') AND (roles @> ARRAY['anon']::name[] OR roles @> ARRAY['public']::name[] OR roles @> ARRAY['authenticated']::name[])
    AND (coalesce(qual,'') NOT ILIKE '%product-files%' AND coalesce(with_check,'') NOT ILIKE '%product-files%' AND coalesce(qual,'') NOT ILIKE '%bucket_id%' AND coalesce(with_check,'') NOT ILIKE '%bucket_id%')) THEN
    RAISE EXCEPTION 'An unscoped Storage write policy may allow unauthorized product file access; inspect and explicitly scope it before applying this migration';
  END IF;
  IF EXISTS (SELECT 1 FROM pg_policies WHERE schemaname='storage' AND tablename='objects'
    AND (coalesce(qual,'') ILIKE '%product-files%' OR coalesce(with_check,'') ILIKE '%product-files%')
    AND (coalesce(qual,'') ILIKE '%course-files%' OR coalesce(with_check,'') ILIKE '%course-files%'
      OR coalesce(qual,'') ILIKE '%creator-assets%' OR coalesce(with_check,'') ILIKE '%creator-assets%')) THEN
    RAISE EXCEPTION 'A combined storage.objects policy references product-files and other buckets; split it safely before applying this migration';
  END IF;
  FOR p IN SELECT policyname FROM pg_policies WHERE schemaname='storage' AND tablename='objects'
    AND (coalesce(qual,'') ILIKE '%product-files%' OR coalesce(with_check,'') ILIKE '%product-files%')
  LOOP EXECUTE format('DROP POLICY %I ON storage.objects',p.policyname); END LOOP;
  IF NOT EXISTS (SELECT 1 FROM pg_policies WHERE schemaname='storage' AND tablename='objects' AND policyname='product_files_creator_insert') THEN
    CREATE POLICY product_files_creator_insert ON storage.objects FOR INSERT TO authenticated WITH CHECK (
      bucket_id='product-files' AND name ~ '^[0-9a-fA-F-]{36}/[0-9a-fA-F-]{36}/[^/]+$'
      AND split_part(name,'/',1)=(SELECT auth.uid())::text
      AND EXISTS (SELECT 1 FROM public.products p JOIN public.stores s ON s.id=p.store_id WHERE p.id=split_part(name,'/',2)::uuid AND s.user_id=(SELECT auth.uid())));
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_policies WHERE schemaname='storage' AND tablename='objects' AND policyname='product_files_creator_update') THEN
    CREATE POLICY product_files_creator_update ON storage.objects FOR UPDATE TO authenticated USING (
      bucket_id='product-files' AND name ~ '^[0-9a-fA-F-]{36}/[0-9a-fA-F-]{36}/[^/]+$' AND split_part(name,'/',1)=(SELECT auth.uid())::text
      AND EXISTS (SELECT 1 FROM public.products p JOIN public.stores s ON s.id=p.store_id WHERE p.id=split_part(name,'/',2)::uuid AND s.user_id=(SELECT auth.uid()))) WITH CHECK (
      bucket_id='product-files' AND name ~ '^[0-9a-fA-F-]{36}/[0-9a-fA-F-]{36}/[^/]+$' AND split_part(name,'/',1)=(SELECT auth.uid())::text
      AND EXISTS (SELECT 1 FROM public.products p JOIN public.stores s ON s.id=p.store_id WHERE p.id=split_part(name,'/',2)::uuid AND s.user_id=(SELECT auth.uid())));
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_policies WHERE schemaname='storage' AND tablename='objects' AND policyname='product_files_creator_delete') THEN
    CREATE POLICY product_files_creator_delete ON storage.objects FOR DELETE TO authenticated USING (
      bucket_id='product-files' AND name ~ '^[0-9a-fA-F-]{36}/[0-9a-fA-F-]{36}/[^/]+$' AND split_part(name,'/',1)=(SELECT auth.uid())::text
      AND EXISTS (SELECT 1 FROM public.products p JOIN public.stores s ON s.id=p.store_id WHERE p.id=split_part(name,'/',2)::uuid AND s.user_id=(SELECT auth.uid())));
  END IF;
END $$;

COMMIT;
