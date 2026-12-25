-- Forward-only prerequisite repair. Apply this before 20261227100000_digital_commerce_foundation.sql.
-- Depends on public.products, public.stores, and auth.uid(); those must already exist.
-- This never replays the historical 20261009000000 migration. Existing rows and
-- policies are retained; an incomplete legacy table fails closed for operator repair.
DO $$
BEGIN
  IF to_regclass('public.products') IS NULL OR to_regclass('public.stores') IS NULL THEN
    RAISE EXCEPTION 'product_files prerequisite missing: public.products and public.stores must exist first';
  END IF;
END $$;

CREATE TABLE IF NOT EXISTS public.product_files (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  product_id uuid NOT NULL REFERENCES public.products(id) ON DELETE CASCADE,
  storage_path text NOT NULL UNIQUE,
  original_filename text NOT NULL,
  mime_type text NOT NULL,
  file_size_bytes bigint NOT NULL CHECK (file_size_bytes > 0),
  created_at timestamptz NOT NULL DEFAULT now()
);

DO $$
DECLARE missing_columns text;
BEGIN
  SELECT string_agg(required.column_name, ', ' ORDER BY required.column_name)
    INTO missing_columns
  FROM (VALUES ('id'), ('product_id'), ('storage_path'), ('original_filename'), ('mime_type'), ('file_size_bytes'), ('created_at')) AS required(column_name)
  WHERE NOT EXISTS (
    SELECT 1 FROM information_schema.columns c
    WHERE c.table_schema = 'public' AND c.table_name = 'product_files'
      AND c.column_name = required.column_name
  );
  IF missing_columns IS NOT NULL THEN
    RAISE EXCEPTION 'public.product_files exists with missing required columns (%); inspect and backfill deliberately before retrying', missing_columns;
  END IF;

  IF EXISTS (SELECT 1 FROM public.product_files WHERE id IS NULL OR product_id IS NULL OR storage_path IS NULL OR original_filename IS NULL OR mime_type IS NULL OR file_size_bytes IS NULL OR created_at IS NULL) THEN
    RAISE EXCEPTION 'public.product_files contains null required values; repair those records deliberately before retrying';
  END IF;
  ALTER TABLE public.product_files ALTER COLUMN id SET NOT NULL;
  ALTER TABLE public.product_files ALTER COLUMN id SET DEFAULT gen_random_uuid();
  ALTER TABLE public.product_files ALTER COLUMN product_id SET NOT NULL;
  ALTER TABLE public.product_files ALTER COLUMN storage_path SET NOT NULL;
  ALTER TABLE public.product_files ALTER COLUMN original_filename SET NOT NULL;
  ALTER TABLE public.product_files ALTER COLUMN mime_type SET NOT NULL;
  ALTER TABLE public.product_files ALTER COLUMN file_size_bytes SET NOT NULL;
  ALTER TABLE public.product_files ALTER COLUMN created_at SET NOT NULL;
  ALTER TABLE public.product_files ALTER COLUMN created_at SET DEFAULT now();
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conrelid = 'public.product_files'::regclass AND contype = 'p') THEN
    ALTER TABLE public.product_files ADD CONSTRAINT product_files_pkey PRIMARY KEY (id);
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conrelid = 'public.product_files'::regclass AND contype = 'f' AND conkey = ARRAY[(SELECT attnum FROM pg_attribute WHERE attrelid = 'public.product_files'::regclass AND attname = 'product_id')]::smallint[]) THEN
    ALTER TABLE public.product_files ADD CONSTRAINT product_files_product_id_fkey
      FOREIGN KEY (product_id) REFERENCES public.products(id) ON DELETE CASCADE;
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conrelid = 'public.product_files'::regclass AND contype = 'u' AND conkey = ARRAY[(SELECT attnum FROM pg_attribute WHERE attrelid = 'public.product_files'::regclass AND attname = 'storage_path')]::smallint[]) THEN
    ALTER TABLE public.product_files ADD CONSTRAINT product_files_storage_path_key UNIQUE (storage_path);
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conrelid = 'public.product_files'::regclass AND contype = 'c' AND pg_get_constraintdef(oid) ILIKE '%file_size_bytes%> 0%') THEN
    ALTER TABLE public.product_files ADD CONSTRAINT product_files_file_size_positive CHECK (file_size_bytes > 0);
  END IF;
END $$;

CREATE INDEX IF NOT EXISTS product_files_product_id_idx ON public.product_files(product_id);
ALTER TABLE public.product_files ENABLE ROW LEVEL SECURITY;
GRANT SELECT, INSERT, UPDATE, DELETE ON public.product_files TO authenticated;

DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_policies WHERE schemaname = 'public' AND tablename = 'product_files' AND policyname = 'product_files_owner_select') THEN
    CREATE POLICY product_files_owner_select ON public.product_files FOR SELECT TO authenticated
      USING (EXISTS (SELECT 1 FROM public.products p JOIN public.stores s ON s.id = p.store_id WHERE p.id = product_files.product_id AND s.user_id = (SELECT auth.uid())));
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_policies WHERE schemaname = 'public' AND tablename = 'product_files' AND policyname = 'product_files_owner_insert') THEN
    CREATE POLICY product_files_owner_insert ON public.product_files FOR INSERT TO authenticated
      WITH CHECK (EXISTS (SELECT 1 FROM public.products p JOIN public.stores s ON s.id = p.store_id WHERE p.id = product_files.product_id AND s.user_id = (SELECT auth.uid())));
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_policies WHERE schemaname = 'public' AND tablename = 'product_files' AND policyname = 'product_files_owner_update') THEN
    CREATE POLICY product_files_owner_update ON public.product_files FOR UPDATE TO authenticated
      USING (EXISTS (SELECT 1 FROM public.products p JOIN public.stores s ON s.id = p.store_id WHERE p.id = product_files.product_id AND s.user_id = (SELECT auth.uid())))
      WITH CHECK (EXISTS (SELECT 1 FROM public.products p JOIN public.stores s ON s.id = p.store_id WHERE p.id = product_files.product_id AND s.user_id = (SELECT auth.uid())));
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_policies WHERE schemaname = 'public' AND tablename = 'product_files' AND policyname = 'product_files_owner_delete') THEN
    CREATE POLICY product_files_owner_delete ON public.product_files FOR DELETE TO authenticated
      USING (EXISTS (SELECT 1 FROM public.products p JOIN public.stores s ON s.id = p.store_id WHERE p.id = product_files.product_id AND s.user_id = (SELECT auth.uid())));
  END IF;
END $$;
