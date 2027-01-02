import type { UsageShop } from '../services/adminDashboardService'
import { dateStringVN } from './dateVN'

const PLAN = { paid: 'Trả phí', gift: 'Gói quà', trial: 'Dùng thử', admin: 'Admin cấp' }

// Số ngày lịch VN từ a tới b ('YYYY-MM-DD').
const daysBetween = (a: string, b: string) => Math.round((Date.parse(b) - Date.parse(a)) / 86_400_000)

export function agoText(iso: string | null | undefined, now: Date) {
    if (!iso) return 'chưa bao giờ'
    const d = daysBetween(dateStringVN(new Date(iso)), dateStringVN(now))
    return d <= 0 ? 'hôm nay' : d === 1 ? 'hôm qua' : `${d} ngày trước`
}

// "Trả phí · còn 12 ngày"; hạn tính hết ngày valid_to.
export function planText(s: UsageShop, now: Date) {
    if (!s.plan || !s.valid_to) return ''
    const d = daysBetween(dateStringVN(now), s.valid_to)
    return `${PLAN[s.plan]} · ${d < 0 ? `hết hạn ${-d} ngày` : d === 0 ? 'hết hạn hôm nay' : `còn ${d} ngày`}`
}
