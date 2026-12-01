import { useState } from 'react'
import { Mail, Loader2, Check, X, Bell, MessageCircleQuestion, LogOut, User, LayoutDashboard, ChevronDown } from 'lucide-react'
import DatePicker, { type DateRange } from '../common/DatePicker'
import { formatIsoShort } from '../common/datePickerUtils'
import { addDaysVN, dateFullVN, dateStringVN, rangeDayCount } from '../../utils/dateVN'
import { useLocation } from 'react-router-dom'
import { NAV_ICON_BTN } from '../../constants/navStyles'
import { useAuth } from '../../contexts/AuthContext'
import { setMyEmail, setMyName } from '../../services/authService'
import AddressNotice from './AddressNotice'
import Delta from '../common/Delta'
import { deltaPct } from '../../utils/deltaPct'
import { formatVND } from '../../utils'
import { Dialog, ModalHeader } from '../common/ModalShell'
import type { Profile } from '../../types/domain'
import { errorMessage } from '../../utils/errorMessage'
import NavRow from '../common/NavRow'

interface Props {
    isStaff?: boolean
    isGuest?: boolean
    activeTab: string
    setActiveTab: (tab: string) => void
    profile?: Profile | null
    setError: (message: string) => void
    addressCount: number
    staffCount: number
    managerCount: number
    onSupportClick: () => void
    onSignOut: () => void
    onAdminClick?: () => void // chỉ admin mới truyền
    today: { cups: number; revenue: number; prevCups: number; prevRevenue: number; actual: number | null; prevActual: number } | null
    range: DateRange | null // null = hôm nay
    onRangeChange: (range: DateRange | null) => void
}

export default function AddressHeader({ isStaff, isGuest, activeTab, setActiveTab, profile, setError, addressCount, staffCount, managerCount, onSupportClick, onSignOut, onAdminClick, today, range, onRangeChange }: Props) {
    const showTabs = !isStaff && !isGuest;
    const [emailOpen, setEmailOpen] = useState(false)
    // ?reopen=<kho> (Back từ trang chi tiết nguyên liệu) → mở lại sheet; AddressNotice tự mở dòng kho đó.
    const { search } = useLocation()
    const [bellOpen, setBellOpen] = useState(() => new URLSearchParams(search).get('reopen') !== null)
    const [pending, setPending] = useState(0) // AddressNotice báo số kho còn việc (đọc cache ngay, rồi cập nhật nền)
    const email = profile?.email
    const actual = today?.actual ?? null

    const tabs = [
        { id: 'branches', label: 'Địa chỉ', count: addressCount },
        { id: 'staff', label: 'Nhân sự', count: managerCount + staffCount },
    ]

    return (
        <header className="shrink-0 pt-3 pb-3 bg-surface border-b border-border/60 shadow-[0_8px_30px_rgba(0,0,0,0.03)] relative z-20">
            {/* Hàng nav (cùng kiểu TopNav của POS): pill tên (→ tài khoản) · hỗ trợ · chuông · admin "Việc cần làm" */}
            <NavRow>
                {/* Bấm vào tên → modal Tài khoản (email + đăng xuất) */}
                <button
                    type="button"
                    aria-label="Tài khoản"
                    onClick={() => setEmailOpen(true)}
                    className="flex-1 min-w-0 h-10 px-3.5 flex items-center rounded-[14px] bg-bg border border-border/60 overflow-hidden text-left active:bg-border/20 focus:outline-none focus-visible:ring-2 focus-visible:ring-primary/40"
                >
                    <span className="text-[15px] font-black tracking-tight truncate text-text">{profile?.name || '...'}</span>
                    {showTabs && !email && <Mail size={16} className="ml-auto shrink-0 text-warning" aria-hidden />}
                </button>
                <button type="button" aria-label="Hỗ trợ / góp ý" onClick={onSupportClick} className={NAV_ICON_BTN}>
                    <MessageCircleQuestion size={19} />
                </button>
                {showTabs && (
                    <button type="button" aria-label="Việc cần làm" onClick={() => setBellOpen(true)} className={NAV_ICON_BTN}>
                        <Bell size={19} className={pending > 0 ? 'text-primary' : ''} />
                        {pending > 0 && (
                            <span className={`absolute -top-1.5 -right-1.5 h-5 ${pending > 9 ? 'px-1.5' : 'w-5 pl-px'} rounded-full bg-primary text-white text-[11px] font-black flex items-center justify-center leading-none pt-px tabular-nums ring-2 ring-surface`}>{pending}</span>
                        )}
                    </button>
                )}
                {onAdminClick && (
                    <button type="button" aria-label="Admin Dashboard" onClick={onAdminClick} className={NAV_ICON_BTN}>
                        <LayoutDashboard size={19} />
                    </button>
                )}
            </NavRow>

            {showTabs && (
                <>
                    {/* Tổng hôm nay — thẻ cùng kiểu "Nhật ký" của POS */}
                    <div className="px-4 lg:px-8 mt-3">
                        <div className="relative bg-bg rounded-[20px] p-3 sm:p-3.5 border border-border/60 shadow-sm flex flex-col gap-1">
                            <RangeRow range={range} onChange={onRangeChange} />
                            <Stat label="Bán:" value={today && `${today.cups.toLocaleString('vi-VN')} ly`} pct={today && deltaPct(today.cups, today.prevCups)} />
                            <Stat label="Doanh thu:" value={today && formatVND(today.revenue)} pct={today && deltaPct(today.revenue, today.prevRevenue)} />
                            <Stat label="Tổng thực thu:" value={actual != null ? formatVND(actual) : null} pct={actual != null && today ? deltaPct(actual, today.prevActual) : null} />
                        </div>
                    </div>
                    {/* Tab — cùng kiểu ReportViewFilter của trang Báo cáo */}
                    <div className="px-4 lg:px-8 mt-3">
                        <div className="bg-surface border border-border/60 rounded-[14px] p-1 shadow-sm flex gap-1">
                            {tabs.map(({ id, label, count }) => (
                                <button
                                    key={id}
                                    type="button"
                                    onClick={() => { setActiveTab(id); setError('') }}
                                    className={`flex-1 py-2 rounded-[10px] text-[11px] font-black uppercase tracking-wider transition-all duration-150 ${activeTab === id
                                        ? 'bg-primary text-bg shadow-sm'
                                        : 'text-text-secondary hover:text-text hover:bg-border/30'}`}
                                >
                                    <span className="tabular-nums">{count}</span> {label}
                                </button>
                            ))}
                        </div>
                    </div>
                </>
            )}

            {showTabs && <AddressNotice bell={{ open: bellOpen, onClose: () => setBellOpen(false), onCount: setPending }} />}
            {emailOpen && <AccountModal name={profile?.name} email={email} canEdit={showTabs} onSignOut={onSignOut} onClose={() => setEmailOpen(false)} />}
        </header>
    )
}

// value null = chưa có số (lần tải đầu) → "—", không hiện "0".
function Stat({ label, value, pct }: { label: string; value: string | null; pct: number | null }) {
    return (
        <div className="flex items-baseline gap-1.5 text-sm whitespace-nowrap">
            <span className="text-text-secondary">{label}</span>
            <span className="text-text">{value ?? '—'}</span>
            <Delta pct={pct} />
        </div>
    )
}

const INLINE_BTN = 'w-9 h-9 flex items-center justify-center rounded-[10px] disabled:opacity-50' // nút icon trong ô email

// Modal Tài khoản: họ tên + email (chỉ quản lý — RPC set_my_name / set_my_email) + Đăng xuất (mọi vai trò).
// Đăng ký không hỏi họ tên nên đổi ở đây; email là đường duy nhất để đặt lại mật khẩu (tài khoản cũ email NULL khai bổ sung).
function AccountModal({ name, email, canEdit, onSignOut, onClose }: { name?: string | null; email?: string | null; canEdit: boolean; onSignOut: () => void; onClose: () => void }) {
    return (
        <Dialog onClose={onClose} panelClassName="w-full max-w-sm mx-4 bg-surface border border-border/60 rounded-[24px] shadow-2xl overflow-hidden">
            <ModalHeader icon={User} title="Tài khoản" onClose={onClose} />
            <div className="p-5 flex flex-col gap-4">
                {canEdit && (
                    <>
                        <InlineField icon={User} label="Họ và tên" placeholder="Họ và tên" current={name || ''} save={setMyName} />
                        <InlineField icon={Mail} label="Email" type="email" placeholder="Email (dùng để đặt lại mật khẩu)" current={email || ''} save={setMyEmail} />
                        <div className="h-px bg-border/60" />
                    </>
                )}
                <button
                    type="button"
                    onClick={onSignOut}
                    className="w-full py-3 rounded-[14px] bg-bg border border-border/60 text-text-secondary font-bold text-sm hover:bg-surface-light hover:text-danger transition-colors flex items-center justify-center gap-2"
                >
                    <LogOut size={15} className="-scale-x-100" /> Đăng xuất
                </button>
            </div>
        </Dialog>
    )
}

// Ô sửa tại chỗ: Hủy/Lưu nằm trong ô, chỉ hiện khi giá trị đã đổi (✕ trả về giá trị cũ, ✓ lưu).
function InlineField({ icon: Icon, label, type = 'text', placeholder, current, save }: {
    icon: typeof User; label: string; type?: string; placeholder: string; current: string; save: (value: string) => Promise<string>
}) {
    const { refreshProfile } = useAuth()
    const [value, setValue] = useState(current)
    const [busy, setBusy] = useState(false)
    const [err, setErr] = useState('')
    const changed = value.trim() !== current

    async function handleSave() {
        if (!changed || !value.trim() || busy) return
        setBusy(true)
        setErr('')
        try {
            setValue(await save(value.trim())) // server trả giá trị đã chuẩn hoá (email viết thường)
            await refreshProfile()
        } catch (e) {
            setErr(errorMessage(e, `Không lưu được ${label.toLowerCase()}`))
        } finally {
            setBusy(false)
        }
    }

    return (
        <>
            <div className="relative">
                <Icon size={17} className="absolute left-4 top-1/2 -translate-y-1/2 text-text-secondary pointer-events-none" aria-hidden />
                <input
                    type={type}
                    aria-label={label}
                    placeholder={placeholder}
                    value={value}
                    onChange={e => setValue(e.target.value)}
                    onKeyDown={e => { if (e.key === 'Enter') handleSave() }}
                    disabled={busy}
                    className={`w-full pl-11 ${changed ? 'pr-[88px]' : 'pr-4'} py-3 rounded-[12px] bg-bg border border-border/60 text-text text-sm font-medium focus:outline-none focus:ring-2 focus:ring-primary/40 focus:border-primary disabled:opacity-50`}
                />
                {changed && (
                    <div className="absolute right-1.5 top-1/2 -translate-y-1/2 flex gap-1">
                        <button type="button" aria-label="Hủy thay đổi" disabled={busy} onClick={() => { setValue(current); setErr('') }} className={`${INLINE_BTN} text-text-secondary hover:bg-surface-light`}>
                            <X size={16} />
                        </button>
                        <button type="button" aria-label={`Lưu ${label.toLowerCase()}`} disabled={busy || !value.trim()} onClick={handleSave} className={`${INLINE_BTN} bg-primary text-bg hover:bg-primary/90`}>
                            {busy ? <Loader2 size={16} className="animate-spin" /> : <Check size={16} />}
                        </button>
                    </div>
                )}
            </div>
            {err && <p className="text-danger text-xs font-medium px-1">{err}</p>}
        </>
    )
}

const MAX_RANGE_DAYS = 92 // lùi tối đa ~3 tháng từ hôm nay

// Tên kỳ khi đang chạy dở: "Tuần này" (Thứ 2 → hôm nay) / "Tháng này" (mùng 1 → hôm nay); khác → null, hiện ngày.
function periodName({ startISO, endISO }: DateRange, todayISO: string) {
    if (endISO !== todayISO) return null
    if (new Date(`${startISO}T00:00:00Z`).getUTCDay() === 1 && rangeDayCount(startISO, endISO) <= 7) return 'Tuần này'
    if (startISO.endsWith('-01') && startISO.slice(0, 7) === todayISO.slice(0, 7)) return 'Tháng này'
    return null
}

// "Ngày 16 → 22 tháng 11" (cùng tháng) / "Ngày 28/10 → 03/11" (khác tháng) / "Ngày 16 tháng 11" (1 ngày).
function rangeLabel({ startISO, endISO }: DateRange) {
    const [, sm, sd] = startISO.split('-').map(Number), [, em, ed] = endISO.split('-').map(Number)
    if (startISO === endISO) return `Ngày ${sd} tháng ${sm}`
    return sm === em ? `Ngày ${sd} → ${ed} tháng ${sm}` : `Ngày ${formatIsoShort(startISO)} → ${formatIsoShort(endISO)}`
}

// Dòng tiêu đề thẻ tổng: bấm cả dòng (chevron ở mép phải) mở lịch chọn khoảng ngày — cùng DatePicker range của Nhật ký / Dòng tiền.
// null = hôm nay (dùng số live có sẵn); chọn đúng 1 ngày hôm nay cũng quy về null.
function RangeRow({ range, onChange }: { range: DateRange | null; onChange: (range: DateRange | null) => void }) {
    const todayISO = dateStringVN()
    const set = (r: DateRange) => onChange(r.startISO === todayISO && r.endISO === todayISO ? null : r)
    const title = !range ? `Hôm nay, ${dateFullVN()}` : periodName(range, todayISO) ?? rangeLabel(range)
    return (
        <div className="relative z-30 pb-2 mb-1 border-b border-border/60">
            <DatePicker
                range
                className="w-full"
                align="end"
                max={todayISO}
                min={dateStringVN(addDaysVN(undefined, -MAX_RANGE_DAYS))} // khoảng dài = tải 2 kỳ dữ liệu thực thu của mọi địa chỉ
                value={range ?? { startISO: todayISO, endISO: todayISO }}
                onChange={set}
                onPresetSelect={p => set({ startISO: p.startISO, endISO: p.endISO > todayISO ? todayISO : p.endISO })} // "Tuần/Tháng này" kết thúc ở tương lai → cắt về hôm nay
                trigger={(_, toggle) => (
                    <button type="button" onClick={toggle} className="w-full flex items-center gap-2 cursor-pointer rounded text-left focus:outline-none focus-visible:ring-2 focus-visible:ring-primary/40">
                        <span className="truncate text-sm font-bold uppercase text-text">{title}</span>
                        <ChevronDown size={16} className="ml-auto shrink-0 text-text-secondary" aria-hidden />
                    </button>
                )}
            />
        </div>
    )
}
