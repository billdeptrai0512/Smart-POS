-- Phiếu nhập miễn phí (giảm 100%, tổng = 0đ) sửa được như lúc tạo.
-- 1. edit_ingredient_restock: bỏ chặn 'Net amount must be > 0'. process_ingredient_restock vốn đã
--    cho tổng = 0 nên tạo được mà sửa lại báo lỗi. Phần còn lại giữ nguyên bản 20261201. Cùng signature.
-- 2. recompute_group_unit_cost: bỏ lọc `amount > 0`. Phiếu điều chỉnh / phiếu huỷ đã loại bằng cờ
--    adjustment / cancelled; lọc thêm amount làm hàng tặng bị bỏ ra khỏi giá vốn bình quân khi tính lại
--    (sửa / huỷ phiếu khác đẩy giá vốn lên lại), lệch với WAC tăng dần lúc tạo phiếu có tính hàng 0đ.

BEGIN;

CREATE OR REPLACE FUNCTION edit_ingredient_restock(
    p_address_id      UUID,
    p_expense_id      UUID,
    p_qty             NUMERIC,
    p_subtotal        NUMERIC,
    p_discount        NUMERIC,
    p_extra_cost      NUMERIC,
    p_initial_payment NUMERIC,
    p_payment_method  TEXT,
    p_cash_phase      TEXT,
    p_created_at      TIMESTAMPTZ,
    p_staff_name      TEXT
) RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
    v_ingredient    TEXT;
    v_before_stock  NUMERIC;
    v_original_qty  NUMERIC;
    v_qty_delta     NUMERIC;
    v_meta          JSONB;
    v_is_refill     BOOLEAN;
    v_is_adjustment BOOLEAN;
    v_is_cancelled  BOOLEAN;
    v_amount        NUMERIC;
    v_paid          NUMERIC;
    v_paid_at       TIMESTAMPTZ;
    v_old_created   TIMESTAMPTZ;
    v_old_paid      NUMERIC;
    v_excess        NUMERIC;
    v_row           RECORD;
    v_cash_phase    TEXT;
    v_after_stock   NUMERIC;
    v_new_unit_cost NUMERIC;
    v_payment_id    UUID;
BEGIN
    IF p_address_id IS NULL OR p_expense_id IS NULL THEN
        RAISE EXCEPTION 'p_address_id and p_expense_id are required';
    END IF;

    -- Ownership guard (pattern 20260520/20260612). Skip service_role/migrations.
    IF auth.uid() IS NOT NULL AND NOT EXISTS (
        SELECT 1 FROM addresses
        WHERE id = p_address_id
          AND (
              public.is_admin_auth(auth.uid())
              OR manager_id = public.auth_owner_id(auth.uid())
              OR id IN (SELECT address_id FROM user_address_access WHERE auth_id = auth.uid())
          )
    ) THEN
        RAISE EXCEPTION 'Permission denied for address %', p_address_id
            USING ERRCODE = 'insufficient_privilege';
    END IF;

    -- Load + lock row (concurrent edit/cancel cannot race).
    SELECT (metadata->>'ingredient')::TEXT,
           COALESCE((metadata->>'before_stock')::NUMERIC, 0),
           COALESCE((metadata->>'qty')::NUMERIC, 0),
           metadata,
           is_refill,
           COALESCE((metadata->>'adjustment')::BOOLEAN, false),
           COALESCE((metadata->>'cancelled')::BOOLEAN, false),
           created_at
    INTO v_ingredient, v_before_stock, v_original_qty, v_meta,
         v_is_refill, v_is_adjustment, v_is_cancelled, v_old_created
    FROM expenses
    WHERE id = p_expense_id AND address_id = p_address_id
    FOR UPDATE;

    IF v_ingredient IS NULL THEN
        RAISE EXCEPTION 'Entry % not found for address %', p_expense_id, p_address_id;
    END IF;
    IF NOT v_is_refill THEN
        RAISE EXCEPTION 'Entry % is not a restock', p_expense_id;
    END IF;
    IF v_is_adjustment THEN
        RAISE EXCEPTION 'Cannot edit adjustment entry %', p_expense_id;
    END IF;
    IF v_is_cancelled THEN
        RAISE EXCEPTION 'Cannot edit cancelled entry %', p_expense_id;
    END IF;

    -- Validate input.
    IF p_qty <= 0 THEN
        RAISE EXCEPTION 'Quantity must be > 0 (got %)', p_qty;
    END IF;
    IF p_subtotal <= 0 THEN
        RAISE EXCEPTION 'Subtotal must be > 0 (got %)', p_subtotal;
    END IF;
    IF COALESCE(p_discount, 0) < 0 THEN
        RAISE EXCEPTION 'Discount cannot be negative (got %)', p_discount;
    END IF;
    IF COALESCE(p_extra_cost, 0) < 0 THEN
        RAISE EXCEPTION 'Extra cost cannot be negative (got %)', p_extra_cost;
    END IF;

    v_amount := p_subtotal - COALESCE(p_discount, 0) + COALESCE(p_extra_cost, 0);
    IF v_amount < 0 THEN v_amount := 0; END IF;

    v_paid := COALESCE(p_initial_payment, v_amount);
    IF v_paid < 0 THEN v_paid := 0; END IF;
    IF v_paid > v_amount THEN v_paid := v_amount; END IF;

    v_qty_delta   := p_qty - v_original_qty;
    v_after_stock := v_before_stock + p_qty;
    v_cash_phase  := NULLIF(COALESCE(p_cash_phase, ''), '');
    v_paid_at     := COALESCE(p_created_at, v_old_created);

    -- 1. UPDATE expense row (with audit trail).
    UPDATE expenses SET
        amount          = v_amount,
        discount_amount = COALESCE(p_discount, 0),
        extra_cost      = COALESCE(p_extra_cost, 0),
        payment_method  = p_payment_method,
        created_at      = COALESCE(p_created_at, created_at),
        metadata        = v_meta || jsonb_build_object(
            'qty',        p_qty,
            'subtotal',   p_subtotal,
            'cash_phase', COALESCE(v_cash_phase, 'post_close'),
            'after_stock', v_after_stock,
            'edited_at',  to_char(now() AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS"Z"'),
            'edited_by',  p_staff_name
        )
    WHERE id = p_expense_id AND address_id = p_address_id;

    -- 2. Delta cascade: khi qty thay đổi, shift before/after_stock của tất cả các phiếu refill
    --    TIẾP THEO — GIỮ NGUYÊN scope p_address_id (anchor chỉ đúng trên timeline 1 địa chỉ).
    IF v_qty_delta != 0 THEN
        UPDATE expenses SET
            metadata = jsonb_set(
                jsonb_set(
                    metadata,
                    '{before_stock}',
                    to_jsonb(ROUND(
                        COALESCE((metadata->>'before_stock')::NUMERIC, 0) + v_qty_delta,
                        1
                    ))
                ),
                '{after_stock}',
                to_jsonb(ROUND(
                    COALESCE((metadata->>'after_stock')::NUMERIC, 0) + v_qty_delta,
                    1
                ))
            )
        WHERE address_id = p_address_id
          AND is_refill = true
          AND metadata->>'ingredient' = v_ingredient
          AND metadata->>'after_stock' IS NOT NULL
          AND COALESCE((metadata->>'cancelled')::BOOLEAN, false) = false
          AND created_at > COALESCE(p_created_at, (
              SELECT created_at FROM expenses WHERE id = p_expense_id
          ));
    END IF;

    -- 3. Reconcile payments — GIỮ từng lần trả (Dòng tiền tính theo paid_at), không xoá rồi tạo lại.
    -- 3a. Khoản trả ngay lúc mua đi theo ngày mua + hình thức mới. Các lần trả sau đó không đụng.
    UPDATE expense_payments SET
        paid_at        = v_paid_at,
        created_at     = v_paid_at,
        payment_method = COALESCE(p_payment_method, 'cash'),
        cash_phase     = COALESCE(v_cash_phase, 'post_close')
    WHERE expense_id = p_expense_id
      AND paid_at BETWEEN v_old_created - interval '1 minute' AND v_old_created + interval '1 minute';

    SELECT COALESCE(SUM(amount), 0) INTO v_old_paid
    FROM expense_payments WHERE expense_id = p_expense_id;

    -- 3b. Số đã trả giảm (user sửa, hoặc tổng phiếu thấp hơn số đã trả) → trừ từ lần trả gần nhất.
    v_excess := v_old_paid - v_paid;
    IF v_excess > 0 THEN
        FOR v_row IN
            SELECT id, amount FROM expense_payments
            WHERE expense_id = p_expense_id
            ORDER BY paid_at DESC, created_at DESC
        LOOP
            EXIT WHEN v_excess <= 0;
            IF v_row.amount <= v_excess THEN
                DELETE FROM expense_payments WHERE id = v_row.id;
            ELSE
                UPDATE expense_payments SET amount = v_row.amount - v_excess WHERE id = v_row.id;
            END IF;
            v_excess := v_excess - v_row.amount;
        END LOOP;
    END IF;

    -- 3c. Số đã trả tăng qua đường sửa phiếu → phần thêm ghi vào ngày mua. App ghi khoản trả thêm
    --     đúng ngày trả bằng record_invoice_payment, nên nhánh này chỉ còn cho bản app cũ.
    IF v_paid > v_old_paid THEN
        INSERT INTO expense_payments (
            expense_id, address_id, amount, payment_method,
            staff_name, paid_at, created_at, cash_phase
        ) VALUES (
            p_expense_id, p_address_id, v_paid - v_old_paid,
            COALESCE(p_payment_method, 'cash'),
            p_staff_name, v_paid_at, v_paid_at,
            COALESCE(v_cash_phase, 'post_close')
        ) RETURNING id INTO v_payment_id;
    END IF;

    -- 4. Recompute WAC — full re-average trên CẢ NHÓM (no-op mở rộng nếu ungrouped), fan-out.
    --    Query chạy SAU UPDATE nên row đang sửa đã có amount + qty mới.
    v_new_unit_cost := public.recompute_group_unit_cost(p_address_id, v_ingredient);

    IF v_new_unit_cost IS NOT NULL THEN
        -- Sync new_unit_cost vào metadata của row đang sửa (cho display).
        UPDATE expenses
        SET metadata = metadata || jsonb_build_object('new_unit_cost', v_new_unit_cost)
        WHERE id = p_expense_id AND address_id = p_address_id;
    END IF;

    RETURN jsonb_build_object(
        'success',       true,
        'expense_id',    p_expense_id,
        'payment_id',    v_payment_id,
        'amount',        v_amount,
        'paid',          v_paid,
        'owing',         v_amount - v_paid,
        'qty_delta',     v_qty_delta,
        'new_unit_cost', v_new_unit_cost
    );
END;
$$;

REVOKE EXECUTE ON FUNCTION public.edit_ingredient_restock(UUID, UUID, NUMERIC, NUMERIC, NUMERIC, NUMERIC, NUMERIC, TEXT, TEXT, TIMESTAMPTZ, TEXT) FROM PUBLIC, anon;
GRANT  EXECUTE ON FUNCTION public.edit_ingredient_restock(UUID, UUID, NUMERIC, NUMERIC, NUMERIC, NUMERIC, NUMERIC, TEXT, TEXT, TIMESTAMPTZ, TEXT) TO authenticated;

-- Hàm nội bộ (chỉ PERFORM từ RPC SECURITY DEFINER đã guard) — revoke cả authenticated.
CREATE OR REPLACE FUNCTION public.recompute_group_unit_cost(p_address_id UUID, p_ingredient TEXT)
RETURNS NUMERIC
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
    v_total_qty  NUMERIC;
    v_total_cost NUMERIC;
    v_new_cost   NUMERIC;
BEGIN
    -- Hàng tặng (amount = 0) vẫn tính qty → kéo giá vốn bình quân xuống.
    SELECT COALESCE(SUM(COALESCE((metadata->>'qty')::NUMERIC, 0)), 0),
           COALESCE(SUM(amount), 0)
    INTO v_total_qty, v_total_cost
    FROM expenses
    WHERE address_id = ANY(public.get_warehouse_group_address_ids(p_address_id))
      AND is_refill = true
      AND metadata->>'ingredient' = p_ingredient
      AND COALESCE((metadata->>'adjustment')::BOOLEAN, false) = false
      AND COALESCE((metadata->>'cancelled')::BOOLEAN, false) = false;

    IF v_total_qty > 0 THEN
        v_new_cost := ROUND(v_total_cost / v_total_qty);
        PERFORM public.sync_group_unit_cost(p_address_id, p_ingredient, v_new_cost);
    END IF;

    RETURN v_new_cost; -- NULL nếu không còn phiếu mua thật nào — giữ nguyên unit_cost hiện tại
END;
$$;

REVOKE EXECUTE ON FUNCTION public.recompute_group_unit_cost(UUID, TEXT) FROM PUBLIC, anon, authenticated;

COMMIT;
