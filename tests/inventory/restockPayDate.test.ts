// Trả thêm cho phiếu nhập cũ: tiền ra phải nằm đúng ngày trả, không dời về ngày mua (services/restockService.ts).
import { describe, it, expect, beforeEach } from 'vitest'
import * as repo from '../../src/services/localRepository'
import { saveRestockEdit } from '../../src/services/restockService'

const ADDR = 'addr-1'

beforeEach(() => {
    const store = new Map<string, string>()
    globalThis.localStorage = {
        getItem: (k: string) => store.get(k) ?? null,
        setItem: (k: string, v: string) => { store.set(k, String(v)) },
        removeItem: (k: string) => { store.delete(k) },
    } as Storage
    repo.setIsGuest(true)
})

describe('saveRestockEdit', () => {
    it('trả thêm = một lần trả mới theo ngày trả, giữ nguyên lần trả cũ', async () => {
        const inv = repo.insertLocalExpense({ address_id: ADDR, is_refill: true, amount: 100, metadata: { ingredient: 'milk', qty: 1 }, created_at: '2026-11-20T03:00:00.000Z' })
        repo.insertLocalExpensePayment({ expense_id: inv.id, address_id: ADDR, amount: 40, paid_at: '2026-11-20T03:00:00.000Z' })

        await saveRestockEdit(ADDR, inv.id, {
            qty: 1, subtotal: 100, paid: 100, paymentMethod: 'cash', cashPhase: 'in_shift', paidBefore: 40,
            newPayment: { amount: 60, paidAt: '2026-12-01T03:00:00.000Z', method: 'transfer', cashPhase: 'post_close', invoiceChanged: false },
        })

        expect(repo.fetchAllLocalExpensePayments(ADDR).map(p => [p.amount, p.paid_at.slice(0, 10)]))
            .toEqual([[40, '2026-11-20'], [60, '2026-12-01']])
        expect(repo.fetchAllLocalExpensePayments(ADDR)[1].payment_method).toBe('transfer')
    })

    it('số đã trả đổi sau lúc mở form → không lưu', async () => {
        repo.insertLocalExpensePayment({ expense_id: 'x', address_id: ADDR, amount: 70 })
        await expect(saveRestockEdit(ADDR, 'x', { qty: 1, subtotal: 100, paid: 40, paidBefore: 40 })).rejects.toThrow('tiền đã trả')
    })
})
