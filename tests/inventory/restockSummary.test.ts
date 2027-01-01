// Trang Tổng hợp nhập kho: gom nhập / còn nợ / rút ra quầy (services/restockSummaryService.ts).
import { describe, it, expect, vi } from 'vitest'

vi.mock('../../src/lib/supabaseClient', () => ({ supabase: {} }))
import { groupByIngredient } from '../../src/services/restockSummaryService'

describe('restock summary', () => {
    const rows = [
        { ingredient: 'cà_phê', address_id: 'A', qty: 15, spent: 1500, owing: 600, withdrawnQty: 4 },
        { ingredient: 'cà_phê', address_id: 'B', qty: 0, spent: 0, owing: 0, withdrawnQty: 2 },
    ]

    it('groupByIngredient: tất cả địa chỉ vs lọc 1 địa chỉ', () => {
        expect(groupByIngredient(rows, null)).toEqual([
            { ingredient: 'cà_phê', qty: 15, spent: 1500, owing: 600, withdrawnQty: 6, withdrawn: { A: 4, B: 2 } },
        ])
        expect(groupByIngredient(rows, 'B')).toEqual([
            { ingredient: 'cà_phê', qty: 0, spent: 0, owing: 0, withdrawnQty: 2, withdrawn: { B: 2 } },
        ])
    })
})
