import { describe, it, expect } from 'vitest'
import { marginOf, ingredientsMissingCost } from './margin'

describe('marginOf', () => {
    it('tính lãi và % vốn', () => {
        expect(marginOf(25000, 9000)).toEqual({ profit: 16000, costPct: 36 })
    })
    it('làm tròn giá vốn lẻ', () => {
        expect(marginOf(20000, 7333.4)).toEqual({ profit: 12667, costPct: 37 })
    })
    it('giá bán 0 → không có %, lãi âm', () => {
        expect(marginOf(0, 3000)).toEqual({ profit: -3000, costPct: null })
    })
    it('giá âm (tùy chọn trừ tiền) vẫn ra lãi, không chia %', () => {
        expect(marginOf(-2000, -3000)).toEqual({ profit: 1000, costPct: null })
    })
})

describe('ingredientsMissingCost', () => {
    const costs = { ca_phe: 300, sua_dac: 0, ly_nho: 800 }
    it('liệt kê NVL lượng dương mà giá vốn 0 hoặc chưa có', () => {
        const rows = [
            { ingredient: 'ca_phe', amount: 20 },
            { ingredient: 'sua_dac', amount: 30 },
            { ingredient: 'da', amount: 100 },
        ]
        expect(ingredientsMissingCost(rows, costs)).toEqual(['sua_dac', 'da'])
    })
    it('bỏ qua lượng âm (bù trừ up-size)', () => {
        expect(ingredientsMissingCost([{ ingredient: 'ly_lon', amount: 1 }, { ingredient: 'ly_nho', amount: -1 }], costs)).toEqual(['ly_lon'])
    })
})
