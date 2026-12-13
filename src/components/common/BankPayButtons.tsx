import { useEffect, useState, type MouseEvent } from 'react'
import { ChevronDown } from 'lucide-react'
import { BANK_INFO } from '../../constants/monetization'
import { bankPayUrl, type BankApp } from '../../utils/bankDeeplink'
import { readJSON, writeJSON } from '../../utils/storage'

const BANK_KEY = 'pay_bank_app'
const BTN = 'w-full py-3 rounded-[12px] text-[14px] font-black uppercase text-center'

// Chọn ngân hàng của khách + nút mở thẳng app đó. Chỉ trên điện thoại (máy tính không có app để mở).
// onSaveQr: app không tự điền được thì lưu ảnh QR trước rồi mới mở app; trả false = khách huỷ.
export default function BankPayButtons({ amount, content, onSaveQr }: { amount: number; content: string; onSaveQr: () => Promise<boolean> }) {
    const os = /Android/i.test(navigator.userAgent) ? 'android' : /iPhone|iPad|iPod/i.test(navigator.userAgent) ? 'ios' : null
    const [banks, setBanks] = useState<BankApp[]>([])
    const [appId, setAppId] = useState(() => readJSON<string>(BANK_KEY, ''))

    useEffect(() => {
        if (!os) return
        // Lỗi mạng / VietQR sập → không hiện 2 nút, vẫn còn QR và copy bên dưới.
        fetch(`https://api.vietqr.io/v2/${os}-app-deeplinks`)
            .then(r => r.json())
            .then(d => setBanks([...d.apps].sort((a: BankApp, b: BankApp) => b.autofill - a.autofill)))
            .catch(err => console.error('bank deeplinks', err))
    }, [os])

    if (!banks.length) return null
    const bank = banks.find(b => b.appId === appId)
    const url = bank && bankPayUrl(bank, { account: BANK_INFO.accountNumber, bankCode: 'mb', amount, content })

    const open = async (e: MouseEvent) => {
        if (bank?.autofill) return // link thường: iOS/Android mở app tin cậy nhất khi khách chạm thẳng vào thẻ <a>
        e.preventDefault()
        if (await onSaveQr()) window.location.href = url!
    }

    const options = (autofill: number) => banks.filter(b => b.autofill === autofill).map(b => <option key={b.appId} value={b.appId}>{b.appName}</option>)

    return (
        <div className="mt-3 flex flex-col gap-2">
            <div className="relative">
                <select
                    aria-label="Ngân hàng của bạn"
                    value={bank ? appId : ''}
                    onChange={e => { setAppId(e.target.value); writeJSON(BANK_KEY, e.target.value) }}
                    className="w-full appearance-none rounded-[12px] border border-border/60 bg-surface-light text-text text-[13px] font-bold pl-3 pr-9 py-3"
                >
                    <option value="" disabled>Chọn ngân hàng của bạn</option>
                    <optgroup label="Tự điền số tiền và nội dung">{options(1)}</optgroup>
                    <optgroup label="Quét ảnh QR trong app">{options(0)}</optgroup>
                </select>
                <ChevronDown size={16} className="absolute right-3 top-1/2 -translate-y-1/2 pointer-events-none text-text-dim" />
            </div>
            {url
                ? <a href={url} onClick={open} className={`${BTN} bg-primary text-bg active:scale-[0.98] transition-all`}>{bank.autofill ? 'Thanh toán ngay' : 'Lưu QR và mở app'}</a>
                : <span aria-disabled="true" className={`${BTN} bg-primary text-bg opacity-50`}>Thanh toán ngay</span>}
        </div>
    )
}
