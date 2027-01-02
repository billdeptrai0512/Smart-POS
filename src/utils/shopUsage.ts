import type { UsageShop } from '../services/adminDashboardService'
import { dateStringVN } from './dateVN'

const PLAN = { paid: 'Trả phí', gift: 'Gói quà', trial: 'Dùng thử', admin: 'Admin cấp' }

// Số ngày lịch VN từ a tới b ('YYYY-MM-DD').
const daysBetween = (a: string, b: string) => Math.round((Date.parse(b) - Date.parse(a)) / 86_400_000)

// Việc này quán có đang làm không: đều (hôm nay / hôm qua), thưa (2–6 ngày trước), không (từ 7 ngày hoặc chưa bao giờ).
export function habit(iso: string | null | undefined, now: Date) {
    if (!iso) return { mark: '✕', text: 'chưa bao giờ', cls: 'text-danger' }
    const d = daysBetween(dateStringVN(new Date(iso)), dateStringVN(now))
    const text = d <= 0 ? 'hôm nay' : d === 1 ? 'hôm qua' : `${d} ngày trước`
    // Cùng mốc 7 × 24 giờ với cách chia nhóm của server, để quán ở nhóm "đủ" không bị ✕.
    if (now.getTime() - Date.parse(iso) >= 7 * 86_400_000) return { mark: '✕', text, cls: 'text-danger' }
    return { mark: '✓', text, cls: d <= 1 ? 'text-success' : 'text-warning' }
}

// "Trả phí · còn 12 ngày"; hạn tính hết ngày valid_to.
export function planText(s: UsageShop, now: Date) {
    if (!s.plan || !s.valid_to) return ''
    const d = daysBetween(dateStringVN(now), s.valid_to)
    return `${PLAN[s.plan]} · ${d < 0 ? `hết hạn ${-d} ngày` : d === 0 ? 'hết hạn hôm nay' : `còn ${d} ngày`}`
}
