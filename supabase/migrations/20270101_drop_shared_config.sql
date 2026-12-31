-- Bỏ chép cấu hình xuyên tài khoản: mã mời (/login?ref=MÃ) chỉ còn để tính giới thiệu (resolve_share_code).
-- Trước đây ai có mã mời cũng đọc được menu, công thức, giá vốn của quán mời qua hàm này.
DROP FUNCTION IF EXISTS public.get_shared_config(text);
