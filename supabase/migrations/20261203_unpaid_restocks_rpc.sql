-- get_unpaid_restocks — chỉ trả các phiếu nhập CÒN NỢ (tab Công nợ).
-- Trước đây client tải mọi phiếu nhập từ trước đến nay rồi mới lọc: 1.248 phiếu để tìm ra 2, và phải 2 lượt
-- vì PostgREST cắt 1000 dòng/lượt.
-- Quy tắc giống unpaidInvoices ở client (src/services/debtService.ts) — sửa 1 nơi phải sửa nơi kia.
-- App tự rơi về cách cũ khi hàm chưa tồn tại → apply trước hay sau deploy đều không vỡ.

BEGIN;

CREATE OR REPLACE FUNCTION public.get_unpaid_restocks(p_address_ids UUID[])
RETURNS TABLE (
    id              UUID,
    address_id      UUID,
    amount          NUMERIC,
    created_at      TIMESTAMPTZ,
    metadata        JSONB,
    discount_amount NUMERIC,
    extra_cost      NUMERIC,
    payment_method  TEXT,
    paid            NUMERIC
)
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
    -- Ownership guard: MỌI địa chỉ truyền vào đều phải thuộc quyền người gọi. Skip khi service_role/migration.
    IF auth.uid() IS NOT NULL AND EXISTS (
        SELECT 1 FROM unnest(p_address_ids) AS a(aid)
        WHERE NOT EXISTS (
            SELECT 1 FROM addresses ad
            WHERE ad.id = a.aid
              AND (
                  public.is_admin_auth(auth.uid())
                  OR ad.manager_id = public.auth_owner_id(auth.uid())
                  OR ad.id IN (SELECT uaa.address_id FROM user_address_access uaa WHERE uaa.auth_id = auth.uid())
              )
        )
    ) THEN
        RAISE EXCEPTION 'Permission denied for addresses' USING ERRCODE = 'insufficient_privilege';
    END IF;

    RETURN QUERY
    SELECT e.id, e.address_id, e.amount::NUMERIC, e.created_at, e.metadata::JSONB,
           e.discount_amount::NUMERIC, e.extra_cost::NUMERIC, e.payment_method::TEXT, p.total
    FROM expenses e
    CROSS JOIN LATERAL (
        SELECT COALESCE(SUM(ep.amount), 0)::NUMERIC AS total FROM expense_payments ep WHERE ep.expense_id = e.id
    ) p
    WHERE e.address_id = ANY(p_address_ids)
      AND e.is_refill
      AND e.metadata->>'ingredient' IS NOT NULL
      AND NOT COALESCE((e.metadata->>'cancelled')::BOOLEAN, false)
      AND NOT COALESCE((e.metadata->>'adjustment')::BOOLEAN, false)
      AND e.amount > p.total
    ORDER BY e.created_at, e.id;
END;
$$;

REVOKE EXECUTE ON FUNCTION public.get_unpaid_restocks(UUID[]) FROM PUBLIC, anon;
GRANT  EXECUTE ON FUNCTION public.get_unpaid_restocks(UUID[]) TO authenticated;

COMMIT;
