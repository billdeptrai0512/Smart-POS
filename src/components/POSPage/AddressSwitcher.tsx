import { useMemo, useState } from 'react'
import { useLocation, useNavigate, useSearchParams } from 'react-router-dom'
import { Check, ChevronDown, Home, Layers, Search } from 'lucide-react'
import { useAddress } from '../../contexts/AddressContext'
import { useAddressStats } from '../../contexts/AddressStatsContext'
import { useCart } from '../../contexts/CartContext'
import { useConfirm } from '../../contexts/ConfirmContext'
import { useAuth } from '../../contexts/AuthContext'
import { useMonetizationEnabled } from '../../hooks/useEntitlement'
import { computeAccessGate } from '../../utils/subscriptionStatus'
import { mergeableBranches } from '../../utils/branchReport'
import AnchoredPanel from '../common/AnchoredPanel'
import type { Address } from '../../types/domain'

// Nút vuông 40px của hàng đầu bảng (không import được ICON_BTN của TopNav: TopNav import file này → vòng).
const SHEET_BTN = 'w-10 h-10 shrink-0 flex items-center justify-center rounded-[14px] bg-bg border border-border/60 active:bg-border/20'
const fold =(s: string) => s.normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/đ/g, 'd').toLowerCase()

// Ô địa chỉ trên thanh POS: chạm → danh sách địa chỉ, chọn là đổi ngay không qua /addresses.
// Đổi địa chỉ = POSProvider remount (RequireAddress key theo id) nên giỏ hàng đang dựng sẽ mất → hỏi trước.
export default function AddressSwitcher() {
    const { addresses, selectedAddress, setSelectedAddress } = useAddress()
    const { revenueMap, subscriptionRowsMap } = useAddressStats()
    const { enabled: monetization, loading: flagLoading } = useMonetizationEnabled()
    const { cart } = useCart()
    const confirm = useConfirm()
    const navigate = useNavigate()
    const { pathname } = useLocation()
    const [open, setOpen] = useState(false)
    const [q, setQ] = useState('')
    // Báo cáo gộp: chỉ ở /report, quản lý có ≥2 địa chỉ. ?gop=id,id trên URL; multi = đang tick chọn trong bảng.
    const { isStaff } = useAuth()
    const [params, setParams] = useSearchParams()
    // Giữ các query khác (ngày đang xem) khi bật/tắt gộp.
    const setGop = (ids: string[] | null) => setParams(p => { if (ids) p.set('gop', ids.join(',')); else p.delete('gop'); return p }, { replace: true })
    // Chi nhánh hết gói không được gộp (như không mở được báo cáo riêng của nó).
    const mergeIds = new Set(mergeableBranches(addresses, subscriptionRowsMap, monetization || flagLoading).map(a => a.id))
    // Gộp chỉ có nghĩa ở /report (các trang khác luôn theo 1 địa chỉ, dù ?gop còn trên URL).
    const canMerge = pathname.startsWith('/report') && !isStaff && addresses.length > 1
    const gop = canMerge ? params.get('gop')?.split(',').filter(id => mergeIds.has(id)) ?? [] : [] // id lạ / hết gói không tính, khớp trang Báo cáo
    const [multi, setMulti] = useState<string[] | null>(null)

    // Cùng thứ tự với /addresses: doanh thu hôm nay giảm dần.
    const sorted = useMemo(() => [...addresses].sort((a, b) => (revenueMap[b.id] || 0) - (revenueMap[a.id] || 0)), [addresses, revenueMap])
    const shown = q.trim() ? sorted.filter(a => fold(a.name).includes(fold(q.trim()))) : sorted

    async function pick(addr: Address) {
        if (multi) { if (!mergeIds.has(addr.id)) return; setMulti(m => m!.includes(addr.id) ? m!.filter(x => x !== addr.id) : [...m!, addr.id]); return }
        if (params.has('gop')) setGop(null) // chọn 1 địa chỉ = thoát báo cáo gộp
        if (addr.id === selectedAddress?.id) { setOpen(false); return }
        if (cart.length > 0 && !(await confirm({ title: `Đổi sang ${addr.name}?`, detail: 'Đơn đang chọn dở sẽ bị xoá.', confirmLabel: 'Đổi địa chỉ', danger: true }))) return
        setOpen(false)
        // Cùng cổng gói như /addresses (enter): sắp/đã hết hạn → trang gói của địa chỉ đó.
        const gate = !(monetization || flagLoading) ? 'ok' : computeAccessGate(subscriptionRowsMap[addr.id])
        if (gate === 'ok') {
            setSelectedAddress(addr)
            // trang chi tiết (≥3 đoạn: /inventory/stocking/x, /category/recipes/x…) gắn id địa chỉ cũ → lùi về danh sách cha
            const seg = pathname.split('/')
            if (seg.length > 3) navigate(seg.slice(0, 3).join('/'), { replace: true })
        } else navigate('/subscription', { state: { preselectAddressId: addr.id, from: '/pos', locked: gate === 'hard', skipTo: '/pos' } })
    }

    return (
        <>
            <button
                type="button"
                data-address-switcher
                onClick={addresses.length > 1 ? () => { setQ(''); setMulti(gop.length > 1 ? gop : null); setOpen(true) } : () => navigate('/addresses')}
                className="min-w-0 flex-1 h-10 px-3 flex items-center gap-2 rounded-[14px] bg-bg border border-border/60 active:bg-border/20 focus:outline-none focus-visible:ring-2 focus-visible:ring-primary/40"
            >
                <span className="flex-1 min-w-0 truncate text-left text-[13px] font-black uppercase tracking-wide text-success">{gop.length > 1 ? `Gộp ${gop.length} chi nhánh` : selectedAddress?.name}</span>
                <ChevronDown size={14} strokeWidth={3} className="shrink-0 text-text-secondary" />
            </button>
            {open && (
                <AnchoredPanel anchor="[data-address-switcher]" width={512} maxVh={80} onClose={() => setOpen(false)}>
                    {/* Hàng đầu: ô tìm kiếm · Home (về /addresses). Đóng = bấm ra ngoài / bấm lại ô địa chỉ. */}
                    <div className="shrink-0 flex items-center gap-2 p-3 border-b border-border/60">
                        <label className="flex-1 min-w-0 flex items-center gap-2 h-10 px-3 rounded-[14px] bg-bg border border-border/60">
                            <Search size={15} className="shrink-0 text-text-secondary" />
                            <input
                                value={q}
                                onChange={e => setQ(e.target.value)}
                                placeholder="Tìm địa chỉ"
                                className="flex-1 min-w-0 bg-transparent text-[14px] font-bold text-text placeholder:text-text-dim focus:outline-none"
                            />
                        </label>
                        {canMerge && (
                            <button type="button" aria-label="Gộp nhiều chi nhánh" onClick={() => setMulti(m => m ? null : [])} className={`${SHEET_BTN} ${multi ? 'text-primary border-primary/60' : 'text-text-secondary'}`}>
                                <Layers size={19} />
                            </button>
                        )}
                        {/* Chế độ chọn nhiều: nút Home nhường chỗ cho Tất cả / Bỏ chọn. */}
                        {multi ? (
                            <button type="button" onClick={() => setMulti(multi.length === mergeIds.size ? [] : [...mergeIds])} className="h-10 px-3 shrink-0 rounded-[14px] bg-bg border border-border/60 text-[13px] font-black uppercase text-text-secondary active:bg-border/20">
                                {multi.length === mergeIds.size ? 'Bỏ chọn' : 'Tất cả'}
                            </button>
                        ) : (
                            <button type="button" aria-label="Về trang địa chỉ" onClick={() => { setOpen(false); navigate('/addresses') }} className={`${SHEET_BTN} text-success`}>
                                <Home size={19} />
                            </button>
                        )}
                    </div>
                    <div className="min-h-0 overflow-y-auto p-3 flex flex-col gap-1.5">
                        {shown.map(a => {
                            const on = multi ? multi.includes(a.id) : a.id === selectedAddress?.id && gop.length < 2
                            const locked = !!multi && !mergeIds.has(a.id)
                            return (
                                <button
                                    key={a.id}
                                    type="button"
                                    onClick={() => pick(a)}
                                    className={`flex items-center gap-2 px-3 py-3 rounded-[14px] border text-left active:scale-[0.99] transition-all ${on ? 'bg-success/10 border-success/40' : 'bg-bg border-border/60'} ${locked ? 'opacity-40' : ''}`}
                                >
                                    <span className="flex-1 min-w-0 truncate text-[14px] font-black uppercase tracking-wide text-text">{a.name}</span>
                                    {locked && <span className="shrink-0 text-[11px] font-bold text-text-secondary">Hết gói</span>}
                                    {on && <Check size={16} strokeWidth={3} className="shrink-0 text-success" />}
                                </button>
                            )
                        })}
                        {shown.length === 0 && <span className="py-6 text-center text-[13px] font-bold text-text-secondary">Không có địa chỉ nào khớp</span>}
                    </div>
                    {multi && (
                        <div className="shrink-0 flex gap-2 p-3 border-t border-border/60">
                            <button type="button" disabled={multi.length < 2} onClick={() => { setOpen(false); setGop(multi) }} className="flex-1 h-10 rounded-[14px] bg-primary text-white text-[13px] font-black disabled:opacity-40">
                                Xem gộp {multi.length} chi nhánh
                            </button>
                        </div>
                    )}
                </AnchoredPanel>
            )}
        </>
    )
}
