BEGIN;

INSERT INTO storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
VALUES
  ('creator-assets', 'creator-assets', true, 10485760, ARRAY['image/png','image/jpeg','image/webp','image/gif']),
  ('product-files', 'product-files', false, 26214400, ARRAY[
    'application/pdf','application/zip','application/x-zip-compressed','application/vnd.rar','application/x-7z-compressed',
    'text/plain','text/csv','application/rtf','application/msword',
    'application/vnd.openxmlformats-officedocument.wordprocessingml.document','application/vnd.ms-excel',
    'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet','application/vnd.ms-powerpoint',
    'application/vnd.openxmlformats-officedocument.presentationml.presentation'
  ])
ON CONFLICT (id) DO UPDATE
SET name = EXCLUDED.name,
    public = EXCLUDED.public,
    file_size_limit = EXCLUDED.file_size_limit,
    allowed_mime_types = EXCLUDED.allowed_mime_types;

CREATE POLICY creator_assets_owner_insert ON storage.objects
FOR INSERT TO authenticated
WITH CHECK (
  bucket_id = 'creator-assets'
  AND name ~ '^(avatars|covers|products)/[0-9a-fA-F-]{36}/[0-9a-fA-F-]{36}/[^/]+$'
  AND split_part(name, '/', 3) = (SELECT auth.uid())::text
  AND EXISTS (
    SELECT 1 FROM public.stores AS s
    WHERE s.id = split_part(name, '/', 2)::uuid
      AND s.user_id = (SELECT auth.uid())
  )
);

CREATE POLICY creator_assets_owner_update ON storage.objects
FOR UPDATE TO authenticated
USING (
  bucket_id = 'creator-assets'
  AND name ~ '^(avatars|covers|products)/[0-9a-fA-F-]{36}/[0-9a-fA-F-]{36}/[^/]+$'
  AND split_part(name, '/', 3) = (SELECT auth.uid())::text
  AND EXISTS (
    SELECT 1 FROM public.stores AS s
    WHERE s.id = split_part(name, '/', 2)::uuid
      AND s.user_id = (SELECT auth.uid())
  )
)
WITH CHECK (
  bucket_id = 'creator-assets'
  AND name ~ '^(avatars|covers|products)/[0-9a-fA-F-]{36}/[0-9a-fA-F-]{36}/[^/]+$'
  AND split_part(name, '/', 3) = (SELECT auth.uid())::text
  AND EXISTS (
    SELECT 1 FROM public.stores AS s
    WHERE s.id = split_part(name, '/', 2)::uuid
      AND s.user_id = (SELECT auth.uid())
  )
);

CREATE POLICY creator_assets_owner_delete ON storage.objects
FOR DELETE TO authenticated
USING (
  bucket_id = 'creator-assets'
  AND name ~ '^(avatars|covers|products)/[0-9a-fA-F-]{36}/[0-9a-fA-F-]{36}/[^/]+$'
  AND split_part(name, '/', 3) = (SELECT auth.uid())::text
  AND EXISTS (
    SELECT 1 FROM public.stores AS s
    WHERE s.id = split_part(name, '/', 2)::uuid
      AND s.user_id = (SELECT auth.uid())
  )
);

CREATE POLICY product_files_creator_insert ON storage.objects
FOR INSERT TO authenticated
WITH CHECK (
  bucket_id = 'product-files'
  AND name ~ '^[0-9a-fA-F-]{36}/[0-9a-fA-F-]{36}/[^/]+$'
  AND split_part(name, '/', 1) = (SELECT auth.uid())::text
  AND EXISTS (
    SELECT 1 FROM public.products AS p
    JOIN public.stores AS s ON s.id = p.store_id
    WHERE p.id = split_part(name, '/', 2)::uuid
      AND s.user_id = (SELECT auth.uid())
  )
);

CREATE POLICY product_files_creator_update ON storage.objects
FOR UPDATE TO authenticated
USING (
  bucket_id = 'product-files'
  AND name ~ '^[0-9a-fA-F-]{36}/[0-9a-fA-F-]{36}/[^/]+$'
  AND split_part(name, '/', 1) = (SELECT auth.uid())::text
  AND EXISTS (
    SELECT 1 FROM public.products AS p
    JOIN public.stores AS s ON s.id = p.store_id
    WHERE p.id = split_part(name, '/', 2)::uuid
      AND s.user_id = (SELECT auth.uid())
  )
)
WITH CHECK (
  bucket_id = 'product-files'
  AND name ~ '^[0-9a-fA-F-]{36}/[0-9a-fA-F-]{36}/[^/]+$'
  AND split_part(name, '/', 1) = (SELECT auth.uid())::text
  AND EXISTS (
    SELECT 1 FROM public.products AS p
    JOIN public.stores AS s ON s.id = p.store_id
    WHERE p.id = split_part(name, '/', 2)::uuid
      AND s.user_id = (SELECT auth.uid())
  )
);

CREATE POLICY product_files_creator_delete ON storage.objects
FOR DELETE TO authenticated
USING (
  bucket_id = 'product-files'
  AND name ~ '^[0-9a-fA-F-]{36}/[0-9a-fA-F-]{36}/[^/]+$'
  AND split_part(name, '/', 1) = (SELECT auth.uid())::text
  AND EXISTS (
    SELECT 1 FROM public.products AS p
    JOIN public.stores AS s ON s.id = p.store_id
    WHERE p.id = split_part(name, '/', 2)::uuid
      AND s.user_id = (SELECT auth.uid())
  )
);

COMMIT;
