import { useState, useEffect, useLayoutEffect, useMemo, useRef, useCallback, Fragment, type MouseEvent } from 'react'
import { withCounterEstimate, recipesBelongTo } from '../services/counterEstimate'
import { useCounterCalc } from '../hooks/useCounterCalc'
import { useOnRestock } from '../hooks/useOnRestock'
import { useNavigate, useLocation } from 'react-router-dom'
import { Search, ClipboardList } from 'lucide-react'
import { Dialog, SheetHeader, FORM_DIALOG_PANEL } from '../components/common/ModalShell'
import { useProducts } from '../contexts/ProductContext'
import { useAddress } from '../contexts/AddressContext'
import { useAuth } from '../contexts/AuthContext'
import {
    upsertIngredientCost,
    syncIngredientKey, setIngredientsGroup,
    fetchIngredientStocks, fetchIngredientDailyContext,
} from '../services/orderService'
import { sortIngredients, ingredientLabel, normalizeSearchText, getIngredientUnit, normalizeIngredientKey } from '../utils/ingredients'
import { pack2Of, stockStatusOf } from '../utils/inventory'
import { formatVND } from '../utils/money'
import { readJSON, writeJSON } from '../utils/storage'
import IngredientCostItem from '../components/IngredientManagementPage/IngredientCostItem'
import KeySyncModal from '../components/IngredientManagementPage/KeySyncModal'
import KeyMismatchBanner from '../components/IngredientManagementPage/KeyMismatchBanner'
import MenuPageHeader from '../components/common/MenuPageHeader'
import TomorrowPrepNotice from '../components/IngredientManagementPage/TomorrowPrepNotice'
import Dropdown from '../components/common/Dropdown'
import Skeleton from '../components/common/Skeleton'
import CreateIngredientForm from '../components/IngredientManagementPage/CreateIngredientForm'
import IngredientGroupsSheet from '../components/IngredientManagementPage/IngredientGroupsSheet'
import { detectKeyMismatches } from '../utils/ingredientKeySync'
import { useToast } from '../hooks/useToast'
import { useSavingAction } from '../hooks/useSavingAction'
import { useConfirm } from '../contexts/ConfirmContext'
import Toast from '../components/POSPage/Toast'
import { keySyncDismissedKey, orphanIgnoredKey } from '../constants/storageKeys'
import { INGREDIENT_TABS } from '../constants/menuTabs'
import InventoryAuditTab from '../components/IngredientManagementPage/InventoryAuditTab'
import { useEntitlement } from '../hooks/useEntitlement'
import { useDateScope } from '../hooks/useDateScope'
import { useTabRoute } from '../hooks/useTabRoute'
import WarehouseAuditTab from '../components/IngredientManagementPage/WarehouseAuditTab'
import { calcRangeWithPrev } from '../utils/rangeCalc'
import { dateStringVN, dateShortVN, dateFullVN } from '../utils/dateVN'
import { DateRangePicker } from '../components/HistoryPage/HistoryHeader'
import type { IngredientConfig, Row } from '../types/domain'
import { usePageTour, q, type TourStep } from '../components/common/onboarding/usePageTour'
import { markSetupStep } from '../utils/setupChecklist'

// Module-level cache { scroll, groupFilter, search }. Set when user opens a card to drill into
// /inventory/stocking/:key; consumed once on next mount of /inventory (back nav).
// Mirrors the /category pattern so back-from-detail lands at the same list + scroll
// position the user left.
let saved: { scroll: number; groupFilter: string; search: string } | null = null

export default function IngredientManagementPage() {
    const navigate = useNavigate()
    const location = useLocation()
    const {
        ingredientCosts, ingredientUnits,
        recipes: contextRecipes, products: contextProducts, ingredientConfigs,
        productExtras: contextProductExtras, extraIngredients: contextExtraIngs,
        ingredientGroups, refreshProducts,
    } = useProducts()
    const { addressId, selectedAddress, warehouseRole } = useAddress()
    const hubGroup = warehouseRole === 'hub' || warehouseRole === 'member'
    const { isManager, isAdmin } = useAuth()
    const { toast, showToast, showError } = useToast()
    const confirm = useConfirm()
    const canEdit = isManager || isAdmin

    const { saving, withSaving } = useSavingAction(showError)
    const [showCreateModal, setShowCreateModal] = useState(false)

    // Search theo tên — không phân biệt hoa/thường & dấu tiếng Việt.
    const [search, setSearch] = useState(saved?.search ?? '')

    // Lọc theo nhóm: 'all' | 'none' (chưa phân nhóm) | group id. Id lạ (nhóm đã xoá) tự rơi về 'all' qua effectiveFilter.
    const [groupFilter, setGroupFilter] = useState(saved?.groupFilter ?? 'all')
    const [showGroupsSheet, setShowGroupsSheet] = useState(false)

    // Một component, hai trang: Kiểm kê (/inventory/management = Tồn quầy: hôm nay / ngày cũ / hao hụt theo kỳ;
    // /inventory/warehouse = Tồn kho) và Nguyên liệu (/inventory/stocking).
    const [view, setView] = useTabRoute('/inventory')
    // Kiểm tồn quầy thuộc gói báo cáo (cùng gate với Báo cáo trước đây): chưa có gói thì rơi về tab Tồn kho,
    // bấm tab Tồn quầy mới dẫn tới trang đăng ký.
    const { hasAccess, loading: entitlementLoading, enabled: monetizationEnabled } = useEntitlement()
    const auditLocked = monetizationEnabled && !entitlementLoading && !hasAccess
    // Tab Tồn kho chỉ dành cho người sửa được kho (cùng quyền với trang chi tiết nguyên liệu).
    const activeView = view === 'stocking' ? view
        : !canEdit ? (auditLocked ? 'stocking' : 'management')
        : auditLocked ? 'warehouse' : view
    // Nút tạo / cảnh báo lệch key chỉ thuộc trang Nguyên liệu.
    const canManageCatalog = activeView === 'stocking' && canEdit
    // Mô tả thay đổi Kiểm kê chưa lưu (null = sạch) — InventoryAuditTab báo lên để chặn rời trang.
    const [unsavedKey, setUnsavedKey] = useState<string | null>(null)
    // Chọn ngày của Kiểm kê (hôm nay / ngày cũ / tuần / tháng / tuỳ chọn) nằm ở header như trang Báo cáo.
    const dateScope = useDateScope()
    const { scope: dScope, offset: dOffset, customRange: dCustom } = dateScope
    const dateRange = useMemo(() => calcRangeWithPrev(dScope, dOffset, dCustom), [dScope, dOffset, dCustom])

    const mainRef = useRef<HTMLElement>(null)

    // Restore scroll on back nav from /inventory/stocking/:key; clear cache after use.
    // Chỉ áp khi danh sách đã vẽ thật (stocksLoaded) — lúc mount mới chỉ có skeleton, scroll bị kẹp về 0.
    const restoreScrollRef = useRef(saved?.scroll ?? null)
    useEffect(() => { saved = null }, [])

    // sinceISO: mở Nhật ký từ ngày này → hôm nay (vd. phiếu nợ cũ nhất) thay vì mặc định tháng này.
    const openIngredient = (ingredient: string, tab?: 'history', sinceISO?: string) => {
        saved = { scroll: mainRef.current?.scrollTop ?? 0, groupFilter, search }
        const today = dateStringVN()
        const range = sinceISO && sinceISO < today ? `&scope=custom&start=${sinceISO}&end=${today}` : ''
        navigate(`/inventory/stocking/${ingredient}${tab ? `?tab=${tab}${range}` : ''}`, { state: location.state })
    }

    // Stock & modals
    const [ingredientStocks, setIngredientStocks] = useState<Row[]>([])
    // Chưa có số tồn thì chưa vẽ danh sách — vẽ sớm rồi sắp xếp lại (hết/sắp hết lên đầu) làm người dùng rối.
    const [stocksLoaded, setStocksLoaded] = useState(false)
    useLayoutEffect(() => {
        if (!stocksLoaded || restoreScrollRef.current === null || !mainRef.current) return
        mainRef.current.scrollTop = restoreScrollRef.current
        restoreScrollRef.current = null
    }, [stocksLoaded])
    const [showKeySync, setShowKeySync] = useState(false)
    const [dismissedSig, setDismissedSig] = useState('')
    const [dailyContext, setDailyContext] = useState<Record<string, Row>>({})

    // Filter recipes to only those referencing currently active products.
    // Without this, dead recipes for soft-deleted products show as false-positive orphans.
    const liveRecipes = useMemo(() => {
        const activeIds = new Set((contextProducts || []).map(p => p.id))
        return (contextRecipes || []).filter(r => activeIds.has(r.product_id))
    }, [contextRecipes, contextProducts])

    // Filter extra-ingredients to only those owned by extras of CURRENTLY ACTIVE products.
    // Soft-deleted products may keep their extras + extra_ingredients rows; we shouldn't flag
    // those as user-fixable orphans (they're effectively dead data).
    const liveExtraIngredients = useMemo(() => {
        const activeExtraIds = new Set<string>()
        for (const list of Object.values(contextProductExtras || {})) {
            for (const e of list || []) activeExtraIds.add(e.id)
        }
        const filtered: typeof contextExtraIngs = {}
        for (const [extraId, list] of Object.entries(contextExtraIngs || {})) {
            if (activeExtraIds.has(extraId)) filtered[extraId] = list
        }
        return filtered
    }, [contextProductExtras, contextExtraIngs])

    // Per-address list of orphan keys the user has explicitly silenced. Loaded
    // from localStorage; filters orphan*Keys out of the mismatch result entirely
    // so the banner clears and the modal stops listing them.
    const [ignoredOrphans, setIgnoredOrphans] = useState(() => new Set<string>())
    useEffect(() => {
        if (!selectedAddress) { setIgnoredOrphans(new Set()); return }
        setIgnoredOrphans(new Set(readJSON(orphanIgnoredKey(addressId), [])))
    }, [selectedAddress, addressId])

    const handleIgnoreOrphan = (key: string) => {
        if (!selectedAddress) return
        setIgnoredOrphans(prev => {
            const next = new Set(prev)
            next.add(key)
            writeJSON(orphanIgnoredKey(addressId), [...next]) // full/disabled storage → in-memory only
            return next
        })
    }

    const handleAssignOrphan = async (oldKey: string, newKey: string) => {
        if (!oldKey || !newKey || oldKey === newKey) return
        if (!addressId) throw new Error('Cần chọn một địa chỉ cụ thể (không áp dụng cho Mẫu mặc định)')
        await syncIngredientKey(addressId, oldKey, newKey)
        await Promise.all([loadStocks(), refreshProducts?.()])
    }

    const keyMismatches = useMemo(
        () => detectKeyMismatches({
            recipes: liveRecipes,
            ingredientCosts,
            inventoryReport: ingredientStocks,
            extraIngredients: liveExtraIngredients,
            ignoredKeys: ignoredOrphans,
        }),
        [liveRecipes, ingredientCosts, ingredientStocks, liveExtraIngredients, ignoredOrphans]
    )

    // Signature of current mismatches — used to detect when dismissed warning should re-surface.
    const mismatchSig = useMemo(() => {
        if (!keyMismatches.hasIssues) return ''
        const parts = [
            ...keyMismatches.orphanRecipeKeys.map(k => `r:${k}`),
            ...keyMismatches.orphanInventoryKeys.map(k => `i:${k}`),
            ...(keyMismatches.orphanExtraIngredientKeys || []).map(k => `e:${k}`),
            ...keyMismatches.labelCollisions.map(c => `c:${c.keys.join('|')}`),
        ]
        return parts.sort().join(',')
    }, [keyMismatches])

    useEffect(() => {
        if (!selectedAddress) { setDismissedSig(''); return }
        try { setDismissedSig(localStorage.getItem(keySyncDismissedKey(addressId)) || '') }
        catch { setDismissedSig('') }
    }, [selectedAddress, addressId])

    const isDismissed = mismatchSig !== '' && dismissedSig === mismatchSig

    const handleDismissBanner = (e: MouseEvent) => {
        e.stopPropagation()
        if (!selectedAddress || !mismatchSig) return
        try {
            localStorage.setItem(keySyncDismissedKey(addressId), mismatchSig)
            setDismissedSig(mismatchSig)
        } catch { /* localStorage may be full or disabled */ }
    }

    // ponytail: mount-only refresh — refreshProducts already refetches on address
    // change via its own effect in ProductContext; adding it here would double-fetch.
    // eslint-disable-next-line react-hooks/exhaustive-deps
    useEffect(() => { refreshProducts?.({ ifStale: true }) }, [])

    const calcRef = useCounterCalc()
    // Công thức tải xong sau lần loadStocks đầu → tải lại một lần để số ước tính hiện ra (xem recipesBelongTo).
    const recipesReady = recipesBelongTo(contextRecipes, addressId)

    const loadStocks = useCallback(async () => {
        // addressId may be null for the default template — fetchIngredientStocks
        // handles that (queries rows with address_id IS NULL) so admins can manage stock on
        // the playground template too.
        // Tab Tồn quầy không dùng kết quả (tự tải tồn qua useShiftInventoryState);
        // activeView trong deps nên rời tab đó sẽ tự tải lại (cũng là bản tươi sau khi Kiểm kê lưu).
        if (!selectedAddress || activeView === 'management') return
        const [stocks, daily] = await Promise.all([
            // Tồn quầy NVL chưa đếm hôm nay = ước tính theo lý thuyết (withCounterEstimate).
            fetchIngredientStocks(addressId).then(s => withCounterEstimate(s, addressId, calcRef.current)),
            fetchIngredientDailyContext(addressId),
        ])
        setIngredientStocks(stocks ?? [])
        setDailyContext(daily)
        // ponytail: deliberately keyed on id+name, not the whole object — selectedAddress
        // gets a new reference on every context refetch even when nothing relevant changed
        // (e.g. ingredient_sort_order edits), which would refire this on every such update.
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [addressId, selectedAddress?.name, activeView, recipesReady])
    useOnRestock(loadStocks)
    // View mà số tồn hiện tại đã tải xong — tab Tồn kho chỉ cho gõ khi số là bản vừa tải (độ lệch tính từ số này).
    const [stockView, setStockView] = useState<string | null>(null)
    useEffect(() => {
        let alive = true
        setStockView(null)
        loadStocks().finally(() => {
            if (!alive) return
            setStockView(activeView)
            if (activeView !== 'management') setStocksLoaded(true)
        })
        return () => { alive = false }
    }, [loadStocks])

    const allIngredients = useMemo(
        () => Object.keys(ingredientCosts).sort((a, b) => sortIngredients(a, b, selectedAddress?.ingredient_sort_order)),
        [ingredientCosts, selectedAddress?.ingredient_sort_order]
    )

    // PERF: index stocks by ingredient ONCE.
    // Was: ingredientStocks.find() in render per ingredient — O(N×M).
    const stockByIngredient = useMemo(() => {
        const map = new Map<string, Row>()
        for (const s of ingredientStocks) map.set(s.ingredient, s)
        return map
    }, [ingredientStocks])

    // PERF: index configs by ingredient ONCE.
    // Was: ingredientConfigs.find() called THREE times per ingredient (packSize, packUnit, minStock).
    const configByIngredient = useMemo(() => {
        const map = new Map<string, IngredientConfig>()
        for (const c of ingredientConfigs || []) map.set(c.ingredient, c)
        return map
    }, [ingredientConfigs])

    const getStockPriority = useCallback((ing: string) => {
        const cfg = configByIngredient.get(ing)
        const stockRow = stockByIngredient.get(ing)
        const unit = getIngredientUnit(ing, ingredientUnits[ing])
        const { warehouse, counter } = stockStatusOf(stockRow, { tareWeight: cfg?.tare_weight, minStock: cfg?.min_stock, minCounterStock: cfg?.min_counter_stock, hubGroup }, unit)
        if (warehouse === 'out' || counter === 'out') return 0   // hết
        if (warehouse || counter) return 1                       // sắp hết
        return 2                                                 // bình thường
    }, [stockByIngredient, configByIngredient, ingredientUnits, hubGroup])

    // Một danh sách chung cho cả nguyên liệu chính và bao bì; nhóm của cả hai section nằm chung dropdown.
    // Trigger sync_ingredient_group_category giữ group_id luôn cùng section với category, nên group_id null ⇔ chưa phân nhóm.
    const canManage = !!(canEdit && ingredientGroups)
    const gidOf = useCallback((ing: string) => configByIngredient.get(ing)?.group_id || 'none', [configByIngredient])
    const { groupChips, countByGroup } = useMemo(() => {
        const countByGroup = new Map<string, number>()
        for (const ing of allIngredients) {
            const gid = gidOf(ing)
            countByGroup.set(gid, (countByGroup.get(gid) || 0) + 1)
        }
        const groups = ingredientGroups || [] // server đã sort theo sort_order, created_at
        const groupChips = groups.length === 0 ? [] : [
            ...groups.map(g => ({ id: g.id, label: g.name, count: countByGroup.get(g.id) || 0 })),
            ...(countByGroup.get('none') ? [{ id: 'none', label: 'Chưa phân nhóm', count: countByGroup.get('none') }] : []),
        ]
        return { groupChips, countByGroup }
    }, [ingredientGroups, allIngredients, gidOf])

    // Đang tìm kiếm → 'all' (tìm trong cả tab — người dùng thường không nhớ món nằm nhóm nào).
    // Ô tìm + lọc nhóm chỉ có ở trang Nguyên liệu; không để chữ đã gõ bên đó lọc ngầm tab Tồn kho.
    const query = activeView === 'stocking' ? search.trim() : ''
    const effectiveFilter = activeView === 'stocking' && !query && groupChips.some(c => c.id === groupFilter) ? groupFilter : 'all'

    const visibleIngredients = useMemo(() => {
        const q = normalizeSearchText(query)
        const filtered = allIngredients.filter(ing => {
            if (q) return normalizeSearchText(ingredientLabel(ing)).includes(q)
            return effectiveFilter === 'all' || gidOf(ing) === effectiveFilter
        })
        // Sort: hết (out) → sắp hết (low) → bình thường. Skip if no alerts.
        const hasAlerts = filtered.some(ing => getStockPriority(ing) < 2)
        if (!hasAlerts) return filtered
        return [...filtered].sort((a, b) => getStockPriority(a) - getStockPriority(b))
    }, [allIngredients, effectiveFilter, gidOf, getStockPriority, query])

    // ─── Action handlers ───────────────────────────────────────────────
    // Giá trị kho tổng của các NVL đang hiện (theo bộ lọc nhóm/tìm kiếm) = Σ tồn kho tổng × giá vốn/đơn vị.
    // Giá vốn 0 (chưa từng nhập) đóng góp 0đ; tồn kho tổng đã kẹp ≥ 0 nên món lệch sổ không làm tổng giảm.
    const stockValue = useMemo(
        () => visibleIngredients.reduce((sum, ing) => sum + (stockByIngredient.get(ing)?.warehouse_stock || 0) * (ingredientCosts[ing] || 0), 0),
        [visibleIngredients, stockByIngredient, ingredientCosts])
    const stockSummary = `${visibleIngredients.length} loại · ${formatVND(Math.round(stockValue))}`

    const handleCreateIngredient = (name: string, unit: string, groupId: string, unitCost: number) => withSaving('Tạo nguyên liệu mới', async () => {
        const key = normalizeIngredientKey(name)
        // Chặn trùng: upsert sẽ ghi đè giá vốn về 0 + tên của nguyên liệu đã có.
        if (key in ingredientCosts) throw new Error(`"${ingredientLabel(key)}" đã có trong kho`)
        await upsertIngredientCost(key, unitCost, addressId, unit || 'đv', { displayName: name.replace(/\s+/g, ' ') })
        markSetupStep(addressId, 'ingredient') // checklist quán mới: nguyên liệu hay bao bì đều tính
        // category (báo cáo "Mua bao bì" vs "Mua nguyên liệu") đi theo section của nhóm — trigger DB ép.
        if (groupId) {
            if (!addressId) throw new Error('Cần chọn một địa chỉ cụ thể (không áp dụng cho Mẫu mặc định)')
            await setIngredientsGroup([key], addressId, groupId)
        }
        // Refresh configs so the new ingredient picks up its category in `configByIngredient`.
        refreshProducts?.()
        setShowCreateModal(false)
        showToast('Đã tạo nguyên liệu', 'success')
    })

    // Còn Kiểm kê chưa lưu → xác nhận trước khi rời tab/trang (liệt kê tối đa 5 dòng sắp mất).
    // Guide trang Nguyên liệu (tab stocking, tài khoản thật — usePageTour; hint = nhấp nháy chỗ bấm được, như trang Thực đơn): dải bước Tạo mới nằm ngay dưới hàng tìm/Tạo mới,
    // dải bước xem chi tiết chen vào lưới ngay dưới thẻ nguyên liệu đầu. Tab khác của /inventory không có bước nào.
    const firstIngredient = stocksLoaded ? visibleIngredients[0] : undefined
    const tour = usePageTour('ingredients', activeView !== 'stocking' ? [] : !stocksLoaded ? null : ([
        canManageCatalog && { key: 'create', text: 'Bấm để tạo thêm nguyên liệu mới', targets: () => [q('[aria-label="Tạo nguyên liệu"]')], hint: 'onboarding-hint-solid' },
        !!firstIngredient && { key: 'card', text: 'Bấm vào nguyên liệu để xem chi tiết', targets: () => [q('[data-guide="ingredient-card"]')], inline: true, hint: 'onboarding-hint' },
    ] as (TourStep | false)[]).filter((t): t is TourStep => !!t), 'pt-3', '-mt-3')

    const guardLeave = async (proceed: () => void) => {
        if (unsavedKey !== null) {
            const lines = unsavedKey.split('\n').filter(Boolean)
            const list = lines.slice(0, 5).map(l => `• ${l}`).join('\n')
            const more = lines.length > 5 ? `\nvà ${lines.length - 5} mục khác…` : ''
            const detail = lines.length ? `${list}${more}\n\nRời trang và bỏ các thay đổi?` : 'Rời trang và bỏ các thay đổi?'
            if (!await confirm({ title: 'Còn thay đổi chưa lưu trong kiểm kê.', detail, danger: true, confirmLabel: 'Rời trang' })) return
        }
        proceed()
    }

    return (
        <div className="flex flex-col h-full max-w-lg lg:max-w-none mx-auto bg-bg relative">
            <Toast toast={toast} />

            {/* "Soạn cho ngày mai" (chỉ nhóm kho chung) ở tab Tồn quầy. */}
            {activeView === 'management' && <TomorrowPrepNotice />}

            <MenuPageHeader
                title={activeView === 'stocking' ? 'Nguyên liệu' : 'Kiểm kê'}
                subtitle={activeView === 'management' ? (
                    <DateRangePicker
                        scope={dScope}
                        rangeLabel={dScope === 'week' || dScope === 'month' ? `${dateShortVN(dateRange.start)} – ${dateShortVN(dateRange.end)}` : dateFullVN(dateRange.start)}
                        rangeStartISO={dateStringVN(dateRange.start)}
                        rangeEndISO={dateStringVN(dateRange.end)}
                        dayInputValue={dateScope.dayInputValue}
                        customRange={dCustom}
                        todayISO={dateScope.todayISO}
                        canGoForwardDay={dateScope.canGoForwardDay}
                        canGoForward={dateScope.canGoForwardPeriod}
                        onPrevDay={() => guardLeave(dateScope.goPrevDay)}
                        onNextDay={() => guardLeave(dateScope.goNextDay)}
                        onOffsetPrev={() => guardLeave(dateScope.goOffsetPrev)}
                        onOffsetNext={() => guardLeave(dateScope.goOffsetNext)}
                        onRangeChange={(r) => guardLeave(() => dateScope.applyRange(r))}
                        onShiftRange={(d) => guardLeave(() => dateScope.shiftRange(d))}
                        canShiftRangeForward={dateScope.canShiftRangeForward}
                        onPresetSelect={(p) => guardLeave(() => dateScope.applyPreset(p))}
                    />
                ) : groupChips.length > 0 ? (
                    <Dropdown
                        className={`max-w-full ${stocksLoaded ? '' : 'invisible'}`} // ẩn tới khi có giá trị tồn — hiện cả dòng 1 lần, không nhảy chữ
                        ariaLabel="Lọc theo nhóm"
                        value={effectiveFilter}
                        triggerLabel={`${groupChips.find(c => c.id === effectiveFilter)?.label || 'Tất cả'} · ${stockSummary}`}
                        onChange={(id) => { setGroupFilter(id); setSearch('') }}
                        items={[
                            { value: 'all', label: 'Tất cả', count: `${allIngredients.length} loại` },
                            ...groupChips.map((c, i) => ({ value: c.id, label: c.label, count: `${c.count} loại`, divider: i === 0 })),
                        ]}
                        align="center"
                        triggerClassName="mt-1 gap-1 pl-5 text-[11px] leading-4 text-text/80 uppercase tabular-nums"
                    />
                ) : (
                    // Chưa chia nhóm: cùng kiểu dòng trên nhưng không có gì để lọc.
                    <span className={`mt-1 text-[11px] leading-4 font-bold text-text/80 uppercase tabular-nums ${stocksLoaded ? '' : 'invisible'}`}>Tất cả · {stockSummary}</span>
                )}
                tabs={canEdit && activeView !== 'stocking' ? INGREDIENT_TABS : undefined}
                activeTab={activeView}
                onTabSelect={(key) => {
                    if (key === 'management' && auditLocked) { navigate('/subscription', { state: { preselectAddressId: addressId, from: '/inventory/management' } }); return }
                    guardLeave(() => setView(key))
                }}
            >
            {activeView === 'stocking' && (
                <div className="flex gap-2 h-11">
                    <div className="relative flex-1">
                    <Search size={16} className="absolute left-3 top-1/2 -translate-y-1/2 text-text-dim pointer-events-none" />
                    <input
                        type="text"
                        value={search}
                        onChange={e => setSearch(e.target.value)}
                        aria-label="Tìm nguyên liệu"
                        className={`w-full h-full pl-9 ${canEdit ? 'pr-12' : 'pr-3'} rounded-[12px] bg-surface border border-border/60 text-text text-[14px] focus:outline-none focus:border-primary/60 focus:ring-2 focus:ring-primary/20`}
                    />
                    {canEdit && (
                        <button
                            onClick={() => navigate('/inventory/restock-summary', { state: location.state })}
                            aria-label="Báo cáo nhập kho"
                            title="Báo cáo nhập kho"
                            className="absolute right-0 top-0 bottom-0 w-11 flex items-center justify-center rounded-r-[12px] bg-info/15 text-info active:scale-95 transition-all hover:bg-info/25"
                        >
                            <ClipboardList size={18} />
                        </button>
                    )}
                    </div>
                    {canManageCatalog && (
                        <button
                            onClick={() => setShowCreateModal(true)}
                            aria-label="Tạo nguyên liệu"
                            className="shrink-0 px-3 rounded-[12px] bg-primary text-bg text-[12px] font-black uppercase active:scale-95 transition-all hover:bg-primary/90"
                        >
                            Tạo mới
                        </button>
                    )}
                </div>
            )}
            {tour.element}
            </MenuPageHeader>

            <main ref={mainRef} className="flex-1 overflow-y-auto px-4 pt-4 pb-8 bg-bg lg:px-8"><div className="lg:max-w-[1280px] lg:mx-auto">
                {activeView === 'management' ? (
                    <InventoryAuditTab
                        dateScope={dateScope}
                        onUnsavedChange={setUnsavedKey}
                        showToast={showToast}
                        showError={showError}
                    />
                ) : (<>
                {canManageCatalog && keyMismatches.hasIssues && !isDismissed && (
                    <KeyMismatchBanner
                        mismatches={keyMismatches}
                        onView={() => setShowKeySync(true)}
                        onDismiss={handleDismissBanner}
                    />
                )}

                {activeView === 'warehouse' && stockView === 'warehouse' ? (
                    <WarehouseAuditTab
                        key={addressId}
                        addressId={addressId}
                        ingredients={allIngredients}
                        ingredientCosts={ingredientCosts}
                        stockByIngredient={stockByIngredient}
                        configByIngredient={configByIngredient}
                        ingredientUnits={ingredientUnits}
                        reload={loadStocks}
                        showToast={showToast}
                        showError={showError}
                    />
                ) : (
                <div className="grid grid-cols-1 gap-2.5 md:grid-cols-2 md:gap-3 lg:grid-cols-3 2xl:grid-cols-4">
                    {(!stocksLoaded || activeView === 'warehouse') && [0, 1, 2, 3, 4].map(i => <Skeleton key={i} className="h-[120px] rounded-[14px]" />)}
                    {stocksLoaded && activeView !== 'warehouse' && visibleIngredients.map(ingredient => {
                        const cfg = configByIngredient.get(ingredient)
                        return (
                            <Fragment key={ingredient}>
                            <IngredientCostItem
                                ingredient={ingredient}
                                storedUnit={ingredientUnits[ingredient]}
                                canEdit={canEdit}
                                packSize={cfg?.pack_size}
                                packUnit={cfg?.pack_unit}
                                pack2={pack2Of(cfg)}
                                tareWeight={cfg?.tare_weight}
                                minStock={cfg?.min_stock}
                                minCounterStock={cfg?.min_counter_stock}
                                hubGroup={hubGroup}
                                stockData={stockByIngredient.get(ingredient)}
                                dailyContext={dailyContext[ingredient]}
                                onOpen={openIngredient}
                            />
                            {tour.inlineBar && ingredient === firstIngredient && <div className="col-span-full">{tour.inlineBar}</div>}
                            </Fragment>
                        )
                    })}
                    {stocksLoaded && activeView !== 'warehouse' && visibleIngredients.length === 0 && (
                        <p className="col-span-full text-text-secondary text-[13px] text-center py-6">
                            {search.trim()
                                ? 'Không tìm thấy nguyên liệu nào.'
                                : allIngredients.length === 0 ? 'Chưa có nguyên liệu nào.' : 'Chưa có nguyên liệu trong nhóm này.'}
                        </p>
                    )}
                </div>
                )}
                </>)}
            </div>
            </main>

            {showCreateModal && (
                <Dialog
                    onClose={() => !saving && setShowCreateModal(false)}
                    panelClassName={FORM_DIALOG_PANEL}
                >
                        <SheetHeader title="Tạo nguyên liệu mới" onClose={() => setShowCreateModal(false)} closeDisabled={saving} />
                        <hr className="-mx-5 border-border/60" />
                        <CreateIngredientForm groups={ingredientGroups} saving={saving} onManageGroups={canManage ? () => setShowGroupsSheet(true) : undefined} onSubmit={handleCreateIngredient}
                            findExisting={n => { const k = normalizeIngredientKey(n); return k in ingredientCosts ? k : null }}
                            onOpenExisting={k => { setShowCreateModal(false); openIngredient(k) }} />
                </Dialog>
            )}

            {showGroupsSheet && addressId && (
                <IngredientGroupsSheet
                    groups={ingredientGroups ?? []}
                    countByGroup={countByGroup}
                    ingredients={allIngredients}
                    groupOf={gidOf}
                    addressId={addressId}
                    onChanged={() => refreshProducts?.()}
                    onError={showError}
                    onClose={() => setShowGroupsSheet(false)}
                />
            )}

            {saving && (
                <div className="fixed bottom-4 right-4 z-50 pointer-events-none">
                    <span className="text-text-secondary text-[11px] animate-pulse">Đang lưu...</span>
                </div>
            )}

            {showKeySync && <KeySyncModal
                onClose={() => setShowKeySync(false)}
                mismatches={keyMismatches}
                recipes={liveRecipes}
                allRecipes={contextRecipes || []}
                products={contextProducts || []}
                productExtras={contextProductExtras || {}}
                extraIngredients={liveExtraIngredients}
                ingredientCosts={ingredientCosts}
                addressId={addressId}
                onIgnoreKey={handleIgnoreOrphan}
                onAssignKey={handleAssignOrphan}
                onComplete={async () => {
                    await Promise.all([loadStocks(), refreshProducts?.()])
                }}
            />}
        </div>
    )
}
