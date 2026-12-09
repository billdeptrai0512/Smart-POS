import { useState, useEffect, useMemo, useCallback, useRef } from 'react'
import { useHistory } from '../contexts/HistoryContext'
import { useProducts } from '../contexts/ProductContext'
import { useAddress } from '../contexts/AddressContext'
import { useAuth } from '../contexts/AuthContext'
import { useToast } from './useToast'
import { useShiftInventoryState } from './useShiftInventoryState'
import { fetchForecastDays } from '../services/reportService'
import { fetchTransferToAddress } from '../services/warehouseTransferService'
import { getPendingOrders } from './useOfflineSync'
import { calculateEstimatedConsumption, orderItemsOf, isLiveOrder, forecastFromWeeks, r1, usedOf, type UsageMap } from '../utils/inventory'
import {
    buildPrepTodayList, buildDepletedList, type PrepConfirmed, mergePrepItems, isPrepDone, isPrepFilled,
    HISTORY_OFFSETS_TODAY, RECENT_OFFSETS_TODAY, type SentMap,
} from '../utils/prepToday'
import { ingredientLabel } from '../utils/ingredients'
import { productionUsage, mergeUsage } from '../utils/production'
import { isSameDayVN, dateStringVN } from '../utils/dateVN'
import type { Row } from '../types/domain'

// Notice dữ liệu ở đỉnh /pos ("Chuẩn bị hôm nay") và /inventory ("Soạn cho mai"; "Bổ sung tồn kho" tính ở WarehousePrepNotice): danh sách tính
// TRỰC TIẾP theo đơn đang bán, ghi xuống qua đúng đường của /report (useShiftInventoryState.
// pushInventory — merge RPC theo delta, Realtime) nên 2 máy không đè nhau. Mỗi hook chỉ mount ở trang
// của mình — cùng lúc không bao giờ có 2 instance (các trang là route khác nhau).

// Ảnh chụp kết quả tính gần nhất theo (loại, địa chỉ, ngày). Vào lại trang thì dải hiện NGAY từ ảnh chụp
// (stale-while-revalidate) thay vì đợi ~8 request mới có số — dải khỏi nháy vào/ra và khỏi đẩy nội dung trang xuống
// muộn; tính xong (`ready`) thì thay bằng số thật. Chỉ để HIỂN THỊ: thao tác ghi vẫn chờ `ready`.
// ponytail: Map module-level, không persist qua reload; quá hạn thì bỏ — nâng lên localStorage nếu cần cả lúc mở app.
const SNAPSHOT_TTL_MS = 10 * 60_000
const snapshots = new Map<string, { live: unknown; t: number }>()
// Các hook ở đây chỉ chạy trong vùng đã chọn địa chỉ (POS shell) — thiếu địa chỉ là lỗi lập trình, ném rõ thay vì TypeError trần.
function useSelectedAddress() {
    const { selectedAddress } = useAddress()
    if (!selectedAddress) throw new Error('usePrepNotice cần địa chỉ đã chọn')
    return selectedAddress
}

function useSnapshot<T>(kind: string, live: T, ready: boolean): T {
    const selectedAddress = useSelectedAddress()
    const key = `${kind}|${selectedAddress.id}|${dateStringVN()}`
    useEffect(() => { if (ready) snapshots.set(key, { live, t: Date.now() }) })
    // Chỉ đọc ảnh chụp lúc mount (đó là lúc cần nó); đổi địa chỉ/ngày giữa chừng (key khác) thì không dùng ảnh của key cũ.
    const [seed] = useState(() => {
        const s = snapshots.get(key)
        return s && Date.now() - s.t <= SNAPSHOT_TTL_MS ? { key, live: s.live as T } : null
    })
    return ready || seed?.key !== key ? live : seed!.live
}

// Phần chung: nạp đơn hôm nay + dự báo cùng thứ 3 tuần trước + trạng thái kiểm kê, và báo `ready`.
function useShiftPrepBase(offsets: number[], recent: number[]) {
    const selectedAddress = useSelectedAddress()
    const { recipes, extraIngredients, ingredientConfigs, productionRows } = useProducts()
    const { todayOrders, todayExpenses, handleLoadHistory } = useHistory()
    const { toast, showToast, showError } = useToast()
    const todayISO = dateStringVN()

    const onConflict = useCallback((ingredient: string) => {
        showToast(`${ingredientLabel(ingredient)}: vừa được cập nhật từ máy khác, kiểm tra lại`, 'warning')
    }, [showToast])
    // Danh mục NVL lấy từ ProductContext (đã nạp sẵn) — khỏi fetch lại ingredient_costs/ingredient_groups mỗi lần vào trang.
    const inventory = useShiftInventoryState(selectedAddress.id, selectedAddress.ingredient_sort_order, todayISO, onConflict, undefined, { ingredientRows: ingredientConfigs })

    // Các trang này KHÔNG tự nạp đơn hôm nay (chỉ /history, /report nạp) — không nạp thì usedMap
    // thiếu cả đơn đã bán trước khi mở máy ⇒ Lý thuyết sai, và systemTotalRevenue (chụp vào phiếu chốt khi
    // push tạo phiếu mới) thiếu. Nạp hỏng ⇒ không tính gì (ready=false) thay vì tính trên dữ liệu thiếu.
    const [historyOk, setHistoryOk] = useState(false)
    useEffect(() => {
        let alive = true
        Promise.resolve(handleLoadHistory()).then(ok => { if (alive) setHistoryOk(ok !== false) })
        return () => { alive = false }
        // handleLoadHistory đổi identity mỗi render (hàm thường trong POSContext) — chỉ nạp lại khi đổi địa chỉ/ngày.
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [selectedAddress.id, todayISO])

    // Dự báo cùng thứ — service cache theo address+offset+day nên mở lại trang rẻ. Tải hỏng thì service ném lỗi
    // (không cache) → weeks giữ null → ready=false: thà không báo còn hơn báo trên "lịch sử rỗng" giả.
    const [weeks, setWeeks] = useState<Row[][] | null>(null)
    useEffect(() => {
        let alive = true
        fetchForecastDays(selectedAddress.id, offsets, recent)
            .then(w => { if (alive) setWeeks(w) })
            .catch(() => {})
        return () => { alive = false }
        // offsets là hằng số module của từng hook.
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [selectedAddress.id, todayISO])

    // Đơn hôm nay (online + chờ đồng bộ). todayOrders đổi mỗi đơn mới → usedMap tính lại.
    const offlineToday = useMemo(
        () => getPendingOrders().filter(o => isSameDayVN(new Date(o.createdAt), new Date())),
        // eslint-disable-next-line react-hooks/exhaustive-deps
        [todayOrders])
    const liveOrders = useMemo(() => [...todayOrders, ...offlineToday].filter(isLiveOrder), [todayOrders, offlineToday])
    const usedMap = useMemo(
        () => calculateEstimatedConsumption(liveOrders.flatMap(orderItemsOf), recipes, extraIngredients),
        [liveOrders, recipes, extraIngredients])
    const todayProduction = useMemo(() => productionUsage(productionRows.filter(p => dateStringVN(new Date(p.created_at)) === dateStringVN())), [productionRows])
    // Tồn quầy HIỆN CÓ của NVL đã đếm Cuối kỳ hôm nay = số đếm − tiêu hao (đơn + mẻ sản xuất) SAU giờ đếm. Cùng công thức
    // estimateCounterRow (trang chi tiết NVL), nhưng tính sống theo đơn trong máy thay vì chờ tải lại tồn từ server.
    // Nhập thêm SAU giờ đếm = restock hiện tại − restock_at_count (server ghi lúc đóng dấu giờ đếm) → cộng vào.
    // Entry cũ chưa có giờ đếm → coi như vừa đếm (không trừ gì); chưa có restock_at_count → không cộng (countTracked = false,
    // "Cần lấy thêm" tự cộng phần vừa lấy trong lần mở modal như trước).
    const { inventoryInputs, countedAt, restockInputs: restockNow } = inventory
    const { counterNow, countTracked } = useMemo(() => {
        const out: UsageMap = {}
        const tracked: Record<string, boolean> = {}
        const usedAfter = new Map<number, UsageMap>()
        for (const [ing, v] of Object.entries(inventoryInputs)) {
            if (v === undefined || v === '') continue
            const stamp = countedAt[ing]
            const t = stamp?.at ? new Date(stamp.at).getTime() : null
            if (t != null && !usedAfter.has(t)) {
                const orders = liveOrders.filter(o => new Date('createdAt' in o ? o.createdAt : o.created_at).getTime() > t)
                const prod = productionRows.filter(p => dateStringVN(new Date(p.created_at)) === dateStringVN() && new Date(p.created_at).getTime() > t)
                usedAfter.set(t, mergeUsage(calculateEstimatedConsumption(orders.flatMap(orderItemsOf), recipes, extraIngredients), productionUsage(prod)))
            }
            const rac = stamp?.restockAtCount
            if (rac != null) tracked[ing] = true
            out[ing] = r1(Number(v) - (t != null ? usedOf(usedAfter.get(t)!, ing) : 0) + (rac != null ? r1(r1(restockNow[ing]) - rac) : 0))
        }
        return { counterNow: out, countTracked: tracked }
    }, [inventoryInputs, countedAt, restockNow, liveOrders, productionRows, recipes, extraIngredients])
    const systemTotalRevenue = useMemo(() => liveOrders.reduce((sum, o) => sum + (o.total || 0), 0), [liveOrders])
    const forecastMap = useMemo(
        () => forecastFromWeeks(weeks || [], recipes, extraIngredients),
        [weeks, recipes, extraIngredients])

    // Chưa tải xong thì mọi map rỗng ⇒ NVL nào cũng trông "chưa soạn" ⇒ notice nháy sai. Chờ đủ.
    const ready = historyOk && weeks !== null && inventory.closingLoaded && inventory.stocksLoaded && !inventory.isLoadingIngredients
    const common = {
        ingredientsList: inventory.ingredientsList, openingInputs: inventory.openingInputs, openingStock: inventory.openingStock,
        warehouseStocks: inventory.warehouseStocks, usedMap, producedMap: todayProduction, counterNow, countTracked,
    }
    return { inventory, ready, common, forecastMap, usedMap, systemTotalRevenue, todayExpenses, toast, showToast, showError, handleLoadHistory }
}

// /pos — "Chuẩn bị hôm nay": NVL cần lấy từ kho dự trữ ra quầy (soạn sáng nay chưa xong, hoặc Lý thuyết ở
// quầy đã về 0 giữa ca). Nhân viên xác nhận ngay trong modal → ghi vào Nhập thêm (restock) của ca.
export function usePrepNotice() {
    const { profile } = useAuth()
    const base = useShiftPrepBase(HISTORY_OFFSETS_TODAY, RECENT_OFFSETS_TODAY)
    const { inventory, common, forecastMap, systemTotalRevenue, toast, showToast, showError } = base
    const { restockInputs, skipped } = inventory
    const selectedAddress = useSelectedAddress()

    // Hàng kho tổng đã chốt chia cho chi nhánh này hôm nay — đọc 1 lần lúc mở (quản lý sửa sau đó thì vào lại trang).
    // Lỗi/chưa có phiếu = {} (vẫn soạn theo dự báo như cũ); chờ đọc xong mới `ready` để dòng khỏi đổi số giữa chừng.
    const [sent, setSent] = useState<SentMap | null>(null)
    useEffect(() => {
        let alive = true
        fetchTransferToAddress(selectedAddress.id!, dateStringVN()).catch(() => ({})).then(m => { if (alive) setSent(m) })
        return () => { alive = false }
    }, [selectedAddress.id])
    const ready = base.ready && sent !== null

    // Món hết giữa ca vừa lấy trong lần mở modal này → { ingredient: { qty, warehouse } }. Giữ món ở lại danh sách làm dòng
    // "Đã lấy" đến khi đóng modal (settle); bấm lại dòng đó = hoàn tác đúng số đã lấy.
    const [confirmed, setConfirmed] = useState<PrepConfirmed>({})
    // Món soạn đầu ca: số "Tồn kho" tính ngay lúc bấm (kho hiện − phần vừa lấy / + phần hoàn tác) thay vì chờ lưu + tải lại
    // (~0,5–1s, số nhảy trễ sau khi viên đã đổi). Giữ tới khi đóng modal, lúc đó số server đã khớp.
    const [frozenWh, setFrozenWh] = useState<Record<string, number>>({})
    const settle = useCallback(() => { setConfirmed({}); setFrozenWh({}) }, [])

    const allItems = useMemo(() => {
        if (!ready) return []
        return mergePrepItems(
            buildPrepTodayList({ ...common, restockInputs, lastWeekUsedMap: forecastMap, sent: sent! }),
            buildDepletedList({ ...common, restockInputs, skipped, effectiveWarehouseStocks: inventory.effectiveWarehouseStocks, confirmed }),
            restockInputs)
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [ready, common.ingredientsList, common.openingInputs, common.openingStock, common.warehouseStocks, common.usedMap, common.producedMap, common.counterNow, common.countTracked,
        inventory.effectiveWarehouseStocks, forecastMap, restockInputs, skipped, confirmed, sent])

    // Thành phẩm không "lấy từ kho" mà là LÀM: tách khỏi checklist Lấy, hiện ở danh sách riêng với lượng còn phải làm
    // (cần − đã sản xuất hôm nay; mẻ sản xuất là tiêu hao âm của thành phẩm nên cộng vào "cần").
    const { batchKeys } = useProducts()
    const items = useMemo(
        () => allItems.filter(it => !batchKeys.has(it.ingredient))
            .map(it => (it.kind !== 'depleted' && frozenWh[it.ingredient] != null ? { ...it, warehouse: frozenWh[it.ingredient] } : it)),
        [allItems, batchKeys, frozenWh])
    const batchItems = useMemo(
        () => allItems.filter(it => batchKeys.has(it.ingredient))
            .map(it => ({ ...it, need: r1((it.need ?? 0) + (common.producedMap[it.ingredient] ?? 0)) }))
            .filter(it => it.need > 0),
        [allItems, batchKeys, common.producedMap])

    const checked = useMemo(
        () => Object.fromEntries(items.map(it => [it.ingredient, isPrepDone(it, restockInputs, skipped)])),
        [items, restockInputs, skipped])
    const pendingCount = items.filter(it => !it.locked && !checked[it.ingredient]).length + batchItems.length
    const view = useSnapshot('pos', { items, batchItems, checked, skipped, pendingCount }, ready)

    // Autosave debounce — cùng kiểu triggerAutoSave của /report: gom nhiều tick thành 1 lần đẩy,
    // ref luôn trỏ bản mới nhất để timer đọc đúng state hiện tại.
    const pushRef = useRef<(() => Promise<void>) | null>(null)
    const timerRef = useRef<ReturnType<typeof setTimeout> | null>(null)
    const tickRef = useRef(0) // tăng mỗi lần bấm Lấy — biết có lần bấm mới chen vào lúc đang lưu không
    const failsRef = useRef(0)
    const schedulePush = useCallback((delay = 450) => {
        if (timerRef.current) clearTimeout(timerRef.current)
        timerRef.current = setTimeout(() => pushRef.current?.(), delay)
    }, [])
    pushRef.current = async () => {
        if (!inventory.isDirty) return
        const tick = tickRef.current
        try {
            const row = await inventory.pushInventory(profile?.id, systemTotalRevenue)
            if (row) await inventory.reloadStocks() // kho dự trữ đã trừ → số "Tồn kho" trong modal tươi lại
            // Lưu xong, server đã khớp → bỏ số tạm (số tạm chỉ sống trong lúc chờ lưu). Có lần bấm mới chen vào thì giữ,
            // lần lưu sau sẽ dọn. Lưu lỗi: giữ số tạm — khớp với viên "Đã lấy" vẫn chờ lưu lại, toast lỗi đã báo.
            if (row && tick === tickRef.current) setFrozenWh({})
            // Bấm chen lúc đang lưu thì lượt đó bị bỏ qua (kể cả bấm rồi bỏ ngay) → soát lại 1 lượt; sạch thì không làm gì.
            if (row) { failsRef.current = 0; schedulePush() }
        } catch (err) {
            showError(err, 'Lưu nhập thêm từ kho')
            // ponytail: thử lại 3 lần cách 5s; mất mạng lâu hơn thì chờ lần bấm kế — cần chắc hơn thì đưa vào hàng đợi offline.
            if (++failsRef.current <= 3) schedulePush(5000)
        }
    }
    // Rời trang trong lúc timer chờ → đẩy NGAY thay vì bỏ (nếu bỏ, lần xác nhận vừa bấm mất im lặng).
    useEffect(() => () => {
        if (timerRef.current) { clearTimeout(timerRef.current); pushRef.current?.() }
    }, [])

    // Xác nhận "đã lấy từ kho ra quầy". Món sáng nay: tick/untick như /report (đổ số quy đổi nguyên
    // bịch, kẹp theo kho). Món đã hết giữa ca: CỘNG THÊM 1 lần vào Nhập thêm (không bỏ tick — Lý thuyết
    // > 0 lại thì tự rớt khỏi danh sách).
    const confirmPrep = useCallback((ingredient: string, qty?: number) => {
        const it = items.find(i => i.ingredient === ingredient && !i.locked)
        if (!it) return
        const filled = isPrepFilled(restockInputs[ingredient])
        const noStock = () => showToast(`${ingredientLabel(ingredient)}: kho dự trữ đã hết, nhập kho trước`, 'error')
        let next: number | string
        const fillQty = qty ?? it.fillQty ?? 0 // qty = số nhân viên sửa tay, không có thì theo gợi ý
        if (it.kind === 'depleted') {
            if (it.taken != null) {
                const back = r1(Number(restockInputs[ingredient] || 0) - it.taken)
                inventory.onRestockChange(ingredient, back > 0 ? String(back) : '')
                // qty 0 = đã hoàn tác; vẫn giữ mục để kho đóng băng về số trước khi lấy (xoá đi thì số nhảy 1 → 0 → 1 như lúc tick).
                const taken = it.taken
                setConfirmed(c => ({ ...c, [ingredient]: { qty: 0, warehouse: it.warehouse == null ? null : r1(it.warehouse + taken) } }))
                schedulePush()
                return
            }
            if (fillQty <= 0) return noStock()
            next = r1(Number(restockInputs[ingredient] || 0) + fillQty)
            const warehouse = it.warehouse == null ? null : Math.max(0, r1(it.warehouse - fillQty))
            setConfirmed(c => ({ ...c, [ingredient]: { qty: fillQty, warehouse } }))
        } else {
            const fill = it.warehouse != null ? Math.min(fillQty, it.warehouse) : fillQty
            if (!filled && !(fill > 0)) return noStock()
            next = filled ? '' : fill
            const wh = it.warehouse
            tickRef.current++
            if (wh != null) setFrozenWh(f => ({ ...f, [ingredient]: Math.max(0, r1(filled ? wh + Number(restockInputs[ingredient] || 0) : wh - fill)) }))
        }
        inventory.onRestockChange(ingredient, String(next))
        if (skipped[ingredient]) inventory.onSkipToggle(ingredient, false) // lấy / bỏ tick là quyết định mới, đè lên "bỏ qua" cũ
        schedulePush()
    }, [items, restockInputs, skipped, inventory, schedulePush, showToast])

    const toggleSkip = useCallback((ingredient: string) => {
        const willSkip = !skipped[ingredient]
        // Không đụng Nhập thêm: dòng sáng đã lấy thì không có ✕, còn ✕ ở "Cần lấy thêm" chỉ là không lấy THÊM.
        inventory.onSkipToggle(ingredient, willSkip)
        // Giữ dòng "Cần lấy thêm" lại tới khi đóng modal để còn nút ↩ (qty 0 = chưa lấy gì).
        const it = items.find(i => i.ingredient === ingredient && !i.locked)
        if (willSkip && it?.kind === 'depleted') setConfirmed(c => ({ ...c, [ingredient]: { qty: 0, warehouse: it.warehouse ?? null } }))
        schedulePush()
    }, [items, skipped, inventory, schedulePush])

    return { ...view, ready, confirmPrep, toggleSkip, settle, toast, reloadStocks: inventory.reloadStocks }
}
