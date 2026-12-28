import type { Row } from '../types/domain'

export type HistoryKind = 'restock' | 'adjustment' | 'withdrawal' | 'production' | 'cancelled'

// Đã hủy ưu tiên trước loại gốc (phiếu hủy bị zero trong DB nhưng vẫn mang cờ adjustment/restock).
export const kindOf = (e: Row): HistoryKind =>
    e.metadata?.cancelled ? 'cancelled' : e.is_withdrawal ? 'withdrawal' : e.is_production ? 'production' : e.metadata?.adjustment ? 'adjustment' : 'restock'

export type DebtStatus = 'owing' | 'paid'

// Chỉ phiếu nhập còn hiệu lực mới có công nợ; các loại thẻ khác → null (bị loại khi lọc theo công nợ).
export const debtOf = (e: Row): DebtStatus | null => {
    if (kindOf(e) !== 'restock') return null
    const paid = (e.payments || []).reduce((s: number, p: Row) => s + (p.amount || 0), 0)
    return (e.amount || 0) - paid > 0 ? 'owing' : 'paid'
}

// "Tồn X → Y" được tính theo mốc calc_at (giờ tạo phiếu chốt ca / phiếu nhập), còn card xếp theo giờ hiện created_at
// ("Nhập thêm" sửa lúc nào). Đoạn nào hai thứ tự lệch nhau thì nối lại số theo giờ hiện; đoạn khớp giữ nguyên.
// Lượt rút thiếu calc_at (server chưa migrate, hoặc người xem không thấy hết lượt rút của nhóm kho) → không đụng.
// Các lần lấy / trả trong cùng một phiếu có chung calc_at → xếp theo giờ hiện.
export function rechain(entries: Row[]): Row[] {
    if (entries.some(e => e.is_withdrawal && !e.calc_at)) return entries
    const ms = (v: string) => new Date(v).getTime()
    const chain = entries.filter(e => Number.isFinite(e.metadata?.before_stock) && Number.isFinite(e.metadata?.after_stock))
    const shown = [...chain].sort((a, b) => ms(a.created_at) - ms(b.created_at))
    // Cùng mốc: phiếu nhập trước lượt rút — như RPC.
    const calc = [...chain].sort((a, b) => ms(a.calc_at ?? a.created_at) - ms(b.calc_at ?? b.created_at) || Number(!!a.is_withdrawal) - Number(!!b.is_withdrawal) || ms(a.created_at) - ms(b.created_at))
    const rank = new Map(calc.map((e, i) => [e, i]))
    const fixed = new Map<Row, Row>()
    let start = 0, max = 0
    shown.forEach((e, i) => {
        max = Math.max(max, rank.get(e)!)
        if (max !== i) return
        if (i > start) {
            let stock: number = calc[start].metadata.before_stock
            for (const x of shown.slice(start, i + 1)) {
                const after = Math.round((stock + x.metadata.after_stock - x.metadata.before_stock) * 10) / 10
                fixed.set(x, { ...x, metadata: { ...x.metadata, before_stock: stock, after_stock: after } })
                stock = after
            }
        }
        start = i + 1
    })
    return entries.map(e => fixed.get(e) ?? e)
}
