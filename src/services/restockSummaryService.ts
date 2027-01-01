import { rpc } from './rpc'
import type { Row, UUID } from '../types/domain'

// Tổng hợp nhập kho của MỌI nguyên liệu trong 1 khoảng ngày (nhóm kho tổng chung = 1 kho), 1 dòng / (nguyên liệu, địa chỉ):
//   qty/spent/owing — phiếu nhập còn hiệu lực (bỏ hủy + hiệu chỉnh); cùng cách tính với card tổng kết ở Nhật ký.
//   withdrawnQty    — "Rút ra quầy" = Σ inventory_report[].restock của phiếu chốt ca.
// Cộng ngay trong DB: RPC get_restock_summary (migration 20261024).
export interface RestockSummaryRow {
    ingredient: string
    address_id: UUID
    qty: number
    spent: number
    owing: number
    withdrawnQty: number
}

// Gộp theo nguyên liệu; addressId ≠ null → chỉ tính phần của địa chỉ đó (nhập ghi ở địa chỉ nào thì thuộc địa chỉ đó).
interface IngredientSummary { ingredient: string; qty: number; spent: number; owing: number; withdrawnQty: number; withdrawn: Record<UUID, number> }
export function groupByIngredient(rows: RestockSummaryRow[], addressId: UUID | null): IngredientSummary[] {
    const by: Record<string, IngredientSummary> = {}
    for (const r of rows) {
        if (addressId && r.address_id !== addressId) continue
        const g = by[r.ingredient] ||= { ingredient: r.ingredient, qty: 0, spent: 0, owing: 0, withdrawnQty: 0, withdrawn: {} }
        g.qty += r.qty; g.spent += r.spent; g.owing += r.owing; g.withdrawnQty += r.withdrawnQty
        if (r.withdrawnQty) g.withdrawn[r.address_id] = r.withdrawnQty
    }
    return Object.values(by).sort((a, b) => b.spent - a.spent || b.qty - a.qty || b.withdrawnQty - a.withdrawnQty)
}

export async function fetchRestockSummary(addressIds: UUID[], fromDate: string, toDate: string): Promise<RestockSummaryRow[]> {
    if (!addressIds.length) return []
    const data: Row[] | null = await rpc('get_restock_summary', { p_address_ids: addressIds, p_from: fromDate, p_to: toDate })
    return (data || []).map(r => ({
        ingredient: r.ingredient, address_id: r.address_id,
        qty: Number(r.qty), spent: Number(r.spent), owing: Number(r.owing), withdrawnQty: Number(r.withdrawn_qty),
    }))
}
