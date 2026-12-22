// Giá trị tồn kho trang Tổng hợp chuỗi: kho chung chỉ cộng một lần, số âm tính 0.
import { describe, expect, it } from 'vitest'
import { stockValues } from '../../src/utils/branchReport'
import type { IngredientConfig } from '../../src/types/domain'

const configs = [{ ingredient: 'ly', unit: 'cái', unit_cost: 100 }] as IngredientConfig[]
const stocks = (warehouse: number, counter: number) => [{ ingredient: 'ly', warehouse_stock: warehouse, counter_stock: counter, current_stock: warehouse + counter }]

describe('stockValues', () => {
    it('kho chung cộng một lần, quầy tính riêng từng chi nhánh', () => {
        const pool = { id: 'g', name: 'Kho chung' }
        expect(stockValues([
            { name: 'A', pool, configs, stocks: stocks(10, 1) },
            { name: 'B', pool, configs, stocks: stocks(10, 2) },
        ])).toEqual([{ name: 'Kho chung', value: 1000 }, { name: 'B', value: 200 }, { name: 'A', value: 100 }])
    })
    it('chi nhánh riêng: kho + quầy, kho âm không trừ vào quầy', () => {
        expect(stockValues([{ name: 'C', pool: null, configs, stocks: stocks(-5, 3) }])).toEqual([{ name: 'C', value: 300 }])
    })
})
