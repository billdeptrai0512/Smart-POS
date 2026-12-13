import { useEffect, useState } from 'react'
import { ChevronDown } from 'lucide-react'
import { BANK_INFO } from '../../constants/monetization'
import { bankPayUrl, type BankApp } from '../../utils/bankDeeplink'
import { readJSON, writeJSON } from '../../utils/storage'
import { copyText } from '../../utils/clipboard'

const BANK_KEY = 'pay_bank_app'
const BTN = 'w-full py-3 rounded-[12px] text-[14px] font-black uppercase text-center'

// Chọn ngân hàng của khách + nút mở thẳng app đó. Chỉ trên điện thoại (máy tính không có app để mở).
// App autofill=0 chỉ mở được app, không điền được gì → nhãn nút nói đúng như vậy.
export default function BankPayButtons({ amount, content }: { amount: number; content: string }) {
    const os = /Android/i.test(navigator.userAgent) ? 'android' : /iPhone|iPad|iPod/i.test(navigator.userAgent) ? 'ios' : null
    const [banks, setBanks] = useState<BankApp[]>([])
    const [appId, setAppId] = useState(() => readJSON<string>(BANK_KEY, ''))

    const [copied, setCopied] = useState(false)

    useEffect(() => {
        if (!os) return
        // Lỗi mạng / VietQR sập → không hiện 2 nút, vẫn còn QR và copy bên dưới.
        fetch(`https://api.vietqr.io/v2/${os}-app-deeplinks`)
            .then(r => r.json())
            .then(d => setBanks([...d.apps].sort((a: BankApp, b: BankApp) => b.autofill - a.autofill)))
            .catch(err => console.error('bank deeplinks', err))
    }, [os])

    if (!os) return null

    // Zalo tự hiện nút "Chuyển khoản" dưới tin có STK + số tiền + nội dung, và mở app ngân hàng điền đủ (cả bank không
    // hỗ trợ deep link như Vietcombank). Mẫu 3 dòng này đã thử trên máy thật, đổi thì phải thử lại.
    const shareZalo = async () => {
        const text = `${BANK_INFO.bank} ${BANK_INFO.accountNumber}\nSố tiền: ${amount}\nNội dung: ${content}`
        if (navigator.share) return navigator.share({ text }).catch(err => console.error('share', err))
        if (await copyText(text)) setCopied(true)
    }

    const bank = banks.find(b => b.appId === appId)
    const url = bank && bankPayUrl(bank, { account: BANK_INFO.accountNumber, bankCode: 'mb', amount, content })

    const options = (autofill: number) => banks.filter(b => b.autofill === autofill).map(b => <option key={b.appId} value={b.appId}>{b.appName}</option>)

    return (
        <div className="mt-3 flex flex-col gap-2">
            {banks.length > 0 && <>
                <div className="relative">
                    <select
                        aria-label="Ngân hàng của bạn"
                        value={bank ? appId : ''}
                        onChange={e => { setAppId(e.target.value); writeJSON(BANK_KEY, e.target.value) }}
                        className="w-full appearance-none rounded-[12px] border border-border/60 bg-surface-light text-text text-[13px] font-bold pl-3 pr-9 py-3"
                    >
                        <option value="" disabled>Chọn ngân hàng của bạn</option>
                        <optgroup label="Tự điền số tiền và nội dung">{options(1)}</optgroup>
                        <optgroup label="Chỉ mở app, tự nhập">{options(0)}</optgroup>
                    </select>
                    <ChevronDown size={16} className="absolute right-3 top-1/2 -translate-y-1/2 pointer-events-none text-text-dim" />
                </div>
                {url
                    ? <a href={url} className={`${BTN} bg-primary text-bg active:scale-[0.98] transition-all`}>{bank.autofill ? 'Thanh toán ngay' : 'Mở app ngân hàng'}</a>
                    : <span aria-disabled="true" className={`${BTN} bg-primary text-bg opacity-50`}>Thanh toán ngay</span>}
            </>}
            <button type="button" onClick={shareZalo} className={`${BTN} bg-[#0068ff] text-white active:scale-[0.98] transition-all`}>
                {copied ? 'Đã chép, dán vào Zalo' : 'Gửi qua Zalo'}
            </button>
            <p className="text-[11px] text-text-secondary text-center">Gửi vào Cloud của tôi, rồi bấm Chuyển khoản dưới tin nhắn</p>
        </div>
    )
}
