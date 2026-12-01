-- Trang tổng hợp nhập kho đã thay bằng tab Công nợ, không còn ai gọi get_restock_summary (20261024).
-- Bản app cũ còn cache gặp "hàm không tồn tại" (PGRST202) sẽ tự cộng ở máy, không vỡ.
DROP FUNCTION IF EXISTS public.get_restock_summary(UUID[], TIMESTAMPTZ, TIMESTAMPTZ);
