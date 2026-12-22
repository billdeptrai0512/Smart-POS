// Mốc cắt kỳ so sánh của trang tổng hợp chuỗi (/chain).
import { describe, it, expect } from 'vitest'
import { comparisonCutoff } from '../../src/utils/branchReport'

const at = (s: string) => new Date(`${s}+07:00`)

describe('comparisonCutoff', () => {
    it('tuần đang chạy dở: tuần trước tính đến cùng thứ, cùng giờ', () => {
        expect(comparisonCutoff(at('2026-12-21T00:00:00'), at('2026-12-14T00:00:00'), at('2026-12-20T23:59:59'), at('2026-12-22T11:00:00').getTime()))
            .toBe(at('2026-12-15T11:00:00').getTime())
    })
    it('kỳ đã xong hoặc tháng trước ngắn hơn: dừng ở cuối kỳ trước', () => {
        const end = at('2027-02-28T23:59:59')
        expect(comparisonCutoff(at('2027-03-01T00:00:00'), at('2027-02-01T00:00:00'), end, at('2027-03-31T12:00:00').getTime())).toBe(end.getTime())
    })
})
