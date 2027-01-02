import { describe, expect, it } from 'vitest'
import type { UsageShop } from '../services/adminDashboardService'
import { agoText, planText } from './shopUsage'

const now = new Date('2027-01-02T11:00:00Z') // 18:00 giờ VN

describe('shopUsage', () => {
    it('đếm theo ngày lịch VN', () => {
        expect(agoText(null, now)).toBe('chưa bao giờ')
        expect(agoText('2027-01-01T17:30:00Z', now)).toBe('hôm nay') // 0:30 ngày 2/1 giờ VN
        expect(agoText('2027-01-01T16:30:00Z', now)).toBe('hôm qua') // 23:30 ngày 1/1 giờ VN
        expect(agoText('2026-12-20T05:00:00Z', now)).toBe('13 ngày trước')
    })
    it('gói và hạn', () => {
        const shop = (valid_to: string) => ({ plan: 'paid', valid_to }) as UsageShop
        expect(planText(shop('2027-01-14'), now)).toBe('Trả phí · còn 12 ngày')
        expect(planText(shop('2027-01-02'), now)).toBe('Trả phí · hết hạn hôm nay')
        expect(planText(shop('2026-12-30'), now)).toBe('Trả phí · hết hạn 3 ngày')
        expect(planText({} as UsageShop, now)).toBe('')
    })
})
