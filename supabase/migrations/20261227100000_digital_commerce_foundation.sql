begin;

alter table public.orders
  add column if not exists customer_user_id uuid references auth.users(id) on delete set null;

alter table public.orders enable row level security;
grant select, update on public.orders to service_role;
grant select on public.order_items, public.payments, public.product_files, public.products, public.stores to service_role;
revoke update on public.orders from authenticated;
grant update (status) on public.orders to authenticated;
drop policy if exists orders_customer_select on public.orders;
create policy orders_customer_select on public.orders
for select to authenticated
using (customer_user_id = (select auth.uid()));

drop policy if exists order_items_customer_select on public.order_items;
create policy order_items_customer_select on public.order_items
for select to authenticated
using (exists (
  select 1 from public.orders o
  where o.id = order_items.order_id
    and o.customer_user_id = (select auth.uid())
));

create table if not exists public.digital_product_details (
  product_id uuid primary key references public.products(id) on delete cascade,
  category text not null default 'other' check (category in (
    'canva_graphic_templates','digital_planners','ebooks_workbooks','notion_templates','ai_prompt_packs',
    'resume_templates','social_media_kits','website_assets','courses_learning',
    'business_tools','stock_assets','bundles','other'
  )),
  tags text[] not null default '{}',
  preview_gallery jsonb not null default '[]'::jsonb check (jsonb_typeof(preview_gallery) = 'array' and jsonb_array_length(preview_gallery) <= 20),
  license_type text not null default 'personal' check (license_type in ('personal','commercial','extended_commercial','creator_defined')),
  license_terms text not null default '',
  license_version integer not null default 1 check (license_version > 0),
  copyright_notice text not null default '',
  customer_instructions text not null default '',
  seo_title text,
  seo_description text,
  localized_content jsonb not null default '{}'::jsonb check (jsonb_typeof(localized_content) = 'object'),
  available_countries text[] not null default array['*']::text[],
  regional_prices jsonb not null default '{}'::jsonb check (jsonb_typeof(regional_prices) = 'object'),
  tax_category text not null default 'digital_general',
  download_expiry_days integer check (download_expiry_days is null or download_expiry_days between 1 and 3650),
  updated_at timestamptz not null default now(),
  check (cardinality(tags) <= 40 and cardinality(available_countries) <= 250),
  check (seo_title is null or char_length(seo_title) <= 160),
  check (seo_description is null or char_length(seo_description) <= 320)
);

alter table public.order_items
  add column if not exists license_snapshot jsonb not null default '{}'::jsonb
    check (jsonb_typeof(license_snapshot) = 'object');

create or replace function public.snapshot_order_item_license()
returns trigger language plpgsql set search_path = '' as $$
declare v_snapshot jsonb;
begin
  if new.product_id is not null then
    select pg_catalog.jsonb_build_object(
      'license_type', d.license_type,
      'license_terms', d.license_terms,
      'license_version', d.license_version,
      'copyright_notice', d.copyright_notice,
      'captured_at', pg_catalog.now()
    ) into v_snapshot
    from public.digital_product_details d where d.product_id = new.product_id;
    new.license_snapshot := coalesce(v_snapshot, '{}'::jsonb);
  end if;
  return new;
end; $$;
create trigger snapshot_order_item_license
before insert on public.order_items for each row execute function public.snapshot_order_item_license();
revoke all on function public.snapshot_order_item_license() from public, anon, authenticated;

create or replace function public.validate_digital_product_details()
returns trigger language plpgsql set search_path = '' as $$
begin
  if exists (select 1 from pg_catalog.unnest(new.tags) t(value) where char_length(btrim(t.value)) not between 1 and 80) then
    raise exception 'invalid_digital_product_tag';
  end if;
  if exists (select 1 from pg_catalog.unnest(new.available_countries) c(code) where c.code <> '*' and c.code !~ '^[A-Z]{2}$') then
    raise exception 'invalid_digital_product_country';
  end if;
  if char_length(new.license_terms) > 8000 or char_length(new.copyright_notice) > 500
    or char_length(new.customer_instructions) > 8000 or char_length(new.tax_category) not between 1 and 80
    or pg_catalog.pg_column_size(new.localized_content) > 50000 or pg_catalog.pg_column_size(new.regional_prices) > 50000 then
    raise exception 'digital_product_details_too_large';
  end if;
  if exists (
    select 1 from pg_catalog.jsonb_array_elements(new.preview_gallery) item
    where pg_catalog.jsonb_typeof(item) <> 'string'
      or char_length(item #>> '{}') > 2048
      or item #>> '{}' !~* '^https://[^/[:space:]]+'
  ) then raise exception 'invalid_digital_product_preview'; end if;
  return new;
end; $$;
create trigger validate_digital_product_details
before insert or update on public.digital_product_details
for each row execute function public.validate_digital_product_details();

alter table public.digital_product_details enable row level security;
grant select, insert, update, delete on public.digital_product_details to authenticated;
grant select on public.digital_product_details to anon;
create policy digital_details_public_or_owner_read on public.digital_product_details
for select to anon, authenticated using (
  exists (select 1 from public.products p join public.stores s on s.id = p.store_id
    where p.id = digital_product_details.product_id
      and ((p.status = 'published' and s.is_published) or s.user_id = (select auth.uid())))
);
create policy digital_details_owner_insert on public.digital_product_details
for insert to authenticated with check (
  exists (select 1 from public.products p join public.stores s on s.id = p.store_id
    where p.id = digital_product_details.product_id and s.user_id = (select auth.uid()))
);
create policy digital_details_owner_update on public.digital_product_details
for update to authenticated using (
  exists (select 1 from public.products p join public.stores s on s.id = p.store_id
    where p.id = digital_product_details.product_id and s.user_id = (select auth.uid()))
) with check (
  exists (select 1 from public.products p join public.stores s on s.id = p.store_id
    where p.id = digital_product_details.product_id and s.user_id = (select auth.uid()))
);
create policy digital_details_owner_delete on public.digital_product_details
for delete to authenticated using (
  exists (select 1 from public.products p join public.stores s on s.id = p.store_id
    where p.id = digital_product_details.product_id and s.user_id = (select auth.uid()))
);

alter table public.product_files
  add column if not exists version_number integer not null default 1 check (version_number > 0),
  add column if not exists is_current boolean not null default true,
  add column if not exists max_downloads_per_order integer check (max_downloads_per_order is null or max_downloads_per_order between 1 and 1000),
  add column if not exists replaced_at timestamptz;
create index if not exists product_files_current_product_idx
  on public.product_files(product_id, created_at desc) where is_current;

create table if not exists public.product_file_version_history (
  id uuid primary key default gen_random_uuid(),
  product_id uuid not null references public.products(id) on delete restrict,
  version_number integer not null check (version_number > 0),
  storage_path text not null,
  original_filename text not null,
  mime_type text not null,
  file_size_bytes bigint not null check (file_size_bytes > 0),
  archived_at timestamptz not null default now(),
  unique(product_id, version_number, storage_path)
);
alter table public.product_file_version_history enable row level security;
revoke all on public.product_file_version_history from public, anon, authenticated;
grant select, insert on public.product_file_version_history to service_role;

create table if not exists public.digital_product_download_events (
  id uuid primary key default gen_random_uuid(),
  order_id uuid not null references public.orders(id) on delete restrict,
  product_id uuid not null references public.products(id) on delete restrict,
  file_id uuid not null references public.product_files(id) on delete restrict,
  customer_user_id uuid not null references auth.users(id) on delete cascade,
  requested_at timestamptz not null default now()
);
create index if not exists digital_download_events_limit_idx
  on public.digital_product_download_events(order_id, file_id, requested_at desc);
create index if not exists digital_download_events_user_time_idx
  on public.digital_product_download_events(customer_user_id, requested_at desc);
alter table public.digital_product_download_events enable row level security;
revoke all on public.digital_product_download_events from public, anon, authenticated;
grant select, insert on public.digital_product_download_events to service_role;

create or replace function public.authorize_digital_product_download(
  p_order_id uuid,
  p_product_id uuid,
  p_file_id uuid,
  p_customer_user_id uuid
) returns boolean
language plpgsql security definer set search_path = '' as $$
declare
  v_order public.orders;
  v_limit integer;
  v_used bigint;
  v_recent bigint;
begin
  if p_order_id is null or p_product_id is null or p_file_id is null or p_customer_user_id is null then return false; end if;
  perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended(p_customer_user_id::text, 0));
  select count(*) into v_recent from public.digital_product_download_events e
    where e.customer_user_id = p_customer_user_id and e.requested_at > pg_catalog.now() - interval '10 minutes';
  if v_recent >= 30 then return false; end if;
  select * into v_order from public.orders o
    where o.id = p_order_id and o.customer_user_id = p_customer_user_id
      and o.status <> 'cancelled' for update;
  if not found then return false; end if;
  if not exists (
    select 1 from public.payments p where p.order_id = p_order_id
      and p.provider = 'razorpay' and p.status = 'captured'
      and p.provider_payment_id is not null
  ) then return false; end if;
  if not exists (
    select 1 from public.order_items i where i.order_id = p_order_id and i.product_id = p_product_id
  ) then return false; end if;
  select f.max_downloads_per_order into v_limit from public.product_files f
    where f.id = p_file_id and f.product_id = p_product_id and f.is_current for update;
  if not found then return false; end if;
  if exists (
    select 1 from public.digital_product_details d where d.product_id = p_product_id
      and d.download_expiry_days is not null
      and v_order.created_at + pg_catalog.make_interval(days => d.download_expiry_days) <= pg_catalog.now()
  ) then return false; end if;
  if v_limit is not null then
    select count(*) into v_used from public.digital_product_download_events e
      where e.order_id = p_order_id and e.file_id = p_file_id;
    if v_used >= v_limit then return false; end if;
  end if;
  insert into public.digital_product_download_events(order_id, product_id, file_id, customer_user_id)
    values (p_order_id, p_product_id, p_file_id, p_customer_user_id);
  return true;
end; $$;
revoke all on function public.authorize_digital_product_download(uuid, uuid, uuid, uuid) from public, anon, authenticated;
grant execute on function public.authorize_digital_product_download(uuid, uuid, uuid, uuid) to service_role;

commit;
