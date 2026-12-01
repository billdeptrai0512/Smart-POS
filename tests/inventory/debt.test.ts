// Tab Công nợ: đợt nhập nào còn nợ (services/debtService.ts).
import { describe, it, expect } from 'vitest'
import { unpaidInvoices } from '../../src/services/debtService'

describe('unpaidInvoices', () => {
    it('chỉ lấy đợt còn nợ, bỏ phiếu huỷ/hiệu chỉnh, cũ nhất trước', () => {
        const e = (id: string, created_at: string, amount: number, paid: number, meta = {}) =>
            ({ id, address_id: 'a', created_at, amount, metadata: { ingredient: 'sua', ...meta }, payments: [{ amount: paid }] })
        const out = unpaidInvoices([
            e('moi', '2026-11-27', 100, 40), e('cu', '2026-10-01', 50, 0), e('du', '2026-11-01', 80, 80),
            e('huy', '2026-11-02', 30, 0, { cancelled: true }), e('chinh', '2026-11-03', 30, 0, { adjustment: true }),
        ])
        expect(out.map(i => [i.id, i.owing])).toEqual([['cu', 50], ['moi', 60]])
    })
})
