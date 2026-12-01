import { describe, it, expect } from 'vitest'
import { ceilToBigUnit, isTrivialQty } from './warehouseTransfer'

describe('ceilToBigUnit', () => {
    it('làm tròn lên theo đơn vị lớn nhất; không quy cách thì giữ nguyên', () => {
        expect(ceilToBigUnit(7704, 'g')).toBe(7704)
        expect(ceilToBigUnit(7704, 'g', { pack_size: 1000, pack_unit: 'hộp' })).toBe(8000)
        expect(ceilToBigUnit(6, 'hộp', { pack_size: 1, pack_unit: 'hộp', pack2_size: 12, pack2_unit: 'thùng' })).toBe(12)
        expect(ceilToBigUnit(24, 'hộp', { pack_size: 1, pack_unit: 'hộp', pack2_size: 12, pack2_unit: 'thùng' })).toBe(24)
    })
})

describe('isTrivialQty', () => {
    it('vài g/ml là nhiễu; đơn vị khác không', () => {
        expect(isTrivialQty(8, 'g')).toBe(true)
        expect(isTrivialQty(10, 'g')).toBe(false)
        expect(isTrivialQty(3, 'cái')).toBe(false)
    })
})
