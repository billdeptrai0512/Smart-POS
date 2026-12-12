import { useState, type ReactNode } from 'react'
import { Loader2, CircleAlert, Check, X, Bell, MessageCircleQuestion, LogOut, User, LayoutDashboard, ChevronDown } from 'lucide-react'
import DatePicker, { type DateRange } from '../common/DatePicker'
import { formatIsoShort } from '../common/datePickerUtils'
import { addDaysVN, dateStringVN, rangeDayCount } from '../../utils/dateVN'
import { useLocation } from 'react-router-dom'
import { NAV_ICON_BTN } from '../../constants/navStyles'
import { useAuth } from '../../contexts/AuthContext'
import { setMyEmail, setMyName, updateOwnPassword } from '../../services/authService'
import FloatingLabelInput from '../common/FloatingLabelInput'
import PasswordInput from '../common/PasswordInput'
import PasswordChecklist from '../common/PasswordChecklist'
import { isStrongPassword } from '../../utils/password'
import AddressNotice from './AddressNotice'
import SetupChecklistSheet from '../common/SetupChecklistSheet'
import { useSetupChecklist } from '../../utils/setupChecklist'
import { useAddress } from '../../contexts/AddressContext'
import Delta from '../common/Delta'
import { deltaPct } from '../../utils/deltaPct'
import { formatVND } from '../../utils'
import { Dialog } from '../common/ModalShell'
import type { Profile } from '../../types/domain'
import { errorMessage } from '../../utils/errorMessage'
import NavRow from '../common/NavRow'

interface Props {
    isStaff?: boolean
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

export default function AddressHeader({ isStaff, activeTab, setActiveTab, profile, setError, addressCount, staffCount, managerCount, onSupportClick, onSignOut, onAdminClick, today, range, onRangeChange }: Props) {
    const showTabs = !isStaff;
    const [emailOpen, setEmailOpen] = useState(false)
    // ?reopen=<kho> (Back từ trang chi tiết nguyên liệu) → mở lại sheet; AddressNotice tự mở dòng kho đó.
    const { search } = useLocation()
    const [bellOpen, setBellOpen] = useState(() => new URLSearchParams(search).get('reopen') !== null)
    const [pendingKho, setPending] = useState(0) // AddressNotice báo số kho còn việc (đọc cache ngay, rồi cập nhật nền)
    const { isAnonymous } = useAuth()
    // Quán mới (chủ chỉ có 1 địa chỉ) còn việc setup → chuông là checklist như TopNav; bấm việc thì chọn quán đó rồi mới đi.
    const { addresses, setSelectedAddress } = useAddress()
    const only = addresses.length === 1 ? addresses[0] : null
    const setup = useSetupChecklist(only?.id, isAnonymous && !!only)
    const pending = setup ? setup.remaining : pendingKho + (isAnonymous ? 1 : 0) // +1: dòng "Lưu tài khoản" đầu sheet (NoticeSheet)
    const email = profile?.email
    const actual = today?.actual ?? null

    const tabs = [
        { id: 'branches', label: 'Địa chỉ', count: addressCount },
        { id: 'staff', label: 'Nhân sự', count: managerCount + staffCount },
    ]

    return (
        <header className="shrink-0 pt-3 pb-3 bg-surface border-b border-border/60 shadow-[0_8px_30px_rgba(0,0,0,0.03)] relative z-20">
            {/* Hàng nav (cùng kiểu TopNav của POS): pill tên (→ tài khoản) · chuông · hỗ trợ · admin "Việc cần làm" */}
            <NavRow>
                {/* Nút icon người (bên trái, tách khỏi ô tên) + ô tên — cả hai mở modal Tài khoản (email + đăng xuất).
                    Xanh dương (info) để không trùng cam của chuông và xanh lục của delta. */}
                <button type="button" aria-label="Tài khoản" onClick={() => setEmailOpen(true)} className={NAV_ICON_BTN}>
                    <User size={19} className="text-info" />
                </button>
                {/* Quản lý: ô giữa là bộ chọn ngày của thẻ tổng; nhân viên/khách: tên. */}
                {showTabs ? <RangeRow range={range} onChange={onRangeChange} /> : <button
                    type="button"
                    aria-label="Tài khoản"
                    onClick={() => setEmailOpen(true)}
                    className="flex-1 min-w-0 h-10 px-3.5 flex items-center rounded-[14px] bg-bg border border-border/60 overflow-hidden text-left active:bg-border/20 focus:outline-none focus-visible:ring-2 focus-visible:ring-primary/40"
                >
                    <span className="text-[15px] font-black tracking-tight truncate text-text">{profile?.name || '...'}</span>
                </button>}
                {showTabs && (
                    <button type="button" aria-label="Việc cần làm" onClick={() => setBellOpen(true)} className={NAV_ICON_BTN}>
                        <Bell size={19} className={pending > 0 ? 'text-primary' : ''} />
                        {pending > 0 && (
                            <span className={`absolute -top-1.5 -right-1.5 h-5 ${pending > 9 ? 'px-1.5' : 'w-5 pl-px'} rounded-full bg-primary text-white text-[11px] font-black flex items-center justify-center leading-none pt-px tabular-nums ring-2 ring-surface`}>{pending}</span>
                        )}
                    </button>
                )}
                <button type="button" aria-label="Hỗ trợ / góp ý" onClick={onSupportClick} className={NAV_ICON_BTN}>
                    <MessageCircleQuestion size={19} />
                </button>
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

            {showTabs && <AddressNotice bell={{ open: bellOpen && !setup, onClose: () => setBellOpen(false), onCount: setPending }} />}
            {showTabs && setup && bellOpen && only && <SetupChecklistSheet setup={setup} onClose={() => setBellOpen(false)} beforeGo={() => setSelectedAddress(only)} />}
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

// Modal Tài khoản: họ tên + mật khẩu + email (chỉ quản lý — RPC set_my_name / set_my_email, auth.updateUser) + Đăng xuất (mọi vai trò).
// Đăng ký không hỏi họ tên nên đổi ở đây; email là đường duy nhất để đặt lại mật khẩu (tài khoản cũ email NULL khai bổ sung).
// Edit mode: sửa bất kỳ ô nào → hàng Hủy / Lưu thế chỗ nút Đăng xuất; Lưu ghi mọi ô đã đổi.
// Mật khẩu: cặp ô "Mật khẩu mới / Nhập lại" + checklist như trang Quên mật khẩu; ô nhập lại chỉ hiện khi đã gõ.
// ponytail: đổi mật khẩu không hỏi mật khẩu cũ (session đang đăng nhập là đủ, như Supabase mặc định); cần thì bật "Secure password change".
type FieldKey = 'name' | 'email' | 'password'
function AccountModal({ name, email, canEdit, onSignOut, onClose }: { name?: string | null; email?: string | null; canEdit: boolean; onSignOut: () => void; onClose: () => void }) {
    const { refreshProfile } = useAuth()
    const [nameV, setNameV] = useState(name || '')
    const [emailV, setEmailV] = useState(email || '')
    const [password, setPassword] = useState('')
    const [confirm, setConfirm] = useState('')
    const [busy, setBusy] = useState(false)
    const [errs, setErrs] = useState<Partial<Record<FieldKey, string>>>({})
    const [savedPassword, setSavedPassword] = useState(false)

    const nameDirty = nameV.trim() !== (name || '')
    const emailDirty = emailV.trim() !== (email || '')
    const dirty = nameDirty || emailDirty || !!password
    const valid = !!nameV.trim() && (!emailDirty || !!emailV.trim()) && (!password || (isStrongPassword(password) && password === confirm))

    function reset() {
        setNameV(name || '')
        setEmailV(email || '')
        setPassword('')
        setConfirm('')
        setErrs({})
    }

    // Lưu lần lượt từng ô đã đổi; ô lỗi giữ nguyên giá trị đang gõ, ô thành công về trạng thái sạch.
    async function save() {
        if (!dirty || !valid || busy) return
        setBusy(true)
        const next: typeof errs = {}
        if (nameDirty) await setMyName(nameV.trim()).then(setNameV, e => { next.name = errorMessage(e, 'Không lưu được họ và tên') })
        if (emailDirty) await setMyEmail(emailV.trim()).then(setEmailV, e => { next.email = errorMessage(e, 'Không lưu được email') }) // server trả email đã viết thường
        if (password) {
            await updateOwnPassword(password).then(() => { setPassword(''); setConfirm(''); setSavedPassword(true) }, e => { next.password = errorMessage(e, 'Không đổi được mật khẩu') })
        }
        if (nameDirty || emailDirty) await refreshProfile().catch(() => {})
        setErrs(next)
        setBusy(false)
    }

    const edit = (key: FieldKey, set: (v: string) => void) => ({
        disabled: busy,
        'aria-invalid': !!errs[key],
        onChange: (e: { target: { value: string } }) => { set(e.target.value); setErrs(({ [key]: _, ...rest }) => rest); if (key === 'password') setSavedPassword(false) },
        onKeyDown: (e: { key: string }) => { if (e.key === 'Enter') save() },
    })
    const errLine = (key: FieldKey) => errs[key] && <HintLine className="text-danger font-medium">{errs[key]}</HintLine>

    return (
        <Dialog onClose={onClose} panelClassName="w-full max-w-sm mx-4 bg-surface border border-border/60 rounded-[24px] shadow-2xl overflow-hidden">
            {/* Cùng kiểu header "Điều hướng" (TopNav) / NoticeSheet: ô vuông 40px hai bên, tiêu đề in hoa ở giữa. */}
            <div className="flex items-center justify-between gap-2 px-5 pt-5 pb-4 border-b border-border/40">
                <span className={NAV_ICON_BTN}><User size={19} className="text-info" /></span>
                <p className="flex-1 min-w-0 truncate text-center text-text font-black text-sm uppercase tracking-wide">Tài khoản</p>
                <button type="button" aria-label="Đóng" onClick={onClose} className={NAV_ICON_BTN}><X size={19} /></button>
            </div>
            <div className="p-5 flex flex-col gap-4">
                {canEdit && (
                    <>
                        <div>
                            <FloatingLabelInput id="account-name" label="Họ và tên" autoComplete="name" value={nameV} {...edit('name', setNameV)} className="disabled:opacity-50" />
                            {errLine('name')}
                        </div>
                        <div>
                            <PasswordInput id="account-password" label="Mật khẩu mới" autoComplete="new-password" value={password} {...edit('password', setPassword)} />
                            {password ? (
                                <div className="mt-4">
                                    <PasswordInput id="account-confirm-password" label="Nhập lại mật khẩu" autoComplete="new-password" value={confirm} {...edit('password', setConfirm)} />
                                    <PasswordChecklist password={password} confirm={confirm} />
                                </div>
                            ) : savedPassword && <HintLine className="text-success"><Check size={12} className="shrink-0" />Đã đổi mật khẩu</HintLine>}
                            {errLine('password')}
                        </div>
                        <div>
                            <FloatingLabelInput id="account-email" label="Email" type="email" autoComplete="email" value={emailV} {...edit('email', setEmailV)} className="disabled:opacity-50" />
                            {errLine('email') || <HintLine><CircleAlert size={12} className="shrink-0" />Dùng để khôi phục mật khẩu</HintLine>}
                        </div>
                        <div className="h-px bg-border/60" />
                    </>
                )}
                {dirty ? (
                    <div className="flex gap-2">
                        <button type="button" disabled={busy} onClick={reset} className="flex-1 py-3 rounded-[14px] bg-bg border border-border/60 text-text-secondary font-bold text-sm disabled:opacity-50">
                            Hủy
                        </button>
                        <button type="button" disabled={!valid || busy} onClick={save} className="flex-1 py-3 rounded-[14px] bg-primary text-bg font-black text-sm flex items-center justify-center disabled:opacity-40">
                            {busy ? <Loader2 size={16} className="animate-spin" /> : 'Lưu'}
                        </button>
                    </div>
                ) : (
                    <button
                        type="button"
                        onClick={onSignOut}
                        className="w-full py-3 rounded-[14px] bg-bg border border-border/60 text-text-secondary font-bold text-sm hover:bg-surface-light hover:text-danger transition-colors flex items-center justify-center gap-2"
                    >
                        <LogOut size={15} className="-scale-x-100" /> Đăng xuất
                    </button>
                )}
            </div>
        </Dialog>
    )
}

// Dòng nhỏ dưới ô — cùng kiểu dòng (!) dưới ô email của trang đăng ký.
function HintLine({ className = 'text-text-secondary', children }: { className?: string; children: ReactNode }) {
    return <p className={`mt-1.5 flex items-center gap-1 text-[11px] ${className}`}>{children}</p>
}

const MAX_RANGE_DAYS = 92 // lùi tối đa ~3 tháng từ hôm nay

// Tên kỳ khi đang chạy dở: "Tuần này" (Thứ 2 → hôm nay) / "Tháng này" (mùng 1 → hôm nay); khác → null, hiện ngày.
function periodName({ startISO, endISO }: DateRange, todayISO: string) {
    if (endISO !== todayISO) return null
    if (new Date(`${startISO}T00:00:00Z`).getUTCDay() === 1 && rangeDayCount(startISO, endISO) <= 7) return 'Tuần này'
    if (startISO.endsWith('-01') && startISO.slice(0, 7) === todayISO.slice(0, 7)) return 'Tháng này'
    return null
}

// 1 ngày (kể cả hôm nay): "Thứ 6, 11/12/2026" / "Chủ nhật, 06/12/2026".
function dayLabel(iso: string) {
    const wd = new Date(`${iso}T00:00:00Z`).getUTCDay()
    const [y, m, d] = iso.split('-')
    return `${wd ? `Thứ ${wd + 1}` : 'Chủ nhật'}, ${d}/${m}/${y}`
}

// "Ngày 16 → 22 tháng 11" (cùng tháng) / "Ngày 28/10 → 03/11" (khác tháng).
function rangeLabel({ startISO, endISO }: DateRange) {
    const [, sm, sd] = startISO.split('-').map(Number), [, em, ed] = endISO.split('-').map(Number)
    return sm === em ? `Ngày ${sd} → ${ed} tháng ${sm}` : `Ngày ${formatIsoShort(startISO)} → ${formatIsoShort(endISO)}`
}

// Ô chọn kỳ ở hàng nav (thay ô tên): bấm cả ô (chevron ở mép phải) mở lịch chọn khoảng ngày — cùng DatePicker range của Nhật ký / Dòng tiền.
// null = hôm nay (dùng số live có sẵn); chọn đúng 1 ngày hôm nay cũng quy về null.
function RangeRow({ range, onChange }: { range: DateRange | null; onChange: (range: DateRange | null) => void }) {
    const todayISO = dateStringVN()
    const set = (r: DateRange) => onChange(r.startISO === todayISO && r.endISO === todayISO ? null : r)
    const day = range ?? { startISO: todayISO, endISO: todayISO }
    const title = day.startISO === day.endISO ? dayLabel(day.startISO) : periodName(day, todayISO) ?? rangeLabel(day)
    return (
        <div className="flex-1 min-w-0 relative z-30">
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
                    <button type="button" onClick={toggle} className="w-full h-10 px-3.5 flex items-center gap-2 cursor-pointer rounded-[14px] bg-bg border border-border/60 text-left active:bg-border/20 focus:outline-none focus-visible:ring-2 focus-visible:ring-primary/40">
                        <span className="truncate text-sm font-bold text-text">{title}</span>
                        <ChevronDown size={16} className="ml-auto shrink-0 text-text-secondary" aria-hidden />
                    </button>
                )}
            />
        </div>
    )
}
