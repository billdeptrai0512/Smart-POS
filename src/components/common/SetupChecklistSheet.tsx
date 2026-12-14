import { useEffect, useState, type CSSProperties } from 'react'
import { createPortal } from 'react-dom'
import { useNavigate } from 'react-router-dom'
import { Check, Gift } from 'lucide-react'
import NoticeSheet, { SECTION_BAND } from './NoticeSheet'
import SaveAccountModal from './SaveAccountModal'
import { markSetupStep, restartSetupGift, setSetupDemo, SETUP_DAYS, type useSetupChecklist } from '../../utils/setupChecklist'
import { supabase } from '../../lib/supabaseClient'
import { errorMessage } from '../../utils/errorMessage'
import { dateFullVN } from '../../utils/dateVN'

type Setup = NonNullable<ReturnType<typeof useSetupChecklist>>

// 36 mảnh pháo giấy bung từ hộp quà: góc rải đều + lệch, bán kính 110–230px, 2 đợt (đợt 2 trễ 250ms), rơi xuống ở cuối (keyframes gift-confetti).
const CONFETTI = Array.from({ length: 36 }, (_, k) => {
    const a = (k / 18) * Math.PI * 2 + (k % 7) * 0.13, r = 110 + ((k * 37) % 120)
    return { dx: Math.round(Math.cos(a) * r), dy: Math.round(Math.sin(a) * r), delay: k < 18 ? 0 : 250,
        color: ['bg-[#f8c577]', 'bg-warning', 'bg-white', 'bg-primary'][k % 4], round: k % 3 === 0 }
})
// Vàng của quà = vàng giá gói ở trang gia hạn (GOLD, SubscriptionPanel — trang đó lazy nên chép, không import).
// Giá trị quà = 1 tháng gói (88.888đ) — ghi số tiền cho dễ làm marketing.
const GIFT_VALUE = '88.888đ' // chữ in hoa sẽ thành 'Đ' → bọc normal-case khi đặt trong chữ uppercase
const GOLD = 'linear-gradient(135deg, #f8c577, #f59e0b, #d4882f, #b8732a)'

// Bảng chuông của quán mới — danh sách việc + nút Nhận quà (xem utils/setupChecklist.ts).
// beforeGo: /addresses chưa chọn quán → chọn trước khi sang trang của quán.
export default function SetupChecklistSheet({ setup, onClose, beforeGo }: { setup: Setup; onClose: () => void; beforeGo?: () => void }) {
    const navigate = useNavigate()
    const [saveOpen, setSaveOpen] = useState(false)
    const [claiming, setClaiming] = useState(false)
    const [claimed, setClaimed] = useState<string | null>(null) // ngày hết quà (YYYY-MM-DD) — có là đang mừng
    const [claimError, setClaimError] = useState('')
    // Thử luồng nhận quà (chỉ dev server): thêm ?quatest vào URL → bảng đủ việc, bấm chạy hiệu ứng rồi chuông về như quán thường; KHÔNG gọi server, tải lại trang để thử lại.
    const demo = import.meta.env.DEV && new URLSearchParams(window.location.search).has('quatest')
    const claim = async () => {
        setClaiming(true)
        setClaimError('')
        const { data, error } = demo ? await new Promise<{ data: string; error: null }>(r => setTimeout(() => r({ data: new Date(Date.now() + 33 * 864e5).toISOString().slice(0, 10), error: null }), 500))
            : await supabase.rpc('claim_setup_gift', { p_address_id: setup.addressId })
        setClaiming(false)
        // Máy khác / nhân viên khác nhận trước rồi → coi như xong, đóng bảng (đừng để kẹt nút báo lỗi).
        if (error?.message?.includes('đã nhận quà rồi')) return finish()
        if (error) return setClaimError(errorMessage(error, 'Không nhận được quà, thử lại sau'))
        setClaimed(typeof data === 'string' ? data : '') // màn mừng che cả trang, bấm Tiếp tục mới xong hẳn; '' = không rõ hạn → ẩn pill
    }
    // Lỡ quà → Chơi lại: server mở vòng 3 ngày mới; đồng bộ xong bảng tự về 0 ở các việc mỗi ngày.
    const retry = async () => {
        setClaiming(true)
        setClaimError('')
        const err = demo ? await new Promise<null>(r => setTimeout(() => { setSetupDemo('retried'); r(null) }, 500))
            : await restartSetupGift(setup.addressId)
        setClaiming(false)
        if (err !== null) setClaimError(err || 'Không chơi lại được, thử lại sau')
    }
    function finish() {
        if (demo) setSetupDemo('done') // thử: bảng biến mất như thật, không ghi gì
        else markSetupStep(setup.addressId, 'gift') // xong hẳn → chuông về như quán thường (chỉ còn bổ sung tồn kho)
        onClose()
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
    const ready = setup.tasksLeft === 0
    const pct = Math.round((doneN / totalN) * 100)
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
                Nhận xong: màn mừng phủ cả trang (hộp quà lớn nảy + pháo giấy) → Tiếp tục → bảng biến mất. */}
            {/* Lỡ (không còn đủ ngày): còn lượt → nút Chơi lại; hết lượt → dòng xám. */}
            {setup.missed ? (
                <button type="button" disabled={!setup.canRetry || claiming} onClick={retry}
                    className={`${SECTION_BAND} mt-2 justify-center ${setup.canRetry ? 'bg-primary text-white active:brightness-95' : 'bg-surface-light text-text-dim'}`}>
                    {claiming ? 'Đang mở lại…' : setup.canRetry ? 'Chơi lại' : <>Đã lỡ quà <span className="normal-case">{GIFT_VALUE}</span></>}
                </button>
            ) : <button type="button" disabled={!ready || claiming || claimed !== null} onClick={claim}
                className={`${SECTION_BAND} mt-2 relative justify-center transition-colors ${ready ? 'bg-primary text-white active:brightness-95' : 'bg-surface-light text-text-secondary'}`}>
                {!ready && <span className="absolute inset-y-0 left-0 bg-primary/30 transition-[width] duration-700" style={{ width: `${pct}%` }} />}
                <span className="relative">{claiming ? 'Đang nhận…' : <>Nhận <span className="normal-case">{GIFT_VALUE}</span></>}</span>
            </button>}
            {claimError && <p className="mt-2 text-[12px] text-danger">{claimError}</p>}
            {saveOpen && <SaveAccountModal onClose={() => setSaveOpen(false)} />}
            {claimed !== null && createPortal(
                <div className="fixed inset-0 z-[300] grid place-items-center bg-black/75 backdrop-blur-sm px-8 gift-fade">
                    <div className="relative flex flex-col items-center text-center">
                        {CONFETTI.map((c, k) => (
                            <span key={k} className={`gift-confetti absolute left-1/2 top-12 -ml-1.5 -mt-1.5 w-3 ${c.round ? 'h-3 rounded-full' : 'h-1.5 rounded-[2px]'} ${c.color}`}
                                style={{ '--dx': `${c.dx}px`, '--dy': `${c.dy}px`, animationDelay: `${c.delay}ms` } as CSSProperties} />
                        ))}
                        {/* Tia sáng vàng xoay chậm sau hộp quà — tách quà (vàng) khỏi nút bấm (cam). */}
                        <div className="gift-rays absolute left-1/2 top-12 -ml-32 -mt-32 w-64 h-64 rounded-full pointer-events-none"
                            style={{ background: 'repeating-conic-gradient(rgba(248,197,119,0.16) 0deg 10deg, transparent 10deg 30deg)', maskImage: 'radial-gradient(circle, black 30%, transparent 70%)' }} />
                        <div className="gift-pop relative w-24 h-24 rounded-full text-white grid place-items-center shadow-[0_0_56px_rgba(245,158,11,0.5)]" style={{ backgroundImage: GOLD }}>
                            <Gift size={48} strokeWidth={1.75} />
                        </div>
                        <p className="mt-6 text-[22px] font-black text-white uppercase tracking-wider">Đã nhận <span className="normal-case">{GIFT_VALUE}</span></p>
                        {/* Cùng pill hạn dùng của trang gia hạn (SubscriptionPanel). */}
                        {claimed && <span className="mt-3 px-2.5 py-1 rounded-full bg-text/10 text-[10px] font-bold uppercase tracking-wide text-text tabular-nums">
                            Sử dụng đến {dateFullVN(new Date(`${claimed}T12:00:00+07:00`))}
                        </span>}
                        <button type="button" onClick={finish}
                            className="mt-8 px-10 py-3.5 rounded-[14px] bg-primary text-white uppercase font-black text-sm active:scale-[0.98] transition">
                            Tiếp tục
                        </button>
                    </div>
                </div>,
                document.body,
            )}
        </NoticeSheet>
    )
}
