-- ============================================================
-- Quà làm đủ nhiệm vụ quán mới: 1 tháng (= 88.888đ, giá gói PLAN) — 2026-12-14
--
-- Bill chốt: quán mới dùng thử 3 ngày, ngày tạo quán là ngày 0 (trigger 20261209, nới +3 ở cuối file này). Làm đủ 6 việc trong bảng "Việc cần làm" rồi BẤM
-- "Nhận quà" (trong 3 ngày dùng thử) → cộng 1 tháng nối tiếp sau dùng thử. Hết dùng thử mà chưa nhận = mất quà
-- (phễu quán mới ở /admin/dashboard cho biết họ rớt ở việc nào).
--
-- Server tự kiểm 6 việc từ dữ liệu thật (không tin tiến độ localStorage của client) — cùng cách đếm với
-- new_shop_funnel_stats (20261212):
-- Việc 1 lần:
--   account    auth user hết ẩn danh.
--   warehouse  Kiểm kê Tồn kho — có phiếu hiệu chỉnh (expenses.metadata.adjustment).
--   product    Tạo thực đơn mới — có món active (không phải dải phân cách) mà tên không có trong menu mẫu.
--   ingredient Tạo nguyên liệu mới — có nguyên liệu không có trong nguyên liệu mẫu.
-- Việc mỗi ngày — các NGÀY (vn_business_date, từ ngày tạo quán tới hôm nay) đã làm, cần đủ 3 ngày trong cửa sổ ngày 0..3:
--   counter_dates  Kiểm kê Tồn quầy — phiếu chốt của ngày có dòng inventory_report.confirmed_at.
--   order_dates    có đơn (chưa xoá) trong ngày.
--   cash_dates     Nhập thực thu — phiếu chốt của ngày có cash_saved_at.
-- Chỉ quán mới (dùng thử bắt đầu từ ngày tạo quán) mới có quà; mọi mốc ngày theo giờ VN.
-- ponytail: product/ingredient so theo TÊN với mẫu (bảng không có created_at) — đổi tên món mẫu cũng tính là "tạo";
--           cần chặt hơn thì thêm created_at vào products/ingredient_costs.
--
-- Hàm mới → REVOKE PUBLIC/anon, GRANT authenticated; guard chủ quán/admin trong body (CLAUDE.md).
-- ============================================================
BEGIN;

-- Mỗi địa chỉ tối đa 1 quà — chặn cả 2 lần bấm đua nhau.
CREATE UNIQUE INDEX IF NOT EXISTS uniq_address_subscriptions_gift
    ON address_subscriptions (address_id) WHERE note = 'gift';

CREATE OR REPLACE FUNCTION public.setup_gift_status(p_address_id uuid)
RETURNS jsonb
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
    v_today      date := public.vn_business_date(now());
    v_created    date;
    v_trial_from date;
    v_trial_to   date;
BEGIN
    IF auth.uid() IS NOT NULL AND NOT EXISTS (
        SELECT 1 FROM addresses
        WHERE id = p_address_id
          AND (public.is_admin_auth(auth.uid()) OR manager_id = public.auth_owner_id(auth.uid()))
    ) THEN
        RAISE EXCEPTION 'Permission denied for address %', p_address_id USING ERRCODE = 'insufficient_privilege';
    END IF;

    SELECT public.vn_business_date(created_at) INTO v_created FROM addresses WHERE id = p_address_id;
    SELECT MIN(valid_from), MAX(valid_to) INTO v_trial_from, v_trial_to
    FROM address_subscriptions WHERE address_id = p_address_id AND note = 'trial';

    -- Ngày làm việc chỉ đếm trong [ngày tạo quán, hôm nay] (giờ VN): giờ đơn có thể do client gửi (đơn offline)
    -- → không cho ngày quá khứ / tương lai lọt vào. Trả danh sách ngày (YYYY-MM-DD) để client đồng bộ bảng.
    RETURN jsonb_build_object(
        -- Chỉ quán mới: dùng thử bắt đầu ngay ngày tạo quán (lệch 1 ngày cho trial cấp theo CURRENT_DATE/UTC trước
        -- bản này). Trial admin cấp sau cho quán cũ (20261123) bắt đầu muộn hơn → không có quà.
        'eligible', v_trial_from IS NOT NULL AND v_trial_from BETWEEN v_created - 1 AND v_created,
        'trial_to', v_trial_to,
        'claimed', EXISTS (SELECT 1 FROM address_subscriptions WHERE address_id = p_address_id AND note = 'gift'),
        'account', EXISTS (
            SELECT 1 FROM addresses a JOIN users u ON u.id = a.manager_id JOIN auth.users au ON au.id = u.auth_id
            WHERE a.id = p_address_id AND NOT au.is_anonymous),
        'warehouse', EXISTS (
            SELECT 1 FROM expenses e WHERE e.address_id = p_address_id AND (e.metadata->>'adjustment')::boolean),
        'product', EXISTS (
            SELECT 1 FROM products p
            WHERE p.owner_address_id = p_address_id AND p.is_active AND NOT COALESCE(p.is_divider, false)
              AND NOT EXISTS (SELECT 1 FROM products t WHERE t.owner_address_id IS NULL AND t.name = p.name)),
        'ingredient', EXISTS (
            SELECT 1 FROM ingredient_costs ic
            WHERE ic.address_id = p_address_id
              AND NOT EXISTS (SELECT 1 FROM ingredient_costs d WHERE d.address_id IS NULL AND d.ingredient = ic.ingredient)),
        'counter_dates', COALESCE((
            SELECT jsonb_agg(DISTINCT d ORDER BY d) FROM (
                SELECT public.vn_business_date(sc.closed_at) AS d FROM shift_closings sc
                WHERE sc.address_id = p_address_id AND jsonb_typeof(sc.inventory_report) = 'array'
                  AND EXISTS (SELECT 1 FROM jsonb_array_elements(sc.inventory_report) x WHERE x ? 'confirmed_at')
            ) t WHERE d BETWEEN v_created AND v_today), '[]'::jsonb),
        'order_dates', COALESCE((
            SELECT jsonb_agg(DISTINCT d ORDER BY d) FROM (
                SELECT public.vn_business_date(o.created_at) AS d FROM orders o
                WHERE o.address_id = p_address_id AND o.deleted_at IS NULL
            ) t WHERE d BETWEEN v_created AND v_today), '[]'::jsonb),
        'cash_dates', COALESCE((
            SELECT jsonb_agg(DISTINCT d ORDER BY d) FROM (
                SELECT public.vn_business_date(sc.closed_at) AS d FROM shift_closings sc
                WHERE sc.address_id = p_address_id AND sc.cash_saved_at IS NOT NULL
            ) t WHERE d BETWEEN v_created AND v_today), '[]'::jsonb)
    );
END;
$$;

REVOKE EXECUTE ON FUNCTION public.setup_gift_status(uuid) FROM PUBLIC, anon;
GRANT  EXECUTE ON FUNCTION public.setup_gift_status(uuid) TO authenticated;

-- Nhận quà: quán mới + chưa nhận + còn trong dùng thử (giờ VN) + đủ 6 việc → 1 tháng nối tiếp sau gói đang có
-- (thường là sau dùng thử). Thiếu việc thì báo rõ thiếu gì. Trả valid_to của quà.
CREATE OR REPLACE FUNCTION public.claim_setup_gift(p_address_id uuid)
RETURNS date
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
    s jsonb := public.setup_gift_status(p_address_id); -- guard chủ quán/admin nằm trong đây
    v_today date := public.vn_business_date(now());
    v_missing text[] := '{}';
    v_from date;
    v_to date;
BEGIN
    IF NOT (s->>'eligible')::boolean THEN
        RAISE EXCEPTION 'Quán này không có quà nhiệm vụ (chỉ dành cho quán mới tạo)';
    END IF;
    IF (s->>'claimed')::boolean THEN
        RAISE EXCEPTION 'Quán này đã nhận quà rồi';
    END IF;
    IF v_today > (s->>'trial_to')::date THEN
        RAISE EXCEPTION 'Đã hết hạn nhận quà (chỉ nhận trong 3 ngày dùng thử)';
    END IF;

    IF NOT (s->>'account')::boolean    THEN v_missing := v_missing || 'Tạo tài khoản'::text; END IF;
    IF NOT (s->>'product')::boolean    THEN v_missing := v_missing || 'Tạo thực đơn mới'::text; END IF;
    IF NOT (s->>'ingredient')::boolean THEN v_missing := v_missing || 'Tạo nguyên liệu mới'::text; END IF;
    IF NOT (s->>'warehouse')::boolean  THEN v_missing := v_missing || 'Kiểm kê Tồn kho (cần có số lệch để ghi phiếu)'::text; END IF;
    IF jsonb_array_length(s->'counter_dates') < 3 THEN
        v_missing := v_missing || format('Kiểm kê Tồn quầy (%s/3 ngày)', jsonb_array_length(s->'counter_dates'));
    END IF;
    IF jsonb_array_length(s->'order_dates') < 3 THEN
        v_missing := v_missing || format('Bán đơn (%s/3 ngày)', jsonb_array_length(s->'order_dates'));
    END IF;
    IF jsonb_array_length(s->'cash_dates') < 3 THEN
        v_missing := v_missing || format('Nhập thực thu (%s/3 ngày)', jsonb_array_length(s->'cash_dates'));
    END IF;
    IF cardinality(v_missing) > 0 THEN
        RAISE EXCEPTION 'Còn thiếu: %', array_to_string(v_missing, ', ');
    END IF;

    SELECT GREATEST(v_today, MAX(valid_to) + 1) INTO v_from
    FROM address_subscriptions WHERE address_id = p_address_id;
    v_to := v_from + 29; -- 30 ngày tính cả ngày đầu

    BEGIN
        INSERT INTO address_subscriptions (address_id, tier, valid_from, valid_to, months, amount_paid, note)
        VALUES (p_address_id, 'all', v_from, v_to, 1, 0, 'gift');
    EXCEPTION WHEN unique_violation THEN -- 2 lần bấm đua nhau: uniq_address_subscriptions_gift chặn lần sau
        RAISE EXCEPTION 'Quán này đã nhận quà rồi';
    END;
    RETURN v_to;
END;
$$;

REVOKE EXECUTE ON FUNCTION public.claim_setup_gift(uuid) FROM PUBLIC, anon;
GRANT  EXECUTE ON FUNCTION public.claim_setup_gift(uuid) TO authenticated;

-- Ngày tạo quán = NGÀY 0 (làm quen, setup), dùng thử tính 3 ngày SAU đó: hôm nay → +3 (trước là +2, 20261209).
-- Hạn tính theo giờ VN (vn_business_date) — CURRENT_DATE là UTC: quán tạo 0h–7h sáng bị lùi 1 ngày.
-- valid_from GIỮ CURRENT_DATE: get_address_entitlement so valid_from <= CURRENT_DATE (UTC), ghi ngày VN thì quán tạo
-- 0h–7h sáng bị khoá tới 7h. (setup_gift_status chấp nhận valid_from lệch 1 ngày so với ngày tạo quán.)
-- Cửa sổ 4 ngày (0..3) cho 3 việc mỗi ngày cần đủ 3 ngày → lỡ 1 ngày vẫn kịp. Hạn nhận quà = hết ngày 3.
-- Hàm trigger nội bộ: giữ revoke cả authenticated (INTERNAL_ONLY trong scripts/check-search-path.mjs).
CREATE OR REPLACE FUNCTION public.grant_trial_on_first_address()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
    IF (SELECT COUNT(*) FROM addresses WHERE manager_id = NEW.manager_id) = 1
       AND NOT EXISTS (SELECT 1 FROM address_subscriptions WHERE address_id = NEW.id) THEN
        INSERT INTO address_subscriptions (address_id, tier, valid_from, valid_to, months, amount_paid, note)
        VALUES (NEW.id, 'all', CURRENT_DATE, public.vn_business_date(now()) + 3, 1, 0, 'trial');
    END IF;
    RETURN NEW;
END;
$$;

REVOKE EXECUTE ON FUNCTION public.grant_trial_on_first_address() FROM PUBLIC, anon, authenticated;

COMMIT;
