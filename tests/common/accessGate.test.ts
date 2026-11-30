// Cổng gói: dùng thử chỉ nhắc ngày cuối, gói trả tiền nhắc khi còn ≤ 7 ngày, hết hạn quá 3 ngày khoá cứng.
// Nguồn: src/utils/subscriptionStatus.ts

import { describe, it, expect, vi, beforeAll, afterAll } from 'vitest'
import { computeAccessGate } from '../../src/utils/subscriptionStatus'

const row = (note: string, valid_to: string) => ({ note, valid_from: '2026-11-01', valid_to })

describe('computeAccessGate', () => {
    beforeAll(() => { vi.useFakeTimers(); vi.setSystemTime(new Date('2026-11-30T05:00:00Z')) })
    afterAll(() => { vi.useRealTimers() })

    it('dùng thử còn ≥ 1 ngày → vào thẳng; ngày cuối → nhắc', () => {
        expect(computeAccessGate([row('trial', '2026-12-02')])).toBe('ok')
        expect(computeAccessGate([row('trial', '2026-12-01')])).toBe('ok')
        expect(computeAccessGate([row('trial', '2026-11-30')])).toBe('remind')
    })

    it('gói trả tiền còn ≤ 7 ngày → nhắc', () => {
        expect(computeAccessGate([row('paid', '2026-12-07')])).toBe('remind')
        expect(computeAccessGate([row('paid', '2026-12-08')])).toBe('ok')
    })

    it('hết hạn trong 3 ngày → nhắc, quá 3 ngày → khoá', () => {
        expect(computeAccessGate([row('trial', '2026-11-27')])).toBe('remind')
        expect(computeAccessGate([row('trial', '2026-11-26')])).toBe('hard')
        expect(computeAccessGate([])).toBe('hard')
    })
})
