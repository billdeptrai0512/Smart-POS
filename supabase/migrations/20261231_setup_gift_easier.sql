-- ============================================================
-- Việc cần làm của quán mới nhẹ hơn: Đếm tồn quầy 1 lần (trước 3 ngày), Thực thu 1 lần nhưng đủ cả tiền mặt và
-- chuyển khoản (trước 3 ngày, lưu là tính), Bán đơn 20 hoặc 27 đơn tuỳ quán (trước 50).
-- Dựa trên bản 20261222; signature không đổi.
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
    v_cash       jsonb;
    v_transfer   jsonb;
    v_orders     int;
    -- 20 hoặc 27 đơn tuỳ quán, cố định theo id. PHẢI khớp setupOrderGoal (src/utils/setupChecklist.ts).
    v_goal       int := CASE WHEN strpos('01234567', right(p_address_id::text, 1)) > 0 THEN 20 ELSE 27 END;
    v_missed     boolean;
    v_done       boolean;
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
    -- Mốc đếm tồn quầy / đơn / thực thu = ngày bắt đầu vòng hiện tại (không sớm hơn ngày tạo quán).
    v_from := GREATEST(v_created, COALESCE(v_from, v_created));

    -- Chỉ quán mới: dùng thử đầu tiên bắt đầu ngay ngày tạo quán (lệch 1 ngày cho trial cấp theo CURRENT_DATE/UTC).
    -- + tạo từ ngày ra mắt quà (14/12/2026): quán cũ cũng có dùng thử từ ngày tạo, không được tính.
    v_eligible := v_trial_from IS NOT NULL AND v_trial_from BETWEEN v_created - 1 AND v_created AND v_created >= DATE '2026-12-14';
    v_claimed  := EXISTS (SELECT 1 FROM address_subscriptions WHERE address_id = p_address_id AND note = 'gift');

    -- Ngày làm việc chỉ đếm trong [mốc vòng hiện tại, hôm nay — không quá hạn dùng thử] (giờ VN): giờ đơn có thể do client gửi (đơn offline).
    SELECT COALESCE(jsonb_agg(DISTINCT d ORDER BY d), '[]'::jsonb) INTO v_counter FROM (
        SELECT public.vn_business_date(sc.closed_at) AS d FROM shift_closings sc
        WHERE sc.address_id = p_address_id AND jsonb_typeof(sc.inventory_report) = 'array'
          AND EXISTS (SELECT 1 FROM jsonb_array_elements(sc.inventory_report) x WHERE x ? 'confirmed_at')
    ) t WHERE d BETWEEN v_from AND LEAST(v_today, v_trial_to);
    -- Bán đơn: TỔNG số đơn trong vòng, không đòi ngày nào cũng có.
    SELECT COUNT(*) INTO v_orders FROM orders o
    WHERE o.address_id = p_address_id AND o.deleted_at IS NULL
      AND public.vn_business_date(o.created_at) BETWEEN v_from AND LEAST(v_today, v_trial_to);
    -- Thực thu: cần cả tiền mặt lẫn chuyển khoản (số > 0), không bắt buộc cùng một phiếu.
    SELECT COALESCE(jsonb_agg(DISTINCT d ORDER BY d) FILTER (WHERE actual_cash > 0), '[]'::jsonb),
           COALESCE(jsonb_agg(DISTINCT d ORDER BY d) FILTER (WHERE actual_transfer > 0), '[]'::jsonb)
    INTO v_cash, v_transfer FROM (
        SELECT public.vn_business_date(sc.closed_at) AS d, sc.actual_cash, sc.actual_transfer FROM shift_closings sc
        WHERE sc.address_id = p_address_id AND sc.cash_saved_at IS NOT NULL
    ) t WHERE d BETWEEN v_from AND LEAST(v_today, v_trial_to);

    -- Mỗi việc chỉ cần 1 lần → còn dùng thử là còn kịp; lỡ = hết dùng thử mà chưa đủ.
    -- Đủ việc trong dùng thử = không bao giờ lỡ, nhận quà được cả sau khi hết hạn.
    v_done := jsonb_array_length(v_counter) >= 1 AND v_orders >= v_goal
        AND jsonb_array_length(v_cash) >= 1 AND jsonb_array_length(v_transfer) >= 1;
    v_missed := v_eligible AND NOT v_claimed AND NOT v_done AND v_trial_to IS NOT NULL AND v_today > v_trial_to;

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
        'order_count', v_orders,
        'order_goal', v_goal,
        'cash_dates', v_cash,
        'transfer_dates', v_transfer
    );
END;
$$;

REVOKE EXECUTE ON FUNCTION public.setup_gift_status(uuid) FROM PUBLIC, anon;
GRANT  EXECUTE ON FUNCTION public.setup_gift_status(uuid) TO authenticated;

CREATE OR REPLACE FUNCTION public.claim_setup_gift(p_address_id uuid)
RETURNS date
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
    s jsonb := public.setup_gift_status(p_address_id); -- guard chủ quán/admin nằm trong đây
    v_missing text[] := '{}';
BEGIN
    IF NOT (s->>'eligible')::boolean THEN
        RAISE EXCEPTION 'Quán này không có quà nhiệm vụ (chỉ dành cho quán mới tạo)';
    END IF;
    IF (s->>'claimed')::boolean THEN
        RAISE EXCEPTION 'Quán này đã nhận quà rồi';
    END IF;

    IF NOT (s->>'account')::boolean    THEN v_missing := v_missing || 'Tạo tài khoản'::text; END IF;
    IF NOT (s->>'product')::boolean    THEN v_missing := v_missing || 'Tạo thực đơn mới'::text; END IF;
    IF NOT (s->>'ingredient')::boolean THEN v_missing := v_missing || 'Tạo nguyên liệu mới'::text; END IF;
    IF NOT (s->>'restock')::boolean    THEN v_missing := v_missing || 'Nhập kho mới'::text; END IF;
    IF jsonb_array_length(s->'counter_dates') < 1 THEN v_missing := v_missing || 'Kiểm kê Tồn quầy'::text; END IF;
    IF (s->>'order_count')::int < (s->>'order_goal')::int THEN
        v_missing := v_missing || format('Bán đơn (%s/%s đơn)', s->>'order_count', s->>'order_goal');
    END IF;
    IF jsonb_array_length(s->'cash_dates') < 1     THEN v_missing := v_missing || 'Thực thu tiền mặt'::text; END IF;
    IF jsonb_array_length(s->'transfer_dates') < 1 THEN v_missing := v_missing || 'Thực thu chuyển khoản'::text; END IF;
    IF cardinality(v_missing) > 0 THEN
        RAISE EXCEPTION 'Còn thiếu: %', array_to_string(v_missing, ', ');
    END IF;

    -- Chưa cộng ngày: ghi số dư 88.888đ = dòng 'gift' đề ngày 1970 (không bao giờ còn hạn). use_setup_gift mới đổi thành 1 tháng.
    BEGIN
        INSERT INTO address_subscriptions (address_id, tier, valid_from, valid_to, months, amount_paid, note)
        VALUES (p_address_id, 'all', DATE '1970-01-01', DATE '1970-01-01', 1, 0, 'gift');
    EXCEPTION WHEN unique_violation THEN -- 2 lần bấm đua nhau: uniq_address_subscriptions_gift chặn lần sau
        RAISE EXCEPTION 'Quán này đã nhận quà rồi';
    END;
    RETURN NULL;
END;
$$;

REVOKE EXECUTE ON FUNCTION public.claim_setup_gift(uuid) FROM PUBLIC, anon;
GRANT  EXECUTE ON FUNCTION public.claim_setup_gift(uuid) TO authenticated;

CREATE OR REPLACE FUNCTION public.new_shop_funnel_stats()
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
    IF NOT public.is_admin_auth(auth.uid()) THEN
        RAISE EXCEPTION 'Chỉ admin được xem dashboard';
    END IF;

    RETURN (
        WITH f AS MATERIALIZED (
            SELECT a.id, a.created_at, g.s
            FROM addresses a
            CROSS JOIN LATERAL (SELECT public.setup_gift_status(a.id) AS s) g
            WHERE a.created_at >= TIMESTAMPTZ '2026-12-14 00:00+07' AND (g.s->>'eligible')::boolean
        )
        SELECT jsonb_object_agg(r.range_key, (
            SELECT jsonb_build_object(
                'total', COUNT(*),
                'steps', jsonb_build_array(
                    jsonb_build_object('key', 'account',    'label', 'Tạo tài khoản',   'count', COUNT(*) FILTER (WHERE (f.s->>'account')::boolean)),
                    jsonb_build_object('key', 'menu',       'label', 'Thêm món',        'count', COUNT(*) FILTER (WHERE (f.s->>'product')::boolean)),
                    jsonb_build_object('key', 'ingredient', 'label', 'Thêm nguyên liệu', 'count', COUNT(*) FILTER (WHERE (f.s->>'ingredient')::boolean)),
                    jsonb_build_object('key', 'restock',    'label', 'Nhập kho',        'count', COUNT(*) FILTER (WHERE (f.s->>'restock')::boolean)),
                    jsonb_build_object('key', 'counter',    'label', 'Tồn quầy',        'count', COUNT(*) FILTER (WHERE jsonb_array_length(f.s->'counter_dates') >= 1)),
                    jsonb_build_object('key', 'order_1',    'label', 'Đơn đầu tiên',    'count', COUNT(*) FILTER (WHERE (f.s->>'order_count')::int >= 1)),
                    jsonb_build_object('key', 'order_goal', 'label', 'Đủ 20/27 đơn',    'count', COUNT(*) FILTER (WHERE (f.s->>'order_count')::int >= (f.s->>'order_goal')::int)),
                    jsonb_build_object('key', 'cash',       'label', 'Thực thu',        'count', COUNT(*) FILTER (WHERE jsonb_array_length(f.s->'cash_dates') >= 1 AND jsonb_array_length(f.s->'transfer_dates') >= 1)),
                    jsonb_build_object('key', 'claimed',    'label', 'Nhận quà',        'count', COUNT(*) FILTER (WHERE (f.s->>'claimed')::boolean)),
                    jsonb_build_object('key', 'used',       'label', 'Dùng quà',        'count', COUNT(*) FILTER (WHERE EXISTS (
                        SELECT 1 FROM address_subscriptions x WHERE x.address_id = f.id AND x.note = 'gift' AND x.valid_to > DATE '1970-01-01'))),
                    jsonb_build_object('key', 'paid',       'label', 'Trả tiền',        'count', COUNT(*) FILTER (WHERE EXISTS (
                        SELECT 1 FROM address_subscriptions x WHERE x.address_id = f.id AND x.payment_intent_id IS NOT NULL)))
                )
            )
            FROM f WHERE f.created_at >= r.since
        ))
        FROM (VALUES
            ('today', date_trunc('day',  now() AT TIME ZONE 'Asia/Ho_Chi_Minh') AT TIME ZONE 'Asia/Ho_Chi_Minh'),
            ('week',  date_trunc('week', now() AT TIME ZONE 'Asia/Ho_Chi_Minh') AT TIME ZONE 'Asia/Ho_Chi_Minh'),
            ('all',   '-infinity'::timestamptz)
        ) AS r(range_key, since)
    );
END;
$$;

REVOKE EXECUTE ON FUNCTION public.new_shop_funnel_stats() FROM PUBLIC, anon;
GRANT  EXECUTE ON FUNCTION public.new_shop_funnel_stats() TO authenticated;

COMMIT;
