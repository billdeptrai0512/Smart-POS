-- Nhật ký NVL ghi từng lần lấy ra quầy / trả lại kho theo giờ thật. Trước đây phiếu chỉ giữ TỔNG "Nhập thêm" + giờ sửa cuối:
-- sáng lấy 4 hộp, trưa sửa còn 3 → Nhật ký chỉ thấy "12:15 · 3 hộp", mất lượt lấy 4 và lượt trả 1.
-- merge_shift_closing_inventory: mỗi lần restock đổi thì nối vào entry `restock_log` {at, by, qty}. Body = 20261209 + sổ này.
-- get_ingredient_withdrawals: mỗi dòng sổ = 1 dòng (qty âm = trả lại kho). Body = 20261221, chỉ đổi nguồn events.
-- Cách tính tồn không đổi. Phiếu cũ không có sổ → vẫn 1 dòng như trước (giờ các lần sửa cũ không khôi phục được).
-- Chữ ký 2 hàm KHÔNG đổi; khai lại search_path + quyền, giữ nguyên ownership guard.

BEGIN;

CREATE OR REPLACE FUNCTION public.merge_shift_closing_inventory(
    p_address_id uuid,
    p_patches    jsonb,                  -- [{ingredient, unit, opening, opening_locked, remaining, restock, skipped}]
    p_closed_by  uuid   DEFAULT NULL,
    p_system_total_revenue bigint DEFAULT 0
)
RETURNS shift_closings
LANGUAGE plpgsql
SECURITY INVOKER
SET search_path = public
AS $$
DECLARE
    v_row      shift_closings;
    v_exists   boolean;
    v_report   jsonb;
    v_patch    jsonb;
    v_ing      text;
    v_tombstone boolean;
    v_old_restock numeric;
    v_delta    numeric;
    v_deltas   jsonb;   -- {ingredient: Σdelta restock} của lần merge này
    v_old_remaining  numeric;
    v_old_counted_at text;
    v_old_confirmed_at text;
    v_old_cv           text;
    v_old_cv_at        text;
    v_old_restock_at text;
    v_old_restock_by text;
    v_by_name        text;
    v_recount        boolean;
    v_old_rac        text;
    v_log            jsonb;   -- sổ từng lần Nhập thêm đổi: [{at, by, qty}], qty âm = trả lại kho; Σ qty = restock
BEGIN
    SELECT name INTO v_by_name FROM users WHERE id = p_closed_by;
    LOOP
        SELECT * INTO v_row
          FROM shift_closings
         WHERE address_id IS NOT DISTINCT FROM p_address_id
           AND vn_business_date(closed_at) = vn_business_date(now())
         ORDER BY closed_at DESC
         LIMIT 1
         FOR UPDATE;
        v_exists := FOUND;

        v_report := COALESCE(v_row.inventory_report, '[]'::jsonb);
        v_deltas := '{}'::jsonb;

        FOR v_patch IN SELECT jsonb_array_elements(COALESCE(p_patches, '[]'::jsonb)) LOOP
            v_ing := v_patch->>'ingredient';
            -- delta rút = mới − cũ (đọc TRƯỚC khi gỡ entry cũ)
            SELECT (e->>'restock')::numeric, (e->>'remaining')::numeric, e->>'counted_at', e->>'confirmed_at', e->>'restock_at', e->>'restock_by_name',
                   e->>'confirmed_value', e->>'confirmed_value_at', e->>'restock_at_count', e->'restock_log'
              INTO v_old_restock, v_old_remaining, v_old_counted_at, v_old_confirmed_at, v_old_restock_at, v_old_restock_by,
                   v_old_cv, v_old_cv_at, v_old_rac, v_log
              FROM jsonb_array_elements(v_report) e
             WHERE e->>'ingredient' = v_ing
             LIMIT 1;
            v_delta := COALESCE((v_patch->>'restock')::numeric, 0) - COALESCE(v_old_restock, 0);
            -- Giờ đếm: số đếm đổi hoặc xác nhận đếm lại (recounted) ⇒ bây giờ; không đổi ⇒ giữ dấu cũ (có thể chưa có). Không tin counted_at từ máy khách.
            v_recount := COALESCE((v_patch->>'recounted')::boolean, false);
            v_patch := v_patch - 'counted_at' - 'recounted' - 'restock_at' - 'restock_by_name' - 'confirmed_at' - 'confirmed_value' - 'confirmed_value_at' - 'restock_at_count' - 'restock_log';
            -- Entry có restock từ trước khi có sổ → dòng đầu = số cũ, giờ/người của lần sửa cuối.
            IF v_log IS NULL AND COALESCE(v_old_restock, 0) <> 0 THEN
                v_log := jsonb_build_array(jsonb_build_object('at', COALESCE(v_old_restock_at::timestamptz, v_row.created_at), 'by', v_old_restock_by, 'qty', v_old_restock));
            END IF;
            IF v_delta <> 0 THEN
                v_log := COALESCE(v_log, '[]'::jsonb) || jsonb_build_array(jsonb_build_object('at', now(), 'by', v_by_name, 'qty', v_delta));
            END IF;
            v_patch := v_patch || jsonb_strip_nulls(jsonb_build_object('restock_log', v_log));
            IF (v_patch->>'restock') IS NOT NULL THEN
                IF v_delta <> 0 THEN
                    v_patch := v_patch || jsonb_build_object('restock_at', now(), 'restock_by_name', v_by_name);
                ELSIF v_old_restock_at IS NOT NULL THEN
                    v_patch := v_patch || jsonb_build_object('restock_at', v_old_restock_at, 'restock_by_name', v_old_restock_by);
                END IF;
            END IF;
            IF (v_patch->>'remaining') IS NOT NULL THEN
                IF v_recount OR (v_patch->>'remaining')::numeric IS DISTINCT FROM v_old_remaining THEN
                    v_patch := v_patch || jsonb_build_object('counted_at', now(), 'restock_at_count', COALESCE((v_patch->>'restock')::numeric, 0));
                ELSE
                    v_patch := v_patch || jsonb_strip_nulls(jsonb_build_object('counted_at', v_old_counted_at, 'confirmed_at', v_old_confirmed_at,
                                                                               'restock_at_count', v_old_rac::numeric));
                END IF;
            END IF;
            -- Số đã xác nhận gần nhất luôn giữ qua mọi lần sửa (chỉ set_inventory_confirm mới đổi).
            IF v_old_cv IS NOT NULL THEN
                v_patch := v_patch || jsonb_build_object('confirmed_value', v_old_cv::numeric, 'confirmed_value_at', v_old_cv_at);
            END IF;
            IF v_delta <> 0 THEN
                v_deltas := v_deltas
                    || jsonb_build_object(v_ing, COALESCE((v_deltas->>v_ing)::numeric, 0) + v_delta);
            END IF;
            -- gỡ entry cũ của NVL này (nếu có)
            SELECT COALESCE(jsonb_agg(e), '[]'::jsonb) INTO v_report
              FROM jsonb_array_elements(v_report) e
             WHERE e->>'ingredient' IS DISTINCT FROM v_ing;
            v_tombstone := v_log IS NULL   -- trả hết về kho: vẫn giữ entry để Nhật ký còn đủ lượt lấy + lượt trả
                       AND (v_patch->>'opening')   IS NULL
                       AND (v_patch->>'remaining') IS NULL
                       AND (v_patch->>'restock')   IS NULL
                       AND COALESCE((v_patch->>'skipped')::boolean, false) = false;
            IF NOT v_tombstone THEN
                v_report := v_report || jsonb_build_array(v_patch);
            END IF;
        END LOOP;

        IF v_exists THEN
            UPDATE shift_closings
               SET inventory_report = v_report
             WHERE id = v_row.id
            RETURNING * INTO v_row;

            -- Cascade: refill tạo SAU phiếu chốt ca phải trừ thêm delta rút vào snapshot,
            -- vì lượt rút "xảy ra trước" chúng trên timeline (so theo sc.created_at —
            -- cùng mốc mà anchor CTE của process/get_ingredient_stocks_v2 dùng).
            FOR v_ing IN SELECT jsonb_object_keys(v_deltas) LOOP
                v_delta := (v_deltas->>v_ing)::numeric;
                UPDATE expenses SET metadata = jsonb_set(
                    jsonb_set(
                        metadata,
                        '{before_stock}',
                        to_jsonb(ROUND(COALESCE((metadata->>'before_stock')::numeric, 0) - v_delta, 1))
                    ),
                    '{after_stock}',
                    to_jsonb(ROUND(COALESCE((metadata->>'after_stock')::numeric, 0) - v_delta, 1))
                )
                WHERE address_id IS NOT DISTINCT FROM p_address_id
                  AND is_refill = true
                  AND metadata->>'ingredient' = v_ing
                  AND metadata->>'after_stock' IS NOT NULL
                  AND COALESCE((metadata->>'cancelled')::boolean, false) = false
                  AND created_at > v_row.created_at;
            END LOOP;

            RETURN v_row;
        END IF;

        -- Chưa có phiếu hôm nay → tạo mới. created_at = now() ⇒ không refill nào tạo
        -- sau nó tại thời điểm này → không cần cascade.
        BEGIN
            INSERT INTO shift_closings (address_id, closed_by, inventory_report, system_total_revenue)
            VALUES (p_address_id, p_closed_by, v_report, COALESCE(p_system_total_revenue, 0))
            RETURNING * INTO v_row;
            RETURN v_row;
        EXCEPTION WHEN unique_violation THEN
            -- máy khác vừa tạo phiếu hôm nay → quay lại lock & merge
        END;
    END LOOP;
END;
$$;

REVOKE EXECUTE ON FUNCTION public.merge_shift_closing_inventory(uuid, jsonb, uuid, bigint) FROM PUBLIC, anon;
GRANT  EXECUTE ON FUNCTION public.merge_shift_closing_inventory(uuid, jsonb, uuid, bigint) TO authenticated;

CREATE OR REPLACE FUNCTION public.get_ingredient_withdrawals(
    p_address_id UUID,
    p_ingredient TEXT,
    p_from       TIMESTAMPTZ,
    p_to         TIMESTAMPTZ
)
RETURNS TABLE (
    id           TEXT,
    created_at   TIMESTAMPTZ,
    qty          NUMERIC,
    before_stock NUMERIC,
    after_stock  NUMERIC,
    staff_name   TEXT,
    address_id   UUID,
    calc_at      TIMESTAMPTZ
)
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
    v_group_ids UUID[];
    v_see_all   BOOLEAN;
BEGIN
    -- Ownership guard — skip khi auth.uid() IS NULL (service_role/migration).
    IF auth.uid() IS NOT NULL AND NOT EXISTS (
        SELECT 1 FROM addresses
        WHERE addresses.id = p_address_id
          AND (
              public.is_admin_auth(auth.uid())
              OR manager_id = public.auth_owner_id(auth.uid())
              OR addresses.id IN (SELECT user_address_access.address_id FROM user_address_access WHERE auth_id = auth.uid())
          )
    ) THEN
        RAISE EXCEPTION 'Permission denied for address %', p_address_id USING ERRCODE = 'insufficient_privilege';
    END IF;

    v_group_ids := public.get_warehouse_group_address_ids(p_address_id);
    -- Số tồn tính trên cả nhóm (như get_ingredient_stocks_v2) nhưng nhân viên chỉ thấy DÒNG RÚT của địa chỉ mình
    -- được cấp quyền — khớp RLS của đường JS cũ, không lộ người/số lượng của chi nhánh khác.
    v_see_all := auth.uid() IS NULL
        OR public.is_admin_auth(auth.uid())
        OR EXISTS (SELECT 1 FROM addresses WHERE addresses.id = p_address_id AND manager_id = public.auth_owner_id(auth.uid()));

    RETURN QUERY
    WITH
    events AS (
        SELECT e.created_at AS t, 0 AS kind_rank, e.id::TEXT AS eid,
               COALESCE((e.metadata->>'qty')::NUMERIC, 0) AS qty,
               CASE WHEN array_length(v_group_ids, 1) = 1 THEN (e.metadata->>'after_stock')::NUMERIC END AS anchor,
               NULL::TIMESTAMPTZ AS shown_at, NULL::TEXT AS staff, NULL::UUID AS addr
        FROM expenses e
        WHERE e.address_id = ANY(v_group_ids)
          AND e.is_refill = true
          AND e.metadata->>'ingredient' = p_ingredient
          AND COALESCE((e.metadata->>'cancelled')::BOOLEAN, false) = false
        UNION ALL
        SELECT sc.created_at, 1, sc.id::TEXT || ':' || LPAD(l.ord::TEXT, 4, '0'),
               (l.e->>'qty')::NUMERIC,
               NULL::NUMERIC,
               COALESCE((l.e->>'at')::TIMESTAMPTZ, sc.created_at),
               COALESCE(l.e->>'by', u.name),
               sc.address_id
        FROM shift_closings sc
        LEFT JOIN users u ON u.id = sc.closed_by
        CROSS JOIN LATERAL jsonb_array_elements(CASE WHEN jsonb_typeof(sc.inventory_report) = 'array' THEN sc.inventory_report ELSE '[]'::JSONB END) AS item
        -- Sổ chỉ dùng khi khớp restock (sửa phiếu ngày cũ ghi thẳng restock, không qua sổ) → lệch thì 1 dòng như trước.
        CROSS JOIN LATERAL jsonb_array_elements(
            CASE WHEN (SELECT SUM((x->>'qty')::NUMERIC) FROM jsonb_array_elements(item->'restock_log') AS x) = COALESCE((item->>'restock')::NUMERIC, 0)
                 THEN item->'restock_log'
                 ELSE jsonb_build_array(jsonb_build_object('at', item->'restock_at', 'by', item->'restock_by_name', 'qty', item->'restock')) END
        ) WITH ORDINALITY AS l(e, ord)
        WHERE sc.address_id = ANY(v_group_ids)
          AND sc.inventory_report @> jsonb_build_array(jsonb_build_object('ingredient', p_ingredient))
          AND item->>'ingredient' = p_ingredient
          AND COALESCE((l.e->>'qty')::NUMERIC, 0) <> 0
    ),
    -- grp tăng ở mỗi mốc neo → trong 1 grp: kho = mốc neo đầu grp + Σ delta (refill thường +qty, rút −qty).
    ordered AS (
        SELECT ev.*,
               COUNT(ev.anchor) OVER w AS grp,
               COUNT(*) FILTER (WHERE ev.kind_rank = 0) OVER w AS refills_so_far
        FROM events ev
        WINDOW w AS (ORDER BY ev.t, ev.kind_rank, ev.eid ROWS UNBOUNDED PRECEDING)
    ),
    -- Lần rút TRƯỚC phiếu nhập đầu tiên không trừ kho (khớp "Σ restock sau lần refill đầu" của get_ingredient_stocks_v2).
    deltas AS (
        SELECT o.*,
               CASE WHEN o.kind_rank = 1 THEN CASE WHEN o.refills_so_far > 0 THEN -o.qty ELSE 0 END
                    WHEN o.anchor IS NULL THEN o.qty ELSE 0 END AS delta
        FROM ordered o
    ),
    replayed AS (
        SELECT o.*,
               COALESCE(MAX(o.anchor) OVER (PARTITION BY o.grp), 0)  -- đúng 1 mốc neo/grp (grp 0: không có → 0)
                   + SUM(o.delta) OVER (PARTITION BY o.grp ORDER BY o.t, o.kind_rank, o.eid ROWS UNBOUNDED PRECEDING) AS wh_after
        FROM deltas o
    )
    SELECT r.eid, r.shown_at, r.qty,
           CASE WHEN r.refills_so_far > 0 THEN ROUND(r.wh_after + r.qty, 1) END,
           CASE WHEN r.refills_so_far > 0 THEN ROUND(r.wh_after, 1) END,
           r.staff, r.addr,
           CASE WHEN v_see_all OR array_length(v_group_ids, 1) = 1 THEN r.t END
    FROM replayed r
    WHERE r.kind_rank = 1
      AND r.t BETWEEN p_from AND p_to
      AND (v_see_all OR r.addr IN (SELECT uaa.address_id FROM user_address_access uaa WHERE uaa.auth_id = auth.uid()))
    ORDER BY r.t DESC, r.eid DESC;
END;
$$;

REVOKE EXECUTE ON FUNCTION public.get_ingredient_withdrawals(uuid, text, timestamptz, timestamptz) FROM PUBLIC;
REVOKE EXECUTE ON FUNCTION public.get_ingredient_withdrawals(uuid, text, timestamptz, timestamptz) FROM anon;
GRANT  EXECUTE ON FUNCTION public.get_ingredient_withdrawals(uuid, text, timestamptz, timestamptz) TO authenticated;

COMMIT;
