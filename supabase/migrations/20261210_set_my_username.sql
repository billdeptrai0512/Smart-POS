-- ============================================================
-- set_my_username() — ghi users.username sau khi "Lưu tài khoản" — 2026-12-08
--
-- Quán tạo bằng nút Đăng ký → Tạo quán là tài khoản ẩn danh (users.username NULL). Lưu tài khoản ở
-- /signup gọi supabase.auth.updateUser({ email: '<username>@coffee.local', password }) → vẫn auth user
-- đó, giữ nguyên quán; rồi gọi hàm này để users.username khớp tên đăng nhập (panel Nhân sự, Quên mật
-- khẩu tra theo username).
--
-- KHÔNG nhận tham số: username lấy từ email của chính auth user (auth.users), không cho tự đặt tuỳ ý —
-- nếu nhận tham số, ai cũng ghi được username trùng tài khoản khác và làm lệch luồng Quên mật khẩu.
-- Guard: auth.uid() bắt buộc; chỉ UPDATE row của chính mình (WHERE auth_id = auth.uid()).
-- Signature mới → REVOKE PUBLIC, anon + GRANT authenticated (CLAUDE.md). IDEMPOTENT.
-- ============================================================

CREATE OR REPLACE FUNCTION public.set_my_username()
RETURNS TEXT
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
    v_email    TEXT;
    v_username TEXT;
BEGIN
    IF auth.uid() IS NULL THEN
        RAISE EXCEPTION 'Chưa đăng nhập' USING ERRCODE = 'insufficient_privilege';
    END IF;

    SELECT lower(email) INTO v_email FROM auth.users WHERE id = auth.uid();
    IF v_email IS NULL OR v_email NOT LIKE '%@coffee.local' THEN
        RAISE EXCEPTION 'Tài khoản chưa có tên đăng nhập';
    END IF;

    v_username := split_part(v_email, '@', 1);
    UPDATE users SET username = v_username WHERE auth_id = auth.uid();
    RETURN v_username;
END;
$$;

REVOKE EXECUTE ON FUNCTION public.set_my_username() FROM PUBLIC, anon;
GRANT  EXECUTE ON FUNCTION public.set_my_username() TO authenticated;

-- Bù cho tài khoản đã "Lưu tài khoản" lúc hàm này chưa có trên DB (lỗi PGRST202 "Could not find the function
-- public.set_my_username", phát hiện 2026-12-14): auth user đã có email @coffee.local (đăng nhập được) nhưng
-- users.username còn NULL. Điền lại từ email. Email thật họ nhập lúc đó (set_my_email chạy SAU hàm này) thì mất —
-- phải nhập lại ở mục email. IDEMPOTENT: chỉ đụng row username NULL.
UPDATE users u
SET username = split_part(lower(au.email), '@', 1)
FROM auth.users au
WHERE au.id = u.auth_id
  AND u.username IS NULL
  AND NOT au.is_anonymous
  AND lower(au.email) LIKE '%@coffee.local';
