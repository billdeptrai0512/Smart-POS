import { describe, it, expect } from 'vitest'
import type { NewShop } from '../services/onboardingFunnelService'
import { giftMissing, nextText, statusOf, stepsOf } from './newShops'

const GIFT: NonNullable<NewShop['gift']> = {
    eligible: true, missed: false, can_retry: false, order_count: 27, order_goal: 27,
    product: true, ingredient: true, restock: true, warehouse: true, counter_dates: ['d'], cash_dates: ['d'], transfer_dates: ['d'],
}
const shop = (done: Partial<NewShop['done']> = {}, gift: Partial<typeof GIFT> | null = {}, rest: Partial<NewShop> = {}): NewShop => ({
    id: '1', name: 'A', deleted: false, phone: null, created_at: '', last_seen_at: '', claimed: gift === null,
    gift: gift && { ...GIFT, ...gift },
    done: { menu: true, recipe: true, stock: true, order: true, account: true, gift: false, day2: false, ...done }, ...rest,
})
const undone = (s: NewShop) => stepsOf(s).filter((x) => !x.done).map((x) => x.label)

describe('phễu quán mới', () => {
    it('mốc "Đang kẹt": 24 giờ khi chưa có đơn, 3 ngày khi đã có đơn', () => {
        expect(statusOf(shop({ order: false }), 23.9).label).toBe('Đang làm')
        expect(statusOf(shop({ order: false }), 24).label).toBe('Đang kẹt')
        expect(statusOf(shop(), 71.9).label).toBe('Đang làm')
        expect(statusOf(shop(), 72).label).toBe('Đang kẹt')
        expect(statusOf(shop({ day2: true }), 200).label).toBe('Ổn')
        expect(statusOf(shop({ day2: true }, {}, { deleted: true }), 1).label).toBe('Đã bỏ')
    })
    it('bán đơn và thực thu theo mức nhận quà, hai loại thực thu riêng', () => {
        const s = shop({}, { order_count: 26, transfer_dates: [] })
        expect(undone(s)).toEqual(['Bán 26/27 đơn', 'Thực thu chuyển khoản', 'Nhận quà 88.888đ', 'Bán ngày thứ 2'])
        expect(nextText(s)).toBe('Bán 26/27 đơn')
        expect(giftMissing(s)).toEqual([])
    })
    it('đủ việc thì chờ bấm nhận; còn thiếu thì ghi việc thiếu', () => {
        expect(nextText(shop())).toBe('Nhận quà 88.888đ · Đủ việc, chờ khách bấm nhận')
        expect(nextText(shop({}, { restock: false }))).toBe('Nhận quà 88.888đ · Nhập kho mới')
    })
    it('đã lỡ quà thì ghi lý do thay cho số đơn', () => {
        expect(nextText(shop({}, { missed: true, can_retry: true, order_count: 19 }))).toBe('Hết dùng thử, cần Chơi lại')
        expect(nextText(shop({}, { missed: true, order_count: 19 }))).toBe('Hết lượt nhận quà')
        expect(statusOf(shop({ day2: true }, { missed: true }), 1).label).toBe('Rớt')
    })
    it('đã nhận quà (gift null): bán đơn, thực thu coi là xong, nhắc đổi quà', () => {
        expect(undone(shop({}, null))).toEqual(['Đổi quà thành 1 tháng', 'Bán ngày thứ 2'])
    })
})
