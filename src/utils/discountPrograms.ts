import { dateStringVN } from './dateVN'
import { parseVNDInput } from './money'

// 'all' = mọi đơn; 'takeaway' = đơn mang đi (không có bàn); 'dine_in' = ngồi lại (có bàn).
export type TableScope = 'all' | 'takeaway' | 'dine_in'
export const TABLE_SCOPE_LABELS: Record<TableScope, string> = { all: 'Tất cả', takeaway: 'Mang đi', dine_in: 'Ngồi lại' }

export interface DiscountProgram { id: string; name: string; enabled: boolean; start_date?: string | null; end_date?: string | null; days_of_week: number[]; type: string; value: number; table_scope?: TableScope }

// Client-side mirror của phần resolve giá trong bulk_create_orders (xem
// supabase/migrations/20260909_bulk_create_orders_scheduled_discount.sql) — chỉ dùng để hiện
// đúng giá ở POS trước khi gửi, server luôn tính lại giá thật, không tin giá này.

// 0=CN..6=T7, cùng convention EXTRACT(DOW) phía SQL. Trick giống startOfWeekVN (dateVN.ts):
// neo 12:00Z của ngày VN để .getUTCDay() luôn đúng bất kể TZ máy chạy.
function dowVN(dateStr: string) {
    return new Date(`${dateStr}T12:00:00Z`).getUTCDay()
}

// days_of_week rỗng = không lọc theo thứ; start/end_date null = không giới hạn phía đó —
// mirror đúng điều kiện SQL. So sánh chuỗi 'YYYY-MM-DD' theo thứ tự từ điển vẫn đúng thứ tự
// thời gian.
// tableName: undefined = không lọc theo loại bàn (màn quản lý); null/'' = đơn mang đi; có tên = ngồi lại.
// at: xét theo thời điểm khác hôm nay — sửa đơn cũ (edit_order xét theo created_at gốc).
export function activePrograms(programsForProduct?: DiscountProgram[] | null, tableName?: string | null, at?: string) {
    const today = dateStringVN(at ? new Date(at) : undefined)
    const dow = dowVN(today)
    return (programsForProduct || []).filter(p => {
        if (!p.enabled) return false
        const scope = p.table_scope ?? 'all'
        if (tableName !== undefined && scope !== 'all' && (scope === 'dine_in') !== !!tableName) return false
        if (p.start_date && today < p.start_date) return false
        if (p.end_date && today > p.end_date) return false
        if (p.days_of_week.length > 0 && !p.days_of_week.includes(dow)) return false
        return true
    })
}

// null nếu không có chương trình nào đang active cho món này hôm nay. Công thức PHẢI khớp
// hệt SQL ở bulk_create_orders — không tái dùng computeDiscount() vì nó làm tròn SỐ TIỀN
// GIẢM trước rồi trừ, trong khi ở đây (và SQL) làm tròn GIÁ CÒN LẠI trực tiếp; 2 cách làm
// tròn có thể lệch nhau 1đ khi số tiền giảm rơi đúng mốc .5 (client hiện 1 giá, server tính
// tiền 1 giá khác).
export function resolveDiscountedPrice(basePrice: number, programsForProduct?: DiscountProgram[] | null, tableName?: string | null, at?: string) {
    const active = activePrograms(programsForProduct, tableName, at)
    if (active.length === 0) return null
    return Math.min(...active.map(p => {
        if (p.type === 'fixed') return p.value
        if (p.type === 'amount') return Math.max(basePrice - p.value, 0)
        return Math.round(basePrice * (100 - Math.min(p.value, 100)) / 100)
    }))
}

// Chuẩn hoá ô nhập %: chỉ giữ số, kẹp 0-100, trả '' khi người dùng xoá trắng (không ép về
// '0'). Dùng chung ở form tạo (DiscountProgramsPage) và form sửa (DiscountProgramDetailPage)
// — trước đây mỗi nơi tự viết `Math.min(...) || ''`, gõ "0" bị xoá trắng nhầm vì 0 là falsy.
export function clampPercentInput(raw: string) {
    const digits = raw.replace(/[^\d]/g, '')
    if (!digits) return ''
    return String(Math.min(parseInt(digits, 10), 100))
}

/** Số thật từ ô nhập mức giảm: percent → số nguyên 0-100, còn lại → VND. */
export const parseDiscountValue = (type: string, raw: string) =>
    type === 'percent' ? Math.min(parseInt(raw, 10) || 0, 100) : parseVNDInput(raw)
