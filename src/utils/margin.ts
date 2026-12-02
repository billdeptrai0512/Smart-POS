// Lãi gộp 1 phần (ly / tùy chọn / topping) cho trang Thực đơn — chỉ để HIỂN THỊ, không đụng giá vốn
// đã chốt trong đơn (order_items.unit_cost do RPC bulk_create_orders tính).

/** Giá vốn chiếm trên mức này (% giá bán) thì tô cảnh báo. Mốc quen thuộc của quán đồ uống. */
export const COST_WARN_PCT = 40

export interface Margin {
    /** Giá bán − giá vốn, làm tròn đồng. */
    profit: number
    /** Giá vốn / giá bán × 100, làm tròn; null khi giá bán ≤ 0 (không có % để chia). */
    costPct: number | null
}

export function marginOf(price: number, cost: number): Margin {
    const p = Number(price) || 0
    const c = Number(cost) || 0
    return {
        profit: Math.round(p - c),
        costPct: p > 0 ? Math.round((c / p) * 100) : null,
    }
}

/**
 * Nguyên liệu có lượng dương trong công thức nhưng giá vốn = 0 (thường là chưa từng Nhập kho).
 * Những món này hiện lãi cao hơn thật, nên cần nhắc chủ quán nhập giá.
 * Lượng âm (bù trừ, vd Lớn = −1 ly nhỏ) không tính: thiếu giá ở đó không làm lãi bị thổi phồng.
 */
export function ingredientsMissingCost(rows: { ingredient: string; amount: number }[], ingredientCosts: Record<string, number>): string[] {
    const out: string[] = []
    for (const r of rows) {
        if (Number(r.amount) > 0 && !(Number(ingredientCosts[r.ingredient]) > 0) && !out.includes(r.ingredient)) out.push(r.ingredient)
    }
    return out
}
