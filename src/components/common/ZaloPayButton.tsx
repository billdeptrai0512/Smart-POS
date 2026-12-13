import { useState } from 'react'
import { BANK_INFO } from '../../constants/monetization'
import { copyText } from '../../utils/clipboard'

// Zalo tự hiện nút "Chuyển khoản" dưới tin có STK + số tiền + nội dung, và mở app ngân hàng điền đủ. Deep link VietQR
// không làm được (chỉ mở app trống). Mẫu 3 dòng này đã thử trên máy thật, đổi thì phải thử lại. Chỉ trên điện thoại.
export default function ZaloPayButton({ amount, content }: { amount: number; content: string }) {
    const [copied, setCopied] = useState(false)
    if (!/Android|iPhone|iPad|iPod/i.test(navigator.userAgent)) return null

    const share = async () => {
        const text = `${BANK_INFO.bank} ${BANK_INFO.accountNumber}\nSố tiền: ${amount}\nNội dung: ${content}`
        if (navigator.share) return navigator.share({ text }).catch(err => console.error('share', err))
        if (await copyText(text)) setCopied(true)
    }

    return (
        <div className="mt-3 flex flex-col gap-2">
            <button type="button" onClick={share} className="w-full py-3 rounded-[12px] text-[14px] font-black uppercase bg-[#0068ff] text-white active:scale-[0.98] transition-all">
                {copied ? 'Đã chép, dán vào Zalo' : 'Gửi qua Zalo'}
            </button>
            <p className="text-[11px] text-text-secondary text-center">Gửi vào Cloud của tôi, rồi bấm Chuyển khoản dưới tin nhắn</p>
        </div>
    )
}
