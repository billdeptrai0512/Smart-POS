// keepInViewport — tính độ dịch ngang để popover nằm trong màn hình.
// Nguồn: src/utils/keepInViewport.ts

import { describe, it, expect } from 'vitest'
import { viewportShift } from '../../src/utils/keepInViewport'

describe('viewportShift', () => {
    it('nằm gọn trong màn hình → không dịch', () => {
        expect(viewportShift(20, 300, 375)).toBe(0)
    })
    it('tràn mép trái → dịch phải tới cách mép 8px', () => {
        expect(viewportShift(-100, 180, 375)).toBe(108)
    })
    it('tràn mép phải → dịch trái', () => {
        expect(viewportShift(150, 430, 375)).toBe(-63)
    })
    it('rộng hơn màn hình → ưu tiên giữ mép trái', () => {
        expect(viewportShift(50, 500, 375)).toBe(-42)
    })
})
