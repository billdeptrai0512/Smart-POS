// Link "Thanh toán ngay" trên trang đăng ký gói: sai tham số là khách chuyển nhầm tiền/nội dung.
import { describe, it, expect } from 'vitest'
import { bankPayUrl } from '../../src/utils/bankDeeplink'

describe('bankPayUrl', () => {
    it('ghép tài khoản nhận, số tiền và nội dung vào deeplink của app khách', () => {
        const bank = { appId: 'bidv', appName: 'BIDV', deeplink: 'https://dl.vietqr.io/pay?app=bidv', autofill: 1 }
        expect(bankPayUrl(bank, { account: '123', bankCode: 'mb', amount: 199000, content: 'SP AB&1' }))
            .toBe('https://dl.vietqr.io/pay?app=bidv&ba=123@mb&am=199000&tn=SP%20AB%261')
    })
})
