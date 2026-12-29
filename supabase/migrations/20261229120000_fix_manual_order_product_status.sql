BEGIN;

CREATE OR REPLACE FUNCTION public.create_manual_order(
  p_customer_name text,
  p_customer_email text,
  p_items jsonb
)
RETURNS uuid
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_user_id uuid := auth.uid();
  v_store_id uuid;
  v_order_id uuid;
  v_currency text;
  v_total bigint;
  v_item jsonb;
  v_product record;
  v_quantity integer;
  v_unit_price bigint;
  v_line_total bigint;
BEGIN
  IF v_user_id IS NULL THEN
    RAISE EXCEPTION 'Authentication required';
  END IF;

  SELECT s.id INTO v_store_id
  FROM public.stores AS s
  WHERE s.user_id = v_user_id
  LIMIT 1;
  IF v_store_id IS NULL THEN
    RAISE EXCEPTION 'Store not found';
  END IF;

  IF p_items IS NULL
     OR pg_catalog.jsonb_typeof(p_items) IS DISTINCT FROM 'array'
     OR pg_catalog.jsonb_array_length(p_items) = 0
     OR pg_catalog.jsonb_array_length(p_items) > 50 THEN
    RAISE EXCEPTION 'Invalid items';
  END IF;

  DROP TABLE IF EXISTS pg_temp._manual_order_items;
  CREATE TEMP TABLE pg_temp._manual_order_items (
    product_id uuid,
    product_name text,
    unit_price_minor bigint,
    quantity integer,
    line_total_minor bigint,
    currency text
  ) ON COMMIT DROP;

  FOR v_item IN
    SELECT item.value
    FROM pg_catalog.jsonb_array_elements(p_items) AS item(value)
  LOOP
    v_quantity := (v_item ->> 'quantity')::integer;
    IF v_quantity < 1 OR v_quantity > 100 THEN
      RAISE EXCEPTION 'Invalid quantity';
    END IF;

    SELECT p.id, p.name, p.price, p.currency
    INTO v_product
    FROM public.products AS p
    WHERE p.id = (v_item ->> 'productId')::uuid
      AND p.store_id = v_store_id
      AND p.status = 'published'
      AND p.price IS NOT NULL
      AND p.price > 0;
    IF NOT FOUND THEN
      RAISE EXCEPTION 'Product unavailable';
    END IF;

    v_unit_price := pg_catalog.round(v_product.price * 100);
    IF v_unit_price <= 0 THEN
      RAISE EXCEPTION 'Product price is below the minimum payable amount';
    END IF;
    v_line_total := v_unit_price * v_quantity;

    IF v_currency IS NULL THEN
      v_currency := v_product.currency;
    ELSIF v_currency <> v_product.currency THEN
      RAISE EXCEPTION 'Currency mismatch';
    END IF;

    INSERT INTO pg_temp._manual_order_items
      (product_id, product_name, unit_price_minor, quantity, line_total_minor, currency)
    VALUES
      (v_product.id, v_product.name, v_unit_price, v_quantity, v_line_total, v_product.currency);
  END LOOP;

  SELECT pg_catalog.sum(line_total_minor)::bigint
  INTO v_total
  FROM pg_temp._manual_order_items;

  INSERT INTO public.orders (
    store_id, customer_name, customer_email, status, currency, subtotal_minor, total_minor
  )
  VALUES (
    v_store_id,
    nullif(pg_catalog.left(pg_catalog.btrim(p_customer_name), 160), ''),
    nullif(pg_catalog.left(pg_catalog.btrim(p_customer_email), 320), ''),
    'pending', v_currency, v_total, v_total
  )
  RETURNING id INTO v_order_id;

  INSERT INTO public.order_items (
    order_id, product_id, product_name, unit_price_minor, quantity, line_total_minor
  )
  SELECT v_order_id, product_id, product_name, unit_price_minor, quantity, line_total_minor
  FROM pg_temp._manual_order_items;

  RETURN v_order_id;
END;
$$;

REVOKE ALL ON FUNCTION public.create_manual_order(text, text, jsonb) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.create_manual_order(text, text, jsonb) TO authenticated;

COMMIT;
