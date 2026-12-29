BEGIN;

-- Core application tables absent from the repository's original migration history.
-- Keep this baseline before 20261009000000_create_product_files.sql, which references
-- products and stores. Supabase-managed auth/storage objects are not created here.

CREATE TABLE IF NOT EXISTS public.profiles (
  id uuid PRIMARY KEY REFERENCES auth.users(id) ON DELETE CASCADE
);

CREATE TABLE IF NOT EXISTS public.stores (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL UNIQUE REFERENCES auth.users(id) ON DELETE CASCADE,
  store_name text NOT NULL,
  username text NOT NULL UNIQUE,
  description text,
  avatar_url text,
  cover_url text,
  website_url text,
  instagram_url text,
  youtube_url text,
  linkedin_url text,
  is_published boolean NOT NULL DEFAULT false,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT stores_username_format_check CHECK (username ~ '^[a-z0-9]+(?:-[a-z0-9]+)*$')
);

CREATE TABLE IF NOT EXISTS public.products (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  store_id uuid NOT NULL REFERENCES public.stores(id) ON DELETE RESTRICT,
  name text NOT NULL,
  slug text NOT NULL UNIQUE,
  description text,
  price numeric,
  currency text NOT NULL DEFAULT 'INR',
  product_type text NOT NULL DEFAULT 'digital_product',
  thumbnail_url text,
  status text NOT NULL DEFAULT 'draft',
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT products_price_nonnegative_check CHECK (price IS NULL OR price >= 0)
);

CREATE INDEX IF NOT EXISTS products_store_created_at_idx
  ON public.products (store_id, created_at DESC);
CREATE INDEX IF NOT EXISTS products_store_status_idx
  ON public.products (store_id, status);

ALTER TABLE public.profiles ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.stores ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.products ENABLE ROW LEVEL SECURITY;

GRANT SELECT, INSERT, UPDATE ON public.profiles TO authenticated;
GRANT SELECT, INSERT, UPDATE, DELETE ON public.stores, public.products TO authenticated;
GRANT SELECT ON public.stores, public.products TO anon;

CREATE POLICY profiles_owner_select ON public.profiles
  FOR SELECT TO authenticated
  USING (id = (SELECT auth.uid()));
CREATE POLICY profiles_owner_insert ON public.profiles
  FOR INSERT TO authenticated
  WITH CHECK (id = (SELECT auth.uid()));
CREATE POLICY profiles_owner_update ON public.profiles
  FOR UPDATE TO authenticated
  USING (id = (SELECT auth.uid()))
  WITH CHECK (id = (SELECT auth.uid()));

CREATE POLICY stores_public_read ON public.stores
  FOR SELECT TO anon, authenticated
  USING (is_published OR user_id = (SELECT auth.uid()));
CREATE POLICY stores_owner_insert ON public.stores
  FOR INSERT TO authenticated
  WITH CHECK (user_id = (SELECT auth.uid()));
CREATE POLICY stores_owner_update ON public.stores
  FOR UPDATE TO authenticated
  USING (user_id = (SELECT auth.uid()))
  WITH CHECK (user_id = (SELECT auth.uid()));
CREATE POLICY stores_owner_delete ON public.stores
  FOR DELETE TO authenticated
  USING (user_id = (SELECT auth.uid()));

CREATE POLICY products_public_read ON public.products
  FOR SELECT TO anon, authenticated
  USING (
    status = 'published'
    AND EXISTS (
      SELECT 1 FROM public.stores AS s
      WHERE s.id = products.store_id AND s.is_published
    )
  );
CREATE POLICY products_owner_read ON public.products
  FOR SELECT TO authenticated
  USING (
    EXISTS (
      SELECT 1 FROM public.stores AS s
      WHERE s.id = products.store_id AND s.user_id = (SELECT auth.uid())
    )
  );
CREATE POLICY products_owner_insert ON public.products
  FOR INSERT TO authenticated
  WITH CHECK (
    EXISTS (
      SELECT 1 FROM public.stores AS s
      WHERE s.id = products.store_id AND s.user_id = (SELECT auth.uid())
    )
  );
CREATE POLICY products_owner_update ON public.products
  FOR UPDATE TO authenticated
  USING (
    EXISTS (
      SELECT 1 FROM public.stores AS s
      WHERE s.id = products.store_id AND s.user_id = (SELECT auth.uid())
    )
  )
  WITH CHECK (
    EXISTS (
      SELECT 1 FROM public.stores AS s
      WHERE s.id = products.store_id AND s.user_id = (SELECT auth.uid())
    )
  );
CREATE POLICY products_owner_delete ON public.products
  FOR DELETE TO authenticated
  USING (
    EXISTS (
      SELECT 1 FROM public.stores AS s
      WHERE s.id = products.store_id AND s.user_id = (SELECT auth.uid())
    )
  );

COMMIT;
