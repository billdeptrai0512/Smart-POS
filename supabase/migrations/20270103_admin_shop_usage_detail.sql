-- ============================================================
-- Thẻ "Cách dùng của quán" (/admin/dashboard): thêm thông tin từng quán — Bill yêu cầu 2027-01-02.
-- admin_shop_usage: chép từ 20270102, đổi 2 chỗ:
--   * Mỗi quán kèm plan (paid / gift / trial / admin = admin cấp tay), valid_to (gói xa nhất) và lần cuối bán, lưu thực thu, kiểm kê.
--   * "Có lưu thực thu" = phiếu có số tiền > 0, KHÔNG đòi cash_saved_at: cột đó do app mới ghi, máy chạy bản app cũ để trống
--     nên quán có lưu vẫn bị xếp nhầm "Chỉ bán đơn" / "Không lưu thực thu".
-- Chỉ thêm field nên app bản trước vẫn chạy. Chạy SAU 20270102_admin_new_shops.sql. Không đổi bảng, không đổi dữ liệu.
-- ============================================================
BEGIN;

CREATE OR REPLACE FUNCTION public.admin_shop_usage()
RETURNS jsonb
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
    v_today date := public.vn_business_date(now());
    v_since timestamptz := now() - interval '7 days';
BEGIN
    IF NOT public.is_admin_auth(auth.uid()) THEN
        RAISE EXCEPTION 'Chỉ admin được xem dashboard' USING ERRCODE = 'insufficient_privilege';
    END IF;

    RETURN (
        WITH onb AS MATERIALIZED (
            SELECT public.onboarding_address_ids() AS id
        ),
        -- Đang dùng = còn sống và còn hạn, hoặc từng là khách thật (trả tiền, admin cấp gói, đã đổi quà). Hết dùng thử mà
        -- chưa từng trả = rớt phễu, không tính. Số dư quà / thưởng chưa dùng đề ngày 1970 nên không lọt.
        live AS MATERIALIZED (
            SELECT a.id, a.name, a.warehouse_group_id, a.manager_id, a.id IN (SELECT id FROM onb) AS onboarding
            FROM addresses a
            WHERE a.deleted_at IS NULL
              AND EXISTS (SELECT 1 FROM address_subscriptions s
                          WHERE s.address_id = a.id AND s.valid_to > DATE '1970-01-01'
                            AND (s.valid_to >= CURRENT_DATE OR s.note NOT IN ('trial', 'grace')
                                 OR s.payment_intent_id IS NOT NULL OR s.amount_paid > 0))
        ),
        act AS MATERIALIZED (
            SELECT address_id, public.vn_business_date(created_at) AS d FROM orders
            WHERE deleted_at IS NULL AND public.vn_business_date(created_at) >= v_today - 1
            UNION
            SELECT address_id, public.vn_business_date(closed_at) FROM shift_closings
            WHERE public.vn_business_date(closed_at) >= v_today - 1
        ),
        used AS (
            SELECT l.name, wg.name AS grp, u.phone, p.plan, p.valid_to, d.*,
                   COALESCE(d.last_order >= v_since, false) AS sold,
                   COALESCE(d.last_cash  >= v_since, false) AS cash,
                   COALESCE(d.last_count >= v_since, false) AS counted,
                   EXISTS (SELECT 1 FROM act WHERE act.address_id = l.id AND act.d = v_today) AS active
            FROM live l
            LEFT JOIN warehouse_groups wg ON wg.id = l.warehouse_group_id
            LEFT JOIN users u ON u.id = l.manager_id
            CROSS JOIN LATERAL (
                SELECT (SELECT MAX(o.created_at) FROM orders o WHERE o.address_id = l.id AND o.deleted_at IS NULL) AS last_order,
                       (SELECT MAX(sc.closed_at) FROM shift_closings sc
                        WHERE sc.address_id = l.id AND (sc.actual_cash > 0 OR sc.actual_transfer > 0)) AS last_cash,
                       (SELECT MAX(sc.closed_at) FROM shift_closings sc
                        WHERE sc.address_id = l.id AND jsonb_typeof(sc.inventory_report) = 'array'
                          AND EXISTS (SELECT 1 FROM jsonb_array_elements(sc.inventory_report) e WHERE e->>'remaining' IS NOT NULL)) AS last_count
            ) d
            LEFT JOIN LATERAL (
                SELECT s.valid_to,
                       CASE WHEN s.payment_intent_id IS NOT NULL OR s.amount_paid > 0 THEN 'paid'
                            WHEN s.note IN ('gift', 'referral_reward') THEN 'gift'
                            WHEN s.note IN ('trial', 'grace') THEN 'trial'
                            ELSE 'admin' END AS plan
                FROM address_subscriptions s WHERE s.address_id = l.id ORDER BY s.valid_to DESC LIMIT 1
            ) p ON true
            WHERE NOT l.onboarding
        ),
        grouped AS (
            SELECT CASE WHEN NOT sold        THEN 'stopped'
                        WHEN cash AND counted THEN 'full'
                        WHEN counted          THEN 'no_cash'
                        WHEN cash             THEN 'no_count'
                        ELSE 'sell_only' END AS key,
                   jsonb_agg(jsonb_build_object('name', name, 'group', grp, 'phone', phone, 'active', active,
                                 'plan', plan, 'valid_to', valid_to, 'last_order', last_order, 'last_cash', last_cash, 'last_count', last_count) ORDER BY grp NULLS LAST, name) AS shops
            FROM used GROUP BY 1
        ),
        pay AS (
            SELECT s.address_id, MIN(s.created_at) AS first_at, MAX(s.valid_to) AS paid_to,
                   EXISTS (SELECT 1 FROM address_subscriptions x
                           WHERE x.address_id = s.address_id AND x.valid_to >= CURRENT_DATE) AS has_plan
            FROM address_subscriptions s
            JOIN addresses a ON a.id = s.address_id AND a.deleted_at IS NULL
            WHERE s.payment_intent_id IS NOT NULL OR s.amount_paid > 0
            GROUP BY s.address_id
        )
        SELECT jsonb_build_object(
            'groups',           (SELECT COALESCE(jsonb_object_agg(key, shops), '{}'::jsonb) FROM grouped),
            'onboarding',       (SELECT COUNT(*) FROM live WHERE onboarding),
            'paid',             (SELECT COUNT(*) FROM pay WHERE paid_to >= CURRENT_DATE),
            'new_paid',         (SELECT COUNT(*) FROM pay WHERE first_at >= now() - interval '30 days'),
            'not_renewed',      (SELECT COUNT(*) FROM pay WHERE NOT has_plan AND paid_to >= CURRENT_DATE - 30),
            'active_today',     (SELECT COUNT(*) FROM live l WHERE EXISTS (SELECT 1 FROM act WHERE act.address_id = l.id AND act.d = v_today)),
            'active_yesterday', (SELECT COUNT(*) FROM live l WHERE EXISTS (SELECT 1 FROM act WHERE act.address_id = l.id AND act.d = v_today - 1)))
    );
END;
$$;

REVOKE EXECUTE ON FUNCTION public.admin_shop_usage() FROM PUBLIC, anon;
GRANT  EXECUTE ON FUNCTION public.admin_shop_usage() TO authenticated;

COMMIT;
