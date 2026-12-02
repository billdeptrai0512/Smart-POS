import { describe, expect, it } from 'vitest'
import { safeFileName } from './shareImage'

describe('safeFileName', () => {
    it('bỏ dấu tiếng Việt và ký tự lạ', () => {
        expect(safeFileName('bao-cao KO Coffee Nguyễn Trãi Hôm nay, 02/12')).toBe('bao-cao-KO-Coffee-Nguyen-Trai-Hom-nay-02-12.png')
        expect(safeFileName('Đường 3/2')).toBe('Duong-3-2.png')
    })
    it('tên rỗng → mặc định', () => {
        expect(safeFileName('  /// ')).toBe('bao-cao.png')
    })
})
