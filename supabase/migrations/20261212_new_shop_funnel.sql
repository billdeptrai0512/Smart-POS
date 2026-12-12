-- ============================================================
-- Phễu quán mới (luồng "Tạo quán" = tài khoản ẩn danh + chi nhánh thật, 20261209) — thẻ "Phễu quán mới"
-- ở /admin/dashboard. Tính hoàn toàn từ dữ liệu sẵn có, không ghi sự kiện ở client → đếm được cả quán
-- tạo trước migration này.
--
-- Quán mới = chi nhánh ĐẦU TIÊN của chủ có auth user bắt đầu ẩn danh: còn ẩn danh, hoặc đã gắn email
-- SAU lúc tạo user (identity tạo trễ hơn 1 phút — đăng ký thẳng thì identity tạo cùng lúc với user).
--
-- Các mốc đếm ĐỘC LẬP, không theo thứ tự (Tạo tài khoản và Kiểm kê làm trước sau tuỳ người):
--   menu     Chỉnh thực đơn — khác menu mẫu (clone_default_menu chép sẵn nên "có món" vô nghĩa): có món
--            active không trùng tên+giá món mẫu, số món active khác, hoặc có dòng công thức không có trong
--            công thức mẫu cùng tên món. ⚠ Sửa menu mẫu sau này thì quán cũ có thể bị tính "đã chỉnh".
--   account  Tạo tài khoản — auth user hết ẩn danh.
--   warehouse Kiểm kê Tồn kho — có phiếu hiệu chỉnh (expenses.metadata.adjustment). Đếm khớp 0 lệch
--            thì không có phiếu → không đếm được (quán mới tồn lý thuyết = 0 nên hầu như luôn có lệch).
--   counter  Kiểm kê Tồn quầy — inventory_report của phiếu chốt có dòng confirmed_at.
--   order    Đơn đầu tiên — có ít nhất 1 đơn.
--
-- Hàm mới → REVOKE PUBLIC/anon, GRANT authenticated; guard is_admin_auth trong body (CLAUDE.md).
-- ============================================================
BEGIN;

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
        WITH tpl AS (
            SELECT id, name, price FROM products WHERE owner_address_id IS NULL AND is_active = true
        ),
        shops AS (
            SELECT DISTINCT ON (a.manager_id) a.id, a.created_at, au.is_anonymous
            FROM addresses a
            JOIN users u ON u.id = a.manager_id
            JOIN auth.users au ON au.id = u.auth_id
            WHERE au.is_anonymous
               OR EXISTS (SELECT 1 FROM auth.identities i WHERE i.user_id = au.id AND i.created_at > au.created_at + interval '1 minute')
            ORDER BY a.manager_id, a.created_at
        ),
        flags AS (
            SELECT s.id, s.created_at,
                (
                    EXISTS (SELECT 1 FROM products p WHERE p.owner_address_id = s.id AND p.is_active
                            AND NOT EXISTS (SELECT 1 FROM tpl WHERE tpl.name = p.name AND tpl.price = p.price))
                    OR (SELECT COUNT(*) FROM products p WHERE p.owner_address_id = s.id AND p.is_active) <> (SELECT COUNT(*) FROM tpl)
                    OR EXISTS (SELECT 1 FROM recipes r JOIN products p ON p.id = r.product_id
                               WHERE r.address_id = s.id
                                 AND NOT EXISTS (SELECT 1 FROM recipes tr JOIN tpl ON tpl.id = tr.product_id
                                                 WHERE tr.address_id IS NULL AND tpl.name = p.name
                                                   AND tr.ingredient = r.ingredient AND tr.amount = r.amount))
                ) AS menu,
                NOT s.is_anonymous AS account,
                EXISTS (SELECT 1 FROM expenses e WHERE e.address_id = s.id AND (e.metadata->>'adjustment')::boolean) AS warehouse,
                EXISTS (SELECT 1 FROM shift_closings sc
                        WHERE sc.address_id = s.id AND jsonb_typeof(sc.inventory_report) = 'array'
                          AND EXISTS (SELECT 1 FROM jsonb_array_elements(sc.inventory_report) x WHERE x ? 'confirmed_at')) AS counter,
                EXISTS (SELECT 1 FROM orders o WHERE o.address_id = s.id) AS first_order
            FROM shops s
        )
        SELECT jsonb_object_agg(r.range_key, (
            SELECT jsonb_build_object(
                'total', COUNT(*),
                'steps', jsonb_build_array(
                    jsonb_build_object('key', 'menu',      'label', 'Chỉnh thực đơn',  'count', COUNT(*) FILTER (WHERE f.menu)),
                    jsonb_build_object('key', 'account',   'label', 'Tạo tài khoản',   'count', COUNT(*) FILTER (WHERE f.account)),
                    jsonb_build_object('key', 'warehouse', 'label', 'Kiểm kê Tồn kho', 'count', COUNT(*) FILTER (WHERE f.warehouse)),
                    jsonb_build_object('key', 'counter',   'label', 'Kiểm kê Tồn quầy','count', COUNT(*) FILTER (WHERE f.counter)),
                    jsonb_build_object('key', 'order',     'label', 'Đơn đầu tiên',    'count', COUNT(*) FILTER (WHERE f.first_order))
                )
            )
            FROM flags f WHERE f.created_at >= r.since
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
GRANT EXECUTE ON FUNCTION public.new_shop_funnel_stats() TO authenticated;

COMMIT;
