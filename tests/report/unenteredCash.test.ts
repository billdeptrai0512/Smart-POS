// Phiếu chốt chỉ kiểm kho (chưa nhập Thực thu) không được tính là thu 0đ, cũng không sinh "dư" giả.
import { describe, expect, it } from 'vitest'
import { computeReport, type ReportInput } from '../../src/utils/branchReport'

const order = (day: string, total: number) => ({ total, payment_method: 'cash', created_at: `${day}T08:00:00+07:00`, order_items: [] })
const closing = (day: string, cash: number, at: string | null) => ({ actual_cash: cash, actual_transfer: 0, cash_closed_at: at, closed_at: `${day}T20:00:00+07:00`, inventory_report: [] })

const report = (over: Partial<ReportInput>) => computeReport({
    isDay: false, orders: [], expenses: [], payments: [], cashClosing: null, closings: [], prevClosings: [],
    products: [], recipes: [], extraIngredients: {}, ingredientCosts: {}, productExtras: {},
    ingredientConfigs: [], productionRows: [], expenseCategories: [], ...over,
})

describe('chưa nhập Thực thu', () => {
    it('view ngày: phiếu chỉ kiểm kho → lấy theo đơn', () => {
        const day = '2026-12-14'
        expect(report({ isDay: true, orders: [order(day, 100)], cashClosing: closing(day, 0, null) }).actualCash).toBe(100)
    })
    it('khoảng: ngày chưa nhập lấy theo đơn, chi trong ca ngày đó không thành "dư"', () => {
        const r = report({
            orders: [order('2026-12-14', 100), order('2026-12-15', 200)],
            expenses: [{ amount: 30, created_at: '2026-12-14T09:00:00+07:00' }],
            closings: [closing('2026-12-14', 0, null), closing('2026-12-15', 150, '2026-12-15T20:00:00+07:00')],
        })
        expect(r.actualCash).toBe(250)
        expect(r.cashGap).toBe(-50)
    })
})
