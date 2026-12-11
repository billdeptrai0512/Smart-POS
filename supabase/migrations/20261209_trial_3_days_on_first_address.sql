-- ============================================================
-- Dùng thử 3 ngày tự cấp khi chủ quán tạo địa chỉ ĐẦU TIÊN — 2026-12-08
--
-- Bill chốt (thread onboarding 2026-12-08): nút Đăng ký → Tạo quán (tài khoản ẩn danh) phải vào dùng
-- được ngay, bắt đầu dùng thử 3 ngày luôn. Từ 20261044 địa chỉ mới (0 row) bị KHÓA vì "dùng thử" là
-- demo khách; demo đã ẩn nên không có trial thì khách mới đâm thẳng vào paywall.
--
-- Cấp đúng như nút admin "Cấp dùng thử 3 ngày" (20261123, p_note='trial_3d'): tier 'all',
-- hôm nay → +2 (3 ngày tính cả hôm nay), note 'trial'.
-- Chỉ địa chỉ đầu tiên của chủ (đếm cả địa chỉ đã soft-delete → xoá đi tạo lại không được trial mới).
-- Áp cho mọi đường tạo địa chỉ đầu tiên (Tạo quán, /signup, /addresses). Địa chỉ thứ 2 trở đi: như cũ.
-- Đã biết: mỗi tài khoản ẩn danh mới = 1 trial mới; chặn bằng CAPTCHA + dọn quán ẩn danh sau 7 ngày.
--
-- Hàm trigger nội bộ: revoke cả authenticated, có trong INTERNAL_ONLY (scripts/check-search-path.mjs).
-- ============================================================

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
        VALUES (NEW.id, 'all', CURRENT_DATE, CURRENT_DATE + 2, 1, 0, 'trial');
    END IF;
    RETURN NEW;
END;
$$;

REVOKE EXECUTE ON FUNCTION public.grant_trial_on_first_address() FROM PUBLIC, anon, authenticated;

DROP TRIGGER IF EXISTS trg_grant_trial_on_first_address ON addresses;
CREATE TRIGGER trg_grant_trial_on_first_address
AFTER INSERT ON addresses
FOR EACH ROW EXECUTE FUNCTION public.grant_trial_on_first_address();
