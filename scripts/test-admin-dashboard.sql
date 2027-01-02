-- Test SQL cho dashboard admin (migration 20261034/35/36): loại thành viên đăng nhập khỏi "Vào trang
-- chủ" + quyền admin_shop_usage + thẻ "Quán mới" và "Cách dùng của quán" (20270102, 20270103). Dán nguyên file vào Supabase SQL editor rồi Run.
--
-- AN TOÀN TRÊN PROD: toàn bộ chạy trong 1 khối DO và luôn kết thúc bằng RAISE EXCEPTION nên Postgres
-- rollback hết — không ghi gì vào DB. Kết quả đọc ở thông báo lỗi:
--   "PASS ..." = đạt hết;  "FAIL: ..." = có assert sai (nội dung nói rõ cái nào).
-- Cần ít nhất 1 user role='admin' có auth_id (để qua guard của RPC).

DO $$
DECLARE
    v_admin UUID;
    v_a UUID := gen_random_uuid();  -- ghé /login, không đăng nhập      → khách mới
    v_b UUID := gen_random_uuid();  -- ghé /login rồi đăng nhập          → nhân viên/quản lý
    v_c UUID := gen_random_uuid();  -- bấm hướng dẫn rồi đăng nhập lại   → vẫn là khách của phễu
    s0 JSONB; s1 JSONB; st JSONB;
    n INT; n_active INT; n_addr INT; n_sum INT;
    caught BOOLEAN;
    v_owner UUID; v_shop UUID; x JSONB; n_onb INT; v_has JSONB; n_att INT;
BEGIN
    SELECT auth_id INTO v_admin FROM users WHERE role = 'admin' AND auth_id IS NOT NULL LIMIT 1;
    IF v_admin IS NULL THEN RAISE EXCEPTION 'FAIL: không có user admin nào có auth_id để giả lập'; END IF;
    PERFORM set_config('request.jwt.claims', json_build_object('sub', v_admin, 'role', 'authenticated')::text, true);

    -- 1. Quyền gọi: ghi mở cho anon, đọc thống kê chỉ authenticated.
    IF NOT has_function_privilege('anon', 'public.mark_login_page_member(uuid)', 'EXECUTE') THEN
        RAISE EXCEPTION 'FAIL: anon phải gọi được mark_login_page_member'; END IF;
    IF has_function_privilege('anon', 'public.login_page_visit_stats()', 'EXECUTE') THEN
        RAISE EXCEPTION 'FAIL: anon không được gọi login_page_visit_stats'; END IF;
    IF has_function_privilege('anon', 'public.admin_shop_usage()', 'EXECUTE') THEN
        RAISE EXCEPTION 'FAIL: anon không được gọi admin_shop_usage'; END IF;

    -- 2. Phễu ghé trang: đếm thay đổi đúng theo 3 loại visitor.
    s0 := login_page_visit_stats();
    IF NOT (s0 ? 'today_members' AND s0 ? 'week_members' AND s0 ? 'all_members') THEN
        RAISE EXCEPTION 'FAIL: login_page_visit_stats thiếu key *_members (chưa apply 20261036?)'; END IF;

    PERFORM track_login_page_visit(v_a);
    PERFORM track_login_page_visit(v_a);          -- gọi lại cùng ngày không đếm đôi
    PERFORM track_login_page_visit(v_b);
    PERFORM track_login_page_visit(v_c);
    INSERT INTO guest_onboarding_funnel (visitor_id, max_stage) VALUES (v_c, 0);
    PERFORM mark_login_page_member(v_b);
    PERFORM mark_login_page_member(v_b);          -- idempotent
    PERFORM mark_login_page_member(v_c);
    PERFORM mark_login_page_member(NULL);         -- NULL bị bỏ qua, không lỗi

    s1 := login_page_visit_stats();
    IF (s1->>'today')::int - (s0->>'today')::int <> 2 THEN
        RAISE EXCEPTION 'FAIL: today khách mới phải +2 (A và C), thực tế +%', (s1->>'today')::int - (s0->>'today')::int; END IF;
    IF (s1->>'today_members')::int - (s0->>'today_members')::int <> 1 THEN
        RAISE EXCEPTION 'FAIL: today_members phải +1 (chỉ B), thực tế +%', (s1->>'today_members')::int - (s0->>'today_members')::int; END IF;
    IF (s1->>'week')::int - (s0->>'week')::int <> 2 OR (s1->>'week_members')::int - (s0->>'week_members')::int <> 1 THEN
        RAISE EXCEPTION 'FAIL: số "week" không khớp today'; END IF;
    IF (s1->>'all')::int - (s0->>'all')::int <> 2 OR (s1->>'all_members')::int - (s0->>'all_members')::int <> 1 THEN
        RAISE EXCEPTION 'FAIL: số "all" không khớp today'; END IF;

    -- 3. Guard: không phải admin thì RPC phải từ chối.
    PERFORM set_config('request.jwt.claims', json_build_object('sub', gen_random_uuid(), 'role', 'authenticated')::text, true);
    caught := false;
    BEGIN PERFORM login_page_visit_stats(); EXCEPTION WHEN OTHERS THEN caught := true; END;
    IF NOT caught THEN RAISE EXCEPTION 'FAIL: login_page_visit_stats không chặn non-admin'; END IF;
    caught := false;
    BEGIN PERFORM admin_shop_usage(); EXCEPTION WHEN OTHERS THEN caught := true; END;
    IF NOT caught THEN RAISE EXCEPTION 'FAIL: admin_shop_usage không chặn non-admin'; END IF;
    PERFORM set_config('request.jwt.claims', json_build_object('sub', v_admin, 'role', 'authenticated')::text, true);

    -- 4. admin_shop_usage: mỗi quán nằm đúng 1 nhóm, không trùng thẻ Quán mới.
    st := admin_shop_usage();
    SELECT COUNT(*) INTO n_addr FROM addresses WHERE deleted_at IS NULL;
    SELECT COUNT(*), COUNT(*) FILTER (WHERE (e->>'active')::boolean)
      INTO n_sum, n_active FROM jsonb_each(st->'groups') l, jsonb_array_elements(l.value) e;
    n_onb := (st->>'onboarding')::int;
    IF n_sum + n_onb > n_addr THEN RAISE EXCEPTION 'FAIL: nhóm % + quán mới % > % địa chỉ còn sống', n_sum, n_onb, n_addr; END IF;
    IF n_active > (st->>'active_today')::int THEN
        RAISE EXCEPTION 'FAIL: active trong nhóm = %, active_today = %', n_active, st->>'active_today'; END IF;

    -- 5. Thẻ "Quán mới": tạo 1 chủ + 1 quán giả rồi đi hết luồng.
    n_att := (admin_dashboard_overview()->>'attention_total_count')::int;
    IF has_function_privilege('authenticated', 'public.onboarding_address_ids()', 'EXECUTE') THEN
        RAISE EXCEPTION 'FAIL: onboarding_address_ids là hàm nội bộ, authenticated không được gọi'; END IF;
    IF has_function_privilege('anon', 'public.admin_new_shops()', 'EXECUTE') THEN
        RAISE EXCEPTION 'FAIL: anon không được gọi admin_new_shops'; END IF;

    INSERT INTO auth.users (id, is_anonymous) VALUES (v_a, true);
    SELECT id INTO v_owner FROM users WHERE auth_id = v_a;
    IF v_owner IS NULL THEN INSERT INTO users (auth_id, name, role) VALUES (v_a, 'TEST', 'manager') RETURNING id INTO v_owner; END IF;
    INSERT INTO addresses (manager_id, name) VALUES (v_owner, 'TEST ' || v_a) RETURNING id INTO v_shop;
    -- Quán mới sắp hết dùng thử đã có ở Quán mới nên không đếm thêm ở Cần chú ý.
    IF (admin_dashboard_overview()->>'attention_total_count')::int <> n_att THEN RAISE EXCEPTION 'FAIL: quán mới bị đếm ở Cần chú ý'; END IF;
    v_has := jsonb_build_array(jsonb_build_object('name', (SELECT name FROM addresses WHERE id = v_shop)));
    SET CONSTRAINTS ALL IMMEDIATE; -- trigger chụp thực đơn vốn chạy cuối giao dịch
    IF NOT EXISTS (SELECT 1 FROM onboarding_menu_snapshots WHERE address_id = v_shop) THEN
        RAISE EXCEPTION 'FAIL: tạo quán mà không chụp thực đơn'; END IF;
    -- Sửa menu mẫu sau khi quán đã tạo không được tính là quán sửa.
    UPDATE products SET price = price + 1 WHERE owner_address_id IS NULL;
    UPDATE recipes SET amount = amount + 1 WHERE address_id IS NULL;

    SELECT e INTO x FROM jsonb_array_elements(admin_new_shops()) e WHERE e->>'id' = v_shop::text;
    IF (x->'gift'->>'order_goal')::int NOT IN (20, 27) THEN RAISE EXCEPTION 'FAIL: thiếu trạng thái quà: %', x; END IF;
    IF x IS NULL THEN RAISE EXCEPTION 'FAIL: quán vừa tạo không có trong admin_new_shops'; END IF;
    IF x->'done' @? '$.* ? (@ == true)' THEN
        RAISE EXCEPTION 'FAIL: quán vừa tạo (còn nguyên menu mẫu) mà đã có việc xong: %', x->'done'; END IF;

    -- Bỏ bớt món mẫu cũng là sửa thực đơn.
    UPDATE products SET is_active = false
     WHERE id = (SELECT id FROM products WHERE owner_address_id = v_shop AND NOT COALESCE(is_divider, false) LIMIT 1);
    IF FOUND THEN
        SELECT e INTO x FROM jsonb_array_elements(admin_new_shops()) e WHERE e->>'id' = v_shop::text;
        IF NOT (x->'done'->>'menu')::boolean THEN RAISE EXCEPTION 'FAIL: bỏ bớt món mẫu phải tính là sửa thực đơn'; END IF;
    END IF;

    -- Nhiều đơn cùng ngày vẫn là 1 ngày; thêm ngày khác mới đủ "Bán ngày thứ 2".
    UPDATE addresses SET created_at = now() - interval '5 days' WHERE id = v_shop;
    -- Đổi tên món và chi phí "Sau chốt ca" không phải sửa công thức / nhập kho; đơn máy sai giờ không tính là đã bán.
    UPDATE products SET name = name || ' TEST' WHERE owner_address_id = v_shop AND is_active;
    INSERT INTO expenses (address_id, name, amount, is_refill, metadata) VALUES (v_shop, 'TEST', 1000, true, '{"free_form": true}');
    INSERT INTO orders (address_id, total, created_at) VALUES (v_shop, 1000, now() + interval '3 days'), (v_shop, 1000, now() - interval '400 days');
    SELECT e INTO x FROM jsonb_array_elements(admin_new_shops()) e WHERE e->>'id' = v_shop::text;
    IF (x->'done'->>'recipe')::boolean OR (x->'done'->>'stock')::boolean OR (x->'gift'->>'restock')::boolean OR (x->'done'->>'order')::boolean
       OR (x->>'last_seen_at')::timestamptz > now() THEN
        RAISE EXCEPTION 'FAIL: đổi tên món / chi phí sau chốt ca / đơn sai giờ không được tính là xong việc: %', x; END IF;
    INSERT INTO recipes (product_id, ingredient, amount, address_id)
    SELECT id, 'TEST', 1, v_shop FROM products WHERE owner_address_id = v_shop AND is_active LIMIT 1;
    SELECT e INTO x FROM jsonb_array_elements(admin_new_shops()) e WHERE e->>'id' = v_shop::text;
    IF FOUND AND NOT (x->'done'->>'recipe')::boolean THEN RAISE EXCEPTION 'FAIL: thêm dòng công thức phải là recipe=true'; END IF;
    -- Một đêm bán 23h → 1h sáng (giờ VN) là 1 ngày.
    INSERT INTO orders (address_id, total, created_at)
    SELECT v_shop, 1000, (vn_business_date(now())::timestamp - interval '2 days' + t) AT TIME ZONE 'Asia/Ho_Chi_Minh'
    FROM unnest(ARRAY[interval '-1 hour', interval '1 hour']) t;
    SELECT e INTO x FROM jsonb_array_elements(admin_new_shops()) e WHERE e->>'id' = v_shop::text;
    IF (x->>'sale_days')::int <> 1 THEN RAISE EXCEPTION 'FAIL: bán qua nửa đêm phải là 1 ngày: %', x; END IF;
    DELETE FROM orders WHERE address_id = v_shop;

    INSERT INTO orders (address_id, total) VALUES (v_shop, 1000), (v_shop, 1000);
    SELECT e INTO x FROM jsonb_array_elements(admin_new_shops()) e WHERE e->>'id' = v_shop::text;
    IF NOT (x->'done'->>'order')::boolean OR (x->'done'->>'day2')::boolean THEN
        RAISE EXCEPTION 'FAIL: 2 đơn cùng ngày phải là order=true, day2=false: %', x->'done'; END IF;

    -- Nhận quà mà chưa đổi, rồi đổi thành 1 tháng nhưng mới bán 1 ngày: vẫn ở Quán mới.
    INSERT INTO address_subscriptions (address_id, tier, valid_from, valid_to, months, amount_paid, note)
    VALUES (v_shop, 'all', DATE '1970-01-01', DATE '1970-01-01', 1, 0, 'gift');
    SELECT e INTO x FROM jsonb_array_elements(admin_new_shops()) e WHERE e->>'id' = v_shop::text;
    IF x IS NULL OR NOT (x->>'claimed')::boolean OR (x->'done'->>'gift')::boolean THEN
        RAISE EXCEPTION 'FAIL: nhận quà chưa đổi phải là claimed=true, gift=false: %', x; END IF;
    UPDATE address_subscriptions SET valid_from = CURRENT_DATE, valid_to = CURRENT_DATE + 29 WHERE address_id = v_shop AND note = 'gift';
    SELECT e INTO x FROM jsonb_array_elements(admin_new_shops()) e WHERE e->>'id' = v_shop::text;
    IF x IS NULL OR NOT (x->'done'->>'gift')::boolean OR (x->'done'->>'day2')::boolean THEN
        RAISE EXCEPTION 'FAIL: đổi quà xong, mới bán 1 ngày phải còn ở Quán mới, gift=true, day2=false: %', x; END IF;

    -- Bán ngày thứ 2 mà chưa đổi quà: day2=true, vẫn ở Quán mới. Đủ cả hai: sang Giai đoạn địa chỉ, tổng không đổi.
    INSERT INTO orders (address_id, total, created_at) VALUES (v_shop, 1000, now() - interval '1 day');
    UPDATE address_subscriptions SET valid_from = DATE '1970-01-01', valid_to = DATE '1970-01-01' WHERE address_id = v_shop AND note = 'gift';
    SELECT e INTO x FROM jsonb_array_elements(admin_new_shops()) e WHERE e->>'id' = v_shop::text;
    IF x IS NULL OR NOT (x->'done'->>'day2')::boolean THEN RAISE EXCEPTION 'FAIL: đơn ở 2 ngày, chưa đổi quà phải còn ở Quán mới, day2=true'; END IF;
    UPDATE address_subscriptions SET valid_from = CURRENT_DATE, valid_to = CURRENT_DATE + 29 WHERE address_id = v_shop AND note = 'gift';
    IF EXISTS (SELECT 1 FROM jsonb_array_elements(admin_new_shops()) e WHERE e->>'id' = v_shop::text) THEN
        RAISE EXCEPTION 'FAIL: đổi quà và bán ngày 2 xong mà quán còn ở Quán mới'; END IF;
    -- Sang "Cách dùng của quán": mới có đơn → sell_only; thêm thực thu → no_count; thêm kiểm kê → full; chỉ kiểm kê → no_cash;
    -- đơn cũ quá 7 ngày → stopped; hết dùng thử, chưa từng trả → không còn ở đâu.
    st := admin_shop_usage();
    SELECT COUNT(*) INTO n FROM jsonb_each(st->'groups') l, jsonb_array_elements(l.value) e;
    IF (st->>'onboarding')::int <> n_onb OR n <> n_sum + 1 OR NOT st->'groups'->'sell_only' @> v_has THEN
        RAISE EXCEPTION 'FAIL: xong onboard phải sang nhóm sell_only: %', st; END IF;
    INSERT INTO shift_closings (address_id, closed_at, cash_saved_at, actual_cash, actual_transfer, inventory_report)
    VALUES (v_shop, now(), NULL, 1000, 0, '[]'); -- cash_saved_at trống = máy chạy bản app cũ, vẫn phải tính là có lưu
    IF NOT admin_shop_usage()->'groups'->'no_count' @> v_has THEN RAISE EXCEPTION 'FAIL: có đơn + thực thu phải là no_count'; END IF;
    UPDATE shift_closings SET inventory_report = '[{"ingredient":"x","remaining":1}]' WHERE address_id = v_shop;
    IF NOT admin_shop_usage()->'groups'->'full' @> v_has THEN RAISE EXCEPTION 'FAIL: đủ cả ba phải là full'; END IF;
    SELECT e INTO x FROM jsonb_array_elements(admin_shop_usage()->'groups'->'full') e WHERE e @> (v_has->0);
    IF x->>'plan' <> 'gift' OR (x->>'valid_to')::date <> CURRENT_DATE + 29 OR x->>'last_order' IS NULL OR x->>'last_cash' IS NULL OR x->>'last_count' IS NULL THEN
        RAISE EXCEPTION 'FAIL: thiếu gói / hạn / lần cuối: %', x; END IF;
    UPDATE shift_closings SET actual_cash = 0 WHERE address_id = v_shop;
    IF NOT admin_shop_usage()->'groups'->'no_cash' @> v_has THEN RAISE EXCEPTION 'FAIL: thực thu 0đ phải là no_cash'; END IF;
    UPDATE orders SET created_at = now() - interval '8 days' WHERE address_id = v_shop AND created_at < now();
    DELETE FROM orders WHERE address_id = v_shop AND created_at >= now() - interval '7 days';
    UPDATE address_subscriptions SET amount_paid = 1, note = 'paid' WHERE address_id = v_shop AND note = 'gift'; -- khách trả tiền: luôn rời Quán mới
    UPDATE shift_closings SET closed_at = now() - interval '8 days' WHERE address_id = v_shop;
    IF NOT admin_shop_usage()->'groups'->'stopped' @> v_has THEN RAISE EXCEPTION 'FAIL: 7 ngày không đơn phải là stopped'; END IF;
    IF (admin_dashboard_overview()->>'attention_total_count')::int <> n_att + 1 THEN
        RAISE EXCEPTION 'FAIL: quán trả phí im lặng 8 ngày phải vào Cần chú ý'; END IF;
    x := admin_shop_usage();
    IF (x->>'paid')::int <> (st->>'paid')::int + 1 OR (x->>'new_paid')::int <> (st->>'new_paid')::int + 1 THEN
        RAISE EXCEPTION 'FAIL: quán vừa trả tiền phải +1 paid, +1 new_paid: % → %', st, x; END IF;
    UPDATE address_subscriptions SET valid_to = CURRENT_DATE - 1 WHERE address_id = v_shop;
    x := admin_shop_usage();
    IF (x->>'paid')::int <> (st->>'paid')::int OR (x->>'not_renewed')::int <> (st->>'not_renewed')::int + 1 THEN
        RAISE EXCEPTION 'FAIL: hết gói đã trả phải là not_renewed: % → %', st, x; END IF;
    UPDATE address_subscriptions SET amount_paid = 0, note = 'trial', valid_to = CURRENT_DATE - 1 WHERE address_id = v_shop;
    st := admin_shop_usage();
    SELECT COUNT(*) INTO n FROM jsonb_each(st->'groups') l, jsonb_array_elements(l.value) e;
    IF n <> n_sum OR (st->>'onboarding')::int <> n_onb THEN RAISE EXCEPTION 'FAIL: hết dùng thử chưa trả phải không được tính'; END IF;

    -- Luôn raise để rollback; "PASS" ở đầu thông báo = đạt.
    RAISE EXCEPTION 'PASS (đã rollback, DB không đổi) — khách mới +2, đăng nhập +1, % địa chỉ / % hôm nay chạy', n_addr, n_active;
END $$;
