// Phân loại thẻ lịch sử nhập kho + công nợ.
// Nguồn: src/utils/ingredientHistory.ts

import { describe, it, expect } from 'vitest'
import { kindOf, debtOf, rechain } from '../../src/utils/ingredientHistory'

describe('kindOf', () => {
    it('mặc định là phiếu nhập', () => {
        expect(kindOf({})).toBe('restock')
    })
    it('nhận đúng từng loại', () => {
        expect(kindOf({ is_withdrawal: true })).toBe('withdrawal')
        expect(kindOf({ is_production: true })).toBe('production')
        expect(kindOf({ metadata: { adjustment: true } })).toBe('adjustment')
    })
    it('đã hủy thắng mọi loại gốc (phiếu hủy vẫn mang cờ gốc)', () => {
        expect(kindOf({ metadata: { cancelled: true, adjustment: true }, is_withdrawal: true })).toBe('cancelled')
    })
    it('rút ra quầy ưu tiên trước sản xuất và hiệu chỉnh', () => {
        expect(kindOf({ is_withdrawal: true, is_production: true, metadata: { adjustment: true } })).toBe('withdrawal')
    })
})

describe('debtOf', () => {
    const inv = (amount: number, payments: { amount: number }[] = []) => ({ amount, payments })

    it('còn thiếu tiền → owing', () => {
        expect(debtOf(inv(100000, [{ amount: 40000 }]))).toBe('owing')
        expect(debtOf(inv(100000))).toBe('owing')
    })
    it('trả đủ hoặc dư → paid', () => {
        expect(debtOf(inv(100000, [{ amount: 60000 }, { amount: 40000 }]))).toBe('paid')
        expect(debtOf(inv(100000, [{ amount: 120000 }]))).toBe('paid')
    })
    it('phiếu 0đ coi như đã trả; thiếu amount/payments không ném lỗi', () => {
        expect(debtOf(inv(0))).toBe('paid')
        expect(debtOf({})).toBe('paid')
    })
    it('chỉ phiếu nhập có công nợ: hủy / rút / sản xuất / hiệu chỉnh → null', () => {
        expect(debtOf({ amount: 100000, metadata: { cancelled: true } })).toBeNull()
        expect(debtOf({ amount: 100000, is_withdrawal: true })).toBeNull()
        expect(debtOf({ amount: 100000, is_production: true })).toBeNull()
        expect(debtOf({ amount: 100000, metadata: { adjustment: true } })).toBeNull()
    })
})

describe('rechain', () => {
    const row = (created_at: string, before: number, after: number, extra: object = {}) =>
        ({ created_at, metadata: { before_stock: before, after_stock: after }, ...extra })
    const wd = (created_at: string, calc_at: string | null, before: number, after: number) => row(created_at, before, after, { is_withdrawal: true, calc_at })
    const chainOf = (list: ReturnType<typeof rechain>) => list.map(e => [e.metadata.before_stock, e.metadata.after_stock])

    // Ca thật 15/12: nhập 10:11, rút 2000 sửa 10:37 nhưng phiếu chốt ca tạo từ sáng.
    const log = [
        wd('2026-12-16T05:58', '2026-12-16T05:00', 9000, 8000),
        wd('2026-12-15T10:37', '2026-12-15T06:00', 1000, -1000),
        row('2026-12-15T10:11', -1000, 9000),
        wd('2026-12-14T06:56', '2026-12-14T06:00', 4000, 1000),
    ]

    it('nối lại chuỗi theo giờ hiện, không còn số âm', () => {
        expect(chainOf(rechain(log))).toEqual([[9000, 8000], [11000, 9000], [1000, 11000], [4000, 1000]])
    })
    it('lấy 4 hộp rồi trả 1 hộp trong cùng phiếu (chung calc_at) → nối theo giờ từng lần', () => {
        const day = [
            wd('2026-12-28T12:15', '2026-12-28T05:47', 12840, 14124),
            wd('2026-12-28T05:50', '2026-12-28T05:47', 17976, 12840),
        ]
        expect(chainOf(rechain(day))).toEqual([[12840, 14124], [17976, 12840]])
    })
    it('thiếu calc_at thì giữ nguyên', () => {
        const hidden = [wd('2026-12-15T10:37', null, 1000, -1000), log[2]]
        expect(rechain(hidden)).toBe(hidden)
    })
})
