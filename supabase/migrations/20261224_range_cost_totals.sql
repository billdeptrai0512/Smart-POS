-- get_range_cost_totals: tổng giá vốn (orders.total_cost) của khoảng [p_start, p_end] (ngày VN, gồm 2 đầu)
-- và kỳ liền trước cùng độ dài, cho dòng "Tổng lợi nhuận" ở thẻ tổng trang /addresses
-- (lợi nhuận gộp = doanh thu − giá vốn). Cùng cửa sổ với get_range_stats_totals(UUID[], DATE, DATE):
-- hôm nay = p_start = p_end = hôm nay → cur đến NOW(), prev = hôm qua đến cùng giờ.
-- Hàm MỚI → SET search_path + REVOKE PUBLIC/anon + GRANT authenticated.
-- SECURITY INVOKER: RLS trên orders là lớp chặn, không có ownership guard trong body.

CREATE OR REPLACE FUNCTION get_range_cost_totals(p_address_ids UUID[], p_start DATE, p_end DATE)
RETURNS TABLE(cost BIGINT, prev_cost BIGINT)
LANGUAGE sql
STABLE
SECURITY INVOKER
SET search_path = public
AS $$
  WITH w AS (
    SELECT cur_start, cur_end,
           cur_start - make_interval(days => n) AS prev_start,
           cur_end - make_interval(days => n) AS prev_end
    FROM (
      SELECT (p_start::timestamp AT TIME ZONE 'Asia/Ho_Chi_Minh') AS cur_start,
             LEAST(((p_end + 1)::timestamp AT TIME ZONE 'Asia/Ho_Chi_Minh'), NOW()) AS cur_end,
             (p_end - p_start + 1) AS n
    ) b
  )
  SELECT COALESCE(SUM(o.total_cost) FILTER (WHERE o.created_at >= w.cur_start), 0)::BIGINT,
         COALESCE(SUM(o.total_cost) FILTER (WHERE o.created_at < w.cur_start), 0)::BIGINT
  FROM orders o, w
  WHERE o.address_id = ANY(p_address_ids)
    AND o.deleted_at IS NULL
    AND o.created_at >= w.prev_start
    AND o.created_at < w.cur_end
    AND (o.created_at >= w.cur_start OR o.created_at < w.prev_end);
$$;

REVOKE EXECUTE ON FUNCTION get_range_cost_totals(UUID[], DATE, DATE) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION get_range_cost_totals(UUID[], DATE, DATE) TO authenticated;
