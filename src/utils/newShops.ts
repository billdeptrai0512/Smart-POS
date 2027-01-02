import type { NewShop } from '../services/onboardingFunnelService'

// Theo luồng onboard: tạo quán → thực đơn, công thức, kho → bán → thực thu → lưu tài khoản → nhận quà, đổi thành 1 tháng
// → bước cuối: có đơn ở ngày thứ 2. Đủ cả quà lẫn ngày 2 thì server cho quán rời thẻ này sang "Cách dùng của quán".
// Quán mới có sẵn menu + công thức mẫu nên 2 việc đầu là SỬA khác mẫu.
const STEPS: { key: keyof NewShop['done'] | 'cash' | 'transfer'; label: string }[] = [
    { key: 'menu', label: 'Sửa thực đơn' },
    { key: 'recipe', label: 'Sửa công thức' },
    { key: 'stock', label: 'Nhập hoặc đếm kho' },
    { key: 'order', label: 'Bán đủ đơn' },
    { key: 'cash', label: 'Thực thu tiền mặt' },
    { key: 'transfer', label: 'Thực thu chuyển khoản' },
    { key: 'account', label: 'Lưu tài khoản' },
    { key: 'gift', label: 'Đổi quà thành 1 tháng' },
    { key: 'day2', label: 'Bán ngày thứ 2' },
]
// Bán đơn và Thực thu theo đúng mức nhận quà (setup_gift_status). gift = null nghĩa là đã nhận quà → các việc này chắc chắn đã đủ.
export const stepsOf = (s: NewShop) => STEPS.map(({ key, label }) => {
    const g = s.gift
    if (key === 'order') return { key, label: g ? `Bán ${Math.min(g.order_count, g.order_goal)}/${g.order_goal} đơn` : label, done: !g || g.order_count >= g.order_goal }
    if (key === 'cash') return { key, label, done: !g || g.cash_dates.length > 0 }
    if (key === 'transfer') return { key, label, done: !g || g.transfer_dates.length > 0 }
    // Chưa nhận quà thì nhắc nhận trước, nhận rồi thì nhắc đổi.
    return { key, label: key === 'gift' && !s.claimed ? 'Nhận quà 88.888đ' : label, done: s.done[key] }
})
// Việc ghi ở dòng thu gọn. Đã lỡ quà thì bán thêm đơn cũng không được tính → ghi lý do đó thay cho việc chưa xong đầu tiên.
export function nextText(s: NewShop) {
    const next = stepsOf(s).find((x) => !x.done), missing = giftMissing(s)
    if (s.gift?.missed) return missing[0]
    return next?.key === 'gift' && missing[0] ? `${next.label} · ${missing[0]}` : next?.label
}
// Còn thiếu gì để khách bấm được Nhận quà (tài khoản, bán đơn, thực thu đã là bước riêng ở trên).
export function giftMissing(s: NewShop) {
    const g = s.gift
    if (!g) return []
    if (!g.eligible) return ['Không thuộc diện nhận quà']
    if (g.missed) return [g.can_retry ? 'Hết dùng thử, cần Chơi lại' : 'Hết lượt nhận quà']
    const todo = [
        !g.product && 'Thêm món mới',
        !g.ingredient && 'Thêm nguyên liệu mới',
        !g.restock && 'Nhập kho mới',
        !g.warehouse && 'Đếm tồn kho',
        !g.counter_dates.length && 'Đếm tồn quầy',
    ].flatMap((x) => x || [])
    if (todo.length) return todo
    return stepsOf(s).every((x) => x.done || !['order', 'cash', 'transfer', 'account'].includes(x.key)) ? ['Đủ việc, chờ khách bấm nhận'] : []
}
// Im lặng quá mức này mà chưa ổn = đang kẹt. Quán đã bán được đơn thì có thể chỉ nghỉ bán vài ngày nên chờ lâu hơn.
const quietLimit = (s: NewShop) => (s.done.order ? 72 : 24)

export function quietText(hours: number) {
    if (hours < 1) return 'vừa hoạt động'
    if (hours < 24) return `hoạt động ${Math.floor(hours)} giờ trước`
    return hours < 48 ? `im lặng ${Math.floor(hours)} giờ` : `im lặng ${Math.floor(hours / 24)} ngày`
}

// "Ổn" = bán đơn ở 2 ngày khác nhau (Bill chốt 2027-01-02).
export function statusOf(s: NewShop, quietHours: number) {
    if (s.deleted) return { rank: 4, label: 'Đã bỏ', cls: 'bg-border/60 text-text-dim' }
    // Hết dùng thử mà chưa làm đủ việc nhận quà = rớt phễu (Bill chốt 2027-01-02). Khách bấm Chơi lại thì tự hết.
    if (s.gift?.missed) return { rank: 3, label: 'Rớt', cls: 'bg-border/60 text-text-dim' }
    if (s.done.day2) return { rank: 2, label: 'Ổn', cls: 'bg-success-soft text-success' }
    if (quietHours >= quietLimit(s)) return { rank: 0, label: 'Đang kẹt', cls: 'bg-danger-soft text-danger' }
    return { rank: 1, label: 'Đang làm', cls: 'bg-warning-soft text-warning' }
}
