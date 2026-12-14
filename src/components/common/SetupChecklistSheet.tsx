import { useEffect, useState, type CSSProperties } from 'react'
import { useNavigate } from 'react-router-dom'
import { Check, Gift } from 'lucide-react'
import NoticeSheet, { SECTION_BAND } from './NoticeSheet'
import SaveAccountModal from './SaveAccountModal'
import { markSetupStep, SETUP_DAYS, type useSetupChecklist } from '../../utils/setupChecklist'
import { supabase } from '../../lib/supabaseClient'
import { errorMessage } from '../../utils/errorMessage'

type Setup = NonNullable<ReturnType<typeof useSetupChecklist>>

// Hướng bay của 12 mảnh pháo giấy (px, tính từ hộp quà) — vòng tròn, bán kính so le cho tự nhiên.
const CONFETTI = Array.from({ length: 12 }, (_, k) => {
    const a = (k / 12) * Math.PI * 2, r = k % 2 ? 56 : 80
    return [Math.round(Math.cos(a) * r), Math.round(Math.sin(a) * r)]
})

// Bảng chuông của quán mới — danh sách việc + nút Nhận quà (xem utils/setupChecklist.ts).
// beforeGo: /addresses chưa chọn quán → chọn trước khi sang trang của quán.
export default function SetupChecklistSheet({ setup, onClose, beforeGo }: { setup: Setup; onClose: () => void; beforeGo?: () => void }) {
    const navigate = useNavigate()
    const [saveOpen, setSaveOpen] = useState(false)
    const [claiming, setClaiming] = useState(false)
    const [claimed, setClaimed] = useState(false)
    const [claimError, setClaimError] = useState('')
    // Thử hiệu ứng nhận quà (chỉ dev server): thêm ?quatest vào URL → nút đầy sẵn, bấm chạy hiệu ứng, KHÔNG gọi server, không ghi đã nhận.
    const demo = import.meta.env.DEV && new URLSearchParams(window.location.search).has('quatest')
    const claim = async () => {
        setClaiming(true)
        setClaimError('')
        const { error } = demo ? await new Promise<{ error: null }>(r => setTimeout(() => r({ error: null }), 500))
            : await supabase.rpc('claim_setup_gift', { p_address_id: setup.addressId })
        setClaiming(false)
        if (error) return setClaimError(errorMessage(error, 'Không nhận được quà, thử lại sau'))
        setClaimed(true) // hiệu ứng chạy xong mới đóng
        setTimeout(() => {
            if (demo) return setClaimed(false) // bấm lại thử tiếp
            markSetupStep(setup.addressId, 'gift') // xong hẳn → chuông về như quán thường
            onClose()
        }, 2200)
    }
    // Trang được lazy-load (App.tsx), lần đầu vào phải tải chunk; chuyển trang chạy trong transition nên trang CŨ đứng yên
    // tới khi chunk về → bấm việc thấy khựng. Mở bảng là tải sẵn các trang của việc cần làm (cùng specifier → dùng lại module).
    useEffect(() => {
        void import('../../pages/RecipeMenuPage'); void import('../../pages/IngredientManagementPage')
        void import('../../pages/POSPage'); void import('../../pages/DailyReportPage')
    }, [])
    const goTo = (path: string) => { onClose(); beforeGo?.(); navigate(path) }
    const D = SETUP_DAYS
    // Mỗi việc: dòng tiêu đề (x/y) + các mục con thụt vào viền trái — cùng khuôn danh sách kho (AddressNotice).
    // Bấm mục con → sang trang làm việc đó. Việc mỗi ngày (today = đã làm hôm nay chưa) hiện 3 ô Ngày 1·2·3 của dùng thử.
    const rows: { label: string; daily?: boolean; items: { hint: string; n: number; of: number; today?: boolean; go: () => void }[] }[] = [
        { label: 'Tạo tài khoản', items: [
            { hint: 'Lưu tên đăng nhập', n: +setup.account, of: 1, go: () => setSaveOpen(true) },
            { hint: 'Lưu mật khẩu', n: +setup.account, of: 1, go: () => setSaveOpen(true) },
            { hint: 'Lưu email', n: +setup.account, of: 1, go: () => setSaveOpen(true) },
        ] },
        { label: 'Tạo thực đơn mới', items: [
            { hint: 'Thêm 1 món', n: +setup.product, of: 1, go: () => goTo('/category/recipes') },
        ] },
        { label: 'Tạo nguyên liệu mới', items: [
            { hint: 'Thêm 1 nguyên liệu', n: +setup.ingredient, of: 1, go: () => goTo('/inventory/stocking') },
            { hint: 'Nhập kho mới', n: +setup.restock, of: 1, go: () => goTo('/inventory/stocking') },
        ] },
        { label: 'Kiểm kê tồn kho', items: [
            { hint: 'Đếm tồn kho', n: +setup.warehouse, of: 1, go: () => goTo('/inventory/warehouse') },
            { hint: 'Đếm tồn quầy', n: Math.min(setup.counterDays, D), of: D, today: setup.doneToday.counter, go: () => goTo('/inventory/management') },
        ] },
        { label: 'Bán đơn', daily: true, items: [
            { hint: 'Tạo 1 đơn', n: Math.min(setup.orderDays, D), of: D, today: setup.doneToday.order, go: () => goTo('/pos') },
        ] },
        { label: 'Nhập thực thu', daily: true, items: [
            { hint: 'Nhập tiền mặt', n: Math.min(setup.cashInDays, D), of: D, today: setup.doneToday.cashIn, go: () => goTo('/report/cashflow') },
            { hint: 'Nhập chuyển khoản', n: Math.min(setup.transferInDays, D), of: D, today: setup.doneToday.transferIn, go: () => goTo('/report/cashflow') },
        ] },
    ]
    const sum = (r: typeof rows[number]) => r.items.reduce((a, it) => [a[0] + it.n, a[1] + it.of], [0, 0])
    // Số x/y chỉ ở dòng tiêu đề mỗi việc (đỏ chưa làm, cam dở dang, xanh xong); mục con xong thì chỉ có ✓ xanh.
    const tone = (n: number, of: number) => n >= of ? 'text-success' : n > 0 ? 'text-warning' : 'text-danger'
    // Tiến độ thanh quà = mục con đã làm / tổng (việc mỗi ngày tính từng ngày). Đầy = đủ 6 việc.
    const [doneN, totalN] = rows.map(sum).reduce((a, [n, of]) => [a[0] + n, a[1] + of], [0, 0])
    const ready = demo || setup.tasksLeft === 0
    const pct = Math.round((doneN / totalN) * 100)
    // Hộp quà hai bên chữ: đủ việc thì lắc lư mời bấm; nhận xong nảy + bắn pháo giấy.
    const giftIcon = (
        <span className="relative">
            <Gift size={16} className={claimed ? 'gift-pop' : ready && !claiming ? 'gift-wiggle' : ''} />
            {claimed && CONFETTI.map(([dx, dy], k) => (
                <span key={k} className={`gift-confetti absolute left-1/2 top-1/2 -ml-1 -mt-1 w-2 h-2 rounded-[2px] ${['bg-primary', 'bg-warning', 'bg-white'][k % 3]}`}
                    style={{ '--dx': `${dx}px`, '--dy': `${dy}px` } as CSSProperties} />
            ))}
        </span>
    )
    return (
        <NoticeSheet
            icon={<span className="shrink-0 text-[12px] font-black text-primary tabular-nums">{rows.length - setup.tasksLeft}/{rows.length}</span>}
            title="Việc cần làm"
            onClose={onClose}
            hideAccountRow
        >
            <div className="-mt-1 flex flex-col">
                {rows.map((r, i) => {
                    const [n, of] = sum(r)
                    return (
                        // Mỗi việc là một khối: tiêu đề + mục con ngay dưới (không kẻ giữa) → đọc thành 1 cụm; đường kẻ nằm GIỮA các việc.
                        <div key={r.label} className={i > 0 ? 'border-t border-border/40' : ''}>
                            <div className={`${SECTION_BAND} pb-1.5 ${n >= of ? 'text-text-dim' : 'text-text'}`}>
                                <span className={`flex-1 min-w-0 truncate ${n >= of ? 'line-through' : ''}`}>
                                    {r.label}{r.daily && <span className="ml-1.5 text-[11px] font-bold text-text-dim normal-case">· mỗi ngày</span>}
                                </span>
                                <span className={`shrink-0 tabular-nums ${tone(n, of)}`}>{n}/{of}</span>
                            </div>
                            <div className="ml-1.5 mb-3 pl-3.5 border-l-2 border-primary/50">
                                {r.items.map(it => {
                                    const done = it.n >= it.of
                                    return (
                                        <button key={it.hint} type="button" disabled={done} onClick={it.go}
                                            className="w-full py-1.5 flex items-center gap-4 text-left active:scale-[0.99] transition">
                                            <span className={`flex-1 min-w-0 text-[13px] truncate ${done ? 'text-text-dim line-through' : 'text-text-secondary'}`}>{it.hint}</span>
                                            {/* Việc mỗi ngày: 3 ô ngày — ✓ xanh ngày đã làm, ô viền cam = hôm nay còn phải làm, ô mờ = ngày sau. */}
                                            {it.today !== undefined && !done ? Array.from({ length: it.of }, (_, k) => (
                                                <span key={k} className={`-ml-2.5 shrink-0 w-6 h-6 rounded-md grid place-items-center text-[11px] font-black tabular-nums ${
                                                    k < it.n ? 'bg-success/15 text-success' : k === it.n && !it.today ? 'border-2 border-primary text-primary' : 'bg-surface-light text-text-dim'}`}>
                                                    {k < it.n ? <Check size={14} /> : k + 1}
                                                </span>
                                            )) : done && <Check size={16} className="shrink-0 text-success" />}
                                        </button>
                                    )
                                })}
                            </div>
                        </div>
                    )
                })}
            </div>
            {/* Quà = thanh tiến độ: nền cam đầy dần theo việc đã làm; đầy (đủ 6 việc) → thành nút bấm nhận 1 tháng (nối sau dùng thử).
                Nhận xong: nền xanh, hộp quà nảy + pháo giấy, rồi đóng bảng. */}
            <button type="button" disabled={!ready || claiming || claimed} onClick={claim}
                className={`${SECTION_BAND} mt-2 relative justify-center transition-colors ${claimed ? 'bg-success text-white' : ready ? 'bg-primary text-white active:brightness-95' : 'bg-surface-light text-text-secondary'}`}>
                {!ready && <span className="absolute inset-y-0 left-0 bg-primary/30 transition-[width] duration-700" style={{ width: `${pct}%` }} />}
                {giftIcon}
                <span className="relative">{claimed ? 'Đã nhận 1 tháng' : claiming ? 'Đang nhận…' : 'Nhận quà'}</span>
                {giftIcon}
            </button>
            {claimError && <p className="mt-2 text-[12px] text-danger">{claimError}</p>}
            {saveOpen && <SaveAccountModal onClose={() => setSaveOpen(false)} />}
        </NoticeSheet>
    )
}
