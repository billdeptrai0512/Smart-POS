-- ============================================================
-- Thẻ "Quán mới" ở /admin/dashboard: mỗi quán mới đã xong việc nào, đang kẹt ở đâu, im lặng bao lâu (Bill chốt 2027-01-02).
-- Thay thẻ phễu (new_shop_funnel_stats — giữ lại trong DB vì bản app cũ còn gọi).
--
-- onboarding_address_ids(): quán còn ở "Quán mới" = địa chỉ ĐẦU TIÊN của chủ (tính cả địa chỉ đã xoá), tạo từ 14/12/2026 và
-- trong 30 ngày qua, chủ không phải admin, chưa trả tiền và CHƯA đủ cả hai bước cuối: đổi quà 88.888đ thành 1 tháng, rồi bán
-- đơn ở ngày thứ 2. Đủ thì quán rời thẻ này sang "Cách dùng của quán" (admin_shop_usage). Hai RPC dùng chung hàm này nên mỗi địa chỉ nằm đúng 1 thẻ.
--
-- Quán mới được chép sẵn menu + công thức mẫu (clone_default_menu) → chụp lại thực đơn ngay lúc tạo quán
-- (bảng onboarding_menu_snapshots, trigger dưới) rồi so với hiện tại; sửa menu mẫu sau này không ảnh hưởng quán đã tạo:
--   menu    thêm, bỏ, đổi tên hoặc đổi giá món.
--   recipe  thêm, bớt hoặc đổi dòng công thức của món đang bán. Chỉ đổi tên / xoá món thì không tính.
--   stock   nhập kho, đếm tồn kho, hoặc đếm tồn quầy. Chi phí "Sau chốt ca" cũng là is_refill (free_form) nhưng không tính.
--   order / account: có đơn / chủ hết ẩn danh.
--   số đơn / mức và thực thu tiền mặt, chuyển khoản: client đọc từ 'gift' (setup_gift_status).
--   claimed đã nhận quà (có thể chưa đổi).   gift  đã đổi quà thành 1 tháng.
--   day2    có đơn ở 2 ngày khác nhau (mỗi ngày 1 đơn là đủ, mở app không tính) = onboard ổn. Xem onboarding_sale_days.
-- Đếm cả việc làm sau khi hết dùng thử.
-- last_seen_at: lần cuối chủ THAO TÁC trên app (active_sessions.last_action_at — cột mới; last_seen vẫn nhảy khi máy chỉ mở để đó),
-- đăng nhập, hoặc đơn / chi phí / kết ca mới nhất.
-- gift: quán chưa nhận quà thì kèm setup_gift_status để thẻ ghi còn thiếu gì (vd 19/27 đơn) — cùng số khách đang thấy.
--
-- admin_shop_usage: thẻ "Cách dùng của quán" (Bill chốt 2027-01-02), thay "Giai đoạn địa chỉ" (admin_branch_stages giữ lại vì bản app cũ
-- còn gọi). Mỗi quán đã qua "Quán mới" nằm đúng 1 nhóm, xét 7 ngày qua: full (có đơn, thực thu, kiểm kê) / no_cash / no_count /
-- sell_only (chỉ có đơn) / stopped (không có đơn). Quán hết dùng thử chưa từng trả phí không tính ở đâu cả.
--
-- Kèm số quán trả phí, chỉ tính tiền thật (giao dịch hoặc amount_paid > 0): paid đang còn hạn, new_paid trả lần đầu trong 30 ngày qua,
-- not_renewed hết gói đã trả trong 30 ngày qua và hiện không còn gói nào.
--
-- admin_dashboard_overview: chép nguyên 20261215, chỉ sửa 2 chỗ: "Cần chú ý" bỏ quán còn ở "Quán mới" (đã theo dõi ở thẻ đó), và
-- 'inactive' tính từ 7 ngày thay vì 14, cùng mốc với admin_shop_usage (Bill duyệt 2027-01-02).
--
-- setup_gift_status: chép nguyên 20261231, chỉ sửa 'restock' — chi phí "Sau chốt ca" (free_form) không phải nhập kho (Bill duyệt 2027-01-02).
--
-- Đổi bảng: thêm cột active_sessions.last_action_at và bảng onboarding_menu_snapshots (RLS bật, không policy → client không đọc/ghi được).
-- ⚠ Chạy file này TRƯỚC khi merge code: app mới ghi cột last_action_at.
-- search_path + guard is_admin_auth + REVOKE/GRANT (CLAUDE.md); các hàm onboarding_* là hàm nội bộ → revoke cả authenticated, có trong INTERNAL_ONLY (scripts/check-search-path.mjs).
-- ============================================================
BEGIN;

ALTER TABLE public.active_sessions ADD COLUMN IF NOT EXISTS last_action_at timestamptz;

CREATE TABLE IF NOT EXISTS public.onboarding_menu_snapshots (
    address_id uuid PRIMARY KEY REFERENCES public.addresses(id) ON DELETE CASCADE,
    state      jsonb NOT NULL
);
ALTER TABLE public.onboarding_menu_snapshots ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.onboarding_menu_snapshots FROM PUBLIC, anon, authenticated;

-- Thực đơn đang bán: { menu: {id món: "tên|giá"}, recipes: {id món: "nguyên liệu|lượng; ..."} } — món không công thức là ''.
CREATE OR REPLACE FUNCTION public.onboarding_menu_state(p_address_id uuid)
RETURNS jsonb
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
    SELECT jsonb_build_object(
        'menu',    COALESCE(jsonb_object_agg(p.id, p.name || '|' || p.price), '{}'::jsonb),
        'recipes', COALESCE(jsonb_object_agg(p.id, COALESCE((
            SELECT string_agg(r.ingredient || '|' || r.amount, '; ' ORDER BY r.ingredient, r.amount)
            FROM recipes r WHERE r.product_id = p.id AND r.address_id IS NOT DISTINCT FROM p_address_id), '')), '{}'::jsonb))
    FROM products p
    WHERE p.owner_address_id IS NOT DISTINCT FROM p_address_id AND p.is_active
$$;

REVOKE EXECUTE ON FUNCTION public.onboarding_menu_state(uuid) FROM PUBLIC, anon, authenticated;

CREATE OR REPLACE FUNCTION public.onboarding_take_menu_snapshot()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
    INSERT INTO onboarding_menu_snapshots (address_id, state)
    VALUES (NEW.id, public.onboarding_menu_state(NEW.id))
    ON CONFLICT (address_id) DO NOTHING;
    RETURN NULL;
EXCEPTION WHEN OTHERS THEN -- chỉ là số liệu dashboard: lỗi ở đây không được chặn khách tạo quán
    RAISE WARNING 'onboarding_take_menu_snapshot %: %', NEW.id, SQLERRM;
    RETURN NULL;
END;
$$;

REVOKE EXECUTE ON FUNCTION public.onboarding_take_menu_snapshot() FROM PUBLIC, anon, authenticated;

-- DEFERRED: chạy cuối giao dịch, chắc chắn sau trigger chép menu mẫu (trigger_clone_on_new_address).
DROP TRIGGER IF EXISTS trg_onboarding_menu_snapshot ON public.addresses;
CREATE CONSTRAINT TRIGGER trg_onboarding_menu_snapshot
AFTER INSERT ON public.addresses
DEFERRABLE INITIALLY DEFERRED
FOR EACH ROW EXECUTE FUNCTION public.onboarding_take_menu_snapshot();

-- Quán đã tạo trước bản này: dựng lại bản chụp từ menu mẫu hiện tại. Món / công thức giống mẫu → coi là chưa sửa;
-- khác mẫu → ghi '~' (luôn khác hiện tại = đã sửa); thiếu món mẫu → thêm khoá '-' để menu khác hiện tại.
INSERT INTO public.onboarding_menu_snapshots (address_id, state)
SELECT a.id, jsonb_build_object(
    'menu', COALESCE((SELECT jsonb_object_agg(m.key, CASE WHEN m.value IN (SELECT value FROM jsonb_each_text(t.s->'menu')) THEN m.value ELSE '~' END)
                      FROM jsonb_each_text(c.s->'menu') m), '{}'::jsonb)
            || CASE WHEN EXISTS (SELECT 1 FROM jsonb_each_text(t.s->'menu') v
                                 WHERE v.value NOT IN (SELECT value FROM jsonb_each_text(c.s->'menu'))) THEN '{"-": ""}'::jsonb ELSE '{}'::jsonb END,
    'recipes', COALESCE((SELECT jsonb_object_agg(r.key, CASE
                            WHEN r.value = '' AND EXISTS (SELECT 1 FROM jsonb_each_text(t.s->'menu') v
                                                          WHERE v.value = c.s->'menu'->>r.key AND t.s->'recipes'->>v.key <> '') THEN '~'
                            WHEN r.value = '' OR r.value IN (SELECT value FROM jsonb_each_text(t.s->'recipes')) THEN r.value
                            ELSE '~' END)
                         FROM jsonb_each_text(c.s->'recipes') r), '{}'::jsonb))
FROM public.addresses a
CROSS JOIN (SELECT public.onboarding_menu_state(NULL) AS s) t
CROSS JOIN LATERAL (SELECT public.onboarding_menu_state(a.id) AS s) c
WHERE a.created_at >= TIMESTAMPTZ '2026-12-14 00:00+07'
ON CONFLICT (address_id) DO NOTHING;

-- Số ngày có đơn. Ngày bắt đầu từ 3h sáng (không phải 0h như báo cáo) để một đêm bán qua nửa đêm vẫn là 1 ngày.
-- Giờ đơn offline do máy khách gửi → bỏ đơn ghi trước lúc tạo quán (trừ 1 giờ lệch) hoặc ở tương lai (máy sai giờ).
CREATE OR REPLACE FUNCTION public.onboarding_sale_days(p_address_id uuid)
RETURNS bigint
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
    SELECT COUNT(DISTINCT public.vn_business_date(o.created_at - interval '3 hours'))
    FROM orders o
    JOIN addresses a ON a.id = o.address_id
    WHERE o.address_id = p_address_id AND o.deleted_at IS NULL
      AND o.created_at BETWEEN a.created_at - interval '1 hour' AND now() + interval '1 hour'
$$;

REVOKE EXECUTE ON FUNCTION public.onboarding_sale_days(uuid) FROM PUBLIC, anon, authenticated;

CREATE OR REPLACE FUNCTION public.onboarding_address_ids()
RETURNS SETOF uuid
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
    SELECT a.id
    FROM addresses a
    JOIN users u ON u.id = a.manager_id
    WHERE a.created_at >= GREATEST(TIMESTAMPTZ '2026-12-14 00:00+07', now() - interval '30 days')
      AND u.role <> 'admin'
      AND NOT EXISTS (SELECT 1 FROM addresses b
                      WHERE b.manager_id = a.manager_id AND (b.created_at, b.id) < (a.created_at, a.id))
      AND NOT EXISTS (SELECT 1 FROM address_subscriptions s
                      WHERE s.address_id = a.id
                        -- note khác 4 loại này = gói trả tiền hoặc admin cấp tay (amount_paid có thể là 0), như admin_shop_usage.
                        AND (s.payment_intent_id IS NOT NULL OR s.amount_paid > 0
                             OR s.note NOT IN ('trial', 'grace', 'gift', 'referral_reward')
                             OR (s.note = 'gift' AND s.valid_to > DATE '1970-01-01' AND public.onboarding_sale_days(a.id) >= 2)))
$$;

REVOKE EXECUTE ON FUNCTION public.onboarding_address_ids() FROM PUBLIC, anon, authenticated;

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
              AND NOT COALESCE((e.metadata->>'adjustment')::boolean, false)
              AND NOT COALESCE((e.metadata->>'free_form')::boolean, false)),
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

CREATE OR REPLACE FUNCTION public.admin_new_shops()
RETURNS jsonb
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
    IF NOT public.is_admin_auth(auth.uid()) THEN
        RAISE EXCEPTION 'Chỉ admin được xem dashboard' USING ERRCODE = 'insufficient_privilege';
    END IF;

    RETURN (
        WITH shops AS MATERIALIZED (
            SELECT a.id, a.name, a.created_at, a.deleted_at IS NOT NULL AS deleted, u.phone,
                   u.id AS owner_id, au.last_sign_in_at,
                   au.id IS NOT NULL AND NOT COALESCE(au.is_anonymous, false) AS account
            FROM addresses a
            JOIN users u ON u.id = a.manager_id
            LEFT JOIN auth.users au ON au.id = u.auth_id -- LEFT: để số quán ở đây khớp onboarding_address_ids
            WHERE a.id IN (SELECT public.onboarding_address_ids())
        ),
        f AS (
            SELECT s.*,
                COALESCE(m.cur->'menu' <> m.snap->'menu', false) AS menu, -- chưa có bản chụp (trigger lỗi) → coi như chưa sửa
                COALESCE(m.snap IS NOT NULL AND EXISTS (SELECT 1 FROM jsonb_each_text(m.cur->'recipes') r
                         WHERE r.value <> COALESCE(m.snap->'recipes'->>r.key, '')), false) AS recipe,
                (EXISTS (SELECT 1 FROM expenses e WHERE e.address_id = s.id
                           AND ((e.is_refill AND NOT COALESCE((e.metadata->>'free_form')::boolean, false)) OR (e.metadata->>'adjustment')::boolean)
                           AND NOT COALESCE((e.metadata->>'cancelled')::boolean, false))
                 OR EXISTS (SELECT 1 FROM shift_closings sc
                            WHERE sc.address_id = s.id AND jsonb_typeof(sc.inventory_report) = 'array'
                              AND EXISTS (SELECT 1 FROM jsonb_array_elements(sc.inventory_report) x WHERE x ? 'confirmed_at'))) AS stock,
                EXISTS (SELECT 1 FROM address_subscriptions g WHERE g.address_id = s.id AND g.note = 'gift') AS claimed,
                EXISTS (SELECT 1 FROM address_subscriptions g
                        WHERE g.address_id = s.id AND g.note = 'gift' AND g.valid_to > DATE '1970-01-01') AS gift,
                public.onboarding_sale_days(s.id) AS sale_days,
                LEAST(now(), GREATEST(s.created_at, s.last_sign_in_at,
                    (SELECT MAX(x.last_action_at) FROM active_sessions x WHERE x.user_id = s.owner_id),
                    (SELECT MAX(o.created_at)  FROM orders o         WHERE o.address_id = s.id),
                    (SELECT MAX(e.created_at)  FROM expenses e       WHERE e.address_id = s.id),
                    (SELECT MAX(sc.closed_at)  FROM shift_closings sc WHERE sc.address_id = s.id))) AS last_seen_at
            FROM shops s
            CROSS JOIN LATERAL (SELECT public.onboarding_menu_state(s.id) AS cur,
                                       (SELECT o.state FROM onboarding_menu_snapshots o WHERE o.address_id = s.id) AS snap) m
        )
        SELECT COALESCE(jsonb_agg(jsonb_build_object(
            'id', id, 'name', name, 'deleted', deleted, 'phone', phone,
            'created_at', created_at, 'last_seen_at', last_seen_at, 'sale_days', sale_days, 'claimed', claimed,
            'gift', CASE WHEN NOT claimed THEN public.setup_gift_status(id) END,
            'done', jsonb_build_object('menu', menu, 'recipe', recipe, 'stock', stock, 'order', sale_days >= 1,
                                       'account', account, 'gift', gift, 'day2', sale_days >= 2)
        ) ORDER BY created_at DESC), '[]'::jsonb)
        FROM f
    );
END;
$$;

REVOKE EXECUTE ON FUNCTION public.admin_new_shops() FROM PUBLIC, anon;
GRANT  EXECUTE ON FUNCTION public.admin_new_shops() TO authenticated;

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
            SELECT l.name, wg.name AS grp, u.phone,
                   EXISTS (SELECT 1 FROM act WHERE act.address_id = l.id AND act.d = v_today) AS active,
                   EXISTS (SELECT 1 FROM orders o
                           WHERE o.address_id = l.id AND o.deleted_at IS NULL AND o.created_at >= v_since) AS sold,
                   EXISTS (SELECT 1 FROM shift_closings sc
                           WHERE sc.address_id = l.id AND sc.closed_at >= v_since AND sc.cash_saved_at IS NOT NULL
                             AND (sc.actual_cash > 0 OR sc.actual_transfer > 0)) AS cash,
                   EXISTS (SELECT 1 FROM shift_closings sc
                           CROSS JOIN LATERAL jsonb_array_elements(
                               CASE WHEN jsonb_typeof(sc.inventory_report) = 'array' THEN sc.inventory_report ELSE '[]'::jsonb END) e
                           WHERE sc.address_id = l.id AND sc.closed_at >= v_since AND e->>'remaining' IS NOT NULL) AS counted
            FROM live l
            LEFT JOIN warehouse_groups wg ON wg.id = l.warehouse_group_id
            LEFT JOIN users u ON u.id = l.manager_id
            WHERE NOT l.onboarding
        ),
        grouped AS (
            SELECT CASE WHEN NOT sold        THEN 'stopped'
                        WHEN cash AND counted THEN 'full'
                        WHEN counted          THEN 'no_cash'
                        WHEN cash             THEN 'no_count'
                        ELSE 'sell_only' END AS key,
                   jsonb_agg(jsonb_build_object('name', name, 'group', grp, 'phone', phone, 'active', active) ORDER BY grp NULLS LAST, name) AS shops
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

CREATE OR REPLACE FUNCTION admin_dashboard_overview()
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
    v_now          TIMESTAMPTZ := now();
    v_today        DATE := vn_business_date(v_now);
    v_month_start  DATE := date_trunc('month', v_today)::date;
    v_prev_end     DATE := v_month_start - 1; -- ngày cuối tháng trước, mốc so sánh "so với tháng trước"
    v_result       JSONB;
BEGIN
    IF NOT public.is_admin_auth(auth.uid()) THEN
        RAISE EXCEPTION 'Chỉ admin được xem dashboard'
            USING ERRCODE = 'insufficient_privilege';
    END IF;

    WITH first_paid AS (
        SELECT address_id, MIN(created_at) AS first_paid_at
        FROM address_subscriptions
        WHERE payment_intent_id IS NOT NULL
        GROUP BY address_id
    ),
    new_paid_this_month AS (
        SELECT COUNT(*) AS n FROM first_paid WHERE vn_business_date(first_paid_at) >= v_month_start
    ),
    active_rows AS (
        SELECT * FROM address_subscriptions
        WHERE valid_from <= v_today AND valid_to >= v_today
    ),
    dominant AS (
        SELECT DISTINCT ON (address_id) address_id, note, valid_from, valid_to
        FROM active_rows
        ORDER BY address_id, valid_to DESC
    ),
    paid_addresses AS (
        SELECT address_id, valid_from, valid_to FROM dominant WHERE note NOT IN ('trial', 'gift')
    ),
    trial_addresses AS (
        SELECT address_id, valid_to FROM dominant WHERE note IN ('trial', 'gift')
    ),
    churned_addresses AS (
        SELECT fp.address_id
        FROM first_paid fp
        WHERE NOT EXISTS (SELECT 1 FROM dominant d WHERE d.address_id = fp.address_id)
    ),
    -- Snapshot "như hôm nay" nhưng chốt tại ngày cuối tháng trước, để tính
    -- delta thật cho tổng số địa chỉ và số đang trả phí (thay vì chỉ show
    -- con số hiện tại không có gì so sánh).
    addresses_now AS (
        SELECT COUNT(*) AS n FROM addresses WHERE deleted_at IS NULL
    ),
    addresses_prev AS (
        SELECT COUNT(*) AS n FROM addresses WHERE created_at < v_month_start AND deleted_at IS NULL
    ),
    dominant_prev AS (
        SELECT DISTINCT ON (address_id) address_id, note
        FROM address_subscriptions
        WHERE valid_from <= v_prev_end AND valid_to >= v_prev_end
        ORDER BY address_id, valid_to DESC
    ),
    paid_prev AS (
        SELECT COUNT(*) AS n FROM dominant_prev WHERE note NOT IN ('trial', 'gift')
    ),
    expiring_soon AS (
        SELECT address_id, valid_to FROM paid_addresses pa WHERE valid_to <= v_today + 7
          AND NOT EXISTS (SELECT 1 FROM address_subscriptions s WHERE s.address_id = pa.address_id AND s.valid_to > pa.valid_to)
    ),
    trial_ending AS (
        -- Trial tối đa 7 ngày → "sắp hết" phải chặt hơn ngưỡng renewal (≤7 ngày sẽ
        -- luôn đúng với MỌI trial). ≤3 ngày = còn chưa tới nửa thời gian, đây là lúc
        -- gọi chốt chuyển đổi trước khi trial rơi mất, không phải renewal reminder.
        SELECT address_id, valid_to FROM trial_addresses ta WHERE valid_to <= v_today + 3
          AND NOT EXISTS (SELECT 1 FROM address_subscriptions s WHERE s.address_id = ta.address_id AND s.valid_to > ta.valid_to)
    ),
    trial_starts AS (
        SELECT address_id, MIN(valid_from) AS trial_start
        FROM address_subscriptions WHERE note = 'trial'
        GROUP BY address_id
    ),
    conversion AS (
        SELECT
            COUNT(*) FILTER (WHERE trial_start >= v_today - 30) AS trial_30d,
            COUNT(*) FILTER (
                WHERE trial_start >= v_today - 30
                  AND ts.address_id IN (SELECT address_id FROM first_paid)
            ) AS converted_30d
        FROM trial_starts ts
    ),
    last_active AS (
        SELECT
            COALESCE(ao.address_id, ashi.address_id) AS address_id,
            GREATEST(ao.last_order, ashi.last_shift) AS last_active_at
        FROM (SELECT address_id, MAX(created_at) AS last_order FROM orders WHERE deleted_at IS NULL GROUP BY address_id) ao
        FULL JOIN (SELECT address_id, MAX(closed_at) AS last_shift FROM shift_closings GROUP BY address_id) ashi
            ON ashi.address_id = ao.address_id
    ),
    -- Chi nhánh đã từng trả tiền thật, hết hạn không gia hạn trong N ngày gần
    -- đây — nhóm dễ cứu nhất (đã có willingness-to-pay) nhưng trước đây không
    -- xuất hiện ở đâu trong "cần chú ý" một khi rớt khỏi "expiring".
    churned_last_sub AS (
        SELECT DISTINCT ON (address_id) address_id, valid_to
        FROM address_subscriptions
        WHERE note NOT IN ('trial', 'gift')
        ORDER BY address_id, valid_to DESC
    ),
    churned_recent AS (
        SELECT cls.address_id, cls.valid_to
        FROM churned_addresses ca
        JOIN churned_last_sub cls ON cls.address_id = ca.address_id
        WHERE cls.valid_to >= v_today - 30
    ),
    -- Rate 30 ngày thay cho churned_count cộng dồn vĩnh viễn: mẫu số là "đã trả
    -- phí gần đây" (đang paid + vừa rời bỏ), không phải tổng addresses lịch sử.
    churn_calc AS (
        SELECT
            (SELECT COUNT(*) FROM churned_recent) AS churned_recent_n,
            (SELECT COUNT(*) FROM paid_addresses) AS paid_n
    ),
    -- % chi nhánh ĐANG trả phí có hoạt động (đơn hoặc ca) trong 7 ngày qua —
    -- cùng mốc với "inactive" (7 ngày) trong attention list.
    active_calc AS (
        SELECT COUNT(*) AS n
        FROM paid_addresses pa
        JOIN last_active la ON la.address_id = pa.address_id
        WHERE la.last_active_at >= v_now - INTERVAL '7 days'
    ),
    -- v5: mốc tín hiệu hoạt động cuối cùng của địa chỉ đang trả phí — dùng
    -- last_active_at nếu có, không thì dùng valid_from của gói hiện tại (trả
    -- phí mà 0 đơn/ca từ lúc mua cũng phải tính "im lặng từ lúc đó").
    paid_signal AS (
        SELECT pa.address_id, pa.valid_to,
               COALESCE(la.last_active_at, pa.valid_from::timestamptz) AS effective_signal_at,
               la.last_active_at
        FROM paid_addresses pa
        LEFT JOIN last_active la ON la.address_id = pa.address_id
    ),
    -- v5: im lặng ≥90 ngày — gần như chắc chắn đã dẹp tiệm, gọi lại không còn
    -- ích lợi thật. Tách khỏi 'inactive' (14-90 ngày, còn cứu được) để không
    -- kéo phồng KPI "Cần chú ý" bằng case coi như đã mất.
    dormant_paid AS (
        SELECT address_id, valid_to, last_active_at
        FROM paid_signal
        WHERE effective_signal_at < v_now - INTERVAL '90 days'
    ),
    -- v8: chi nhánh đã nhập thực thu nhưng CHƯA có dòng gói nào — bất thường thật: trial lẽ ra đã bắt đầu
    -- ở lần lưu thực thu đầu. Tạo <3 ngày vẫn là thời gian ân hạn.
    trial_missing_addresses AS (
        SELECT a.id AS address_id, a.name, a.created_at
        FROM addresses a
        WHERE a.deleted_at IS NULL
          AND a.created_at <= v_now - INTERVAL '3 days'
          AND NOT EXISTS (SELECT 1 FROM address_subscriptions s WHERE s.address_id = a.id)
          AND EXISTS (SELECT 1 FROM shift_closings sc WHERE sc.address_id = a.id AND sc.cash_closed_at IS NOT NULL)
          AND NOT EXISTS (SELECT 1 FROM admin_attention_dismissals d WHERE d.address_id = a.id AND d.reason = 'trial_missing')
    ),
    attention_raw AS (
        SELECT
            a.id AS address_id, a.name, u.name AS owner_name, u.phone AS owner_phone,
            'expiring'::text AS reason, es.valid_to, la.last_active_at,
            NULL::text AS reference, NULL::bigint AS amount,
            NULL::uuid AS intent_id, NULL::timestamptz AS intent_created_at, NULL::int AS branch_extra
        FROM expiring_soon es
        JOIN addresses a ON a.id = es.address_id AND a.deleted_at IS NULL
        LEFT JOIN users u ON u.id = a.manager_id
        LEFT JOIN last_active la ON la.address_id = es.address_id

        UNION ALL

        -- v5: 'inactive' giờ chỉ còn khoảng 14-90 ngày (≥90 ngày → 'dormant' riêng,
        -- xem dormant_paid ở trên).
        SELECT
            a.id, a.name, u.name, u.phone,
            'inactive', ps.valid_to, ps.last_active_at,
            NULL, NULL, NULL, NULL, NULL
        FROM paid_signal ps
        JOIN addresses a ON a.id = ps.address_id AND a.deleted_at IS NULL
        LEFT JOIN users u ON u.id = a.manager_id
        WHERE ps.effective_signal_at < v_now - INTERVAL '7 days'
          AND ps.effective_signal_at >= v_now - INTERVAL '90 days'

        UNION ALL

        SELECT
            a.id, a.name, u.name, u.phone,
            'trial_ending', te.valid_to, la.last_active_at,
            NULL, NULL, NULL, NULL, NULL
        FROM trial_ending te
        JOIN addresses a ON a.id = te.address_id AND a.deleted_at IS NULL
        LEFT JOIN users u ON u.id = a.manager_id
        LEFT JOIN last_active la ON la.address_id = te.address_id

        UNION ALL

        SELECT
            a.id, a.name, u.name, u.phone,
            'churned_recent', cr.valid_to, la.last_active_at,
            NULL, NULL, NULL, NULL, NULL
        FROM churned_recent cr
        JOIN addresses a ON a.id = cr.address_id AND a.deleted_at IS NULL
        LEFT JOIN users u ON u.id = a.manager_id
        LEFT JOIN last_active la ON la.address_id = cr.address_id

        UNION ALL

        -- valid_to tái dùng để chứa NGÀY TẠO địa chỉ (không phải hạn) — client diễn giải theo reason.
        SELECT
            a.id, a.name, u.name, u.phone,
            'trial_missing', na.created_at::date, la.last_active_at,
            NULL, NULL, NULL, NULL, NULL
        FROM trial_missing_addresses na
        JOIN addresses a ON a.id = na.address_id
        LEFT JOIN users u ON u.id = a.manager_id
        LEFT JOIN last_active la ON la.address_id = na.address_id

    ),
    -- v8: giao dịch cần admin đối chiếu, TÁCH khỏi attention — không tính vào "Cần chú ý", chỉ để trang
    -- đối soát còn nút Cấp gói tay.
    payment_raw AS (
        SELECT
            a.id AS address_id, COALESCE(a.name, 'SP' || pi.reference) AS name,
            u.name AS owner_name, u.phone AS owner_phone,
            'payment_review'::text AS reason, NULL::date AS valid_to, NULL::timestamptz AS last_active_at,
            pi.reference::text AS reference, pi.amount::bigint AS amount, pi.id AS intent_id,
            pi.created_at AS intent_created_at,
            (COALESCE(array_length(pi.address_ids, 1), 1) - 1)::int AS branch_extra
        FROM payment_intents pi
        LEFT JOIN addresses a ON a.id = pi.address_id
        LEFT JOIN users u ON u.id = a.manager_id
        WHERE pi.status = 'manual_review'

        UNION ALL

        -- Pending > 30' (nghi webhook miss/mất mạng — xem docs/MONETIZATION.md §7
        -- edge cases): khách có thể đã CK đúng nhưng chưa được server ghi nhận,
        -- cần admin đối chiếu sao kê thủ công, không tự động resolve.
        SELECT
            a.id, COALESCE(a.name, 'SP' || pi.reference), u.name, u.phone,
            'payment_stale', NULL, NULL,
            pi.reference, pi.amount, pi.id, pi.created_at,
            COALESCE(array_length(pi.address_ids, 1), 1) - 1
        FROM payment_intents pi
        LEFT JOIN addresses a ON a.id = pi.address_id
        LEFT JOIN users u ON u.id = a.manager_id
        WHERE pi.status = 'pending' AND pi.created_at < v_now - INTERVAL '30 minutes'
    ),
    -- Dedupe: 1 chi nhánh chỉ giữ 1 dòng cho các reason KHÔNG phải payment
    -- (expiring/inactive/trial_ending/churned_recent/trial_missing
    -- — tránh đếm trùng khi 1 địa chỉ rơi vào nhiều reason cùng lúc, vd vừa expiring
    -- vừa inactive). Khóa dedupe ưu tiên intent_id trước address_id: 2 payment_intent
    -- KHÁC NHAU của cùng 1 địa chỉ (vd 1 manual_review cũ + 1 pending mới do khách
    -- thử lại) PHẢI giữ cả 2 dòng — mỗi intent cần Cấp gói/Bỏ qua riêng theo
    -- intent_id, gộp theo address_id sẽ làm biến mất 1 giao dịch tiền thật.
    attention_dedup AS (
        SELECT DISTINCT ON (COALESCE(intent_id::text, address_id::text)) *
        FROM attention_raw
        WHERE address_id NOT IN (SELECT public.onboarding_address_ids())
        ORDER BY
            COALESCE(intent_id::text, address_id::text),
            CASE reason
                WHEN 'trial_ending' THEN 0
                WHEN 'expiring' THEN 1
                WHEN 'churned_recent' THEN 2
                WHEN 'inactive' THEN 3
                WHEN 'trial_missing' THEN 4
                ELSE 5
            END,
            valid_to ASC NULLS LAST
    ),
    attention_ranked AS (
        SELECT *
        FROM attention_dedup
        ORDER BY
            CASE reason
                WHEN 'trial_ending' THEN 0
                WHEN 'expiring' THEN 1
                WHEN 'churned_recent' THEN 2
                WHEN 'inactive' THEN 3
                WHEN 'trial_missing' THEN 4
                ELSE 5
            END,
            valid_to ASC NULLS LAST,
            last_active_at ASC NULLS FIRST
        LIMIT 20
    ),
    -- v5: danh sách riêng, KHÔNG qua attention_dedup/ranked → không kéo
    -- attention_total_count. Sắp xếp im lặng lâu nhất lên đầu (mất nhiều nhất).
    dormant_list AS (
        SELECT a.id AS address_id, a.name, u.name AS owner_name, u.phone AS owner_phone,
               dp.valid_to, dp.last_active_at
        FROM dormant_paid dp
        JOIN addresses a ON a.id = dp.address_id AND a.deleted_at IS NULL
        LEFT JOIN users u ON u.id = a.manager_id
        ORDER BY dp.last_active_at ASC NULLS FIRST
        LIMIT 20
    ),
    recent_payments AS (
        SELECT
            'payment'::text AS type, a.name AS address_name,
            CASE WHEN fp.first_paid_at = s.created_at THEN 'Thanh toán lần đầu' ELSE 'Gia hạn ' || s.months || ' tháng' END AS detail,
            s.created_at AS at
        FROM address_subscriptions s
        JOIN addresses a ON a.id = s.address_id
        LEFT JOIN first_paid fp ON fp.address_id = s.address_id
        WHERE s.payment_intent_id IS NOT NULL
        ORDER BY s.created_at DESC LIMIT 5
    ),
    recent_reviews AS (
        SELECT 'review'::text, COALESCE(a.name, 'SP' || pi.reference), 'Lệch tiền'::text, pi.created_at
        FROM payment_intents pi
        LEFT JOIN addresses a ON a.id = pi.address_id
        WHERE pi.status = 'manual_review'
        ORDER BY pi.created_at DESC LIMIT 3
    ),
    -- Đánh giá app (SupportModal, app_ratings) — không gắn address_id (rating
    -- theo tài khoản) nên "address_name" tái dùng để chứa tên người đánh giá.
    -- Comment cắt 80 ký tự để không phá layout thẻ hoạt động.
    recent_ratings AS (
        SELECT
            'rating'::text, u.name,
            CASE WHEN r.rating IS NULL THEN 'Góp ý' ELSE repeat('★', r.rating) || repeat('☆', 5 - r.rating) END ||
                CASE WHEN r.comment IS NOT NULL AND r.comment <> ''
                    THEN ' — "' || LEFT(r.comment, 80) || CASE WHEN LENGTH(r.comment) > 80 THEN '…' ELSE '' END || '"'
                    ELSE ''
                END,
            r.created_at
        FROM app_ratings r
        JOIN users u ON u.id = r.user_id
        ORDER BY r.created_at DESC LIMIT 5
    ),
    recent_deletions AS (
        SELECT 'deletion'::text, name, 'Đã xoá địa chỉ'::text, deleted_at
        FROM addresses
        WHERE deleted_at IS NOT NULL
        ORDER BY deleted_at DESC LIMIT 5
    ),
    activity_feed AS (
        SELECT * FROM recent_payments
        UNION ALL SELECT * FROM recent_reviews
        UNION ALL SELECT * FROM recent_ratings
        UNION ALL SELECT * FROM recent_deletions
        ORDER BY 4 DESC
        LIMIT 20
    )
    SELECT jsonb_build_object(
        'generated_at', v_now,
        'subscription', jsonb_build_object(
            'paid_count', (SELECT COUNT(*) FROM paid_addresses),
            'paid_count_prev', (SELECT n FROM paid_prev),
            'trial_count', (SELECT COUNT(*) FROM trial_addresses),
            'churned_count', (SELECT COUNT(*) FROM churned_addresses),
            'expiring_soon_count', (SELECT COUNT(*) FROM expiring_soon),
            'total_addresses', (SELECT n FROM addresses_now),
            'total_addresses_prev', (SELECT n FROM addresses_prev),
            'new_paid_this_month', (SELECT n FROM new_paid_this_month),
            'conversion_rate_30d', (
                SELECT CASE WHEN trial_30d = 0 THEN NULL ELSE ROUND(converted_30d::numeric / trial_30d * 100, 1) END
                FROM conversion
            ),
            'trial_30d', (SELECT trial_30d FROM conversion),
            'converted_30d', (SELECT converted_30d FROM conversion),
            'churn_rate_30d', (
                SELECT CASE WHEN paid_n + churned_recent_n = 0 THEN NULL
                       ELSE ROUND(churned_recent_n::numeric / (paid_n + churned_recent_n) * 100, 1) END
                FROM churn_calc
            ),
            'churned_recent_count', (SELECT churned_recent_n FROM churn_calc),
            'active_rate_7d', (
                SELECT CASE WHEN (SELECT paid_n FROM churn_calc) = 0 THEN NULL
                       ELSE ROUND(active_calc.n::numeric / (SELECT paid_n FROM churn_calc) * 100, 1) END
                FROM active_calc
            )
        ),
        'attention', (SELECT COALESCE(jsonb_agg(jsonb_build_object(
            'address_id', address_id, 'name', name, 'owner_name', owner_name, 'owner_phone', owner_phone,
            'reason', reason, 'valid_to', valid_to, 'last_active_at', last_active_at,
            'reference', reference, 'amount', amount,
            'intent_id', intent_id, 'intent_created_at', intent_created_at, 'branch_extra', branch_extra
        )), '[]'::jsonb) FROM attention_ranked),
        'attention_total_count', (SELECT COUNT(*) FROM attention_dedup),
        'payment_issues', (SELECT COALESCE(jsonb_agg(jsonb_build_object(
            'address_id', address_id, 'name', name, 'owner_name', owner_name, 'owner_phone', owner_phone,
            'reason', reason, 'valid_to', valid_to, 'last_active_at', last_active_at,
            'reference', reference, 'amount', amount,
            'intent_id', intent_id, 'intent_created_at', intent_created_at, 'branch_extra', branch_extra
        )), '[]'::jsonb) FROM payment_raw),
        -- v5: KHÔNG cộng vào attention_total_count — đã bỏ hẳn, không còn actionable.
        'dormant_count', (SELECT COUNT(*) FROM dormant_paid),
        'dormant_addresses', (SELECT COALESCE(jsonb_agg(jsonb_build_object(
            'address_id', address_id, 'name', name, 'owner_name', owner_name, 'owner_phone', owner_phone,
            'reason', 'dormant', 'valid_to', valid_to, 'last_active_at', last_active_at
        )), '[]'::jsonb) FROM dormant_list),
        'activity', (SELECT COALESCE(jsonb_agg(jsonb_build_object(
            'type', type, 'address_name', address_name, 'detail', detail, 'at', at
        )), '[]'::jsonb) FROM activity_feed)
    ) INTO v_result;

    RETURN v_result;
END;
$$;

REVOKE EXECUTE ON FUNCTION public.admin_dashboard_overview() FROM PUBLIC;
REVOKE EXECUTE ON FUNCTION public.admin_dashboard_overview() FROM anon;
GRANT  EXECUTE ON FUNCTION public.admin_dashboard_overview() TO authenticated;

COMMIT;
