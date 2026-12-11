-- ============================================================
-- Tên địa chỉ chỉ cần không trùng giữa các địa chỉ CÒN SỐNG.
--
-- addresses_manager_name_unique (schema.sql) có từ trước soft-delete
-- (20260824_addresses_soft_delete.sql), nên vẫn tính cả dòng đã xoá mềm:
-- chủ quán xoá "LO" rồi tạo lại (hoặc đổi tên chi nhánh khác thành) "LO" bị
-- 23505 → "Địa chỉ "LO" đã tồn tại", dù "LO" cũ đã biến khỏi danh sách.
--
-- Đổi thành partial index WHERE deleted_at IS NULL: giữ nguyên vai trò chặn
-- race tạo trùng giữa 2 tab, chỉ bỏ qua dòng đã xoá. Không đụng function
-- nào nên không liên quan quy tắc search_path / REVOKE.
--
-- ⚠️ PROD + DEV CHUNG 1 DB. IDEMPOTENT. Chạy trong 1 transaction để không có
-- khoảng hở không có index (bảng addresses nhỏ, lock ngắn).
-- ============================================================

BEGIN;

DROP INDEX IF EXISTS addresses_manager_name_unique;

CREATE UNIQUE INDEX IF NOT EXISTS addresses_manager_name_unique
  ON addresses (manager_id, lower(regexp_replace(trim(name), '\s+', ' ', 'g')))
  WHERE deleted_at IS NULL;

COMMIT;
