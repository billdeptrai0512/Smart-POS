// Thẻ "Chuẩn bị hôm nay" — món bỏ qua (✕) phải hiện "Bỏ qua" + nút hoàn tác, không phải "Đã lấy 0".
// Nguồn: src/components/DailyReportPage/ShiftPrepCard.tsx

import { describe, it, expect } from 'vitest'
import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import ShiftPrepCard from '../../src/components/DailyReportPage/ShiftPrepCard'
import { buildDepletedList } from '../../src/utils/prepToday'

const item = { ingredient: 'nước_suối', unit: 'chai', need: 24, warehouse: 11 }
const render = (skipped: Record<string, boolean>, extra: { restock?: number } = {}) => renderToStaticMarkup(createElement(ShiftPrepCard, {
    items: [{ ...item, ...extra }], packVerb: 'Lấy', stockGate: true, onToggle: () => {}, onSkip: () => {},
    checked: { nước_suối: true }, // "đã xử lý": usePrepNotice bật cả khi bỏ qua
    skipped,
}))

describe('ShiftPrepCard', () => {
    it('món bỏ qua → "Bỏ qua" và còn nút hoàn tác', () => {
        const html = render({ nước_suối: true })
        expect(html).toContain('Bỏ qua</span>')
        expect(html).toContain('Hoàn tác bỏ qua')
        expect(html).not.toContain('Đã lấy')
    })
    it('món đã lấy → "Đã lấy"', () => {
        expect(render({})).toContain('Đã lấy')
    })
    it('đã lấy buổi sáng rồi bỏ qua phần lấy thêm → vẫn "Đã lấy"', () => {
        expect(render({ nước_suối: true }, { restock: 11 })).toContain('Đã lấy 11 chai')
    })
})

describe('buildDepletedList + bỏ qua', () => {
    const args = {
        ingredientsList: [{ ingredient: 'nước_suối', unit: 'chai' }], openingInputs: {}, openingStock: {},
        restockInputs: {}, effectiveWarehouseStocks: {}, usedMap: { nước_suối: 1 }, skipped: { nước_suối: true },
    }
    it('bỏ qua → ẩn; vừa bấm trong lần mở này → giữ dòng để hoàn tác', () => {
        expect(buildDepletedList(args)).toEqual([])
        expect(buildDepletedList({ ...args, confirmed: { nước_suối: { qty: 0, warehouse: null } } })).toHaveLength(1)
    })
})
