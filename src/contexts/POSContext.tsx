import { useState, useEffect, useCallback, useRef, useMemo } from 'react'
import { nativePrinterIp } from '../lib/escposBitmap'
import { printKitchenTicket } from '../components/common/KitchenTicket'
import { submitOrder, editOrder, fetchOrdersByIds, fetchTodayOrders, deleteOrder, updateOrderDiscount, fetchTodayExpenses, insertExpense, updateExpense, deleteExpense, fetchRecentOrders, extractRounds, mergeTableLines, type OpenTable } from '../services/orderService'
import { invalidateReportCache } from '../services/cache'
import {
    isNetworkError, cartTotal, cartOrderCount, cartDiscountTotal, newCartLine, patchLine, removeLatestOfProduct, toggleExtraOnLast, toggleToppingOnLast,
    setStickyExtraOnLast, buildLastOrderFromDB, buildLastOrderFromCart, mergeFetchedOrders, computeSubmitTotals, pendingOrderItems, submitLines, appendRoundToTables,
    buildOptimisticRound, buildOptimisticOrder, cartItemsFromRound, seedRoundDiscounts, repriceCart, type LastOrder,
} from '../services/cartOps'
import { upsertSession } from '../services/authService'
import { useOfflineSync, addPendingOrder } from '../hooks/useOfflineSync'
import { useOrdersPoll } from '../hooks/useOrdersPoll'
import { usePosTables } from '../hooks/usePosTables'
import { dateStringVN, isSameDayVN } from '../utils/dateVN'
import { calculateItemCost } from '../utils'
import { cartBelongsToAddress, shouldRestoreCartOnFailure } from '../utils/posCartGuards'
import { readJSON, writeJSON } from '../utils/storage'
import { markSetupStep } from '../utils/setupChecklist'
import { useProducts } from './ProductContext'
import { useAddress } from './AddressContext'
import { useAuth } from './AuthContext'
import { Outlet, useLocation } from 'react-router-dom'
import { useToast } from '../hooks/useToast'
import { STORAGE_KEYS } from '../constants/storageKeys'
import { CartContext, type CartContextValue } from './CartContext'
import { StatsContext, type StatsContextValue } from './StatsContext'
import { HistoryContext, type HistoryContextValue } from './HistoryContext'
import type { CartExtra, CartItem, CartTopping, Discount, EditingOrder, Row, UUID } from '../types/domain'

export function POSProvider() {
    const { products, recipes, ingredientCosts, extraIngredients, productExtras, productToppings, productDiscounts } = useProducts()
    const { addressId, selectedAddress } = useAddress()
    const { profile, hasSession } = useAuth()
    // POSProvider bọc chung /pos, /history, /report, /category, /inventory (App.tsx) —
    // nhưng recentOrders/openTables chỉ mỗi /pos render. Trước đây 2 effect
    // dưới (thống kê hôm nay + mở bàn) chạy ngay khi addressId có, bất kể trang nào đang mở:
    // vào thẳng /history qua "Lối tắt" ở /addresses (không qua /pos) vẫn kéo
    // fetchRecentOrders + fetchOpenTables (join nặng, dine-in) chạy song song với 3 request
    // /history thật sự cần → tranh connection cho không. Gate theo pathname==='/pos', chỉ fetch
    // 1 LẦN cho mỗi addressId (không refetch mỗi lần quay lại /pos — poll/realtime lo phần cập
    // nhật tiếp theo).
    const { pathname } = useLocation()
    const isPosPage = pathname === '/pos'

    // Mirror for the cart handlers below (useCallback'd with empty/near-empty deps
    // so ProductCard's React.memo actually bails out on untouched cards — otherwise
    // MenuGrid re-renders EVERY product card on every single tap). Same "ref mirror"
    // idiom as cartRef/revenueRef above, just for state these handlers need to read
    // without becoming unstable every render.
    const enabledStickyExtraIdsRef = useRef<string[]>([])
    // ---- Persisted State ----
    // Giỏ và nhãn bàn thuộc về ĐÚNG MỘT chi nhánh, nhưng localStorage không ghi điều đó.
    // Đổi chi nhánh qua màn /addresses làm POSProvider unmount rồi mount lại hẳn, nên
    // effect "đổi địa chỉ = bỏ giỏ" bên dưới KHÔNG chạy (bản mới sinh ra đã thấy địa chỉ
    // mới ngay từ đầu) — giỏ/bàn của quán cũ sống sang quán mới và cú gửi tiếp theo ghi
    // nguyên đợt đó vào SAI address_id. Đóng dấu chi nhánh vào localStorage và chỉ nạp
    // lại khi trùng.
    // Hàm, không phải const: chỉ hai initializer bên dưới cần nó và chúng chỉ chạy lúc
    // mount — để thành const là đọc localStorage lại sau mỗi cú chạm món.
    const persistedForThisAddress = () => cartBelongsToAddress(localStorage.getItem(STORAGE_KEYS.CART_ADDRESS), addressId)

    const [cart, setCart] = useState<CartItem[]>(() => persistedForThisAddress() ? readJSON<CartItem[]>(STORAGE_KEYS.CART, []) : [])
    // Initialized to cart (not []) so a cart restored from localStorage on mount is
    // visible to handleAddItem immediately — otherwise there's a window before the
    // [cart] sync effect below runs where a fast tap reads a stale empty ref and
    // silently overwrites the restored cart.
    const cartRef = useRef(cart)
    // Bàn của đợt ĐANG dựng. '' = chưa chọn / đơn mang đi.
    // Persist như giỏ để đi qua /history hay reload rồi quay lại vẫn còn; gửi
    // xong thì handleConfirm trả về '' (xem ở đó).
    const [tableName, setTableName] = useState(() => persistedForThisAddress() ? (localStorage.getItem(STORAGE_KEYS.TABLE) || '') : '')
    useEffect(() => { localStorage.setItem(STORAGE_KEYS.TABLE, tableName) }, [tableName])
    // Đơn đang sửa tại chỗ (editOrderInCart). Ref cho handleConfirm (đọc đồng bộ như cartRef).
    const [editing, setEditingState] = useState<EditingOrder | null>(() => persistedForThisAddress() ? readJSON<EditingOrder | null>(STORAGE_KEYS.EDITING, null) : null)
    const editingRef = useRef(editing)
    const setEditing = useCallback((e: EditingOrder | null) => {
        editingRef.current = e
        setEditingState(e)
        writeJSON(STORAGE_KEYS.EDITING, e)
    }, [])
    const [enabledStickyExtraIds, setEnabledStickyExtraIds] = useState<string[]>([])
    const [isOnline, setIsOnline] = useState(navigator.onLine)
    const { toast, showToast, showError, reportError } = useToast()
    const { openTables, setOpenTables, tablesLoaded, refreshTables, toggleMark, handleCloseTable, moveTableRounds, markTablesStale } = usePosTables({ addressId, isPosPage, setTableName, showToast, showError })

    // ---- History State ----
    const [todayOrders, setTodayOrders] = useState<Row[]>([])
    // Bản sao đọc-đồng-bộ cho vòng poll đồng bộ (nó sống trong effect, đọc state trực
    // tiếp là đọc mãi bản của lần mount đầu tiên).
    const todayOrdersRef = useRef<Row[]>([])
    todayOrdersRef.current = todayOrders
    const historyFetchedRef = useRef<{ addressId: UUID | null; at: number }>({ addressId: null, at: 0 }) // last successful handleLoadHistory fetch
    const historyInflightRef = useRef<{ addressId: UUID | null; promise: Promise<boolean> } | null>(null) // { addressId, promise } — lượt handleLoadHistory đang bay
    const [todayExpenses, setTodayExpenses] = useState<Row[]>([])
    const [isLoadingHistory, setIsLoadingHistory] = useState(false)
    // Order ids that just arrived from ANOTHER device (set by the sync poll below),
    // so /history can glow those rows briefly — otherwise a synced-in row looks
    // identical to one that's been sitting there all along.
    const [justArrivedIds, setJustArrivedIds] = useState<Set<UUID>>(() => new Set())
    const justArrivedTimerRef = useRef<ReturnType<typeof setTimeout> | undefined>(undefined)
    // Last few orders, newest first (max 3) — shown in the header "Nhật ký" card.
    const [recentOrders, setRecentOrders] = useState<LastOrder[]>([])
    const [recentLoaded, setRecentLoaded] = useState(false) // false → Nhật ký hiện skeleton 3 dòng thay vì khung trống
    // createdAt of the row that should play the slide-in. Set only on a local
    // commit so the realtime DB echo (which refetches with a different server
    // timestamp → different key → remount) can't replay the animation.
    const [enterKey, setEnterKey] = useState<string | null>(null)

    // Giỏ là state toàn cục, không gắn với địa chỉ nào — không bỏ thì cả bàn đang dựng
    // sống sót sang chi nhánh mới và lần gửi sau ghi sang SAI địa chỉ.
    // Đổi chi nhánh = bỏ giỏ. Bỏ qua lần đầu (prev null) để giỏ khôi phục từ
    // localStorage lúc cold-start không bị xoá oan.

    // Dọn sạch giỏ. Ref trước state: cartRef là guard đồng bộ cho double-tap, phải rỗng
    // ngay trong cùng cú chạm chứ không đợi render sau. Ghi localStorage thẳng vì mấy chỗ
    // gọi hàm này (rời màn, chốt đơn) có thể unmount trước khi daemon debounce kịp chạy.
    // Khai ở đây (không phải cạnh các handler giỏ bên dưới) vì effect ngay sau cần nó
    // trong dep list — dep list chạy lúc render, tham chiếu hàm khai sau là ReferenceError.
    const clearCart = useCallback(() => {
        cartRef.current = []
        setCart([])
        localStorage.setItem(STORAGE_KEYS.CART, '[]')
        setEditing(null) // giỏ rỗng = thôi sửa đơn (Huỷ sửa, đổi chi nhánh, đã Lưu sửa)
    }, [setEditing])

    const prevAddressIdRef = useRef(addressId)
    useEffect(() => {
        const prev = prevAddressIdRef.current
        prevAddressIdRef.current = addressId
        if (!prev || !addressId || prev === addressId) return
        if (cartRef.current.length > 0) showToast('Đã bỏ giỏ hàng của chi nhánh trước', 'warning')
        clearCart()
        setTableName('')
        setOpenTables([])
        // Ghi thẳng, không đợi effect persist: đổi chi nhánh có thể kéo theo unmount nên
        // effect chưa chắc kịp chạy. Đóng dấu luôn chi nhánh mới để bản mount sau không
        // nạp lại giỏ/bàn vừa bị bỏ.
        localStorage.setItem(STORAGE_KEYS.TABLE, '')
        localStorage.setItem(STORAGE_KEYS.CART_ADDRESS, addressId)
    }, [addressId, showToast, clearCart, setOpenTables])

    // Lấy lại 3 đơn gần nhất từ server. Trả về promise để chỗ nào cần thì await.
    const refreshRecentOrders = useCallback((id: UUID | null) =>
        fetchRecentOrders(id, 3).then(recent => setRecentOrders(recent.map(buildLastOrderFromDB))), [])

    // ---- Offline sync ----
    const handleSyncComplete = useCallback(() => {
        if (!addressId) return
        showToast('Đã đồng bộ đơn hàng offline!', 'success')
    }, [addressId, showToast])

    const { getPendingCount, retrySync } = useOfflineSync(handleSyncComplete)

    // ---- Load data when /pos first becomes active for this address ----
    // Chỉ /pos render thẻ doanh thu/ly + "đơn gần nhất" (recentOrders) — tải 1 lần khi /pos
    // active cho địa chỉ hiện tại, không refetch mỗi lần quay lại /pos (poll lo cập nhật tiếp
    // theo); nhưng ĐỔI địa chỉ thì phải tải lại — statsRequestedRef reset riêng theo addressId.
    const statsRequestedRef = useRef(false)
    useEffect(() => { statsRequestedRef.current = false; setRecentLoaded(false) }, [addressId])
    useEffect(() => {
        if (!addressId || !isPosPage || statsRequestedRef.current) return
        statsRequestedRef.current = true

        async function load() {
            try {
                const recent = await fetchRecentOrders(addressId, 3)
                setRecentOrders(recent.map(buildLastOrderFromDB))
            } catch (error) {
                showError(error, 'Tải dữ liệu hôm nay')
            } finally {
                setRecentLoaded(true)
            }
        }
        load()
    }, [addressId, isPosPage, showError])

    // ---- Online/offline status ----
    useEffect(() => {
        const onOnline = () => setIsOnline(true)
        const onOffline = () => setIsOnline(false)
        window.addEventListener('online', onOnline)
        window.addEventListener('offline', onOffline)
        return () => {
            window.removeEventListener('online', onOnline)
            window.removeEventListener('offline', onOffline)
        }
    }, [])

    // ---- Auto-Reset New Day ----
    useEffect(() => {
        const checkNewDay = () => {
            const storedDate = localStorage.getItem(STORAGE_KEYS.CURRENT_DATE)
            const todayStr = dateStringVN()
            if (storedDate && storedDate !== todayStr) {
                if (navigator.onLine && addressId) showToast('Đã qua ngày mới, dữ liệu đã được làm mới!', 'info')
                localStorage.setItem(STORAGE_KEYS.CURRENT_DATE, todayStr)
            } else if (!storedDate) {
                localStorage.setItem(STORAGE_KEYS.CURRENT_DATE, todayStr)
            }
        }

        window.addEventListener('focus', checkNewDay)
        const handleVisibility = () => {
            if (document.visibilityState === 'visible') checkNewDay()
        }
        window.addEventListener('visibilitychange', handleVisibility)

        return () => {
            window.removeEventListener('focus', checkNewDay)
            window.removeEventListener('visibilitychange', handleVisibility)
        }
    }, [addressId, showToast])

    // ---- Đồng bộ đơn giữa các máy ----
    // Poll thay cho kênh realtime cũ — lý do đầy đủ ở hooks/useOrdersPoll.ts. Ở đây chỉ
    // còn việc áp kết quả vào state; hook lo nhịp, cổng màn hình và chuyện tab ẩn/hiện.
    useOrdersPoll({
        addressId,
        localOrdersRef: todayOrdersRef,
        onChange: ({ newOrders, editedOrders, patched, moneyChanged, tableChanged }) => {
            if (newOrders.length) {
                setTodayOrders(prev => {
                    // Giữa lúc poll bay về, chính máy này có thể vừa chốt một đơn và đã
                    // chèn hàng lạc quan cùng id — lọc lại tại thời điểm áp, đừng nhân đôi.
                    // Không sắp xếp: HistoryPage sắp theo createdAt trước khi hiện.
                    const have = new Set(prev.map(o => o.id))
                    const add = newOrders.filter(o => !have.has(o.id))
                    return add.length ? [...add, ...prev] : prev
                })
                // Đơn từ máy khác trông y hệt đơn đã nằm đó từ nãy — cho /history phát sáng
                // mấy dòng này vài giây để người ở quầy thấy mà không phải dò cả danh sách.
                setJustArrivedIds(prev => new Set([...prev, ...newOrders.map(o => o.id)]))
                clearTimeout(justArrivedTimerRef.current)
                justArrivedTimerRef.current = setTimeout(() => setJustArrivedIds(new Set()), 3000)
                // Thẻ Nhật ký trên header /pos: dựng thẳng từ hàng vừa có, không tốn query.
                // Lọc đơn đã xoá cho khớp fetchRecentOrders — máy kia có thể vừa tạo vừa
                // xoá nhầm trong cùng một nhịp poll, thẻ không được hiện đơn đã bỏ.
                setRecentOrders(prev => [...newOrders.filter(o => !o.deleted_at).map(buildLastOrderFromDB), ...prev]
                    .sort((a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime())
                    .slice(0, 3))
            }
            if (editedOrders.length) {
                // Đơn sửa tại chỗ (máy khác hoặc chính máy này): thay nguyên hàng để có món mới + edit_history.
                const byId = new Map(editedOrders.map(o => [o.id, o]))
                setTodayOrders(prev => prev.map(o => byId.get(o.id) || o))
            }
            if (patched.length) {
                const byId = new Map(patched.map(h => [h.id, h]))
                setTodayOrders(prev => prev.map(o => {
                    const head = byId.get(o.id)
                    // Ghi lại ĐỦ các cột đã so trong diffOrderHeads — thiếu cột nào là nhịp
                    // sau vẫn thấy lệch ở cột đó và lặp vô tận.
                    return head ? { ...o, ...head } : o
                }))
                // Sửa/xoá đơn là thao tác tay, hiếm — chịu một lượt fetch để thẻ Nhật ký kéo
                // đơn thứ 4 lên đúng chỗ đơn vừa bị xoá (giống hệt handleDeleteOrder tại chỗ).
                if (moneyChanged) refreshRecentOrders(addressId)
            }
            // Chỉ khi thay đổi thật sự động tới bàn. Sửa chiết khấu một đơn MANG ĐI mà kéo
            // fetchOpenTables (join order_items + products từng bàn) là trả giá cho không.
            // Lưới bàn chỉ có ở /pos — ở /history chỉ đánh dấu cũ, quay lại /pos thì effect
            // tải bàn ở trên tự chạy lại.
            if (tableChanged) {
                if (isPosPage) refreshTables()
                else markTablesStale()
            }
        },
        // Rời app lâu rồi quay lại. Vòng poll chỉ giỏi bắt từng đơn lẻ; cả quãng vắng thì
        // một lượt nạp đầy rẻ hơn (và ngắn hơn) một URL id=in.(...) ôm hết đơn đã lỡ.
        // Chi phí không nằm trong vòng poll nên cũng kéo ở đây.
        // handleLoadHistory nạp cả đơn lẫn chi phí trong một lượt Promise.all.
        onResume: () => {
            handleLoadHistory()
        },
    })

    // ---- Heartbeat for active_sessions ----
    useEffect(() => {
        // !hasSession: addressId đến từ cache nên effect này chạy được trước khi có token —
        // policy active_sessions cũng gọi auth_owner_id như addresses/users, xem AuthContext.
        if (!addressId || !hasSession) return

        // Chỉ còn nuôi last_seen cho màn /addresses hiện "ai đang trong ca". Trước đây
        // interval chạy 30s để dò lại số máy cho cổng realtime (cổng đã bỏ, xem
        // useOrdersPoll.ts); giờ 5 phút là đủ — last_seen chỉ cần nằm trong mốc cắt 10
        // phút mà fetchBranchesTodayStats/sessionsMap dùng để tính "ai đang online".
        //
        // Đọc userId từ localStorage (AddressContext ghi lúc upsert lần đầu) chứ không
        // import từ AuthContext: import chéo hai chiều giữa hai context là vòng lặp.
        // Máy mở để đó vẫn nhảy last_seen; acted tách riêng "có người dùng" cho thẻ Quán mới của admin.
        let acted = false
        const onAct = () => { acted = true }
        window.addEventListener('pointerdown', onAct)
        window.addEventListener('keydown', onAct)
        const interval = setInterval(() => {
            const savedId = localStorage.getItem(STORAGE_KEYS.SELECTED_ADDRESS)
            if (savedId !== addressId) return
            const userId = localStorage.getItem(STORAGE_KEYS.ACTIVE_USER_ID)
            if (userId) upsertSession(userId, addressId, acted)
            acted = false
        }, 5 * 60 * 1000)

        return () => {
            clearInterval(interval)
            window.removeEventListener('pointerdown', onAct)
            window.removeEventListener('keydown', onAct)
        }
    }, [addressId, hasSession])

    // Cleanup lúc unmount có dep rỗng nên không đọc được addressId của render cuối.
    const addressIdRef = useRef(addressId)
    addressIdRef.current = addressId

    // enabledStickyExtraIdsRef is NOT synced via effect (unlike the 3 above) —
    // deliberately. A post-paint effect leaves a window where a 2nd
    // fast tap (extras bar) reads a stale ref before the 1st tap's effect has run,
    // silently dropping the 1st tap's toggle. Mutated synchronously at each setState
    // call site instead (see handleToggleStickyExtra
    // below) — same zero-gap idiom as cartRef above.

    // ---- Autosave Daemon ----
    // PERF: debounce 5 synchronous localStorage writes that were firing on every
    // keystroke/cart change. localStorage is sync I/O — on slower devices this caused
    // visible jank. 400ms debounce coalesces bursts (typing, rapid add-to-cart) into
    // a single write per quiet period.
    useEffect(() => {
        const t = setTimeout(() => {
            writeJSON(STORAGE_KEYS.CART, cart)
            if (addressId) localStorage.setItem(STORAGE_KEYS.CART_ADDRESS, addressId)
        }, 400)
        return () => clearTimeout(t)
    }, [cart, addressId])

    // Save absolute latest states synchronously on unmount
    useEffect(() => {
        return () => {
            writeJSON(STORAGE_KEYS.CART, cartRef.current)
            if (addressIdRef.current) localStorage.setItem(STORAGE_KEYS.CART_ADDRESS, addressIdRef.current)
        }
    }, [])

    // cartRef mirrors cart so handleAddItem / extras toggles can read the latest
    // cart (with extras) synchronously without going stale.
    useEffect(() => { cartRef.current = cart }, [cart])

    // ---- Derived values ----
    const total = cartTotal(cart)
    const orderCount = cartOrderCount(cart)
    const hasOrder = cart.length > 0

    // Giảm giá sống trên từng dòng (item.discount, set qua % button ở CheckoutBar —
    // xem CartListModal). Tổng đơn chỉ là cộng dồn, không có khái niệm "giảm cả đơn"
    // riêng nữa.
    const discountAmount = cartDiscountTotal(cart)
    const finalTotal = Math.max(0, total - discountAmount)

    // ---- Handlers ----

    // ponytail: fire-and-forget submit, no isSubmitting gate — handleConfirm's sync
    // cartRef guard already stops a double-tap from writing two orders.
    // Thay hàng Nhật ký lạc quan bằng hàng thật sau khi ghi xong. Hàng lạc quan mang id order_items
    // GIẢ (cartItemId) — giảm giá dòng ở Nhật ký lúc đó ghi vào id không tồn tại: tổng đơn bị trừ mà
    // dòng món giữ nguyên (đơn #8035 ngày 13/12). Vòng poll không vá vì đơn đã có sẵn ở máy này.
    // Còn _optimistic (fetch lỗi) thì Nhật ký khoá giảm giá/sửa cho tới lần tải lại.
    function syncOrderRow(id: UUID) {
        return fetchOrdersByIds([id]).then(([row]) => {
            if (row) setTodayOrders(prev => prev.map(o => o.id === id ? row : o))
            return row as Row | undefined
        })
    }

    function doSubmit(cartItems: CartItem[], discountAmountArg: number, tableNameArg: string | null) {
        // CheckoutBar gửi thẳng state `tableName`, vốn là '' khi chọn "Mang đi" —
        // chuẩn hoá về null ngay đây để khớp key bucket takeaway (name === null ở TableModal)
        // và khớp NULLIF phía server (bulk_create_orders). Thiếu bước này thì đơn rơi vào một
        // bucket tên '' không thẻ nào tra tới — "biến mất" khỏi lưới tới lần refreshTables kế.
        tableNameArg = tableNameArg || null

        // ponytail: giá vốn optimistic chỉ tính recipe món + extra_ingredients, CHƯA cộng
        // topping_ingredients — server (bulk_create_orders) mới là nguồn thật, số này tự
        // sửa lại khi đơn thật echo về qua postgres_changes. Thêm nếu cần hiển thị đúng
        // ngay lúc optimistic.
        // Số liệu thực thu / giảm giá / chương trình giảm: xem computeSubmitTotals (services/cartOps.ts).
        // KHÔNG gửi programDiscount lên RPC như một phần của discountApplied — server tự cộng, gửi kèm là trừ hai lần.
        const totals = computeSubmitTotals(cartItems, discountAmountArg, products,
            item => calculateItemCost(item.productId, item.extras || [], recipes, extraIngredients, ingredientCosts))
        const { costPerItem, cartCost, discountApplied, netTotal } = totals

        // Optimistic UI
        // The header "Nhật ký" card shows the last 3 orders (newest first, sliding
        // in) — that's the confirmation. No success toast (it conflicts with the
        // card + lags a tap). Keep the added row's identity to undo it on failure.
        const addedRow = buildLastOrderFromCart(cartItems, netTotal)
        setRecentOrders(prev => [addedRow, ...prev].slice(0, 3))
        setEnterKey(addedRow.createdAt)
        // id của hàng orders, sinh sẵn ở đây (xem nhánh online bên dưới) để đợt cộng
        // lạc quan cho bàn mang đúng id — modal chi tiết bàn xoá theo id này. Offline
        // chưa có id (addPendingOrder tự sinh lúc sync) → đợt đó chưa xoá được, modal
        // ẩn nút xoá cho tới khi có mạng.
        const online = navigator.onLine
        const orderId = online ? crypto.randomUUID() : null
        // Cùng dạng nhãn như fetchOpenTables (tên món kèm topping) — dùng cho đợt lạc quan của
        // bàn lẫn phiếu bếp.
        const addLines = submitLines(cartItems)
        // Phiếu bếp: chỉ app native + địa chỉ đã cấu hình IP máy bếp (web không có đường in
        // mạng; bật hộp in trình duyệt mỗi đơn thì phiền hơn có ích). id null = đơn offline chưa
        // có số (server cấp order_no lúc ghi) → in không số, bếp vẫn phải làm món ngay. Không
        // bao giờ ném ra ngoài: gọi trong .then của submitOrder, lỗi lọt ra sẽ bị .catch bên
        // dưới hiểu nhầm là ghi đơn thất bại.
        const kitchenIp = nativePrinterIp(selectedAddress?.kitchen_printer_ip)
        const printKitchen = (orderNo: number | null) => {
            if (!kitchenIp) return
            printKitchenTicket(kitchenIp, { orderNo, tableName: tableNameArg, lines: addLines })
                .catch(err => showError(err, 'In phiếu bếp'))
        }
        // Hàng lạc quan (bàn + Nhật ký) dựng trước khi server cấp order_no, mà vòng poll chỉ vá
        // tiền/cờ bàn (diffOrderHeads) chứ không vá order_no → bill in ngay sau đó thiếu "Số:"
        // tới lần refreshTables kế. Đọc số 1 lần sau khi ghi xong rồi vá vào cả 2 chỗ.
        const patchOrderNo = (orderNo: number | null) => {
            if (orderNo == null) return
            setOpenTables(prev => prev.map(t => t.rounds.some(r => r.id === orderId)
                ? { ...t, rounds: t.rounds.map(r => r.id === orderId ? { ...r, orderNo } : r) }
                : t))
        }
        // Bàn cộng dồn ngay, cùng kiểu lạc quan như doanh thu ở trên — nhân viên phải
        // thấy tổng bàn nhảy lên trong cùng cú chạm, không đợi vòng fetch. Đơn mang đi
        // cũng cộng lạc quan vào bucket name=null — không thì thẻ "Mang đi" trong Chọn bàn
        // chỉ cập nhật sau khi mở lại modal (refreshTables).
        setOpenTables(prev => appendRoundToTables(prev, tableNameArg,
            buildOptimisticRound(cartItems, totals, orderId, addedRow.createdAt, addLines), addedRow.createdAt))

        markSetupStep(addressId, 'order') // checklist quán mới — tính cả đơn offline (đã nằm trong hàng chờ gửi)
        if (online && orderId) {
            // orderId (sinh ở trên) đi thẳng vào RPC làm orders.id thật — hàng lạc quan
            // và hàng DB dùng chung một danh tính ngay từ đầu, nên vòng poll đồng bộ nhận
            // ra đây là đơn nó đã có (không nhân đôi) mà không cần Set riêng nào.
            //
            // Optimistic /history row (raw fetchTodayOrders shape) so a just-submitted
            // order shows there instantly — e.g. to delete a mis-entry. _optimistic lets
            // handleLoadHistory keep it until a fetch confirms it (no extra query, no wait).
            const optimisticOrder = buildOptimisticOrder(cartItems, totals,
                { orderId, createdAt: addedRow.createdAt, staffName: profile?.name || null, tableName: tableNameArg })
            setTodayOrders(prev => [optimisticOrder, ...prev])
            submitOrder(cartItems, addressId, profile?.name, discountApplied, orderId, tableNameArg)
                .then(() => syncOrderRow(orderId).catch(() => null))
                .then(row => { const orderNo = row?.order_no ?? null; patchOrderNo(orderNo); printKitchen(orderNo) })
                .catch(err => {
                    if (isNetworkError(err)) {
                        // Reuse orderId already sent to the RPC above — if the server actually
                        // committed it before the response was lost, the retry is a no-op
                        // (ON CONFLICT) instead of creating a duplicate order.
                        addPendingOrder(
                            pendingOrderItems(cartItems, costPerItem),
                            netTotal, null, addressId, cartCost, profile?.name, discountApplied, orderId, tableNameArg
                        )
                        setTodayOrders(prev => prev.filter(o => o !== optimisticOrder)) // offline pending list shows it instead
                        showToast('Lỗi mạng – lưu offline', 'warning')
                        printKitchen(null)
                    } else {
                        // handleConfirm đã dọn giỏ trước khi gửi (guard chống double-tap),
                        // nên lỗi thật (không phải mạng — nhánh trên đã nuốt) sẽ làm MẤT nguyên
                        // cả bàn và nhân viên phải bấm lại từ đầu. Trả giỏ về để bấm Tạo đơn lại.
                        if (shouldRestoreCartOnFailure(cartRef.current.length)) {
                            cartRef.current = cartItems
                            setCart(cartItems)
                        }
                        setRecentOrders(prev => prev.filter(o => o !== addedRow)) // genuine failure → don't leave a phantom order in the journal
                        setTodayOrders(prev => prev.filter(o => o !== optimisticOrder))
                        refreshTables() // gỡ phần đã cộng lạc quan cho bàn
                        showError(err, 'Ghi đơn')
                    }
                })
        } else {
            addPendingOrder(
                pendingOrderItems(cartItems, costPerItem),
                netTotal, null, addressId, cartCost, profile?.name, discountApplied, null, tableNameArg
            )
            showToast(`Lưu offline (${getPendingCount()} đơn chờ)`, 'warning')
            printKitchen(null)
        }
    }

    // Always-current ref to doSubmit (itself unstable — recreated every render,
    // closing over products/recipes/profile/addressId/etc) so handleConfirm can keep
    // a stable identity and still call the LATEST doSubmit — calling doSubmit directly
    // from that useCallback would freeze the first render's products/profile. Assigned
    // synchronously during render — a browser event only fires after render+commit,
    // so by the time any handler runs, this already points at the latest doSubmit.
    const doSubmitRef = useRef(doSubmit)
    doSubmitRef.current = doSubmit

    // Lưu sửa: thay món của đơn `edit.id` tại chỗ (editOrder RPC). Lạc quan như doSubmit — thẻ
    // Nhật ký + bàn đổi ngay, server tính lại giá rồi vòng poll (edited_at) vá về số thật.
    // Không có đường offline: sửa là ghi đè đơn đã có, hàng chờ offline chỉ biết tạo đơn mới.
    function doEdit(cartItems: CartItem[], discountAmountArg: number, edit: EditingOrder) {
        const totals = computeSubmitTotals(cartItems, discountAmountArg, products,
            item => calculateItemCost(item.productId, item.extras || [], recipes, extraIngredients, ingredientCosts))
        const lines = submitLines(cartItems)
        const prevRow = todayOrdersRef.current.find(o => o.id === edit.id)
        const opt = buildOptimisticOrder(cartItems, totals, { orderId: edit.id, createdAt: '', staffName: null, tableName: null })
        setTodayOrders(prev => prev.map(o => o.id === edit.id ? {
            ...o, order_items: opt.order_items, total: opt.total, discount_amount: opt.discount_amount, total_cost: opt.total_cost,
            edited_at: new Date().toISOString(), edited_by: profile?.name || null, _optimistic: true,
        } : o))
        setOpenTables(prev => prev.map(t => {
            const r = t.rounds.find(x => x.id === edit.id)
            if (!r) return t
            const round = { ...r, ...buildOptimisticRound(cartItems, totals, edit.id, r.createdAt, lines), servedAt: r.servedAt }
            const rounds = t.rounds.map(x => x.id === edit.id ? round : x)
            return { ...t, rounds, total: t.total - r.total + round.total, lines: rounds.reduce((acc, x) => mergeTableLines(acc, x.lines), [] as typeof t.lines) }
        }))

        editOrder(edit.id, cartItems, profile?.name || null, totals.discountApplied)
            .then(() => {
                showToast(`Đã sửa đơn${edit.orderNo != null ? ` #${edit.orderNo}` : ''}`, 'success')
                syncOrderRow(edit.id).catch(() => {})
                if (addressId) { refreshRecentOrders(addressId); invalidateReportCache(addressId) }
                refreshTables() // thứ tự đợt + tổng bàn theo số thật của server
                const kitchenIp = edit.kitchen && nativePrinterIp(selectedAddress?.kitchen_printer_ip)
                if (kitchenIp) {
                    printKitchenTicket(kitchenIp, { orderNo: edit.orderNo, tableName: edit.tableName, lines, tag: edit.orderNo != null ? `SỬA #${edit.orderNo}` : 'SỬA ĐƠN' })
                        .catch(err => showError(err, 'In phiếu bếp'))
                }
            })
            .catch(err => {
                // Trả giỏ + chế độ sửa về để bấm Lưu sửa lại; gỡ bản lạc quan.
                if (shouldRestoreCartOnFailure(cartRef.current.length)) {
                    cartRef.current = cartItems
                    setCart(cartItems)
                    setEditing(edit)
                }
                if (prevRow) setTodayOrders(prev => prev.map(o => o.id === edit.id ? prevRow : o))
                refreshTables()
                showError(err, 'Sửa đơn')
            })
    }
    const doEditRef = useRef(doEdit)
    doEditRef.current = doEdit

    // Nút Sửa (Nhật ký, đơn mang đi, đợt bàn): nạp món của đơn vào giỏ ở chế độ sửa. Đơn vẫn
    // nằm nguyên trong DB tới lúc bấm Lưu sửa. Giỏ phải trống — trộn món chưa gửi vào đơn cũ
    // là ghi nhầm món của khách khác vào đơn này.
    function editOrderInCart(round: Row, kitchen: boolean) {
        if (cartRef.current.length) {
            showToast('Giỏ đang có món — tạo đơn hoặc bỏ giỏ trước khi sửa', 'warning')
            return false
        }
        // Món bị xoá khỏi menu sau khi bán thì không dựng lại được (không còn giá).
        const rebuilt = cartItemsFromRound(round, products, productExtras, productToppings, productDiscounts)
        if (!rebuilt.ok) {
            showError(new Error('Đơn này có món đã xoá khỏi menu'), 'Sửa đơn')
            return false
        }
        const { items, programDeltas } = rebuilt
        // Giảm giá tay của đơn cũ gán lại đúng dòng (xem seedRoundDiscounts).
        seedRoundDiscounts(items, round, programDeltas)
        cartRef.current = items
        setCart(items)
        setEditing({ id: round.id, orderNo: round.orderNo ?? null, tableName: round.tableName ?? null, at: round.createdAt, kitchen })
        return true
    }

    // Áp một phép biến đổi THUẦN lên giỏ qua cartRef (đồng bộ, không qua state của render trước) rồi mới
    // setCart — chạm nhanh liên tiếp thì lần sau luôn thấy kết quả lần trước. Phép biến đổi trả lại
    // đúng mảng cũ nghĩa là không có gì đổi → không setState.
    const applyCart = useCallback((transform: (cart: CartItem[]) => CartItem[]) => {
        const prev = cartRef.current
        const next = transform(prev)
        if (next === prev) return
        cartRef.current = next
        setCart(next)
    }, [])

    // Chạm món = THÊM vào giỏ; chỉ handleConfirm mới ghi DB. Extras toggle on the
    // newest line (the one just tapped) until the next tap.
    // useCallback'd with a near-empty dep list (reads enabledStickyExtraIds via its
    // ref mirror) so the identity stays stable
    // across taps — otherwise ProductCard's React.memo never bails out, since
    // onAdd/onRemove would be new every single tap.
    // Đang sửa đơn: giá chương trình theo bàn + ngày của đơn đó, không theo chip bàn / hôm nay.
    const priceTable = editing ? editing.tableName : tableName
    const priceAt = editing?.at
    const tableNameRef = useRef(priceTable)
    tableNameRef.current = priceTable
    const priceAtRef = useRef(priceAt)
    priceAtRef.current = priceAt
    const handleAddItem = useCallback((product: Row) => {
        const newItem = newCartLine(product, productExtras[product.id], enabledStickyExtraIdsRef.current, productDiscounts[product.id], crypto.randomUUID(), tableNameRef.current, priceAtRef.current)
        // ponytail: chạm lại cùng món = thêm DÒNG mới, không cộng quantity — mỗi dòng
        // mang extras riêng, gộp lại thì không sửa topping từng ly được nữa.
        applyCart(c => [...c, newItem])
    }, [productExtras, productDiscounts, applyCart])

    // Chương trình giảm giá có thể phụ thuộc bàn (mang đi / ngồi lại) mà bàn chọn SAU khi chạm món —
    // đổi bàn (hoặc chương trình đổi) thì tính lại giá cả giỏ.
    useEffect(() => {
        applyCart(c => repriceCart(c, products, productDiscounts, priceTable, priceAt))
    }, [priceTable, priceAt, products, productDiscounts, applyCart])

    // Giảm giá / ghi chú riêng một dòng trong giỏ (mở từ CartListModal).
    // Sống trên chính cart item nên tự dọn khi dòng đó bị xoá/gửi đơn — không cần reset riêng.
    const patchCartItem = useCallback((cartItemId: UUID, patch: Partial<CartItem>) => applyCart(c => patchLine(c, cartItemId, patch)), [applyCart])
    const setItemDiscount = useCallback((cartItemId: UUID, discount: Discount) => patchCartItem(cartItemId, { discount }), [patchCartItem])
    const setItemNote = useCallback((cartItemId: UUID, note: string | null) => patchCartItem(cartItemId, { note }), [patchCartItem])

    // Nút X trên card (undo a mis-tap). Mọi món có trong giỏ đều hiện X, nên X phải bớt 1
    // ly CỦA CHÍNH MÓN ĐÓ — xoá dòng cuối giỏ thì chạm X ở Trà Đá lại xoá mất ly
    // Cà phê. Xoá dòng mới nhất của món để khớp với thứ tự vừa thêm.
    const handleRemoveItem = useCallback((product: Row) => applyCart(c => removeLatestOfProduct(c, product.id)), [applyCart])

    // Gửi giỏ hiện tại thành MỘT đơn (một đợt gọi món), kèm chiết khấu + nhãn bàn.
    // Gửi xong là xong đợt: bỏ chọn bàn, về trạng thái đơn mới. Bàn vẫn mở trong DB nên
    // khách gọi thêm thì mở lưới bàn chọn lại đúng bàn đó (thấy luôn tổng đang chạy).
    // Giữ bàn dính lại sau khi gửi là một mode ẩn — ly của khách bàn sau sẽ lặng lẽ chui
    // vào hoá đơn của bàn trước.
    // Guard đồng bộ trên cartRef (không phải state) để double-tap không ghi 2 đơn.
    const handleConfirm = useCallback((discountAmountArg: number, tableNameArg: string) => {
        const items = cartRef.current
        if (items.length === 0) return
        const edit = editingRef.current // đọc TRƯỚC clearCart (nó xoá luôn chế độ sửa)
        clearCart()
        if (edit) return doEditRef.current(items, discountAmountArg, edit)
        doSubmitRef.current(items, discountAmountArg, tableNameArg)
        setTableName('')
    }, [clearCart])

    // Extras read/write cartRef.current synchronously (not setCart's prev) so the
    // active item's extras are never stale on the next fast tap.
    const handleToggleStickyExtra = useCallback((extra: CartExtra) => {
        const isEnabledNow = enabledStickyExtraIdsRef.current.includes(extra.id)
        const nextStickyIds = isEnabledNow ? enabledStickyExtraIdsRef.current.filter(id => id !== extra.id) : [...enabledStickyExtraIdsRef.current, extra.id]
        enabledStickyExtraIdsRef.current = nextStickyIds // sync, same reason as cartRef above
        setEnabledStickyExtraIds(nextStickyIds)
        applyCart(c => setStickyExtraOnLast(c, extra, !isEnabledNow))
    }, [applyCart])

    const handleToggleExtra = useCallback((extra: CartExtra) => applyCart(c => toggleExtraOnLast(c, extra)), [applyCart])

    // Topping: thực thể toàn cục (không phải product_extras) — không có bản sticky,
    // luôn bắt đầu tắt. Mirror y hệt handleToggleExtra, chỉ đổi mảng toppings.
    const handleToggleTopping = useCallback((topping: CartTopping) => applyCart(c => toggleToppingOnLast(c, topping)), [applyCart])

    async function handleLoadHistory(): Promise<boolean | undefined> {
        if (!addressId) return
        // Freshness guard: dedup truly-simultaneous re-invocations (React re-render
        // churn), not a substitute for a real refetch — đơn mới của máy khác đã đi
        // đường vòng poll (useOrdersPoll), nên vài giây là đủ.
        const last = historyFetchedRef.current
        if (last.addressId === addressId && Date.now() - last.at < 4000) return
        // Đang có lượt nạp cho địa chỉ này (dải notice + tab Kiểm kê + StrictMode mount cùng lúc) → dùng chung
        // kết quả thay vì bắn thêm 1 cặp orders+expenses. `at` chỉ ghi SAU khi xong nên guard 4s ở trên không chặn được.
        const flying = historyInflightRef.current
        if (flying?.addressId === addressId) return flying.promise
        const promise = loadHistoryNow()
        historyInflightRef.current = { addressId, promise }
        promise.finally(() => { if (historyInflightRef.current?.promise === promise) historyInflightRef.current = null })
        return promise
    }

    async function loadHistoryNow() {
        setIsLoadingHistory(true)
        try {
            const [orders, expenses] = await Promise.all([
                fetchTodayOrders(addressId),
                fetchTodayExpenses(addressId),
            ])
            historyFetchedRef.current = { addressId, at: Date.now() }
            // Merge, don't clobber: keep optimistic rows the fetch doesn't have yet (their
            // insert is still in flight) so a just-tapped order never vanishes. Once the
            // fetch includes an id, its real row wins and the optimistic copy is dropped —
            // no duplicates, no extra query, no waiting on the insert.
            setTodayOrders(prev => mergeFetchedOrders(prev, orders))
            setTodayExpenses(expenses)
            return true
        } catch (err) {
            showError(err, 'Tải lịch sử đơn hàng')
            return false // caller cần dữ liệu đủ (vd usePrepNotice) phân biệt được "tải hỏng" với "không có đơn"
        } finally {
            setIsLoadingHistory(false)
        }
    }

    async function handleDeleteOrder(orderId: UUID) {
        try {
            await deleteOrder(orderId, profile?.name)
            setTodayOrders(prev => prev.map(o => o.id === orderId ? { ...o, deleted_at: new Date().toISOString(), deleted_by: profile?.name } : o))
            if (addressId) {
                // Keep the POS journal header in sync — without this a delete here
                // leaves the removed order showing on /pos until the next reload.
                refreshRecentOrders(addressId)
                invalidateReportCache(addressId)
                // Tổng bàn cũng lệch sau khi xoá — gom về đây thay vì bắt từng nơi gọi nhớ tự
                // refresh (xoá đơn bàn từ Nhật ký trước đây bỏ sót đúng chỗ này). Dựng lại
                // TỪ DATA ĐANG CÓ (như moveTableRounds) thay vì refreshTables() — trước đây gọi
                // thêm 1 lượt fetchOpenTables khiến xoá đợt/đơn LÂU HƠN HẲN so với tạo/gộp/tách/
                // ra món (đều patch state tại chỗ), thẻ "Mang đi"/bàn đứng yên vài trăm ms sau
                // khi bấm Xoá trong lúc những nút khác phản hồi tức thì.
                const dropped = new Set([orderId])
                setOpenTables(prev => prev.map(t => extractRounds(t, dropped).table).filter((t): t is OpenTable => !!t))
            }
            showToast('Đã xóa đơn hàng', 'success')
            return true
        } catch (err) {
            showError(err, 'Xóa đơn hàng')
            // Trả kết quả thay vì chỉ toast: sửa đợt (TableDetailModal) phải biết đợt cũ
            // đã xoá được chưa trước khi nạp giỏ, nếu không là nhân đôi đơn của khách.
            return false
        }
    }

    // Re-apply / edit a discount on an existing order. `total` is the new charged
    // amount (already computed from subtotal − discount by the caller). itemDiscounts
    // (optional) là mảng {id, discount_amount} sửa giảm giá riêng từng dòng cùng lúc
    // (xem OrdersList). Updates the local raw row + recomputes stats + the POS
    // journal header (total changed).
    async function handleUpdateOrderDiscount(orderId: UUID, total: number, discountAmount: number, itemDiscounts: { id: UUID; discount_amount: number }[] = []) {
        try {
            await updateOrderDiscount(orderId, total, discountAmount, itemDiscounts)
            const byId = new Map(itemDiscounts.map(d => [d.id, d.discount_amount]))
            setTodayOrders(prev => prev.map(o => o.id !== orderId ? o : {
                ...o, total, discount_amount: discountAmount,
                order_items: (o.order_items || []).map((i: Row) => byId.has(i.id) ? { ...i, discount_amount: byId.get(i.id) } : i),
            }))
            if (addressId) {
                refreshRecentOrders(addressId)
                invalidateReportCache(addressId)
            }
            showToast('Đã cập nhật giảm giá', 'success')
            return true
        } catch (err) {
            showError(err, 'Cập nhật giảm giá')
            return false
        }
    }

    async function handleAddExpense(name: string, amount: number, isRefill = false, paymentMethod = 'cash', metadata: Row = {}, isFixed = false, categoryId: UUID | null = null, createdAt: string | null = null) {
        if (!addressId) return
        try {
            const expense = await insertExpense(name, amount, addressId, isFixed, profile?.name, isRefill, paymentMethod, metadata, categoryId, createdAt)
            // Only fold into today's local list when it actually belongs to today —
            // a backdated expense (createdAt in the past) shows up on its own day's
            // range view, not today's. invalidateReportCache below refreshes both.
            const isToday = !createdAt || isSameDayVN(createdAt, new Date())
            if (isToday) {
                setTodayExpenses(prev => [expense, ...prev])
            }
            invalidateReportCache(addressId)
            // handleAddExpense chỉ được gọi từ modal "Thêm chi phí" — isRefill ở đây thực ra
            // là cờ "Sau ca" (xem HistoryPage.submitExpense), KHÔNG phải mua NVL thật (NVL đi
            // qua processIngredientRestock riêng). Toast không nên phân theo isRefill.
            showToast(isFixed ? 'Đã ghi nhận thực chi cố định' : 'Đã thêm chi phí', 'success')
            return expense
        } catch (err) {
            showError(err, isFixed ? 'Ghi nhận thực chi cố định' : 'Thêm chi phí')
            throw err
        }
    }

    async function handleUpdateExpense(expenseId: UUID, updates: Row) {
        try {
            await updateExpense(expenseId, updates)
            // Patch today's local list if the row belongs to today's shift; range
            // views refetch via invalidateReportCache happening inside updateExpense.
            setTodayExpenses(prev => prev.map(e => e.id === expenseId ? { ...e, ...updates } : e))
            invalidateReportCache(addressId)
        } catch (err) {
            showError(err, 'Cập nhật chi phí')
            throw err
        }
    }

    async function handleDeleteExpense(expenseId: UUID) {
        try {
            await deleteExpense(expenseId)
            setTodayExpenses(prev => prev.filter(e => e.id !== expenseId))
            invalidateReportCache(addressId)
            showToast('Đã xóa chi phí', 'success')
        } catch (err) {
            showError(err, 'Xóa chi phí')
        }
    }

    // Re-fetch today expenses (e.g. after restock RPC bypasses handleAddExpense)
    async function refreshTodayExpenses() {
        if (!addressId) return
        try {
            const expenses = await fetchTodayExpenses(addressId)
            setTodayExpenses(expenses)
        } catch (err) {
            showError(err, 'Tải lại chi phí')
        }
    }

    // ---- Memoized slices ----
    // Each useMemo's deps list only the state this slice exposes. A change to,
    // say, todayOrders won't recompute cartValue → useCart consumers don't
    // re-render. (Function identities are stable across renders only when their
    // deps don't change; the original code already recreated them every render,
    // so this is no worse and slices keep change frequencies separated.)
    const cartValue = useMemo<CartContextValue>(() => ({
        cart,
        handleAddItem, handleRemoveItem, handleToggleExtra, handleToggleStickyExtra, handleToggleTopping, editOrderInCart, editing, cancelEdit: clearCart,
        setItemDiscount, setItemNote,
        handleConfirm, tableName, setTableName,
        openTables, tablesLoaded, refreshTables, handleCloseTable, toggleMark, moveTableRounds,
        enabledStickyExtraIds,
        total, orderCount, hasOrder,
        discountAmount, finalTotal,
        recentOrders, recentLoaded, enterKey,
        toast, showToast, showError, reportError,
        // deliberately partial deps, see comment above
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }), [cart, editing, tableName, openTables, tablesLoaded, refreshTables, handleCloseTable, toggleMark, moveTableRounds, enabledStickyExtraIds, total, orderCount, hasOrder, discountAmount, finalTotal, recentOrders, recentLoaded, enterKey, toast, showToast, showError, reportError])

    const statsValue = useMemo<StatsContextValue>(() => ({
        isOnline,
        retrySync,
    }), [isOnline, retrySync])

    const historyValue = useMemo<HistoryContextValue>(() => ({
        todayOrders, todayExpenses, isLoadingHistory, justArrivedIds,
        handleLoadHistory, handleDeleteOrder, handleUpdateOrderDiscount, handleAddExpense, handleUpdateExpense, handleDeleteExpense, refreshTodayExpenses,
        // deliberately partial deps, see comment above
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }), [todayOrders, todayExpenses, isLoadingHistory, justArrivedIds])

    return (
        <CartContext.Provider value={cartValue}>
            <StatsContext.Provider value={statsValue}>
                <HistoryContext.Provider value={historyValue}>
                    <Outlet />
                </HistoryContext.Provider>
            </StatsContext.Provider>
        </CartContext.Provider>
    )
}
