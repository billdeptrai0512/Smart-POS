-- STAGING INVENTORY SCHEMA (subset) — chỉ để test 4 RPC tiền nhập kho (WAC/cash_phase/owing).
-- KHÔNG phải full app schema. Tiền bán hàng (bulk_create_orders) có schema riêng, xem
-- scripts/staging-order-schema.sql.
-- Sinh tự động từ supabase/schema.sql + migrations. Paste vào SQL Editor STAGING, Run.
-- An toàn re-run: tables IF NOT EXISTS, functions CREATE OR REPLACE.

-- ============ TABLES ============
-- users (từ schema.sql)
CREATE TABLE IF NOT EXISTS users (
  id UUID DEFAULT gen_random_uuid() PRIMARY KEY,
  auth_id UUID REFERENCES auth.users(id),
  name TEXT NOT NULL,
  role TEXT NOT NULL DEFAULT 'staff' CHECK (role IN ('manager', 'staff', 'admin')),
  manager_id UUID REFERENCES users(id), -- staff belongs to a manager
  email TEXT,
  password TEXT NOT NULL DEFAULT '',
  username TEXT -- login username (= phần trước @ của email giả), hiển thị ở panel Nhân sự
);

-- addresses (từ schema.sql)
CREATE TABLE IF NOT EXISTS addresses (
  id UUID DEFAULT gen_random_uuid() PRIMARY KEY,
  manager_id UUID REFERENCES users(id) ON DELETE CASCADE,
  name TEXT NOT NULL,
  ingredient_sort_order JSONB DEFAULT '[]',
  referred_from_address_id UUID REFERENCES addresses(id) ON DELETE SET NULL, -- địa chỉ nguồn đã share-clone (hook referral)
  referral_rewarded_at TIMESTAMPTZ, -- đã thưởng người mời cho địa chỉ này chưa (dedup, §11)
  created_at TIMESTAMPTZ DEFAULT now()
);
ALTER TABLE addresses ADD COLUMN IF NOT EXISTS warehouse_group_id UUID REFERENCES warehouse_groups(id) ON DELETE SET NULL;

-- warehouse_groups (từ 20260714_warehouse_groups_1_schema) — kho tổng dùng chung nhiều địa chỉ
CREATE TABLE IF NOT EXISTS warehouse_groups (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  manager_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  name TEXT NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- ingredient_costs (từ schema.sql)
CREATE TABLE IF NOT EXISTS ingredient_costs (
  id UUID DEFAULT gen_random_uuid() PRIMARY KEY,
  ingredient TEXT NOT NULL,
  unit_cost INTEGER NOT NULL DEFAULT 0, -- cost per unit in VND
  unit TEXT NOT NULL DEFAULT 'đv', -- ingredient unit (g, ml, ly, etc.)
  address_id UUID REFERENCES addresses(id) ON DELETE CASCADE, -- null means default cost
  UNIQUE NULLS NOT DISTINCT (ingredient, address_id)
);

-- expenses (từ schema.sql)
CREATE TABLE IF NOT EXISTS expenses (
  id UUID DEFAULT gen_random_uuid() PRIMARY KEY,
  address_id UUID REFERENCES addresses(id) ON DELETE CASCADE,
  name TEXT NOT NULL,
  amount INTEGER NOT NULL, -- cost in VND
  staff_name TEXT,
  is_fixed BOOLEAN DEFAULT false,
  is_refill BOOLEAN NOT NULL DEFAULT false,
  payment_method TEXT NOT NULL DEFAULT 'cash' CHECK (payment_method IN ('cash', 'transfer')),
  created_at TIMESTAMPTZ DEFAULT now()
);

-- shift_closings (từ schema.sql)
CREATE TABLE IF NOT EXISTS shift_closings (
  id UUID DEFAULT gen_random_uuid() PRIMARY KEY,
  address_id UUID REFERENCES addresses(id) ON DELETE CASCADE NOT NULL,
  closed_by UUID REFERENCES users(id),
  system_total_revenue BIGINT NOT NULL DEFAULT 0,
  actual_cash BIGINT NOT NULL DEFAULT 0,
  actual_transfer BIGINT NOT NULL DEFAULT 0,
  inventory_report JSONB DEFAULT '[]',
  note TEXT DEFAULT '',
  closed_at TIMESTAMPTZ DEFAULT now(),
  created_at TIMESTAMPTZ DEFAULT now()
);

ALTER TABLE expenses ADD COLUMN IF NOT EXISTS metadata JSONB DEFAULT '{}'::jsonb;
ALTER TABLE expenses ADD COLUMN IF NOT EXISTS discount_amount NUMERIC NOT NULL DEFAULT 0;
ALTER TABLE expenses ADD COLUMN IF NOT EXISTS extra_cost      NUMERIC NOT NULL DEFAULT 0;

-- expense_payments (từ 20260528)
CREATE TABLE IF NOT EXISTS expense_payments (
    id              UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    expense_id      UUID NOT NULL REFERENCES expenses(id) ON DELETE CASCADE,
    address_id      UUID NOT NULL REFERENCES addresses(id) ON DELETE CASCADE,
    amount          NUMERIC NOT NULL CHECK (amount > 0),
    payment_method  TEXT NOT NULL DEFAULT 'cash',
    staff_name      TEXT,
    paid_at         TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    created_at      TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    -- paid_at không được rơi trước thời điểm tạo row (1 phút buffer cho clock skew).
    -- Caller cần đảm bảo paid_at >= invoice.created_at — kiểm thêm ở RPC.
    CONSTRAINT chk_payment_paid_at_not_before_created
        CHECK (paid_at >= created_at - interval '1 minute')
);
ALTER TABLE expense_payments ADD COLUMN IF NOT EXISTS cash_phase TEXT;

-- user_address_access (từ 20260501_rls_denorm_step1)
CREATE TABLE IF NOT EXISTS user_address_access (
    auth_id UUID NOT NULL,
    address_id UUID NOT NULL REFERENCES addresses(id) ON DELETE CASCADE,
    PRIMARY KEY (auth_id, address_id)
);

-- ============ HELPER FUNCTIONS (từ 20260503) ============
CREATE OR REPLACE FUNCTION public.auth_owner_id(p_auth_id UUID)
RETURNS UUID
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
    SELECT COALESCE(manager_id, id) FROM users WHERE auth_id = p_auth_id;
$$;

CREATE OR REPLACE FUNCTION public.is_admin_auth(p_auth_id UUID)
RETURNS BOOLEAN
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
    SELECT EXISTS (
        SELECT 1 FROM users WHERE auth_id = p_auth_id AND role = 'admin'
    );
$$;

CREATE OR REPLACE FUNCTION public.is_manager_auth(uid UUID)
RETURNS BOOLEAN
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
    SELECT EXISTS (
        SELECT 1 FROM public.users
        WHERE auth_id = uid
          AND role IN ('manager', 'admin')
    );
$$;

-- ============ warehouse groups — helper + management RPCs (từ 20260714_warehouse_groups_2) ====
CREATE OR REPLACE FUNCTION public.get_warehouse_group_address_ids(p_address_id UUID)
RETURNS UUID[]
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
    SELECT COALESCE(
        (SELECT array_agg(a2.id)
         FROM addresses a1
         JOIN addresses a2 ON a2.warehouse_group_id = a1.warehouse_group_id
         WHERE a1.id = p_address_id AND a1.warehouse_group_id IS NOT NULL),
        ARRAY[p_address_id]
    );
$$;

-- UPDATE-only (không INSERT) — tránh fan-out tự tạo dòng ingredient_costs "ma" với unit mặc định
-- sai cho thành viên chưa có nguyên liệu đó trong danh mục.
CREATE OR REPLACE FUNCTION public.sync_group_unit_cost(p_address_id UUID, p_ingredient TEXT, p_unit_cost NUMERIC)
RETURNS VOID
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
    UPDATE ingredient_costs
    SET unit_cost = p_unit_cost
    WHERE ingredient = p_ingredient
      AND address_id = ANY(public.get_warehouse_group_address_ids(p_address_id));
END;
$$;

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
    SELECT COALESCE(SUM(COALESCE((metadata->>'qty')::NUMERIC, 0)), 0),
           COALESCE(SUM(amount), 0)
    INTO v_total_qty, v_total_cost
    FROM expenses
    WHERE address_id = ANY(public.get_warehouse_group_address_ids(p_address_id))
      AND is_refill = true
      AND metadata->>'ingredient' = p_ingredient
      AND COALESCE((metadata->>'adjustment')::BOOLEAN, false) = false
      AND COALESCE((metadata->>'cancelled')::BOOLEAN, false) = false
      AND amount > 0;

    IF v_total_qty > 0 THEN
        v_new_cost := ROUND(v_total_cost / v_total_qty);
        PERFORM public.sync_group_unit_cost(p_address_id, p_ingredient, v_new_cost);
    END IF;

    RETURN v_new_cost;
END;
$$;

CREATE OR REPLACE FUNCTION public.set_ingredient_unit_cost(p_address_id UUID, p_ingredient TEXT, p_unit_cost NUMERIC)
RETURNS VOID
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
    IF p_address_id IS NULL OR p_ingredient IS NULL THEN
        RAISE EXCEPTION 'p_address_id and p_ingredient are required';
    END IF;
    IF p_unit_cost IS NULL OR p_unit_cost < 0 THEN
        RAISE EXCEPTION 'p_unit_cost must be >= 0';
    END IF;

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

    PERFORM public.sync_group_unit_cost(p_address_id, p_ingredient, p_unit_cost);
END;
$$;

CREATE OR REPLACE FUNCTION public.upsert_warehouse_group(p_group_id UUID DEFAULT NULL, p_name TEXT DEFAULT NULL)
RETURNS UUID
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
    v_id UUID;
BEGIN
    IF p_name IS NULL OR btrim(p_name) = '' THEN
        RAISE EXCEPTION 'p_name is required';
    END IF;

    IF auth.uid() IS NOT NULL AND NOT public.is_manager_auth(auth.uid()) THEN
        RAISE EXCEPTION 'Only managers can manage warehouse groups' USING ERRCODE = 'insufficient_privilege';
    END IF;

    IF p_group_id IS NULL THEN
        INSERT INTO warehouse_groups (manager_id, name)
        VALUES (public.auth_owner_id(auth.uid()), btrim(p_name))
        RETURNING id INTO v_id;
    ELSE
        IF auth.uid() IS NOT NULL AND NOT EXISTS (
            SELECT 1 FROM warehouse_groups
            WHERE id = p_group_id
              AND (public.is_admin_auth(auth.uid()) OR manager_id = public.auth_owner_id(auth.uid()))
        ) THEN
            RAISE EXCEPTION 'Group % is not yours', p_group_id USING ERRCODE = 'insufficient_privilege';
        END IF;
        UPDATE warehouse_groups SET name = btrim(p_name) WHERE id = p_group_id;
        v_id := p_group_id;
    END IF;

    RETURN v_id;
END;
$$;

-- Tính lại giá vốn cho TỪNG cựu thành viên (nay solo) sau khi xoá nhóm — tránh giữ giá vốn
-- "chung" cũ tính cả phần mua hàng của các thành viên khác không còn liên quan.
CREATE OR REPLACE FUNCTION public.delete_warehouse_group(p_group_id UUID)
RETURNS VOID
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
    v_member_ids UUID[];
    v_member_id  UUID;
    v_ingredient TEXT;
BEGIN
    IF p_group_id IS NULL THEN
        RAISE EXCEPTION 'p_group_id is required';
    END IF;

    IF auth.uid() IS NOT NULL AND NOT EXISTS (
        SELECT 1 FROM warehouse_groups
        WHERE id = p_group_id
          AND (public.is_admin_auth(auth.uid()) OR manager_id = public.auth_owner_id(auth.uid()))
    ) THEN
        RAISE EXCEPTION 'Group % is not yours', p_group_id USING ERRCODE = 'insufficient_privilege';
    END IF;

    SELECT array_agg(id) INTO v_member_ids FROM addresses WHERE warehouse_group_id = p_group_id;

    DELETE FROM warehouse_groups WHERE id = p_group_id;

    IF v_member_ids IS NOT NULL THEN
        FOREACH v_member_id IN ARRAY v_member_ids LOOP
            FOR v_ingredient IN SELECT DISTINCT ingredient FROM ingredient_costs WHERE address_id = v_member_id LOOP
                PERFORM public.recompute_group_unit_cost(v_member_id, v_ingredient);
            END LOOP;
        END LOOP;
    END IF;
END;
$$;

-- Đồng bộ giá vốn cho cả nhóm MỚI lẫn nhóm CŨ (thành viên còn lại) khi 1 địa chỉ vào/rời/đổi nhóm.
CREATE OR REPLACE FUNCTION public.set_address_warehouse_group(p_address_id UUID, p_group_id UUID DEFAULT NULL)
RETURNS VOID
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
    v_owner        UUID;
    v_old_group_id UUID;
    v_anchor_id    UUID;
    v_ingredient   TEXT;
BEGIN
    IF p_address_id IS NULL THEN
        RAISE EXCEPTION 'p_address_id is required';
    END IF;

    IF auth.uid() IS NOT NULL THEN
        v_owner := public.auth_owner_id(auth.uid());
        IF NOT public.is_manager_auth(auth.uid()) THEN
            RAISE EXCEPTION 'Only managers can manage warehouse groups' USING ERRCODE = 'insufficient_privilege';
        END IF;
        IF NOT EXISTS (
            SELECT 1 FROM addresses
            WHERE id = p_address_id AND (public.is_admin_auth(auth.uid()) OR manager_id = v_owner)
        ) THEN
            RAISE EXCEPTION 'Address % is not yours', p_address_id USING ERRCODE = 'insufficient_privilege';
        END IF;
        IF p_group_id IS NOT NULL AND NOT EXISTS (
            SELECT 1 FROM warehouse_groups
            WHERE id = p_group_id AND (public.is_admin_auth(auth.uid()) OR manager_id = v_owner)
        ) THEN
            RAISE EXCEPTION 'Group % is not yours', p_group_id USING ERRCODE = 'insufficient_privilege';
        END IF;
    END IF;

    SELECT warehouse_group_id INTO v_old_group_id FROM addresses WHERE id = p_address_id;
    UPDATE addresses SET warehouse_group_id = p_group_id WHERE id = p_address_id;

    FOR v_ingredient IN
        SELECT DISTINCT ingredient FROM ingredient_costs
        WHERE address_id = ANY(public.get_warehouse_group_address_ids(p_address_id))
    LOOP
        PERFORM public.recompute_group_unit_cost(p_address_id, v_ingredient);
    END LOOP;

    IF v_old_group_id IS NOT NULL AND v_old_group_id IS DISTINCT FROM p_group_id THEN
        SELECT id INTO v_anchor_id FROM addresses WHERE warehouse_group_id = v_old_group_id LIMIT 1;
        IF v_anchor_id IS NOT NULL THEN
            FOR v_ingredient IN
                SELECT DISTINCT ingredient FROM ingredient_costs
                WHERE address_id = ANY(public.get_warehouse_group_address_ids(v_anchor_id))
            LOOP
                PERFORM public.recompute_group_unit_cost(v_anchor_id, v_ingredient);
            END LOOP;
        END IF;
    END IF;
END;
$$;

-- ============ record_invoice_payment (từ 20260612) ============
CREATE OR REPLACE FUNCTION record_invoice_payment(
    p_expense_id     UUID,
    p_amount         NUMERIC,
    p_payment_method TEXT DEFAULT 'cash',
    p_staff_name     TEXT DEFAULT NULL,
    p_paid_at        TIMESTAMPTZ DEFAULT NULL,
    p_cash_phase     TEXT DEFAULT NULL
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
    v_address_id      UUID;
    v_invoice_amount  NUMERIC;
    v_invoice_created TIMESTAMPTZ;
    v_paid_total      NUMERIC;
    v_paid_at         TIMESTAMPTZ;
    v_cash_phase      TEXT;
    v_payment_id      UUID;
BEGIN
    IF p_amount IS NULL OR p_amount <= 0 THEN
        RAISE EXCEPTION 'amount must be > 0';
    END IF;

    -- NULL = không phân loại (phiếu cũ / caller cũ) → report fallback cờ hoá đơn.
    v_cash_phase := NULLIF(p_cash_phase, '');
    IF v_cash_phase IS NOT NULL AND v_cash_phase NOT IN ('in_shift', 'post_close') THEN
        RAISE EXCEPTION 'cash_phase must be in_shift | post_close (got %)', v_cash_phase;
    END IF;

    SELECT address_id, amount, created_at
    INTO v_address_id, v_invoice_amount, v_invoice_created
    FROM expenses
    WHERE id = p_expense_id AND is_refill = true;

    IF v_address_id IS NULL THEN
        RAISE EXCEPTION 'invoice not found or not a refill';
    END IF;

    -- Ownership guard (SECURITY DEFINER bypass RLS nên phải tự check):
    -- admin / chủ địa chỉ / thành viên qua user_address_access.
    -- Skip khi auth.uid() IS NULL (service_role / migration).
    IF auth.uid() IS NOT NULL AND NOT EXISTS (
        SELECT 1 FROM addresses
        WHERE id = v_address_id
          AND (
              public.is_admin_auth(auth.uid())
              OR manager_id = public.auth_owner_id(auth.uid())
              OR id IN (SELECT address_id FROM user_address_access WHERE auth_id = auth.uid())
          )
    ) THEN
        RAISE EXCEPTION 'Permission denied for address %', v_address_id
            USING ERRCODE = 'insufficient_privilege';
    END IF;

    v_paid_at := COALESCE(p_paid_at, NOW());

    -- Chặn backdate sang trước NGÀY nhập (so theo ngày VN — client neo 12h trưa).
    IF (v_paid_at AT TIME ZONE 'Asia/Ho_Chi_Minh')::date
         < (v_invoice_created AT TIME ZONE 'Asia/Ho_Chi_Minh')::date THEN
        RAISE EXCEPTION 'paid_at (%) cannot be before invoice date (%)',
            v_paid_at, (v_invoice_created AT TIME ZONE 'Asia/Ho_Chi_Minh')::date;
    END IF;

    -- Chặn overpay.
    SELECT COALESCE(SUM(amount), 0) INTO v_paid_total
    FROM expense_payments WHERE expense_id = p_expense_id;

    IF v_paid_total + p_amount > v_invoice_amount THEN
        RAISE EXCEPTION 'overpay: paid_total (% + %) would exceed invoice amount (%)',
            v_paid_total, p_amount, v_invoice_amount;
    END IF;

    INSERT INTO expense_payments (
        expense_id, address_id, amount, payment_method, staff_name, paid_at, created_at, cash_phase
    ) VALUES (
        p_expense_id,
        v_address_id,
        p_amount,
        COALESCE(p_payment_method, 'cash'),
        p_staff_name,
        v_paid_at,
        v_paid_at,
        v_cash_phase
    ) RETURNING id INTO v_payment_id;

    RETURN jsonb_build_object('success', true, 'payment_id', v_payment_id);
END;
$$;

REVOKE EXECUTE ON FUNCTION public.record_invoice_payment(UUID, NUMERIC, TEXT, TEXT, TIMESTAMPTZ, TEXT) FROM PUBLIC;
REVOKE EXECUTE ON FUNCTION public.record_invoice_payment(UUID, NUMERIC, TEXT, TEXT, TIMESTAMPTZ, TEXT) FROM anon;
GRANT  EXECUTE ON FUNCTION public.record_invoice_payment(UUID, NUMERIC, TEXT, TEXT, TIMESTAMPTZ, TEXT) TO authenticated;

-- ============ get_ingredient_stocks_v2 + process/cancel/edit (từ 20260617) ============
-- ==============================================================================================
-- Fix: Nhập kho backdate / hủy phiếu → tồn kho không cập nhật.
--
-- 3 BUG:
--   1. process_ingredient_restock: phiếu backdate (created_at quá khứ) có after_stock
--      nhưng nằm SAU các phiếu cũ hơn trong timeline → anchor_cte vẫn đọc neo CŨ
--      (phiếu có created_at mới nhất) → tồn kho không tăng.
--      FIX: sau INSERT, cascade cộng qty vào before_stock/after_stock của mọi phiếu
--      refill SAU phiếu backdate (cùng ingredient). Nhờ vậy phiếu neo mới nhất sẽ
--      có after_stock phản ánh đúng tổng nhập mới.
--
--   2. cancel_restock: zero-out qty nhưng GIỮ NGUYÊN after_stock trong metadata →
--      nếu phiếu hủy là neo mới nhất, anchor_cte đọc after_stock "chết" → tồn kho
--      không giảm. Không cascade trừ qty cho phiếu sau nếu hủy phiếu giữa timeline.
--      FIX: (a) xóa after_stock/before_stock khỏi metadata phiếu hủy,
--           (b) cascade trừ cancelled_qty cho mọi phiếu SAU.
--
--   3. get_ingredient_stocks_v2: anchor_cte không filter phiếu cancelled → phiếu hủy
--      vẫn được chọn làm neo.
--      FIX: thêm AND cancelled = false vào anchor_cte WHERE.
--
-- IDEMPOTENT — chạy lại an toàn (CREATE OR REPLACE).
-- ==============================================================================================

BEGIN;

-- ── 1. get_ingredient_stocks_v2 — kho tổng mở rộng theo nhóm, bỏ anchor khi grouped (20260714) ──
CREATE OR REPLACE FUNCTION get_ingredient_stocks_v2(p_address_id UUID)
RETURNS TABLE (
    ingredient TEXT,
    current_stock NUMERIC,
    restocked_qty NUMERIC,
    warehouse_stock NUMERIC,
    counter_stock NUMERIC
)
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
    v_latest_report JSONB;
    v_group_ids     UUID[];
BEGIN
    v_group_ids := public.get_warehouse_group_address_ids(p_address_id);

    SELECT inventory_report INTO v_latest_report
    FROM shift_closings
    WHERE address_id = p_address_id AND inventory_report IS NOT NULL
    ORDER BY created_at DESC
    LIMIT 1;

    RETURN QUERY
    WITH
    -- CARRY-FORWARD: remaining khác-null gần nhất của từng NVL — QUẦY, không pool, chỉ p_address_id.
    counter_cte AS (
        SELECT DISTINCT ON (elem->>'ingredient')
            (elem->>'ingredient')::TEXT AS ing,
            (elem->>'remaining')::NUMERIC AS counter
        FROM shift_closings sc
        CROSS JOIN LATERAL jsonb_array_elements(sc.inventory_report) AS elem
        WHERE sc.address_id = p_address_id
          AND sc.inventory_report IS NOT NULL
          AND elem->>'ingredient' IS NOT NULL
          AND elem->>'remaining' IS NOT NULL
        ORDER BY elem->>'ingredient', sc.created_at DESC
    ),
    -- "Nhập thêm hôm nay" — riêng của địa chỉ này, không pool.
    today_cte AS (
        SELECT
            (elem->>'ingredient')::TEXT AS ing,
            COALESCE((elem->>'restock')::NUMERIC, 0) AS today_restock
        FROM jsonb_array_elements(COALESCE(v_latest_report, '[]'::JSONB)) AS elem
        WHERE elem->>'ingredient' IS NOT NULL
    ),
    -- KHO TỔNG: mua hàng ở BẤT KỲ địa chỉ nào trong nhóm đều cộng vào cùng pool.
    refill_cte AS (
        SELECT
            (e.metadata->>'ingredient')::TEXT AS ing,
            SUM(COALESCE((e.metadata->>'qty')::NUMERIC, 0)) AS total_refill,
            MIN(e.created_at) AS first_refill_at
        FROM expenses e
        WHERE e.address_id = ANY(v_group_ids)
          AND e.is_refill = true
          AND e.metadata->>'ingredient' IS NOT NULL
        GROUP BY (e.metadata->>'ingredient')::TEXT
    ),
    -- Rút ra quầy ở BẤT KỲ địa chỉ nào trong nhóm đều trừ vào cùng pool.
    closings_flat AS (
        SELECT
            sc.created_at,
            elem->>'ingredient' AS ing,
            COALESCE((elem->>'restock')::NUMERIC, 0) AS restock
        FROM shift_closings sc
        CROSS JOIN LATERAL jsonb_array_elements(sc.inventory_report) AS elem
        WHERE sc.address_id = ANY(v_group_ids)
          AND sc.inventory_report IS NOT NULL
    ),
    -- Công thức CŨ (fallback): Σ restock sau lần refill đầu — nay tính trên cả nhóm.
    restock_cte AS (
        SELECT c.ing, SUM(c.restock) AS total_restock
        FROM closings_flat c
        JOIN refill_cte r ON r.ing = c.ing
        WHERE c.created_at >= r.first_refill_at
          AND c.ing IS NOT NULL
        GROUP BY c.ing
    ),
    -- MỐC NEO: chỉ áp dụng khi địa chỉ KHÔNG thuộc nhóm > 1 thành viên (anchor chỉ đúng trên
    -- timeline 1 địa chỉ). Grouped → CTE rỗng → fallback.
    anchor_cte AS (
        SELECT DISTINCT ON (e.metadata->>'ingredient')
            (e.metadata->>'ingredient')::TEXT AS ing,
            (e.metadata->>'after_stock')::NUMERIC AS anchor_stock,
            e.created_at AS anchor_at
        FROM expenses e
        WHERE e.address_id = p_address_id
          AND array_length(v_group_ids, 1) = 1
          AND e.is_refill = true
          AND e.metadata->>'ingredient' IS NOT NULL
          AND e.metadata->>'after_stock' IS NOT NULL
          AND COALESCE((e.metadata->>'cancelled')::BOOLEAN, false) = false
        ORDER BY e.metadata->>'ingredient', e.created_at DESC
    ),
    -- Σ restock xảy ra SAU mốc neo (chỉ có ý nghĩa khi anchor_cte khác rỗng, tức ungrouped).
    restock_since_anchor AS (
        SELECT a.ing, SUM(c.restock) AS total
        FROM closings_flat c
        JOIN anchor_cte a ON a.ing = c.ing
        WHERE c.created_at > a.anchor_at
        GROUP BY a.ing
    ),
    all_keys AS (
        SELECT ing FROM counter_cte
        UNION SELECT ing FROM today_cte
        UNION SELECT ing FROM refill_cte
        UNION SELECT ing FROM restock_cte
    ),
    -- Có mốc neo (chỉ ungrouped) → kho = số neo − rút sau neo; còn lại → công thức cũ trên nhóm.
    warehouse_cte AS (
        SELECT
            k.ing,
            GREATEST(0, COALESCE(
                an.anchor_stock - COALESCE(rsa.total, 0),
                COALESCE(r.total_refill, 0) - COALESCE(rs.total_restock, 0)
            )) AS wh
        FROM all_keys k
        LEFT JOIN refill_cte           r   ON r.ing  = k.ing
        LEFT JOIN restock_cte          rs  ON rs.ing = k.ing
        LEFT JOIN anchor_cte           an  ON an.ing = k.ing
        LEFT JOIN restock_since_anchor rsa ON rsa.ing = k.ing
    )
    SELECT
        k.ing AS ingredient,
        (w.wh + COALESCE(c.counter, 0))::NUMERIC AS current_stock,
        COALESCE(t.today_restock, 0)::NUMERIC AS restocked_qty,
        w.wh::NUMERIC AS warehouse_stock,
        COALESCE(c.counter, 0)::NUMERIC AS counter_stock
    FROM all_keys k
    LEFT JOIN warehouse_cte w ON w.ing = k.ing
    LEFT JOIN counter_cte   c ON c.ing = k.ing
    LEFT JOIN today_cte     t ON t.ing = k.ing;
END;
$$;

GRANT EXECUTE ON FUNCTION get_ingredient_stocks_v2(UUID) TO authenticated;


-- ── 2. process_ingredient_restock — cascade after_stock khi backdate ────────────────────────────
CREATE OR REPLACE FUNCTION process_ingredient_restock(
    p_address_id    UUID,
    p_ingredient    TEXT,
    p_qty           NUMERIC,
    p_subtotal      NUMERIC,
    p_staff_name    TEXT,
    p_created_at    TIMESTAMPTZ DEFAULT NULL,
    p_discount      NUMERIC DEFAULT 0,
    p_extra_cost    NUMERIC DEFAULT 0,
    p_initial_payment NUMERIC DEFAULT NULL,
    p_payment_method TEXT DEFAULT 'cash',
    p_paid_at       TIMESTAMPTZ DEFAULT NULL,
    p_cash_phase    TEXT DEFAULT 'post_close'
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
    v_current_stock NUMERIC;
    v_old_unit_cost NUMERIC;
    v_new_unit_cost NUMERIC;
    v_expense_id    UUID;
    v_payment_id    UUID;
    v_display_name  TEXT;
    v_amount        NUMERIC;
    v_paid          NUMERIC;
    v_created_at    TIMESTAMPTZ;
    v_paid_at       TIMESTAMPTZ;
    v_before_stock  NUMERIC;
    v_after_stock   NUMERIC;
BEGIN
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

    IF COALESCE(p_discount, 0) < 0 THEN
        RAISE EXCEPTION 'discount cannot be negative (got %)', p_discount;
    END IF;
    IF COALESCE(p_extra_cost, 0) < 0 THEN
        RAISE EXCEPTION 'extra_cost cannot be negative (got %)', p_extra_cost;
    END IF;
    v_amount     := COALESCE(p_subtotal, 0) - COALESCE(p_discount, 0) + COALESCE(p_extra_cost, 0);
    IF v_amount < 0 THEN v_amount := 0; END IF;
    v_paid       := COALESCE(p_initial_payment, v_amount);
    IF v_paid < 0 THEN v_paid := 0; END IF;
    IF v_paid > v_amount THEN v_paid := v_amount; END IF;
    v_created_at := COALESCE(p_created_at, NOW());
    v_paid_at    := COALESCE(p_paid_at, v_created_at);
    IF v_paid_at < v_created_at - interval '1 minute' THEN
        RAISE EXCEPTION 'paid_at (%) cannot be before created_at (%)', v_paid_at, v_created_at;
    END IF;

    -- 1. Tồn hiện tại (counter remaining từ shift_closing gần nhất) — cho WAC.
    SELECT COALESCE(
        (SELECT (elem->>'remaining')::NUMERIC
         FROM jsonb_array_elements(inventory_report) AS elem
         WHERE (elem->>'ingredient')::TEXT = p_ingredient
         LIMIT 1),
        0
    )
    INTO v_current_stock
    FROM shift_closings
    WHERE address_id = p_address_id AND inventory_report IS NOT NULL
    ORDER BY created_at DESC
    LIMIT 1;

    IF v_current_stock IS NULL OR v_current_stock < 0 THEN v_current_stock := 0; END IF;

    -- Snapshot warehouse-side, NEO theo after_stock của phiếu gần nhất (đồng bộ với
    -- get_ingredient_stocks_v2): kho = số neo − Σ rút sau neo. Chưa có neo → công thức cũ.
    -- FIX: filter cancelled khỏi anchor (khớp với anchor_cte trong get_ingredient_stocks_v2).
    WITH anchor AS (
        SELECT (e.metadata->>'after_stock')::NUMERIC AS anchor_stock, e.created_at AS anchor_at
        FROM expenses e
        WHERE e.address_id = p_address_id
          AND e.is_refill = true
          AND e.metadata->>'ingredient' = p_ingredient
          AND e.metadata->>'after_stock' IS NOT NULL
          AND COALESCE((e.metadata->>'cancelled')::BOOLEAN, false) = false
        ORDER BY e.created_at DESC
        LIMIT 1
    ),
    refills AS (
        SELECT created_at, COALESCE((metadata->>'qty')::NUMERIC, 0) AS qty
        FROM expenses
        WHERE address_id = p_address_id
          AND is_refill = true
          AND metadata->>'ingredient' = p_ingredient
    ),
    first_refill AS (
        SELECT MIN(created_at) AS first_at FROM refills WHERE qty IS NOT NULL
    ),
    restocks AS (
        SELECT sc.created_at, COALESCE((elem->>'restock')::NUMERIC, 0) AS qty
        FROM shift_closings sc, jsonb_array_elements(sc.inventory_report) AS elem
        WHERE sc.address_id = p_address_id
          AND sc.inventory_report IS NOT NULL
          AND (elem->>'ingredient')::TEXT = p_ingredient
    )
    SELECT ROUND(GREATEST(0,
        COALESCE(
            -- nhánh neo (chỉ khác NULL khi có phiếu lưu after_stock)
            (SELECT anchor_stock FROM anchor)
                - COALESCE((SELECT SUM(qty) FROM restocks
                            WHERE created_at > (SELECT anchor_at FROM anchor)), 0),
            -- fallback công thức cũ
            COALESCE((SELECT SUM(qty) FROM refills), 0)
                - COALESCE((SELECT SUM(qty) FROM restocks
                            WHERE created_at >= (SELECT first_at FROM first_refill)), 0)
        )
    )::numeric, 1)
    INTO v_before_stock;

    v_after_stock := ROUND(v_before_stock + COALESCE(p_qty, 0), 1);

    -- 2. Giá vốn hiện tại
    SELECT COALESCE(unit_cost, 0)
    INTO v_old_unit_cost
    FROM ingredient_costs
    WHERE address_id = p_address_id AND ingredient = p_ingredient;

    IF v_old_unit_cost IS NULL THEN v_old_unit_cost := 0; END IF;

    -- 3. WAC dùng v_amount
    IF (v_current_stock + p_qty) > 0 THEN
        v_new_unit_cost := ROUND(((v_current_stock * v_old_unit_cost) + v_amount) / (v_current_stock + p_qty));
    ELSE
        v_new_unit_cost := v_old_unit_cost;
    END IF;

    -- Fan-out ra mọi thành viên trong nhóm (no-op ngoài chính p_address_id nếu ungrouped).
    PERFORM public.sync_group_unit_cost(p_address_id, p_ingredient, v_new_unit_cost);

    v_display_name := INITCAP(REPLACE(p_ingredient, '_', ' '));

    INSERT INTO expenses (
        address_id, name, amount, is_fixed, is_refill, payment_method,
        staff_name, metadata, discount_amount, extra_cost, created_at
    ) VALUES (
        p_address_id,
        v_display_name,
        v_amount,
        false,
        true,
        p_payment_method,
        p_staff_name,
        jsonb_build_object(
            'ingredient',    p_ingredient,
            'qty',           p_qty,
            'subtotal',      p_subtotal,
            'old_unit_cost', v_old_unit_cost,
            'new_unit_cost', v_new_unit_cost,
            'before_stock',  v_before_stock,
            'after_stock',   v_after_stock,
            'cash_phase',    COALESCE(NULLIF(p_cash_phase, ''), 'post_close')
        ),
        COALESCE(p_discount, 0),
        COALESCE(p_extra_cost, 0),
        v_created_at
    ) RETURNING id INTO v_expense_id;

    -- FIX: Cascade after_stock cho phiếu SAU khi backdate.
    -- Phiếu backdate nằm giữa timeline → các phiếu refill SAU nó cần +qty vào
    -- before_stock/after_stock để neo mới nhất phản ánh đúng tổng nhập.
    -- Chỉ cascade cho phiếu chưa bị hủy và có after_stock (= phiếu post-migration).
    UPDATE expenses SET
        metadata = jsonb_set(
            jsonb_set(
                metadata,
                '{before_stock}',
                to_jsonb(ROUND(
                    COALESCE((metadata->>'before_stock')::NUMERIC, 0) + p_qty,
                    1
                ))
            ),
            '{after_stock}',
            to_jsonb(ROUND(
                COALESCE((metadata->>'after_stock')::NUMERIC, 0) + p_qty,
                1
            ))
        )
    WHERE address_id = p_address_id
      AND is_refill = true
      AND metadata->>'ingredient' = p_ingredient
      AND metadata->>'after_stock' IS NOT NULL
      AND COALESCE((metadata->>'cancelled')::BOOLEAN, false) = false
      AND created_at > v_created_at
      AND id != v_expense_id;

    IF v_paid > 0 THEN
        INSERT INTO expense_payments (
            expense_id, address_id, amount, payment_method, staff_name, paid_at, created_at
        ) VALUES (
            v_expense_id,
            p_address_id,
            v_paid,
            COALESCE(p_payment_method, 'cash'),
            p_staff_name,
            v_paid_at,
            v_paid_at
        ) RETURNING id INTO v_payment_id;
    END IF;

    RETURN jsonb_build_object(
        'success',       true,
        'expense_id',    v_expense_id,
        'payment_id',    v_payment_id,
        'amount',        v_amount,
        'paid',          v_paid,
        'owing',         v_amount - v_paid,
        'old_unit_cost', v_old_unit_cost,
        'new_unit_cost', v_new_unit_cost,
        'before_stock',  v_before_stock,
        'after_stock',   v_after_stock
    );
END;
$$;

REVOKE EXECUTE ON FUNCTION public.process_ingredient_restock(UUID, TEXT, NUMERIC, NUMERIC, TEXT, TIMESTAMPTZ, NUMERIC, NUMERIC, NUMERIC, TEXT, TIMESTAMPTZ, TEXT) FROM PUBLIC;
REVOKE EXECUTE ON FUNCTION public.process_ingredient_restock(UUID, TEXT, NUMERIC, NUMERIC, TEXT, TIMESTAMPTZ, NUMERIC, NUMERIC, NUMERIC, TEXT, TIMESTAMPTZ, TEXT) FROM anon;
GRANT  EXECUTE ON FUNCTION public.process_ingredient_restock(UUID, TEXT, NUMERIC, NUMERIC, TEXT, TIMESTAMPTZ, NUMERIC, NUMERIC, NUMERIC, TEXT, TIMESTAMPTZ, TEXT) TO authenticated;


-- ── 3. cancel_restock — cascade trừ qty + xóa after_stock phiếu hủy ────────────────────────────
CREATE OR REPLACE FUNCTION cancel_restock(
    p_address_id UUID,
    p_expense_id UUID,
    p_staff_name TEXT DEFAULT NULL
) RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
    v_ingredient      TEXT;
    v_qty             NUMERIC;
    v_amount          NUMERIC;
    v_meta            JSONB;
    v_is_refill       BOOLEAN;
    v_is_adjustment   BOOLEAN;
    v_already         BOOLEAN;
    v_new_unit_cost   NUMERIC;
    v_target_created  TIMESTAMPTZ;
BEGIN
    IF p_address_id IS NULL OR p_expense_id IS NULL THEN
        RAISE EXCEPTION 'p_address_id and p_expense_id are required';
    END IF;

    -- Ownership guard (mirrors process_ingredient_restock). Skip for service_role/migrations.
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

    -- Load + validate. Lock the row so a concurrent cancel can't double-process.
    SELECT (metadata->>'ingredient')::TEXT,
           COALESCE((metadata->>'qty')::NUMERIC, 0),
           amount,
           metadata,
           is_refill,
           COALESCE((metadata->>'adjustment')::BOOLEAN, false),
           COALESCE((metadata->>'cancelled')::BOOLEAN, false),
           created_at
    INTO v_ingredient, v_qty, v_amount, v_meta, v_is_refill, v_is_adjustment, v_already, v_target_created
    FROM expenses
    WHERE id = p_expense_id AND address_id = p_address_id
    FOR UPDATE;

    IF v_ingredient IS NULL THEN
        RAISE EXCEPTION 'Entry % not found for address %', p_expense_id, p_address_id;
    END IF;
    IF NOT v_is_refill THEN
        RAISE EXCEPTION 'Entry % is not a restock/adjustment', p_expense_id;
    END IF;
    IF v_already THEN
        RAISE EXCEPTION 'Entry % is already cancelled', p_expense_id;
    END IF;

    -- 1. Zero-out the row in place + flag cancelled. Original numbers preserved in
    --    metadata so the card can still show the struck-through "+qty / -amount".
    --    FIX: xóa after_stock/before_stock (set null) để anchor_cte không đọc neo "chết".
    UPDATE expenses SET
        amount = 0,
        metadata = (v_meta - 'after_stock' - 'before_stock')
            || jsonb_build_object(
                'qty',              0,
                'cancelled',        true,
                'cancelled_at',     to_char(now() AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS"Z"'),
                'cancelled_by',     p_staff_name,
                'cancelled_qty',    v_qty,
                'cancelled_amount', v_amount
            )
    WHERE id = p_expense_id AND address_id = p_address_id;

    -- FIX: Cascade trừ qty khỏi before_stock/after_stock của mọi phiếu refill SAU phiếu bị hủy.
    -- Khi hủy 1 phiếu ở giữa timeline, các phiếu sau cần giảm snapshot để neo mới nhất phản ánh
    -- đúng tồn kho thực tế (mất qty hộp đã hủy).
    IF v_qty != 0 THEN
        UPDATE expenses SET
            metadata = jsonb_set(
                jsonb_set(
                    metadata,
                    '{before_stock}',
                    to_jsonb(ROUND(
                        COALESCE((metadata->>'before_stock')::NUMERIC, 0) - v_qty,
                        1
                    ))
                ),
                '{after_stock}',
                to_jsonb(ROUND(
                    COALESCE((metadata->>'after_stock')::NUMERIC, 0) - v_qty,
                    1
                ))
            )
        WHERE address_id = p_address_id
          AND is_refill = true
          AND metadata->>'ingredient' = v_ingredient
          AND metadata->>'after_stock' IS NOT NULL
          AND COALESCE((metadata->>'cancelled')::BOOLEAN, false) = false
          AND created_at > v_target_created
          AND id != p_expense_id;
    END IF;

    -- 2. Reverse cash-out: drop the payments for this invoice.
    DELETE FROM expense_payments WHERE expense_id = p_expense_id;

    -- 3. Recompute WAC — full re-average trên CẢ NHÓM (no-op mở rộng nếu ungrouped), fan-out kết quả.
    v_new_unit_cost := public.recompute_group_unit_cost(p_address_id, v_ingredient);

    RETURN jsonb_build_object(
        'success',        true,
        'ingredient',     v_ingredient,
        'cancelled_qty',  v_qty,
        'was_adjustment', v_is_adjustment,
        'new_unit_cost',  v_new_unit_cost
    );
END;
$$;

REVOKE EXECUTE ON FUNCTION public.cancel_restock(UUID, UUID, TEXT) FROM PUBLIC;
REVOKE EXECUTE ON FUNCTION public.cancel_restock(UUID, UUID, TEXT) FROM anon;
GRANT  EXECUTE ON FUNCTION public.cancel_restock(UUID, UUID, TEXT) TO authenticated;


-- ── 4. edit_ingredient_restock — cascade delta và chỉ update record có after_stock ──────────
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

    -- Prevent zero-amount rows — WAC query filters `amount > 0`, so a zero-amount
    -- row would add qty to stock while being silently excluded from WAC (undercount).
    IF v_amount <= 0 THEN
        RAISE EXCEPTION
            'Net amount must be > 0 (subtotal=%, discount=%, extra=%). Reduce discount.',
            p_subtotal, p_discount, p_extra_cost;
    END IF;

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

REVOKE EXECUTE ON FUNCTION public.edit_ingredient_restock(UUID, UUID, NUMERIC, NUMERIC, NUMERIC, NUMERIC, NUMERIC, TEXT, TEXT, TIMESTAMPTZ, TEXT) FROM PUBLIC;
REVOKE EXECUTE ON FUNCTION public.edit_ingredient_restock(UUID, UUID, NUMERIC, NUMERIC, NUMERIC, NUMERIC, NUMERIC, TEXT, TEXT, TIMESTAMPTZ, TEXT) FROM anon;
GRANT  EXECUTE ON FUNCTION public.edit_ingredient_restock(UUID, UUID, NUMERIC, NUMERIC, NUMERIC, NUMERIC, NUMERIC, TEXT, TEXT, TIMESTAMPTZ, TEXT) TO authenticated;

COMMIT;

-- ============ TEST GRANT: cho service_role gọi RPC (staging test only) ============
GRANT EXECUTE ON ALL FUNCTIONS IN SCHEMA public TO service_role, authenticated;
GRANT USAGE ON SCHEMA public TO service_role;
