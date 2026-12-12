import { useEffect, useRef, useState } from 'react'
import { useLocation, useNavigate } from 'react-router-dom'
import { Bell, Menu, X } from 'lucide-react'
import { useAddress } from '../../contexts/AddressContext'
import { useAuth } from '../../contexts/AuthContext'
import { useHistory } from '../../contexts/HistoryContext'
import { useStats } from '../../contexts/StatsContext'
import { readStockStats } from '../../hooks/useRestockOverview'
import { useOnboardingProgress } from '../../hooks/useOnboardingProgress'
import { onboardingHintClass } from '../../utils/onboardingHint'
import { isInventoryProgressDone } from '../../utils/onboardingStorage'
import FocusMask from '../common/FocusMask'
import AnchoredPanel from '../common/AnchoredPanel'
import { ingredientDetailPath } from '../../utils/ingredients'
import WarehousePrepNotice, { RestockCount, restockCacheKey } from '../IngredientManagementPage/WarehousePrepNotice'
import PrepPinBar from '../common/PrepPinBar'
import SetupChecklistSheet from '../common/SetupChecklistSheet'
import { useSetupChecklist } from '../../utils/setupChecklist'
import AddressSwitcher from './AddressSwitcher'
import { NAV_SECTIONS, type NavItem } from '../../constants/navSections'
import { NAV_ICON_BTN, PILL_TONES } from '../../constants/navStyles'


// Nhật ký ↔ Báo cáo dùng chung khoảng ngày (useDateScope ghi nó trên URL): đi giữa hai trang này qua menu thì mang theo, khỏi về lại hôm nay.
const DATED = /^\/(history|report)(\/|$)/
const DATE_KEYS = ['scope', 'offset', 'start', 'end']
function carryDateParams(from: string, to: string, search: string) {
    if (!DATED.test(from) || !DATED.test(to)) return ''
    const src = new URLSearchParams(search)
    const out = new URLSearchParams()
    DATE_KEYS.forEach(k => { const v = src.get(k); if (v !== null) out.set(k, v) })
    const q = out.toString() // không dùng .size: Safari cũ chưa có
    return q ? `?${q}` : ''
}

// Hàng đầu của POS: ô địa chỉ (đổi tại chỗ) · chuông "Việc cần làm" · menu điều hướng.
export default function TopNav() {
    const { isGuest, isManager, isAdmin, isAnonymous } = useAuth()
    const { handleLoadHistory } = useHistory()
    const navigate = useNavigate()
    const { pathname, search } = useLocation()
    const { warehouseRole, addressId, selectedAddress } = useAddress()
    // Chuông trong một địa chỉ = việc của RIÊNG địa chỉ đó (bổ sung tồn kho); danh sách mọi chi nhánh chỉ ở /addresses (AddressNotice).
    // Chi nhánh thành viên kho chung không mua hàng → không có chuông.
    const canRestock = (isManager || isAdmin) && warehouseRole !== 'member' && warehouseRole !== 'pending'
    const [bellOpen, setBellOpen] = useState(false)
    const bellRef = useRef<HTMLButtonElement>(null)
    // Chuông theo trang: ở /pos chỉ "Bạn cần chuẩn bị" (hook soạn hàng chỉ được mount 1 chỗ); các trang khác chỉ "Cần bổ sung" (chủ/quản lý).
    const [prepCount, setPrepCount] = useState(0)
    const onPos = pathname === '/pos'
    // Menu gắn với trang nó được mở: đổi trang (kể cả nút Back của trình duyệt) là tự đóng, không cần effect.
    const [menuPath, setMenuPath] = useState<string | null>(null)
    const showMenu = menuPath === pathname
    const setShowMenu = (open: boolean) => setMenuPath(open ? pathname : null)
    useEffect(() => {
        if (!showMenu) return
        const esc = (e: KeyboardEvent) => { if (e.key === 'Escape') setMenuPath(null) }
        window.addEventListener('keydown', esc)
        return () => window.removeEventListener('keydown', esc)
    }, [showMenu])
    const { isOnline } = useStats() // offline: PrepPinBar không vẽ gì → đừng cho chuông mở sheet rỗng
    // Bước cuối (Tồn kho): xem xong kết luận kiểm kê (viewedLoss) → chuông sáng, trang tối như bước 1; sheet "Việc cần làm".
    const restock = useOnboardingProgress('restockProgress', { isGuest, addressId })
    const inventory = useOnboardingProgress('inventoryProgress', { isGuest, addressId })
    const restockStep = isGuest && !onPos && pathname.startsWith('/inventory') && isInventoryProgressDone(inventory) && inventory.viewedLoss && !restock.bought
    // bellOpen: mua xong (bought) nhưng chưa đóng sheet → bell + lớp tối còn tới khi đóng (rồi closeSheet đưa sang Báo cáo).
    // spotOpen: sheet được mở trong lúc đang ở bước này — chuông mở ngoài bước (xem tồn kho) thì không tối, không móm.
    const [spotOpen, setSpotOpen] = useState(false)
    const restockSpot = isGuest && !onPos && (restockStep || (bellOpen && spotOpen))
    const [restockCount, setRestockCount] = useState(0)
    // Ngoài /pos: số đã tính gần nhất trong hôm nay (sheet này hoặc /addresses ghi cache) — không tải gì thêm.
    const cached = canRestock && addressId ? readStockStats()[restockCacheKey(warehouseRole === 'hub', addressId, selectedAddress?.warehouse_group_id)]?.need ?? 0 : 0
    // Quán mới (Tạo quán) còn việc setup → chuông chỉ là checklist 2 việc (Kiểm kê, Tạo tài khoản), số = việc còn lại.
    const setupChecklist = useSetupChecklist(addressId, isAnonymous)
    const setup = isGuest ? null : setupChecklist
    const n = setup ? setup.remaining : onPos ? prepCount : restockSpot ? (restock.bought ? 0 : restockCount) : cached
    const prep = useOnboardingProgress('prepProgress', { isGuest, addressId })
    // spot: còn trong bước 1 (tới khi khách bấm ✓ chốt prep.done). Chuông nhấp nháy khi sheet đóng; lớp tối giữ nguyên cả lúc sheet mở.
    // `|| bellOpen`: lấy đủ hàng thì n về 0 nhưng chưa bấm ✓ — lớp tối chưa được tắt.
    const prepSpot = isGuest && onPos && !prep.done && (n > 0 || bellOpen)
    const spot = prepSpot || restockSpot
    // Khách dùng thử cũng có chuông trên /pos (y như người dùng thật) — chuông sáng nhịp guide tới khi lấy hàng xong.
    // Khách ngoài /pos: luôn có chuông như chủ quán 1 địa chỉ.
    const hasBell = !!setup || (onPos ? isOnline : isGuest || canRestock)
    const bellHint = spot && !bellOpen
    // Ngoài guide: /pos còn việc cần chuẩn bị, hoặc quán mới còn việc checklist (mọi trang) → chuông nhấp nháy nhịp calm.

    function go({ route, state }: NavItem) {
        setShowMenu(false)
        navigate(route + carryDateParams(pathname, route, search), { state })
        if (route.startsWith('/history')) handleLoadHistory()
    }

    const isActive = (i: NavItem) => i.route !== '/addresses' && (pathname === i.route || pathname.startsWith(i.route + '/') || (i.route === '/inventory/stocking' && (pathname === '/inventory/summary' || pathname === '/inventory/restock-summary')))
    // Nhóm hàng = từng section của NAV_SECTIONS (bỏ nhóm rỗng); giữa các nhóm là đường kẻ mảnh.
    const groups = NAV_SECTIONS
        .map(sec => sec.items.filter(i => (!i.manager || isManager || isAdmin) && !(i.noGuest && isGuest)))
        .filter(g => g.length > 0)

    return (
        <>
            {spot && <FocusMask target={bellRef} badge delay={restockSpot ? 800 : undefined} />}
            <AddressSwitcher />
            {hasBell && (
                <button ref={bellRef} type="button" aria-label="Việc cần làm" onClick={() => { setSpotOpen(restockStep); setBellOpen(true) }} className={`${NAV_ICON_BTN} ${bellHint ? onboardingHintClass(true) : onboardingHintClass((onPos || !!setup) && n > 0 && !bellOpen, 'calm')}`}>
                    <Bell size={19} className={n > 0 ? 'text-primary' : ''} />
                    {/* 1 chữ số: ô vuông 20×20 → tròn hẳn; ≥2 chữ số: giãn ngang thành viên thuốc */}
                    {n > 0 && (
                        <span className={`absolute -top-1.5 -right-1.5 h-5 ${n > 9 ? 'px-1.5' : 'w-5 pl-px'} rounded-full bg-primary text-white text-[11px] font-black flex items-center justify-center leading-none pt-px tabular-nums ring-2 ring-surface`}>{n}</span>
                    )}
                </button>
            )}
            <button type="button" aria-label="Menu" aria-expanded={showMenu} onClick={() => setShowMenu(!showMenu)} className={NAV_ICON_BTN}>
                {showMenu ? <X size={20} /> : <Menu size={20} />}
            </button>
            {showMenu && (
                <AnchoredPanel anchor='[aria-label="Menu"]' width={192} onClose={() => setShowMenu(false)}>
                    <nav className="min-h-0 overflow-y-auto p-1.5 flex flex-col">
                        {groups.map((g, gi) => (
                            <div key={gi} className={gi > 0 ? 'mt-1 pt-1 border-t border-border/40' : ''}>
                            {g.map(i => (
                            <button
                                key={i.label}
                                onClick={() => go(i)}
                                className={`relative flex w-full items-center gap-3 px-2.5 py-2.5 rounded-[12px] text-left active:bg-border/30 hover:bg-border/20 transition-colors ${isActive(i) ? 'bg-border/20' : ''}`}
                            >
                                {isActive(i) && <span className="absolute left-0 inset-y-2.5 w-[3px] rounded-full bg-primary" />}
                                <span className={`w-8 h-8 rounded-full flex items-center justify-center shrink-0 ${PILL_TONES[i.tone]}`}><i.icon size={16} /></span>
                                <span className="text-[12px] font-bold uppercase tracking-wider leading-tight text-text">{i.label}</span>
                            </button>
                            ))}
                            </div>
                        ))}
                    </nav>
                </AnchoredPanel>
            )}
            {restockStep && !bellOpen && addressId && <RestockCount addressId={addressId} onCount={setRestockCount} />}
            {setup && bellOpen && <SetupChecklistSheet setup={setup} onClose={() => setBellOpen(false)} />}
            {onPos && isOnline && <PrepPinBar bell={{ open: bellOpen && !setup, onClose: () => setBellOpen(false), onCount: setPrepCount }} />}
            {!setup && !onPos && bellOpen && (canRestock || isGuest) && (
                <WarehousePrepNotice
                    hint={restockSpot}
                    onClose={() => setBellOpen(false)}
                    onOpenIngredient={ing => { setBellOpen(false); navigate(ingredientDetailPath(ing)) }}
                />
            )}
        </>
    )
}
