// Báo cáo gộp nhiều chi nhánh — mergeCategories + sumReports.
// Nguồn: src/utils/branchReport.ts
//
// Số gộp phải bằng tổng các báo cáo lẻ; nhãn chi phí trùng tên ở các chi nhánh gộp thành 1 dòng.

import { describe, it, expect } from 'vitest'
import { mergeCategories, mergeIngredientGroups, sumReports, type ReportNumbers } from '../../src/utils/branchReport'

const rep = (o: Partial<ReportNumbers>): ReportNumbers => ({
    totalRevenue: 0, totalDiscount: 0, totalCOGS: 0, totalCups: 0, dailyExpense: 0, refillFreeForm: 0,
    cogsByCategory: {}, lossValue: 0, lossByIngredient: [], nonRecipeUsageLines: [], netProfit: 0, actualCash: 0, actualTransfer: 0, actualTotal: 0, takeHome: 0,
    ...o,
} as ReportNumbers)

describe('sumReports', () => {
    it('cộng số và gộp danh sách theo nguyên liệu', () => {
        const s = sumReports([
            rep({ totalRevenue: 100, netProfit: 40, actualCash: 70, cogsByCategory: { main: 30, packaging: 0, tools: 0 }, lossByIngredient: [{ ingredient: 'sua', value: 5, days: [] }], nonRecipeUsageLines: [{ ingredient: 'ong_hut', label: 'Ống hút', value: 2 }] }),
            rep({ totalRevenue: 50, netProfit: -10, actualCash: 20, cogsByCategory: { main: 10, packaging: 4, tools: 0 }, lossByIngredient: [{ ingredient: 'sua', value: 3, days: [] }], nonRecipeUsageLines: [{ ingredient: 'ong_hut', label: 'Ống hút', value: 1 }] }),
        ])
        expect(s.totalRevenue).toBe(150)
        expect(s.netProfit).toBe(30)
        expect(s.actualCash).toBe(90)
        expect(s.cogsByCategory).toEqual({ main: 40, packaging: 4, tools: 0 })
        expect(s.lossByIngredient).toEqual([{ ingredient: 'sua', value: 8, days: [] }])
        expect(s.nonRecipeUsageLines[0].value).toBe(3)
    })
})

describe('mergeCategories', () => {
    it('nhãn cùng (nhóm, tên) ở 2 chi nhánh → 1 nhãn, chi phí trỏ về nhãn đó', () => {
        const cat = (id: string, name: string, group_section = 'operating') => ({ id, name, group_section }) as never
        const { categories, expenses } = mergeCategories([
            { categories: [cat('a1', 'Điện nước'), cat('a2', 'Rút vốn', 'non_operating')], expenses: [{ id: 'e1', category_id: 'a1', amount: 10 }] },
            { categories: [cat('b1', 'Điện nước')], expenses: [{ id: 'e2', category_id: 'b1', amount: 20 }, { id: 'e3', category_id: null, amount: 5 }] },
        ])
        expect(categories.map(c => c.id)).toEqual(['a1', 'a2'])
        expect(expenses.map(e => e.category_id)).toEqual(['a1', 'a1', null])
    })
})

describe('mergeIngredientGroups', () => {
    it('nhóm cùng tên ở 2 chi nhánh → 1 nhóm; nguyên liệu trỏ về nhóm đại diện', () => {
        const { configs, groups } = mergeIngredientGroups([
            { configs: [{ ingredient: 'sua', group_id: 'g1' }] as never, groups: [{ id: 'g1', name: 'Sữa' }] as never },
            { configs: [{ ingredient: 'sua', group_id: 'h1' }, { ingredient: 'tra', group_id: 'h1' }] as never, groups: [{ id: 'h1', name: 'Sữa' }] as never },
        ])
        expect(groups!.map(g => g.id)).toEqual(['g1'])
        expect(configs.map(c => [c.ingredient, c.group_id])).toEqual([['sua', 'g1'], ['tra', 'g1']])
    })
    it('không chi nhánh nào chia nhóm → groups null', () => {
        expect(mergeIngredientGroups([{ configs: [], groups: null }]).groups).toBeNull()
    })
})
