-- ==============================================================================================
-- 20261213_edit_order_in_place.sql
-- Description: SỬA ĐƠN TẠI CHỖ (Nhật ký bán hàng + nút Sửa ở POS). Trước đây "Sửa" = xoá đơn cũ
-- rồi tạo đơn mới (đổi id, đổi số, đổi giờ). Giờ đơn giữ nguyên id / order_no / created_at / bàn,
-- chỉ thay món + tính lại tiền, và mang dấu "Đã sửa bởi X" như dấu "Đã xóa".
--
--   orders.edited_at / edited_by — lần sửa gần nhất (nhãn trên thẻ Nhật ký).
--   orders.edit_history          — mảng bản chụp các phiên bản TRƯỚC mỗi lần sửa
--                                  ({replaced_at, replaced_by, total, items:[{name,quantity,options,note}]}).
--
-- Kho: tồn kho tính lại từ order_items của đơn chưa xoá (rpc_ingredient_stock) → thay món là
-- kho tự khớp, không cần hoàn/trừ tay.
--
-- price_order_items: vòng tính giá + giá vốn + ghi order_items, tách NGUYÊN VĂN từ
-- bulk_create_orders (20261029) để edit_order dùng chung — giá lúc sửa không bao giờ lệch giá
-- lúc tạo, và lần đổi giá sau chỉ sửa một chỗ. Hàm NỘI BỘ: revoke cả authenticated + INTERNAL_ONLY.
-- Chương trình giảm giá được xét theo created_at GỐC của đơn (không phải lúc sửa).
--
-- orders_sync trả thêm edited_at để máy khác nạp lại món của đơn vừa sửa (diffOrderHeads).
-- Mọi hàm: SET search_path = public + ownership guard + REVOKE/GRANT (xem CLAUDE.md).
-- ==============================================================================================
BEGIN;

ALTER TABLE orders ADD COLUMN IF NOT EXISTS edited_at TIMESTAMPTZ;
ALTER TABLE orders ADD COLUMN IF NOT EXISTS edited_by TEXT;
ALTER TABLE orders ADD COLUMN IF NOT EXISTS edit_history JSONB;

CREATE OR REPLACE FUNCTION public.price_order_items(
  p_order_id UUID, p_address_id UUID, p_table_name TEXT, p_time TIMESTAMPTZ, p_items JSONB,
  OUT o_total INTEGER, OUT o_cost NUMERIC, OUT o_program INTEGER)
LANGUAGE plpgsql
SET search_path = public
AS $$
DECLARE
  item_rec JSONB;
  extra_id_txt TEXT;
  topping_id_txt TEXT;
  ing_rec RECORD; -- reused across the recipe / extra_ingredients / topping_ingredients COGS loops (sequential, never overlap)
  v_product_id UUID;
  v_quantity INTEGER;
  v_extra_ids JSONB;
  v_topping_ids JSONB;
  v_unit_price INTEGER;
  v_discount_price INTEGER; -- giá đã áp discount_programs cho món hiện tại, nếu có chương trình khớp
  v_program_line INTEGER;   -- tiền chương trình giảm cho DÒNG hiện tại (đã nhân số lượng)
  v_extras_price INTEGER;
  v_extra_price INTEGER; -- reused across the extra_ids / topping_ids price loops (sequential, never overlap)
  v_extra_name TEXT;
  v_options_text TEXT;
  v_line_cogs NUMERIC;
  v_ing_cost INTEGER;
BEGIN
  o_total := 0;
  o_cost := 0;
  o_program := 0;
  FOR item_rec IN SELECT * FROM jsonb_array_elements(p_items)
  LOOP
    v_product_id := (item_rec->>'product_id')::UUID;
    v_quantity := (item_rec->>'quantity')::INTEGER;
    v_extra_ids := COALESCE(item_rec->'extra_ids', '[]'::JSONB);
    v_topping_ids := COALESCE(item_rec->'topping_ids', '[]'::JSONB);

    -- Selling price from the DB, never the client. The address match also closes a
    -- cross-tenant hole (referencing another shop's product_id).
    SELECT price INTO v_unit_price FROM products WHERE id = v_product_id AND owner_address_id = p_address_id;
    IF NOT FOUND THEN
      RAISE EXCEPTION 'Invalid product % for address %', v_product_id, p_address_id USING ERRCODE = 'invalid_parameter_value';
    END IF;

    -- Chương trình giảm giá đang bật + đúng lịch (giờ VN) cho món này → ghi đè giá gốc.
    -- days_of_week rỗng = không lọc theo thứ; start/end_date NULL = không giới hạn phía đó —
    -- 2 bộ lọc độc lập, dùng riêng hay kết hợp đều được.
    SELECT MIN(
      CASE dp.type
        WHEN 'fixed'  THEN dp.value
        WHEN 'amount' THEN GREATEST(v_unit_price - dp.value, 0)
        ELSE               ROUND(v_unit_price * (100 - LEAST(dp.value, 100)) / 100.0)
      END
    ) INTO v_discount_price
    FROM discount_programs dp
    JOIN discount_program_products dpp ON dpp.discount_program_id = dp.id
    WHERE dpp.product_id = v_product_id
      AND dp.address_id = p_address_id
      AND dp.enabled
      AND (
        dp.table_scope = 'all'
        OR (dp.table_scope = 'takeaway' AND p_table_name IS NULL)
        OR (dp.table_scope = 'dine_in' AND p_table_name IS NOT NULL)
      )
      AND (dp.start_date IS NULL OR (p_time AT TIME ZONE 'Asia/Ho_Chi_Minh')::date >= dp.start_date)
      AND (dp.end_date IS NULL OR (p_time AT TIME ZONE 'Asia/Ho_Chi_Minh')::date <= dp.end_date)
      AND (
        dp.days_of_week = '{}'
        OR EXTRACT(DOW FROM p_time AT TIME ZONE 'Asia/Ho_Chi_Minh')::SMALLINT = ANY(dp.days_of_week)
      );

    -- Giá bán giữ nguyên giá gốc; phần chương trình giảm thành discount_amount (xem đầu file).
    -- GREATEST(...,0): chương trình 'fixed' đặt đồng giá CAO hơn giá gốc thì coi như không
    -- giảm, không được cộng tiền vào đơn bằng "giảm giá" âm.
    v_program_line := CASE
      WHEN v_discount_price IS NULL THEN 0
      ELSE GREATEST(v_unit_price - v_discount_price, 0) * v_quantity
    END;
    o_program := o_program + v_program_line;

    v_extras_price := 0;
    v_options_text := NULL;
    FOR extra_id_txt IN SELECT * FROM jsonb_array_elements_text(v_extra_ids)
    LOOP
      SELECT price, name INTO v_extra_price, v_extra_name
      FROM product_extras
      WHERE id = extra_id_txt::UUID AND product_id = v_product_id AND address_id = p_address_id;
      IF NOT FOUND THEN
        RAISE EXCEPTION 'Invalid extra % for product %', extra_id_txt, v_product_id USING ERRCODE = 'invalid_parameter_value';
      END IF;
      v_extras_price := v_extras_price + v_extra_price;
      v_options_text := CASE WHEN v_options_text IS NULL THEN v_extra_name ELSE v_options_text || ', ' || v_extra_name END;
    END LOOP;

    -- Toppings: thực thể toàn cục (không product_id) — chỉ chấp nhận nếu món này thật sự
    -- được gắn topping đó qua product_toppings (chặn client tự gán topping bừa cho món
    -- không liên quan, dù topping vẫn thuộc đúng address).
    FOR topping_id_txt IN SELECT * FROM jsonb_array_elements_text(v_topping_ids)
    LOOP
      SELECT price, name INTO v_extra_price, v_extra_name
      FROM toppings
      WHERE id = topping_id_txt::UUID AND address_id = p_address_id;
      IF NOT FOUND THEN
        RAISE EXCEPTION 'Invalid topping % for address %', topping_id_txt, p_address_id USING ERRCODE = 'invalid_parameter_value';
      END IF;
      IF NOT EXISTS (
        SELECT 1 FROM product_toppings
        WHERE product_id = v_product_id AND topping_id = topping_id_txt::UUID
      ) THEN
        RAISE EXCEPTION 'Topping % not linked to product %', topping_id_txt, v_product_id USING ERRCODE = 'invalid_parameter_value';
      END IF;
      v_extras_price := v_extras_price + v_extra_price;
      v_options_text := CASE WHEN v_options_text IS NULL THEN v_extra_name ELSE v_options_text || ', ' || v_extra_name END;
    END LOOP;

    o_total := o_total + (v_unit_price + v_extras_price) * v_quantity;

    -- COGS: recipe ingredients of the product + of each selected extra + of each selected
    -- topping's own recipe, priced at this address's ingredient_costs (mirrors
    -- calculateItemCost in src/utils/inventory.js, now the source of truth instead of a
    -- client-side estimate).
    v_line_cogs := 0;
    FOR ing_rec IN SELECT ingredient, amount FROM recipes WHERE product_id = v_product_id AND address_id = p_address_id
    LOOP
      SELECT unit_cost INTO v_ing_cost FROM ingredient_costs WHERE ingredient = ing_rec.ingredient AND address_id = p_address_id;
      v_line_cogs := v_line_cogs + COALESCE(v_ing_cost, 0) * ing_rec.amount;
    END LOOP;
    FOR extra_id_txt IN SELECT * FROM jsonb_array_elements_text(v_extra_ids)
    LOOP
      FOR ing_rec IN SELECT ingredient, amount FROM extra_ingredients WHERE extra_id = extra_id_txt::UUID
      LOOP
        SELECT unit_cost INTO v_ing_cost FROM ingredient_costs WHERE ingredient = ing_rec.ingredient AND address_id = p_address_id;
        v_line_cogs := v_line_cogs + COALESCE(v_ing_cost, 0) * ing_rec.amount;
      END LOOP;
    END LOOP;
    FOR topping_id_txt IN SELECT * FROM jsonb_array_elements_text(v_topping_ids)
    LOOP
      -- Có nguồn → 1 dòng (nguồn × định lượng); không → công thức topping_ingredients như cũ.
      FOR ing_rec IN
        SELECT source_ingredient AS ingredient, source_amount AS amount FROM toppings
        WHERE id = topping_id_txt::UUID AND source_ingredient IS NOT NULL
        UNION ALL
        SELECT ti.ingredient, ti.amount FROM topping_ingredients ti
        WHERE ti.topping_id = topping_id_txt::UUID
          AND NOT EXISTS (SELECT 1 FROM toppings t WHERE t.id = ti.topping_id AND t.source_ingredient IS NOT NULL)
      LOOP
        SELECT unit_cost INTO v_ing_cost FROM ingredient_costs WHERE ingredient = ing_rec.ingredient AND address_id = p_address_id;
        v_line_cogs := v_line_cogs + COALESCE(v_ing_cost, 0) * ing_rec.amount;
      END LOOP;
    END LOOP;
    o_cost := o_cost + v_line_cogs * v_quantity;

    -- discount_amount: phần thêm của 20260816_order_items_line_discount.sql, giữ nguyên khi
    -- khôi phục thân hàm — resolved-amount theo dòng, cùng trust model với discount_amount
    -- cấp đơn (client-declared, xem comment ở migration đó). Cộng thêm phần chương trình giảm
    -- của dòng này: bill in cần biết dòng nào được giảm để in giá gạch ngang.
    -- note (20260911): rỗng → NULL như table_name; cắt 200 ký tự (khớp maxLength ô nhập ở CartNoteModal.jsx).
    INSERT INTO order_items (order_id, product_id, quantity, options, unit_cost, extra_ids, topping_ids, discount_amount, note)
    VALUES (p_order_id, v_product_id, v_quantity, v_options_text, ROUND(v_line_cogs)::INTEGER, v_extra_ids, v_topping_ids, COALESCE((item_rec->>'discount_amount')::INTEGER, 0) + v_program_line,
            LEFT(NULLIF(TRIM(COALESCE(item_rec->>'note', '')), ''), 200));
  END LOOP;
END;
$$;

CREATE OR REPLACE FUNCTION public.bulk_create_orders(orders_payload JSONB)
RETURNS VOID
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  order_rec JSONB;
  new_order_id UUID;
  new_order_time TIMESTAMPTZ;
  v_address_id UUID;
  v_discount_amount INTEGER;
  v_discount_capped INTEGER;
  v_table_name TEXT;
  v_order_total INTEGER;
  v_order_cost NUMERIC;
  v_order_no INTEGER;
  v_program_total INTEGER;  -- cộng dồn phần chương trình giảm của cả đơn
BEGIN
  -- ORDER BY address_id, table_name, rồi ord — xem lý do deadlock ở đầu 20260814. WITH
  -- ORDINALITY giữ vị trí gốc trong mảng làm tiêu chí phụ cuối cùng.
  FOR order_rec IN
    SELECT elem FROM jsonb_array_elements(orders_payload) WITH ORDINALITY AS t(elem, ord)
    ORDER BY elem->>'address_id', elem->>'table_name', ord
  LOOP
    v_address_id := (order_rec->>'address_id')::UUID;

    -- Ownership guard. Allows admin / direct manager / co-manager via user_address_access.
    -- Skip when auth.uid() IS NULL (service_role / migrations bypass, mirroring RLS).
    IF auth.uid() IS NOT NULL AND NOT EXISTS (
        SELECT 1 FROM addresses
        WHERE id = v_address_id
          AND (
              public.is_admin_auth(auth.uid())
              OR manager_id = public.auth_owner_id(auth.uid())
              OR id IN (SELECT address_id FROM user_address_access WHERE auth_id = auth.uid())
          )
    ) THEN
        RAISE EXCEPTION 'Permission denied for address %', v_address_id USING ERRCODE = 'insufficient_privilege';
    END IF;

    new_order_time := COALESCE((order_rec->>'created_at')::TIMESTAMPTZ, now());
    v_discount_amount := COALESCE((order_rec->>'discount_amount')::INTEGER, 0);
    -- Nhãn bàn: chuỗi rỗng = không có bàn (client gửi input chưa điền), chuẩn hoá về NULL.
    v_table_name := NULLIF(TRIM(COALESCE(order_rec->>'table_name', '')), '');

    -- Insert with placeholder totals, backfilled below once every line is priced —
    -- avoids computing each line twice (once to sum, once to insert order_items).
    -- discount_amount cũng là placeholder: giá trị thật chỉ kẹp được sau khi biết tiền hàng.
    -- order_no chưa gán ở đây — chỉ gán khi biết chắc đây là hàng MỚI (new_order_id NOT NULL,
    -- xem dưới), và gán muộn nhất có thể (ngay trước UPDATE tổng cuối, xem đầu 20260814).
    -- Use client-supplied id if present (POS optimistic-UI identity / offline-sync retry
    -- identity), else default. ON CONFLICT DO NOTHING makes a retry of an id that already
    -- committed a no-op instead of a duplicate-key error or a second random-id row.
    INSERT INTO orders (id, total, total_cost, discount_amount, payment_method, address_id, staff_name, table_name, created_at)
    VALUES (
      COALESCE((order_rec->>'id')::UUID, gen_random_uuid()),
      0, 0, GREATEST(v_discount_amount, 0),
      order_rec->>'payment_method',
      v_address_id,
      order_rec->>'staff_name',
      v_table_name,
      new_order_time
    )
    ON CONFLICT (id) DO NOTHING
    RETURNING id INTO new_order_id;

    IF new_order_id IS NULL THEN
      -- Row already existed — a prior call with this id already fully committed
      -- order_items and totals (and already got an order_no). Nothing left to do.
      CONTINUE;
    END IF;

    v_order_no := NULL; -- reset mỗi vòng

    SELECT * INTO v_order_total, v_order_cost, v_program_total
    FROM price_order_items(new_order_id, v_address_id, v_table_name, new_order_time, order_rec->'items');

    -- Kẹp ở đây, chỗ duy nhất biết tiền hàng thật: giảm quá tay chỉ về 0 đồng, không âm;
    -- số âm bị chặn ở 0 để không ai cộng thêm tiền vào doanh thu bằng "chiết khấu".
    v_discount_capped := LEAST(GREATEST(v_discount_amount, 0) + v_program_total, v_order_total);

    -- Số hoá đơn: MỌI đơn đều được cấp số, kể cả mang đi (xem đầu file — regression đã vá).
    -- Bàn: "1 bàn 1 số" — gọi thêm dùng lại số của lần mở bàn, không sinh số mới mỗi đợt.
    -- Mang đi: mỗi đơn độc lập, không có khái niệm "gọi thêm cùng 1 lần mở" để dùng lại số —
    -- luôn cấp số MỚI, không cần khoá (không có "bàn" để khoá).
    IF v_table_name IS NOT NULL THEN
      -- Khoá tư vấn theo (địa chỉ, tên bàn): 2 đợt "mở bàn mới" cùng bàn gửi đồng thời phải
      -- tuần tự hoá qua đây, nếu không cả hai đều thấy "bàn chưa có số" và mỗi bên tự cấp
      -- 1 số khác nhau cho CÙNG 1 lần mở bàn. Tự giải phóng cuối transaction.
      PERFORM pg_advisory_xact_lock(hashtextextended(v_address_id::text || ':' || v_table_name, 0));

      -- Bàn đang mở (chưa tính tiền, chưa xoá) đã có đợt nào mang số chưa?
      SELECT order_no INTO v_order_no
      FROM orders
      WHERE address_id = v_address_id
        AND table_name = v_table_name
        AND table_closed_at IS NULL
        AND deleted_at IS NULL
        AND order_no IS NOT NULL
      LIMIT 1;

      IF v_order_no IS NULL THEN
        -- Đợt đầu tiên của lần mở bàn này → cấp số mới. UPDATE...RETURNING khoá đúng 1
        -- hàng addresses cho tới khi transaction này commit — bàn khác cùng địa chỉ mở
        -- đồng thời phải chờ, nên không hai bàn nào lấy trùng số dù client gửi song song.
        UPDATE addresses SET next_order_no = next_order_no + 1
        WHERE id = v_address_id
        RETURNING next_order_no - 1 INTO v_order_no;
      END IF;
    ELSE
      UPDATE addresses SET next_order_no = next_order_no + 1
      WHERE id = v_address_id
      RETURNING next_order_no - 1 INTO v_order_no;
    END IF;

    UPDATE orders
    SET total = v_order_total - v_discount_capped,
        total_cost = ROUND(v_order_cost)::INTEGER,
        discount_amount = v_discount_capped,
        order_no = v_order_no
    WHERE id = new_order_id;
  END LOOP;
END;
$$;

REVOKE EXECUTE ON FUNCTION public.price_order_items(UUID, UUID, TEXT, TIMESTAMPTZ, JSONB) FROM PUBLIC, anon, authenticated;

REVOKE EXECUTE ON FUNCTION public.bulk_create_orders(JSONB) FROM PUBLIC;
REVOKE EXECUTE ON FUNCTION public.bulk_create_orders(JSONB) FROM anon;
GRANT  EXECUTE ON FUNCTION public.bulk_create_orders(JSONB) TO authenticated;

-- p_payload cùng dạng một phần tử của bulk_create_orders: {discount_amount, staff_name, items}.
-- id / address / bàn / giờ lấy từ đơn trong DB, không tin client.
CREATE OR REPLACE FUNCTION public.edit_order(p_order_id UUID, p_payload JSONB)
RETURNS VOID
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_order orders%ROWTYPE;
  v_items JSONB := COALESCE(p_payload->'items', '[]'::JSONB);
  v_staff TEXT := p_payload->>'staff_name';
  v_total INTEGER;
  v_cost NUMERIC;
  v_program INTEGER;
  v_discount INTEGER;
BEGIN
  -- FOR UPDATE: hai máy cùng sửa một đơn thì tuần tự, bản chụp không lẫn món của nhau.
  SELECT * INTO v_order FROM orders WHERE id = p_order_id FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Order % not found', p_order_id USING ERRCODE = 'no_data_found';
  END IF;

  -- Ownership guard. Allows admin / direct manager / co-manager via user_address_access.
  -- Skip when auth.uid() IS NULL (service_role / migrations bypass, mirroring RLS).
  IF auth.uid() IS NOT NULL AND NOT EXISTS (
      SELECT 1 FROM addresses
      WHERE id = v_order.address_id
        AND (
            public.is_admin_auth(auth.uid())
            OR manager_id = public.auth_owner_id(auth.uid())
            OR id IN (SELECT address_id FROM user_address_access WHERE auth_id = auth.uid())
        )
  ) THEN
      RAISE EXCEPTION 'Permission denied for address %', v_order.address_id USING ERRCODE = 'insufficient_privilege';
  END IF;

  IF v_order.deleted_at IS NOT NULL THEN
    RAISE EXCEPTION 'Order % is deleted', p_order_id USING ERRCODE = 'invalid_parameter_value';
  END IF;
  -- Bỏ hết món = xoá đơn, đi nút Xoá (để lại dấu "Đã xóa"), không phải đơn 0đ "Đã sửa".
  IF jsonb_array_length(v_items) = 0 THEN
    RAISE EXCEPTION 'Order must keep at least one item' USING ERRCODE = 'invalid_parameter_value';
  END IF;

  UPDATE orders SET edit_history = COALESCE(edit_history, '[]'::JSONB) || jsonb_build_array(jsonb_build_object(
    'replaced_at', now(),
    'replaced_by', v_staff,
    'total', v_order.total,
    'items', (SELECT COALESCE(jsonb_agg(jsonb_build_object(
                'name', COALESCE(p.name, '?'), 'quantity', oi.quantity, 'options', oi.options, 'note', oi.note)), '[]'::JSONB)
              FROM order_items oi LEFT JOIN products p ON p.id = oi.product_id
              WHERE oi.order_id = p_order_id)
  ))
  WHERE id = p_order_id;

  DELETE FROM order_items WHERE order_id = p_order_id;

  SELECT * INTO v_total, v_cost, v_program
  FROM price_order_items(p_order_id, v_order.address_id, v_order.table_name, v_order.created_at, v_items);

  -- Kẹp y như bulk_create_orders.
  v_discount := LEAST(GREATEST(COALESCE((p_payload->>'discount_amount')::INTEGER, 0), 0) + v_program, v_total);

  UPDATE orders
  SET total = v_total - v_discount,
      total_cost = ROUND(v_cost)::INTEGER,
      discount_amount = v_discount,
      edited_at = now(),
      edited_by = v_staff
  WHERE id = p_order_id;
END;
$$;

REVOKE EXECUTE ON FUNCTION public.edit_order(UUID, JSONB) FROM PUBLIC, anon;
GRANT  EXECUTE ON FUNCTION public.edit_order(UUID, JSONB) TO authenticated;

CREATE OR REPLACE FUNCTION public.orders_sync(p_address_id UUID, p_rev BIGINT DEFAULT NULL)
RETURNS JSONB
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
    v_rev   BIGINT;
    v_since TIMESTAMPTZ;
    v_heads JSONB;
BEGIN
    -- Ownership guard. Allows admin / direct manager / co-manager via user_address_access.
    -- Skip when auth.uid() IS NULL (service_role / migrations bypass, mirroring RLS).
    IF auth.uid() IS NOT NULL AND NOT EXISTS (
        SELECT 1 FROM addresses
        WHERE id = p_address_id
          AND (
              public.is_admin_auth(auth.uid())
              OR manager_id = public.auth_owner_id(auth.uid())
              OR id IN (SELECT address_id FROM user_address_access WHERE auth_id = auth.uid())
          )
    ) THEN
        RAISE EXCEPTION 'Permission denied for address %', p_address_id USING ERRCODE = 'insufficient_privilege';
    END IF;

    SELECT rev INTO v_rev FROM order_sync_marks WHERE address_id = p_address_id;
    v_rev := COALESCE(v_rev, 0);

    IF p_rev IS NOT NULL AND p_rev = v_rev THEN
        RETURN jsonb_build_object('rev', v_rev);
    END IF;

    v_since := date_trunc('day', NOW() AT TIME ZONE 'Asia/Ho_Chi_Minh') AT TIME ZONE 'Asia/Ho_Chi_Minh';

    SELECT COALESCE(jsonb_agg(jsonb_build_object(
        'id',              o.id,
        'total',           o.total,
        'discount_amount', o.discount_amount,
        'deleted_at',      o.deleted_at,
        'deleted_by',      o.deleted_by,
        'served_at',       o.served_at,
        'paid_at',         o.paid_at,
        'print_count',     o.print_count,
        'table_closed_at', o.table_closed_at,
        'table_name',      o.table_name,
        'edited_at',       o.edited_at
    )), '[]'::jsonb)
    INTO v_heads
    FROM orders o
    WHERE o.address_id = p_address_id
      AND o.created_at >= v_since;

    RETURN jsonb_build_object('rev', v_rev, 'heads', v_heads);
END;
$$;

REVOKE EXECUTE ON FUNCTION public.orders_sync(UUID, BIGINT) FROM PUBLIC;
REVOKE EXECUTE ON FUNCTION public.orders_sync(UUID, BIGINT) FROM anon;
GRANT  EXECUTE ON FUNCTION public.orders_sync(UUID, BIGINT) TO authenticated;

COMMIT;
