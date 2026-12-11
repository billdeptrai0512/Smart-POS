import { useState, useEffect, useRef, useMemo } from 'react'
import { useAddress } from '../contexts/AddressContext'
import { useAddressStats } from '../contexts/AddressStatsContext'
import { useAuth } from '../contexts/AuthContext'
import { useLocation, useNavigate } from 'react-router-dom'
import { fetchDefaultIngredientSort, softDeleteOwnAddresses } from '../services/authService'
import { fetchProducts, fetchAllRecipes, fetchIngredientCostsAndUnits, fetchProductExtras, fetchExtraIngredients } from '../services/orderService'
import { fetchRangeTotals, type RangeTotals } from '../services/branchCashService'
import { cloneFromShareCode, getSharedConfig } from '../services/backupService'
import { Loader } from 'lucide-react'
import type { DateRange } from '../components/common/DatePicker'
import Skeleton from '../components/common/Skeleton'
import Toast from '../components/POSPage/Toast'
import { useToast } from '../hooks/useToast'
import AddressHeader from '../components/AddressSelectPage/AddressHeader'
import BranchGrid from '../components/AddressSelectPage/BranchGrid'
import StaffTab from '../components/AddressSelectPage/StaffTab'
import CreateStaffModal from '../components/AddressSelectPage/CreateStaffModal'
import SupportModal from '../components/common/SupportModal'
import { BottomSheet, SheetHeader, SHEET_PANEL } from '../components/common/ModalShell'
import { cacheKey as buildCacheKey, STORAGE_KEYS } from '../constants/storageKeys'
import { writeJSON } from '../utils/storage'
import { errorMessage } from '../utils/errorMessage'
import { computeAccessGate } from '../utils/subscriptionStatus'
import { useMonetizationEnabled } from '../hooks/useEntitlement'
import type { Address, Row, UUID } from '../types/domain'

// Module scope, KHÔNG phải useRef: page này unmount mỗi lần sang /pos, nên ref sẽ
// reset và prefetch chạy lại từ đầu mỗi lần quay về danh sách địa chỉ.
const prefetchedIds = new Set<string>()

export default function AddressSelectPage() {
    const {
        addresses, setSelectedAddress, createNewAddress, renameAddress, setPrinters, removeAddress, loading, fetchError,
        warehouseGroups, createWarehouseGroup, renameWarehouseGroup, removeWarehouseGroup, setAddressGroup, setGroupHub,
    } = useAddress()
    const { cupsMap, revenueMap, prevCupsMap, prevRevenueMap, actualTotals, sessionsMap, subscriptionRowsMap, subscriptionLoading, staffList, staffLoading, statsLoading, refreshStaff } = useAddressStats()
    const { signOut, profile, isStaff, isManager, isAdmin, isGuest, isAnonymous } = useAuth()
    const { enabled: monetization, loading: flagLoading } = useMonetizationEnabled()
    const navigate = useNavigate()

    // Menu điều hướng trên thanh POS: state.tab='staff' mở thẳng tab Nhân sự.
    const { state: navState } = useLocation()
    const [activeTab, setActiveTab] = useState<string>(navState?.tab ?? 'branches')
    const [showCreateStaffModal, setShowCreateStaffModal] = useState(false)
    const [error, setError] = useState('')
    const [newAddressName, setNewAddressName] = useState('')
    const [newShareCode, setNewShareCode] = useState('')
    const [clonePreview, setClonePreview] = useState<
        { status: 'loading' | 'invalid' } | { status: 'valid'; counts: { products: number; recipes: number; costs: number } } | null
    >(null)
    const [creating, setCreating] = useState(false)
    const [showCreateModal, setShowCreateModal] = useState(false)
    const [showSupportModal, setShowSupportModal] = useState(false)
    const createGuardRef = useRef(false)

    // Stable signature of address IDs — changes only when an address is added/removed,
    // not on rename. Avoids re-running the heavy prefetch + stats effects unnecessarily.
    const addressIdsKey = useMemo(() => addresses.map(a => a.id).join('|'), [addresses])

    // Staff panel: only show addresses that belong to the caller's team (manager_id
    // matches the team owner). Admin sees ALL addresses globally via is_admin_auth(),
    // but their team members only have access to addresses owned by the admin — so the
    // panel must not display addresses from other teams (whose toggles would be misleading).
    const teamOwnerId = profile?.manager_id || profile?.id
    const teamAddresses = useMemo(() => {
        if (!teamOwnerId) return addresses
        return addresses.filter(a => a.manager_id === teamOwnerId)
    }, [addresses, teamOwnerId])

    // Doanh thu hôm nay giảm dần; không hoạt động = 0 nên tự xuống cuối; hoà giữ
    // thứ tự created_at từ query (Array.sort ổn định).
    const sortedAddresses = useMemo(
        () => [...addresses].sort((a, b) => (revenueMap[b.id] || 0) - (revenueMap[a.id] || 0)),
        [addresses, revenueMap],
    )

    // Tổng mọi địa chỉ cho thẻ "Hôm nay" ở header; null khi chưa có số nào (lần tải đầu).
    const today = useMemo(() => {
        if (addresses.every(a => cupsMap[a.id] === undefined)) return null
        const sum = (m: Record<string, number | undefined>) => addresses.reduce((s, a) => s + (m[a.id] || 0), 0)
        // Thực thu: chỉ cộng địa chỉ có số (như thẻ từng địa chỉ); không địa chỉ nào có → null (hiện "—").
        const hasActual = addresses.some(a => actualTotals.today[a.id] != null)
        return { cups: sum(cupsMap), revenue: sum(revenueMap), prevCups: sum(prevCupsMap), prevRevenue: sum(prevRevenueMap), actual: hasActual ? sum(actualTotals.today) : null, prevActual: sum(actualTotals.prev) }
    }, [addresses, cupsMap, revenueMap, prevCupsMap, prevRevenueMap, actualTotals])

    // Lọc thẻ tổng: null = hôm nay (số có sẵn, poll 30s); khoảng ngày chọn từ lịch = tải riêng, lưu theo (danh sách địa chỉ, khoảng) —
    // đổi qua lại hiện ngay số đã có trong lúc tải lại ngầm, không nháy "—".
    const { toast, showError } = useToast()
    const [range, setRange] = useState<DateRange | null>(null) // null = hôm nay
    const [rangeCache, setRangeCache] = useState<Record<string, RangeTotals | null>>({})
    const rangeKey = `${addressIdsKey}|${range?.startISO}|${range?.endISO}`
    useEffect(() => {
        if (!range) return
        let stale = false
        fetchRangeTotals(addresses.map(a => a.id), range.startISO, range.endISO).then(t => { if (!stale) setRangeCache(c => ({ ...c, [rangeKey]: t })) }).catch(e => { if (!stale) showError(e, 'Tải tổng theo khoảng') })
        return () => { stale = true }
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [rangeKey])

    // PERF: count by role in a single pass instead of two .filter() walks per render.
    const { staffCount, managerCount } = useMemo(() => {
        let s = 0, m = 0
        for (const u of staffList) {
            if (u.role === 'staff') s++
            else if (u.role === 'manager' || u.role === 'co-manager') m++
        }
        return { staffCount: s, managerCount: m }
    }, [staffList])

    // Background prefetch ProductContext data into cache — CHỈ cho chi nhánh dùng gần
    // nhất, tức cái gần như chắc chắn user mở tiếp. Trước đây prefetch mọi địa chỉ:
    // 5 query × N (14 chi nhánh = 70 request) + 6 lần JSON.stringify/setItem đồng bộ
    // cho mỗi địa chỉ (giật lúc cuộn, đụng quota), trong khi user chỉ mở 1 → tỉ lệ
    // dùng ~1/N. Chi nhánh khác vẫn chạy được, ProductContext tự fetch lúc mở.
    // Hoãn 2.5s để không tranh băng thông với query stats user đang nhìn skeleton chờ.
    useEffect(() => {
        const lastId = localStorage.getItem(STORAGE_KEYS.SELECTED_ADDRESS)
        const addr = addresses.find(a => a.id === lastId)
        if (!addr || prefetchedIds.has(addr.id)) return

        const timer = setTimeout(async () => {
            prefetchedIds.add(addr.id)
            try {
                const [prods, recs, costsResult, extras] = await Promise.all([
                    fetchProducts(addr.id),
                    fetchAllRecipes(addr.id),
                    fetchIngredientCostsAndUnits(addr.id),
                    fetchProductExtras(addr.id),
                ])
                const extraIds = Object.values(extras).flat().map(e => e.id)
                const extraIngs = await fetchExtraIngredients(extraIds)
                const { costs, units } = costsResult
                Object.entries({ products: prods, recipes: recs, costs, units, extras, extra_ingredients: extraIngs })
                    .forEach(([name, val]) => writeJSON(buildCacheKey(addr.id, name), val))
            } catch {
                prefetchedIds.delete(addr.id) // cho phép thử lại lần vào sau
            }
        }, 2500)
        return () => clearTimeout(timer)
        // ponytail: keyed on addressIdsKey (ids only), not `addresses` — the array gets a
        // new reference on every refetch even when the id set is unchanged, which would
        // restart this 2.5s prefetch timer on every such refresh.
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [addressIdsKey])

    // Smart clone link: a ?clone=CODE captured at app load (App.CloneCapture) lands here
    // → open "Tạo địa chỉ" with the code pre-filled. Survives login/signup via sessionStorage.
    useEffect(() => {
        const pending = sessionStorage.getItem('pending_clone_code')
        // Chỉ mở cho người TẠO được địa chỉ (manager/admin) — check dương, tránh
        // mở nhầm cho staff lúc profile chưa load xong (isStaff thoáng = false).
        if (pending && (isManager || isAdmin)) {
            setNewShareCode(pending)
            setShowCreateModal(true)
            sessionStorage.removeItem('pending_clone_code')
        }
    }, [isManager, isAdmin])

    // Live preview: when a code is entered, show what it will copy (debounced, read-only).
    useEffect(() => {
        const code = newShareCode.trim()
        if (!code) { setClonePreview(null); return }
        setClonePreview({ status: 'loading' })
        let cancelled = false
        const t = setTimeout(async () => {
            const cfg = await getSharedConfig(code)
            if (cancelled) return
            if (!cfg) {
                setClonePreview({ status: 'invalid' })
            } else {
                setClonePreview({
                    status: 'valid',
                    counts: {
                        products: (cfg.products || []).length,
                        recipes: (cfg.recipes || []).length,
                        costs: (cfg.costs || []).length,
                    },
                })
            }
        }, 400)
        return () => { cancelled = true; clearTimeout(t) }
    }, [newShareCode])

    // Cổng gói: sắp/đã hết hạn → mở /subscription của địa chỉ (SubscriptionPage lo nút Bỏ qua; admin luôn bỏ qua được). Guest không qua cổng.
    // rowsOverride: địa chỉ vừa tạo chưa có trong subscriptionRowsMap → truyền [] (chưa đăng ký).
    function enter(addr: Address, path: string, state?: { from: string }, rowsOverride?: Row[]) {
        // Tắt thu phí → không có cổng (rows [] của địa chỉ mới sẽ thành 'hard' sai, đi vòng /subscription mà không chọn địa chỉ).
        // Chưa đọc xong cờ → coi như bật (SubscriptionPage tự chờ rồi cho qua nếu tắt).
        const gate = isGuest || !(monetization || flagLoading) ? 'ok' : computeAccessGate(rowsOverride ?? subscriptionRowsMap[addr.id])
        if (gate === 'ok') {
            setSelectedAddress(addr)
            navigate(path, { replace: path === '/pos', state })
            return
        }
        // locked: địa chỉ vừa tạo chưa có trong subscriptionRowsMap nên SubscriptionPage không tự tính ra 'hard' được.
        navigate('/subscription', { state: { preselectAddressId: addr.id, from: '/addresses', locked: gate === 'hard', skipTo: path, skipState: state } })
    }

    const handleSelect = (addr: Address, rowsOverride?: Row[]) => enter(addr, '/pos', undefined, rowsOverride)

    async function handleCreate() {
        if (!newAddressName.trim()) return
        if (createGuardRef.current) return
        createGuardRef.current = true
        setCreating(true)
        setError('')
        const code = newShareCode.trim()
        let createdId: UUID | null = null
        try {
            const addr = await createNewAddress(newAddressName.trim().toUpperCase())
            createdId = addr.id
            // Nếu có mã hệ thống → chép toàn bộ cấu hình từ địa chỉ nguồn (xuyên tài khoản).
            if (code) await cloneFromShareCode(code, addr.id)
            setNewAddressName('')
            setNewShareCode('')
            setShowCreateModal(false)
            // Địa chỉ mới (menu chép từ mẫu) → qua cổng gói rồi vào thẳng Danh mục để chỉnh menu/định lượng của quán.
            enter(addr, '/category/overall', { from: '/addresses' }, [])
        } catch (err) {
            // Clone lỗi sau khi đã tạo địa chỉ → xoá địa chỉ nửa vời (mirror BackupModal).
            if (createdId && code) {
                try { await removeAddress(createdId) } catch { /* keep original error */ }
            }
            setError(errorMessage(err, 'Không thể tạo địa chỉ'))
        } finally {
            setCreating(false)
            createGuardRef.current = false
        }
    }

    async function handleSignOut() {
        // Quán dùng thử chưa lưu tài khoản: đăng xuất = không dùng tiếp → xoá mềm chi nhánh rồi đăng xuất (như "Bỏ quán" ở SignUpPage).
        if (isAnonymous && profile?.id) {
            try { await softDeleteOwnAddresses(profile.id) }
            catch (err) { setError(errorMessage(err, 'Chưa đăng xuất được, thử lại sau')); return }
        }
        await signOut()
        navigate('/login', { replace: true })
    }

    if (loading) {
        return (
            <div className="flex flex-col h-full max-w-lg mx-auto bg-bg">
                {/* Khung theo AddressHeader: hàng nav · thẻ Hôm nay · tab */}
                <div className="shrink-0 pt-3 pb-3 px-4 lg:px-8 flex flex-col gap-3 bg-surface border-b border-border/60 shadow-[0_8px_30px_rgba(0,0,0,0.03)]">
                    <Skeleton className="h-10 rounded-[14px]" />
                    <Skeleton className="h-[94px] rounded-[20px]" />
                    <Skeleton className="h-[42px] rounded-[14px]" />
                </div>
                <div className="px-4 pt-4 space-y-3">
                    <Skeleton className="h-24 rounded-[20px]" />
                    <Skeleton className="h-24 rounded-[20px]" />
                    <Skeleton className="h-24 rounded-[20px]" />
                </div>
            </div>
        )
    }

    const showCreate = !isStaff && activeTab === 'branches'

    return (
        <div className="flex flex-col h-full max-w-lg mx-auto bg-bg relative">
            <Toast toast={toast} />
            <AddressHeader
                isStaff={isStaff}
                isGuest={isGuest}
                activeTab={activeTab}
                setActiveTab={setActiveTab}
                profile={profile}
                setError={setError}
                addressCount={addresses.length}
                staffCount={staffCount}
                managerCount={managerCount}
                onSupportClick={() => setShowSupportModal(true)}
                onSignOut={handleSignOut}
                onAdminClick={isAdmin ? () => navigate('/admin/dashboard') : undefined}
                today={range ? rangeCache[rangeKey] ?? null : today}
                range={range}
                onRangeChange={setRange}
            />

            <div className="address-scroll-list flex-1 overflow-y-auto px-4 pt-4 pb-4 hide-scrollbar">
                {/* ── BRANCHES TAB ── */}
                {(activeTab === 'branches' || isStaff) && (
                    <BranchGrid
                        addresses={sortedAddresses}
                        fetchError={fetchError}
                        cupsMap={cupsMap}
                        revenueMap={revenueMap}
                        prevCupsMap={prevCupsMap}
                        prevRevenueMap={prevRevenueMap}
                        actualTotals={actualTotals}
                        sessionsMap={sessionsMap}
                        subscriptionRowsMap={subscriptionRowsMap}
                        subscriptionLoading={subscriptionLoading}
                        statsLoading={statsLoading}
                        isStaff={isStaff}
                        isAdmin={isAdmin}
                        error={error}
                        setError={setError}
                        onSelect={handleSelect}
                        onRename={renameAddress}
                        onSetPrinters={setPrinters}
                        onRemove={removeAddress}
                        warehouseGroups={warehouseGroups}
                        onCreateWarehouseGroup={createWarehouseGroup}
                        onRenameWarehouseGroup={renameWarehouseGroup}
                        onRemoveWarehouseGroup={removeWarehouseGroup}
                        onSetAddressGroup={setAddressGroup}
                        onSetGroupHub={setGroupHub}
                        onCreate={showCreate ? () => setShowCreateModal(true) : undefined}
                        onDefaultTemplate={async () => {
                            // Load persisted ingredient sort so /inventory respects admin's saved order.
                            const ingredient_sort_order = await fetchDefaultIngredientSort()
                            setSelectedAddress({ id: null, name: 'Mẫu mặc định', ingredient_sort_order })
                            navigate('/category/overall')
                        }}
                    />
                )}

                {/* ── STAFF TAB ── */}
                {activeTab === 'staff' && !isStaff && !isGuest && (
                    <StaffTab
                        staffList={staffList}
                        staffLoading={staffLoading}
                        addresses={teamAddresses}
                        onChanged={refreshStaff}
                        onInvite={() => {
                            setError('')
                            setShowCreateStaffModal(true)
                        }}
                    />
                )}
            </div>


            {showCreateStaffModal && (
                <CreateStaffModal
                    onClose={() => setShowCreateStaffModal(false)}
                    onSuccess={refreshStaff}
                />
            )}

            {/* Slide-up Tạo địa chỉ mới modal */}
            {showCreateModal && (
                <BottomSheet
                    onClose={() => !creating && setShowCreateModal(false)}
                    panelClassName={SHEET_PANEL}
                >
                        <SheetHeader title="Tạo địa chỉ mới" onClose={() => setShowCreateModal(false)} closeDisabled={creating} />
                        <div className="flex flex-col gap-3">
                            <input
                                type="text"
                                autoFocus
                                placeholder="Tên địa chỉ mới..."
                                value={newAddressName}
                                onChange={e => setNewAddressName(e.target.value)}
                                onKeyDown={(e) => { if (e.key === 'Enter') handleCreate() }}
                                className="w-full bg-surface-light border border-border/60 rounded-[12px] px-3 py-2.5 text-[14px] font-medium text-text placeholder:text-text-secondary/50 focus:outline-none focus:border-primary/40 transition-colors"
                            />
                            <div className="flex flex-col gap-1.5">
                                <input
                                    type="text"
                                    placeholder="Mã giới thiệu (nếu có)"
                                    value={newShareCode}
                                    onChange={e => setNewShareCode(e.target.value)}
                                    onKeyDown={(e) => { if (e.key === 'Enter') handleCreate() }}
                                    className="w-full bg-surface-light border border-border/60 rounded-[12px] px-3 py-2.5 text-[14px] font-bold uppercase tracking-wider text-text placeholder:text-text-secondary/50 placeholder:normal-case placeholder:tracking-normal placeholder:font-medium focus:outline-none focus:border-primary/40 transition-colors"
                                />
                                {clonePreview?.status === 'loading' && (
                                    <p className="text-text-secondary text-[11px] px-1 flex items-center gap-1.5">
                                        <Loader size={11} className="animate-spin" /> Đang kiểm tra mã...
                                    </p>
                                )}
                                {clonePreview?.status === 'valid' && (
                                    <p className="text-success text-[11px] font-bold px-1">
                                        ✓ Sẽ chép <span className="tabular-nums">{clonePreview.counts.products}</span> món · <span className="tabular-nums">{clonePreview.counts.recipes}</span> công thức · <span className="tabular-nums">{clonePreview.counts.costs}</span> nguyên liệu
                                    </p>
                                )}
                                {clonePreview?.status === 'invalid' && (
                                    <p className="text-danger text-[11px] font-medium px-1">✗ Mã không đúng hoặc đã hết hạn</p>
                                )}
                                {!clonePreview && (
                                    <p className="text-text-secondary text-[11px] px-1">
                                        Dán mã giới thiệu để <span className="font-bold text-text">chép sẵn menu + công thức + định lượng</span>.
                                    </p>
                                )}
                            </div>
                            <button
                                onClick={handleCreate}
                                disabled={!newAddressName.trim() || creating}
                                className="w-full py-3 rounded-[12px] bg-primary text-bg text-[14px] font-black hover:bg-primary/90 active:bg-primary/80 transition-colors disabled:opacity-50 disabled:cursor-not-allowed uppercase flex items-center justify-center gap-1.5"
                            >
                                {creating ? <><Loader size={13} className="animate-spin" /> {newShareCode.trim() ? 'Đang chép cấu hình...' : 'Đang tạo...'}</> : 'Tạo địa chỉ'}
                            </button>
                        </div>
                </BottomSheet>
            )}

            {/* Support Modal */}
            <SupportModal
                open={showSupportModal}
                onClose={() => setShowSupportModal(false)}
            />
        </div>
    )
}
