# Smart POS — Claude Rules

## Branching
- Không push thẳng lên `main`. Mỗi việc làm trên branch riêng, push để Vercel build link preview của branch (mỗi lần push tự cập nhật cùng link).
- Gửi Bill link preview; Bill duyệt xong mới merge vào `main` (commit mới nhất trên `main` hiện cho người dùng làm nhật ký cập nhật).

## Migrations (Supabase) — chống regression Security Advisor
Khi `CREATE OR REPLACE FUNCTION` (hoặc DROP + CREATE) một hàm đã có, PostgreSQL làm RƠI
`SET search_path` và (với signature mới) cấp EXECUTE mặc định cho PUBLIC. Đã gây 5 đợt
advisor warning (20260505/20260508+20260520/20260603/20260612/20260814). Mọi migration đụng function phải:
1. Khai báo lại `SET search_path = public` trong định nghĩa.
2. Giữ nguyên **ownership guard** có sẵn trong body (pattern: admin OR `manager_id = auth_owner_id(auth.uid())` OR `user_address_access`; skip khi `auth.uid() IS NULL`).
3. Signature mới → kèm `REVOKE ... FROM PUBLIC, anon;` + `GRANT ... TO authenticated;` (hàm trigger/webhook thì revoke cả authenticated).
4. **Hàm nội bộ** (chỉ `PERFORM` từ hàm SECURITY DEFINER khác, hoặc chạy từ trigger) — revoke cả
   `authenticated`, và thêm tên vào `INTERNAL_ONLY` trong `scripts/check-search-path.mjs`. Chúng
   thường KHÔNG có ownership guard vì hàm cha đã guard, nên lộ ra `/rest/v1/rpc` là lỗ thật:
   `sync_group_unit_cost` ghi được giá vốn bằng anon key suốt một tháng (đợt 20260814).

`npm run check:search-path` gác cả hai nhánh (search_path + revoke cho hàm nội bộ) — chạy trước khi commit migration.
