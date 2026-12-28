import { describe, it, expect } from 'vitest'
import { buildGroupPrepPlan } from './prepToday'

// Redbull: quầy 2 lon (sàn 3), kho 12 lon, thùng 24 → cần thật 1 lon.
const branch = { id: 'a', name: 'a', forecast: {}, counterStock: { redbull: 2 },
    ingredientsList: [{ ingredient: 'redbull', unit: 'lon', pack_size: 24, pack_unit: 'thùng', min_counter_stock: 3, min_stock: 0 }] as never }

describe('buildGroupPrepPlan', () => {
    it('địa chỉ lẻ so kho với lượng cần thật, không làm tròn thùng', () => {
        expect(buildGroupPrepPlan({ branches: [branch], pool: { redbull: 12 }, minAsFloor: true })[0]).toMatchObject({ totalPull: 1, buy: 0 })
    })
    it('địa chỉ lẻ: tồn ít nhất so với kho + quầy thật, đem hàng ra quầy không phát sinh cần mua', () => {
        const at = (counter: number, pool: number, forecast = 0) => buildGroupPrepPlan({
            branches: [{ id: 'a', name: 'a', forecast: { sữa: forecast }, counterStock: { sữa: counter + 50 },
                ingredientsList: [{ ingredient: 'sữa', unit: 'g', pack_size: 1000, pack_unit: 'hộp', tare_weight: 50, min_stock: 3000 }] as never }],
            pool: { sữa: pool }, minAsFloor: true })
        expect(at(2000, 1000)).toEqual([])                       // 3 hộp, đem 2 ra quầy → vẫn đủ
        expect(at(1500, 1000)[0]).toMatchObject({ buy: 500 })    // tổng 2500 < 3000
        expect(at(2000, 1000, 5000)[0]).toMatchObject({ buy: 2000 }) // đủ mức ít nhất nhưng mai cần 5000
    })
    it('kho tổng nhóm vẫn rút nguyên thùng', () => {
        expect(buildGroupPrepPlan({ branches: [branch], pool: { redbull: 12 } })[0]).toMatchObject({ totalPull: 24, buy: 12 })
    })
})
