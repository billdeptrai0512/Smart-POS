import { describe, it, expect } from 'vitest'
import { addMonthsStr, minutesOfDayVN, startOfWeekVN, weekdayVN } from './dateVN'

describe('dateVN', () => {
    it('giờ và thứ tính theo VN, không theo giờ máy', () => {
        const d = new Date('2026-08-02T18:30:00Z') // 01:30 T2 03/08 giờ VN, còn CN ở UTC
        expect(minutesOfDayVN(d)).toBe(90)
        expect(weekdayVN(d)).toBe(0)
        expect(weekdayVN(new Date('2026-08-02T16:59:00Z'))).toBe(6) // 23:59 CN
        expect(startOfWeekVN(d).toISOString()).toBe('2026-08-02T17:00:00.000Z')
        expect(startOfWeekVN(new Date('2026-08-02T16:59:00Z')).toISOString()).toBe('2026-07-26T17:00:00.000Z')
    })

    it('cộng tháng tràn thì về ngày cuối tháng như Postgres', () => {
        expect(addMonthsStr('2026-08-31', 6)).toBe('2027-02-28')
        expect(addMonthsStr('2027-12-31', 2)).toBe('2028-02-29')
        expect(addMonthsStr('2026-12-15', 1)).toBe('2027-01-15')
        expect(addMonthsStr('2026-03-31', 1)).toBe('2026-04-30')
    })
})
