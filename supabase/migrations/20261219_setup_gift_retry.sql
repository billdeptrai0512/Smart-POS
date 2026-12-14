-- ============================================================
-- Quà nhiệm vụ: "Chơi lại" khi đã lỡ — 2026-12-14
-- Bill chốt: lỡ thử thách 3 ngày (không còn đủ ngày để làm việc mỗi ngày) → được bấm Chơi lại, tối đa 3 lần/quán.
-- Mỗi lần chơi lại = vòng mới y như lúc tạo quán: hôm nay là ngày 0, dùng thử tới hết ngày +3 (thêm 1 dòng note='trial'
-- → badge/dashboard/cổng gói tự coi là dùng thử, không phải trả phí). Việc 1 lần giữ nguyên; việc mỗi ngày chỉ đếm
-- những ngày từ vòng mới (dữ liệu bán hàng KHÔNG bị xoá, chỉ dời mốc đếm). Tối đa 4 + 3×4 = 16 ngày miễn phí.
--
-- Vòng hiện tại = dòng 'trial' tạo sau cùng (created_at, giờ VN). Số lần đã chơi lại = số dòng 'trial' − 1.
-- ponytail: trial admin cấp thêm cho quán mới (20261123) cũng bị đếm là 1 lần chơi lại — hiếm, chấp nhận.
--
-- Thay hẳn 20261216/17/18 (chép setup_gift_status + claim_setup_gift của 20261218, gồm khoá 'restock').
-- Cùng signature → CREATE OR REPLACE; hàm mới restart_setup_gift → REVOKE PUBLIC/anon + GRANT authenticated.
-- Giữ SET search_path + guard chủ quán/admin (CLAUDE.md).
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
    v_from       date;
    v_retries    int;
    v_eligible   boolean;
    v_claimed    boolean;
    v_counter    jsonb;
    v_order      jsonb;
    v_cash       jsonb;
    v_left       int;
    v_missed     boolean;
BEGIN
    IF auth.uid() IS NOT NULL AND NOT EXISTS (
        SELECT 1 FROM addresses
        WHERE id = p_address_id
          AND (public.is_admin_auth(auth.uid()) OR manager_id = public.auth_owner_id(auth.uid()))
    ) THEN
        RAISE EXCEPTION 'Permission denied for address %', p_address_id USING ERRCODE = 'insufficient_privilege';
    END IF;

    SELECT public.vn_business_date(created_at) INTO v_created FROM addresses WHERE id = p_address_id;
    SELECT MIN(valid_from), MAX(valid_to), MAX(public.vn_business_date(created_at)), COUNT(*) - 1
    INTO v_trial_from, v_trial_to, v_from, v_retries
    FROM address_subscriptions WHERE address_id = p_address_id AND note = 'trial';
    -- Mốc đếm việc mỗi ngày = ngày bắt đầu vòng hiện tại (không sớm hơn ngày tạo quán).
    v_from := GREATEST(v_created, COALESCE(v_from, v_created));

    -- Chỉ quán mới: dùng thử đầu tiên bắt đầu ngay ngày tạo quán (lệch 1 ngày cho trial cấp theo CURRENT_DATE/UTC).
    v_eligible := v_trial_from IS NOT NULL AND v_trial_from BETWEEN v_created - 1 AND v_created;
    v_claimed  := EXISTS (SELECT 1 FROM address_subscriptions WHERE address_id = p_address_id AND note = 'gift');

    -- Ngày làm việc chỉ đếm trong [mốc vòng hiện tại, hôm nay] (giờ VN): giờ đơn có thể do client gửi (đơn offline).
    SELECT COALESCE(jsonb_agg(DISTINCT d ORDER BY d), '[]'::jsonb) INTO v_counter FROM (
        SELECT public.vn_business_date(sc.closed_at) AS d FROM shift_closings sc
        WHERE sc.address_id = p_address_id AND jsonb_typeof(sc.inventory_report) = 'array'
          AND EXISTS (SELECT 1 FROM jsonb_array_elements(sc.inventory_report) x WHERE x ? 'confirmed_at')
    ) t WHERE d BETWEEN v_from AND v_today;
    SELECT COALESCE(jsonb_agg(DISTINCT d ORDER BY d), '[]'::jsonb) INTO v_order FROM (
        SELECT public.vn_business_date(o.created_at) AS d FROM orders o
        WHERE o.address_id = p_address_id AND o.deleted_at IS NULL
    ) t WHERE d BETWEEN v_from AND v_today;
    SELECT COALESCE(jsonb_agg(DISTINCT d ORDER BY d), '[]'::jsonb) INTO v_cash FROM (
        SELECT public.vn_business_date(sc.closed_at) AS d FROM shift_closings sc
        WHERE sc.address_id = p_address_id AND sc.cash_saved_at IS NOT NULL
    ) t WHERE d BETWEEN v_from AND v_today;

    -- Lỡ = hết hạn, hoặc có việc mỗi ngày dù làm đủ mọi ngày còn lại (kể cả hôm nay nếu chưa làm) vẫn không tới 3.
    v_left := GREATEST(v_trial_to - v_today, 0);
    v_missed := v_eligible AND NOT v_claimed AND v_trial_to IS NOT NULL AND (
        v_today > v_trial_to
        OR jsonb_array_length(v_counter) + v_left + (CASE WHEN v_counter @> jsonb_build_array(v_today) THEN 0 ELSE 1 END) < 3
        OR jsonb_array_length(v_order)   + v_left + (CASE WHEN v_order   @> jsonb_build_array(v_today) THEN 0 ELSE 1 END) < 3
        OR jsonb_array_length(v_cash)    + v_left + (CASE WHEN v_cash    @> jsonb_build_array(v_today) THEN 0 ELSE 1 END) < 3
    );

    RETURN jsonb_build_object(
        'eligible', v_eligible,
        'trial_to', v_trial_to,
        'window_from', v_from,
        'retries', GREATEST(v_retries, 0),
        'missed', v_missed,
        'can_retry', v_missed AND v_retries < 3,
        'claimed', v_claimed,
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
        'restock', EXISTS (
            SELECT 1 FROM expenses e
            WHERE e.address_id = p_address_id AND e.is_refill
              AND NOT COALESCE((e.metadata->>'cancelled')::boolean, false)
              AND NOT COALESCE((e.metadata->>'adjustment')::boolean, false)),
        'counter_dates', v_counter,
        'order_dates', v_order,
        'cash_dates', v_cash
    );
END;
$$;

REVOKE EXECUTE ON FUNCTION public.setup_gift_status(uuid) FROM PUBLIC, anon;
GRANT  EXECUTE ON FUNCTION public.setup_gift_status(uuid) TO authenticated;

-- Nhận quà: quán mới + chưa nhận + còn trong dùng thử (giờ VN, tính cả các lần chơi lại) + đủ việc → 1 tháng nối tiếp
-- sau gói đang có. Thiếu việc thì báo rõ thiếu gì. Trả valid_to của quà.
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
    IF NOT (s->>'restock')::boolean    THEN v_missing := v_missing || 'Nhập kho mới'::text; END IF;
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

-- Chơi lại: chỉ khi đã lỡ và còn lượt (setup_gift_status.can_retry). Vòng mới: hôm nay là ngày 0, dùng thử tới hết ngày +3.
-- valid_from GIỮ CURRENT_DATE như trigger dùng thử (get_address_entitlement so với CURRENT_DATE/UTC). Trả hạn dùng thử mới.
CREATE OR REPLACE FUNCTION public.restart_setup_gift(p_address_id uuid)
RETURNS date
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
    s jsonb;
    v_to date := public.vn_business_date(now()) + 3;
BEGIN
    -- Khoá dòng quán: 2 lần bấm đua nhau không chèn 2 vòng (lần sau đọc lại status, thấy hết lỡ → từ chối).
    PERFORM 1 FROM addresses WHERE id = p_address_id FOR UPDATE;
    s := public.setup_gift_status(p_address_id); -- guard chủ quán/admin nằm trong đây
    IF NOT (s->>'can_retry')::boolean THEN
        RAISE EXCEPTION '%', CASE
            WHEN NOT (s->>'eligible')::boolean THEN 'Quán này không có quà nhiệm vụ (chỉ dành cho quán mới tạo)'
            WHEN (s->>'claimed')::boolean THEN 'Quán này đã nhận quà rồi'
            WHEN NOT (s->>'missed')::boolean THEN 'Vẫn còn kịp nhận quà, chưa cần chơi lại'
            ELSE 'Đã hết 3 lượt chơi lại' END;
    END IF;
    INSERT INTO address_subscriptions (address_id, tier, valid_from, valid_to, months, amount_paid, note)
    VALUES (p_address_id, 'all', CURRENT_DATE, v_to, 1, 0, 'trial');
    RETURN v_to;
END;
$$;

REVOKE EXECUTE ON FUNCTION public.restart_setup_gift(uuid) FROM PUBLIC, anon;
GRANT  EXECUTE ON FUNCTION public.restart_setup_gift(uuid) TO authenticated;

COMMIT;
