-- ============================================================
-- Quà nhiệm vụ: việc "Tạo nguyên liệu mới" tách 2 mục — Thêm 1 nguyên liệu + Thêm 1 bao bì — 2026-12-14
-- (Bill chốt sau khi 20261214_setup_gift đã chạy). Bao bì = ingredient_costs.category 'packaging' / 'tools' (cũ),
-- cùng quy ước trigger nhóm nguyên liệu (20261003). Thực thu tách Tiền mặt / Chuyển khoản chỉ ở bảng client:
-- server không phân biệt "nhập 0" với "chưa nhập" nên vẫn đếm ngày đã lưu thực thu (cash_saved_at).
--
-- Chép nguyên setup_gift_status + claim_setup_gift từ 20261214, chỉ đổi phần nguyên liệu / bao bì.
-- Cùng signature → CREATE OR REPLACE, giữ SET search_path + guard chủ quán/admin + REVOKE/GRANT (CLAUDE.md).
-- ============================================================
BEGIN;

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
        -- Bao bì = category 'packaging' (hoặc 'tools' cũ) — như trigger nhóm nguyên liệu (20261003); còn lại là nguyên liệu.
        'ingredient', EXISTS (
            SELECT 1 FROM ingredient_costs ic
            WHERE ic.address_id = p_address_id AND COALESCE(ic.category, 'main') NOT IN ('packaging', 'tools')
              AND NOT EXISTS (SELECT 1 FROM ingredient_costs d WHERE d.address_id IS NULL AND d.ingredient = ic.ingredient)),
        'packaging', EXISTS (
            SELECT 1 FROM ingredient_costs ic
            WHERE ic.address_id = p_address_id AND ic.category IN ('packaging', 'tools')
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
    IF NOT (s->>'ingredient')::boolean THEN v_missing := v_missing || 'Thêm 1 nguyên liệu'::text; END IF;
    IF NOT (s->>'packaging')::boolean  THEN v_missing := v_missing || 'Thêm 1 bao bì'::text; END IF;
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

COMMIT;
