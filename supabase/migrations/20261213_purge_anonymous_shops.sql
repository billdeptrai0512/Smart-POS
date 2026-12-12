-- Dọn quán bỏ dở của tài khoản ẩn danh (Tạo quán, chưa lưu tài khoản): mỗi đêm 03:00 VN, xoá MỀM quán tạo quá 7 ngày,
-- 7 ngày không có đơn (quán đang bán thì chờ), chưa từng trả tiền. Khôi phục: set deleted_at = NULL.
-- ponytail: không xoá user trong auth.users — ẩn quán là đủ; xoá hẳn khi số user rác thành vấn đề.
-- Chỉ là câu lệnh cron (không tạo hàm); cron.schedule cùng tên → ghi đè (idempotent).

SELECT cron.schedule(
    'purge-anonymous-shops',
    '0 20 * * *',
    $$ UPDATE public.addresses a
          SET deleted_at = now()
         FROM public.users u
         JOIN auth.users au ON au.id = u.auth_id
        WHERE a.manager_id = u.id
          AND au.is_anonymous
          AND a.deleted_at IS NULL
          AND a.created_at < now() - interval '7 days'
          AND NOT EXISTS (SELECT 1 FROM public.orders o
                          WHERE o.address_id = a.id AND o.created_at > now() - interval '7 days')
          AND NOT EXISTS (SELECT 1 FROM public.address_subscriptions s
                          WHERE s.address_id = a.id AND s.amount_paid > 0) $$
);
