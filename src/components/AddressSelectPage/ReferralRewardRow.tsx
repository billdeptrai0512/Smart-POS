import { useState } from 'react'
import { ChevronDown, ChevronUp, Loader2 } from 'lucide-react'
import { useAddress } from '../../contexts/AddressContext'
import { useAddressStats } from '../../contexts/AddressStatsContext'
import { redeemReferralReward } from '../../services/subscriptionService'
import { SECTION_BAND } from '../common/NoticeSheet'
import { computeSubscriptionStatus } from '../../utils/subscriptionStatus'
import { dateFullVN, parseDayVN } from '../../utils/dateVN'
import { errorMessage } from '../../utils/errorMessage'

// Dòng thường trong "Việc cần làm": bạn được mời đã trả tiền → có thưởng +1 tháng chờ. Bấm xổ danh sách địa chỉ,
// chọn 1 địa chỉ để cộng tháng (use_referral_reward, 20261223). Không có thưởng chờ thì không render.
export default function ReferralRewardRow({ pending }: { pending: number }) {
    const { addresses } = useAddress()
    const { subscriptionRowsMap, refreshSubscriptionStatuses } = useAddressStats()
    const [open, setOpen] = useState(false)
    const [busyId, setBusyId] = useState<string | null>(null)
    const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null)

    async function apply(id: string, name: string) {
        setBusyId(id)
        setMsg(null)
        try {
            const validTo = await redeemReferralReward(id)
            setMsg({ ok: true, text: `Đã cộng 1 tháng cho ${name}, dùng đến ${dateFullVN(parseDayVN(validTo))}` })
        } catch (error) {
            setMsg({ ok: false, text: errorMessage(error, 'Không cộng được, thử lại sau') })
            setBusyId(null)
            return
        }
        await refreshSubscriptionStatuses() // ngoài try: tải lại hỏng thì tháng vẫn đã cộng, không được báo lỗi
        setBusyId(null)
    }

    // Địa chỉ gấp nhất lên đầu: đã hết hạn trước, rồi ít ngày còn lại nhất.
    const rows = addresses
        .map(a => ({ a, s: computeSubscriptionStatus(subscriptionRowsMap[a.id]) }))
        .sort((x, y) => (x.s.status === 'none' ? -1 : x.s.daysLeft ?? 0) - (y.s.status === 'none' ? -1 : y.s.daysLeft ?? 0))

    // Vừa dùng hết thưởng cuối: vẫn giữ dòng kết quả cho tới khi đóng sheet.
    if (pending === 0 && !msg) return null

    return (
        <div>
            <button type="button" onClick={() => setOpen(o => !o)} aria-expanded={open} className={`${SECTION_BAND} border-b border-border/40 text-text`}>
                <span className="shrink-0 w-2 h-2 rounded-full bg-current text-warning" />
                <span className="flex-1 min-w-0 truncate">Thưởng giới thiệu</span>
                <span className="shrink-0 tabular-nums text-warning">{pending > 0 ? `+${pending} tháng` : 'Đã cộng'}</span>
                {open ? <ChevronUp size={16} /> : <ChevronDown size={16} />}
            </button>
            {open && (
                <div className="ml-1.5 my-2 pl-3.5 border-l-2 border-primary/50">
                    {pending > 0 && <p className="py-2 text-[12px] text-text-secondary">Chọn chi nhánh để cộng 1 tháng</p>}
                    {pending > 0 && rows.map(({ a, s }) => (
                        <button key={a.id} type="button" disabled={busyId !== null} onClick={() => apply(a.id, a.name)}
                            className="w-full flex items-center gap-2 py-3 text-left border-b border-border/30 last:border-0 active:bg-border/20 disabled:opacity-60">
                            <span className="flex-1 min-w-0 truncate text-[13px] font-bold text-text">{a.name}</span>
                            <span className="shrink-0 text-[12px] text-text-secondary">{s.status === 'none' ? 'hết hạn' : `còn ${s.daysLeft} ngày`}</span>
                            {busyId === a.id && <Loader2 size={14} className="shrink-0 animate-spin" />}
                        </button>
                    ))}
                    {msg && <p className={`py-2 text-[12px] ${msg.ok ? 'text-success' : 'text-danger'}`}>{msg.text}</p>}
                </div>
            )}
        </div>
    )
}
