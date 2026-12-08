-- ============================================================
-- clone_default_menu: thêm ownership guard — 2026-12-08
--
-- Hàm tạo tay trên dashboard (không có source trong repo tới giờ), SECURITY DEFINER, mở EXECUTE
-- cho authenticated nhưng KHÔNG kiểm người gọi: ai đăng nhập cũng gọi được
-- /rest/v1/rpc/clone_default_menu với target_address_id của quán khác → chép menu mẫu đè thêm
-- vào quán đó. Từ khi bật anonymous sign-ins (nút Đăng ký → Tạo quán) thì "ai đăng nhập" = bất kỳ ai.
--
-- Client không gọi RPC này (seed menu cho địa chỉ mới chạy từ trigger ngoài repo), nên KHÔNG revoke
-- authenticated: trigger đó có thể là SECURITY INVOKER, revoke sẽ làm hỏng việc tạo địa chỉ. Thay vào
-- đó guard theo pattern chuẩn (CLAUDE.md): admin OR chủ địa chỉ; bỏ qua khi auth.uid() IS NULL
-- (chạy nội bộ / SQL editor). Trigger chạy lúc chính chủ tạo địa chỉ → qua guard.
--
-- Body giữ NGUYÊN như bản trên dashboard (pg_get_functiondef 2026-12-08), chỉ thêm guard.
-- Cùng signature → giữ grant cũ; vẫn khai báo lại search_path và revoke PUBLIC/anon cho chắc.
-- ============================================================

CREATE OR REPLACE FUNCTION public.clone_default_menu(target_address_id uuid)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
    prod RECORD;
    ext RECORD;
    new_prod_id uuid;
    new_ext_id uuid;
BEGIN
    IF auth.uid() IS NOT NULL
       AND NOT public.is_admin_auth(auth.uid())
       AND NOT EXISTS (
           SELECT 1 FROM addresses a
           WHERE a.id = target_address_id
             AND a.manager_id = public.auth_owner_id(auth.uid())
       ) THEN
        RAISE EXCEPTION 'forbidden' USING ERRCODE = '42501';
    END IF;

    FOR prod IN SELECT * FROM products WHERE owner_address_id IS NULL AND is_active = true LOOP
        new_prod_id := gen_random_uuid();

        INSERT INTO products (id, name, price, owner_address_id, is_active, sort_order)
        VALUES (new_prod_id, prod.name, prod.price, target_address_id, prod.is_active, prod.sort_order);

        INSERT INTO recipes (product_id, ingredient, amount, unit, address_id)
        SELECT new_prod_id, ingredient, amount, unit, target_address_id
        FROM recipes
        WHERE product_id = prod.id AND address_id IS NULL;

        FOR ext IN SELECT * FROM product_extras WHERE product_id = prod.id AND address_id IS NULL LOOP
            new_ext_id := gen_random_uuid();

            INSERT INTO product_extras (id, product_id, name, price, address_id, sort_order, is_sticky)
            VALUES (new_ext_id, new_prod_id, ext.name, ext.price, target_address_id, ext.sort_order, ext.is_sticky);

            INSERT INTO extra_ingredients (extra_id, ingredient, amount, unit)
            SELECT new_ext_id, ingredient, amount, unit
            FROM extra_ingredients
            WHERE extra_id = ext.id;
        END LOOP;
    END LOOP;
END;
$$;

REVOKE EXECUTE ON FUNCTION public.clone_default_menu(uuid) FROM PUBLIC, anon;
GRANT  EXECUTE ON FUNCTION public.clone_default_menu(uuid) TO authenticated;
