import { supabase } from '../lib/supabaseClient'
import { startOfDayVN } from '../utils/dateVN'
import { inflightCache } from './cache'
import type { UUID, Row } from '../types/domain'

// Stock numbers are stored as floats (WAC math can produce arbitrary precision).
// Card UI rounds to 1 decimal; persist the same precision so historical reads
// don't reveal accumulated float noise. Also used by restockService for the
// same before/after-stock snapshots.
export function roundStock(x: number) {
    return Math.round(x * 10) / 10
}

// current_stock = warehouse_stock + counter_stock, trong đó:
//   warehouse_stock = Σ refill (đi chợ qua /ingredient) − Σ restock chỉ tính từ shift_closings xảy ra
//                     SAU lần refill đầu tiên của nguyên liệu đó (restock trước đó là tồn pre-system, bỏ qua).
//   counter_stock   = remaining từ shift_closing gần nhất; nếu nguyên liệu CHƯA từng có remaining
//                     (chưa qua lần chốt ca nào) thì fallback về opening gần nhất — cho phép nhập
//                     tồn quầy lúc setup ban đầu (trước khi có phiếu chốt ca nào) vẫn hiện ra ngay.
// Nếu chưa có refill nào → warehouse=0; chưa có shift_closing → counter=0.
//
// RPC `get_ingredient_stocks_v2` aggregate server-side (1 round-trip).
// Trang + dải notice + hook kiểm kê mount cùng lúc đều gọi hàm này → chung 1 round-trip (xem inflightCache).
export const fetchIngredientStocks = (addressId: UUID | null) =>
    inflightCache.through([addressId, 'ingredientStocks'], () => fetchIngredientStocksUncached(addressId))

async function fetchIngredientStocksUncached(addressId: UUID | null) {

    // Default address (addressId=null) = global playground template. Anon callers can't
    // read expenses/shift_closings directly (RLS), so use a SECURITY DEFINER RPC that
    // returns aggregated stock for address_id IS NULL.
    const isDefault = !addressId
    // *_set: true/false phân biệt "chưa nhập" với "đã nhập = 0". get_ingredient_stocks_v2 trả
    // cờ thật; get_default_ingredient_stocks không có cờ nên suy
    // luận lại từ số lượng (> 0) ngay tại đây — caller luôn nhận boolean thật, khỏi cần biết
    // RPC nào đang phục vụ request.
    const mapRow = (row: Row) => {
        const warehouse_stock = Number(row.warehouse_stock) || 0
        const counter_stock = Number(row.counter_stock) || 0
        return {
            ingredient: row.ingredient,
            current_stock: Number(row.current_stock) || 0,
            restocked_qty: Number(row.restocked_qty) || 0,
            warehouse_stock,
            counter_stock,
            warehouse_stock_set: row.warehouse_stock_set ?? (warehouse_stock > 0),
            counter_stock_set: row.counter_stock_set ?? (counter_stock > 0),
            // Mốc đếm cuối (migration 20261005); path không có cột này (default template) → null = không ước tính.
            counter_counted_on: row.counter_counted_on ?? null,
            restock_since_count: Number(row.restock_since_count) || 0,
            // Lần đếm gần nhất TRƯỚC hôm nay (migration 20261007) — để Đầu kỳ hôm nay tính lại được kể cả khi NVL vừa được đếm hôm nay.
            prior_counter_stock: row.prior_counter_stock == null ? null : Number(row.prior_counter_stock),
            prior_counted_on: row.prior_counted_on ?? null,
            prior_restock_since: Number(row.prior_restock_since) || 0,
            // Giờ đếm (migration 20261013) — null ở entry cũ → ước tính theo ngày như trước.
            counter_counted_at: row.counter_counted_at ?? null,
            prior_counted_at: row.prior_counted_at ?? null
        }
    }

    const { data, error } = isDefault
        ? await supabase.rpc('get_default_ingredient_stocks')
        : await supabase.rpc('get_ingredient_stocks_v2', { p_address_id: addressId })
    if (error || !data) {
        console.error('ingredient stocks RPC error:', error)
        return []
    }
    return data.map(mapRow)
}

// Per-ingredient daily metrics for /inventory expand-on-click context (Task 3.8).
// Returns map ingredient → { today_refill, today_restock }. Combine with current
// warehouse_stock (from fetchIngredientStocks) to derive:
//   warehouse_end_of_today   = current warehouse_stock
//   warehouse_start_of_today = warehouse_end + today_restock − today_refill
type DailyCtx = { today_refill: number; today_restock: number; confirmed_value?: number; confirmed_value_at?: string }

export async function fetchIngredientDailyContext(addressId: UUID | null) {
    const startISO = startOfDayVN().toISOString()
    const isDefault = !addressId
    const apply = (q: any) => isDefault ? q.is('address_id', null) : q.eq('address_id', addressId)
    const [refillsRes, closingsRes] = await Promise.all([
        apply(supabase.from('expenses').select('metadata')).eq('is_refill', true).gte('created_at', startISO),
        apply(supabase.from('shift_closings').select('inventory_report')).gte('created_at', startISO)
    ])
    const result: Record<string, DailyCtx> = {}
    for (const e of refillsRes.data || []) {
        const ing = e.metadata?.ingredient
        if (!ing) continue
        result[ing] = result[ing] || { today_refill: 0, today_restock: 0 }
        result[ing].today_refill += Number(e.metadata?.qty || 0)
    }
    for (const sc of closingsRes.data || []) {
        for (const item of (sc.inventory_report || [])) {
            if (!item.ingredient) continue
            result[item.ingredient] = result[item.ingredient] || { today_refill: 0, today_restock: 0 }
            result[item.ingredient].today_restock += Number(item.restock || 0)
            // Số + giờ lần xác nhận kiểm kê gần nhất hôm nay (set_inventory_confirm) — trang chi tiết NVL hiện theo số này.
            if (item.confirmed_value != null) {
                result[item.ingredient].confirmed_value = Number(item.confirmed_value)
                result[item.ingredient].confirmed_value_at = item.confirmed_value_at
            }
        }
    }
    return result
}

// Lượt "rút từ kho ra quầy" của 1 nguyên liệu trong khoảng thời gian — chính là số
// "Nhập thêm" (restock) ghi trong phiếu chốt ca (shift_closings.inventory_report).
// Nhật ký NVL hiển thị mỗi lần số đó đổi thành 1 dòng riêng (restock_log, 20261225; qty âm = trả lại kho);
// phiếu cũ chưa có sổ → 1 dòng tổng. Chuyển kho nội bộ, không có tiền.
//
// Replay (neo after_stock, nhóm kho cộng dồn) chạy trong RPC get_ingredient_withdrawals — migration 20261039.
//
// staff_name = người bấm lần đó; phiếu cũ thiếu tên → người tạo phiếu chốt ca (closed_by).
// Trả về [{ id, created_at, qty, before_stock, after_stock, staff_name }] DESC.
// addressIds: mảng — 1 phần tử cho địa chỉ độc lập, nhiều phần tử khi thuộc 1 nhóm kho tổng.
export async function fetchIngredientWithdrawals(addressIds: UUID[] | UUID | null, ingredient: string, fromDate: string | Date, toDate: string | Date) {
    const ids = (Array.isArray(addressIds) ? addressIds : [addressIds]).filter(Boolean) as UUID[]
    if (!ids.length) return []
    // Replay chạy trong Postgres (migration 20261039) — không kéo shift_closings về client. Địa chỉ đầu mảng là
    // địa chỉ đang xem; nhóm kho server tự suy ra.
    const { data, error } = await supabase.rpc('get_ingredient_withdrawals', {
        p_address_id: ids[0], p_ingredient: ingredient,
        p_from: new Date(fromDate).toISOString(), p_to: new Date(toDate).toISOString(),
    })
    if (error) {
        console.error('fetchIngredientWithdrawals rpc error:', error)
        return []
    }
    return data as Row[]
}
