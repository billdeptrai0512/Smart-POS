import { describe, expect, it } from 'vitest'
import type { UsageShop } from '../services/adminDashboardService'
import { habit, planText } from './shopUsage'

const now = new Date('2027-01-02T11:00:00Z') // 18:00 giờ VN

describe('shopUsage', () => {
    it('có làm hay không, đếm theo ngày lịch VN', () => {
        const t = (iso: string | null) => { const h = habit(iso, now); return `${h.mark} ${h.text} ${h.cls}` }
        expect(t(null)).toBe('✕ chưa bao giờ text-danger')
        expect(t('2027-01-01T17:30:00Z')).toBe('✓ hôm nay text-success') // 0:30 ngày 2/1 giờ VN
        expect(t('2027-01-01T16:30:00Z')).toBe('✓ hôm qua text-success') // 23:30 ngày 1/1 giờ VN
        expect(t('2026-12-28T05:00:00Z')).toBe('✓ 5 ngày trước text-warning')
        expect(t('2026-12-26T11:30:00Z')).toBe('✓ 7 ngày trước text-warning') // chưa đủ 7 × 24 giờ
        expect(t('2026-12-26T10:00:00Z')).toBe('✕ 7 ngày trước text-danger')
    })
    it('gói và hạn', () => {
        const shop = (valid_to: string) => ({ plan: 'paid', valid_to }) as UsageShop
        expect(planText(shop('2027-01-14'), now)).toBe('Trả phí · còn 12 ngày')
        expect(planText(shop('2027-01-02'), now)).toBe('Trả phí · hết hạn hôm nay')
        expect(planText(shop('2026-12-30'), now)).toBe('Trả phí · hết hạn 3 ngày')
        expect(planText({} as UsageShop, now)).toBe('')
    })
})
