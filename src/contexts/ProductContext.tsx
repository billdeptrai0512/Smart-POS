import { createContext, useContext, useState, useEffect, useCallback, useRef, useMemo } from 'react'
import type { CartExtra, CartTopping, IngredientConfig, IngredientGroup, Product, Row, UUID } from '../types/domain'
import type { ExtraIngredients, RecipeRow } from '../utils/inventory'
import type { DiscountProgram } from '../utils/discountPrograms'
import { fetchProducts, fetchAllRecipes, fetchIngredientCostsAndUnits, fetchProductExtras, fetchExtraIngredients } from '../services/orderService'
import { fetchToppings, fetchProductToppingLinks, toppingSourcesOf } from '../services/toppingService'
import { fetchDiscountPrograms, fetchDiscountProgramProductLinks } from '../services/discountService'
import { useAuth } from './AuthContext'
import { useAddress } from './AddressContext'
import { Outlet } from 'react-router-dom'
import { cacheKey as buildCacheKey } from '../constants/storageKeys'
import { onTabReturn } from '../utils/tabVisibility'
import { readJSON, writeJSON } from '../utils/storage'
import { fetchProduction } from '../services/productionService'
import type { ProductionRow } from '../utils/production'
import { dateStringVN, addDaysVN } from '../utils/dateVN'
import { normalizeIngredientKey, setIngredientDisplayNames } from '../utils/ingredients'

/** Toàn bộ dữ liệu thực đơn của một địa chỉ — mỗi field là một mục cache riêng trong localStorage (xem CACHE_KEYS). */
interface ProductData {
    allProducts: Product[]
    recipes: RecipeRow[]
    ingredientCosts: Record<string, number>
    ingredientUnits: Record<string, string>
    ingredientConfigs: IngredientConfig[]
    /** null = địa chỉ không hỗ trợ nhóm nguyên liệu. */
    ingredientGroups: IngredientGroup[] | null
    productExtras: Record<string, CartExtra[]>
    extraIngredients: ExtraIngredients
    toppings: CartTopping[]
    productToppings: Record<string, CartTopping[]>
    discountPrograms: DiscountProgram[]
    productDiscounts: Record<string, DiscountProgram[]>
}

interface ProductContextValue extends Omit<ProductData, 'allProducts'> {
    /** Món bán (đã loại thành phẩm). */
    products: Product[]
    /** Thành phẩm (products.is_batch): công thức mẻ nằm trong `recipes` theo product_id. */
    batchProducts: Product[]
    /** Key nguyên liệu của các thành phẩm (để loại khỏi danh sách mua/lấy từ kho). */
    batchKeys: Set<string>
    /** Các mẻ sản xuất còn hiệu lực trong ~62 ngày gần nhất (cộng vào tiêu hao, xem utils/production). */
    productionRows: (ProductionRow & Row)[]
    refreshProduction: () => Promise<void>
    refreshProducts: (opts?: { ifStale?: boolean }) => Promise<void>
    loading: boolean
    loadError: unknown
}

const ProductContext = createContext<ProductContextValue | null>(null)
const FRESH_MS = 30_000 // cửa sổ "vừa tải xong" cho refreshProducts({ ifStale })

// Topping và chương trình giảm giá là thực thể theo địa chỉ (không có product_id): dựng map productId → T[] từ bảng nối,
// để POS/MenuGrid đọc y hệt cách đọc productExtras.
function linkMap<T extends { id: UUID }>(items: T[], links: Row[], fk: string) {
    const byId = new Map(items.map(t => [t.id, t]))
    const map: Record<string, T[]> = {}
    for (const link of links) {
        const item = byId.get(link[fk])
        if (item) (map[link.product_id] ||= []).push(item)
    }
    return map
}

const EMPTY: ProductData = {
    allProducts: [], recipes: [], ingredientCosts: {}, ingredientUnits: {}, ingredientConfigs: [], ingredientGroups: null,
    productExtras: {}, extraIngredients: {}, toppings: [], productToppings: {}, discountPrograms: [], productDiscounts: {},
}
// Tên đã nằm trong máy người dùng — đổi tên là mất cache lúc mở offline.
const CACHE_KEYS: Record<keyof ProductData, string> = {
    allProducts: 'products', recipes: 'recipes', ingredientCosts: 'costs', ingredientUnits: 'units', ingredientConfigs: 'configs', ingredientGroups: 'ingredient_groups',
    productExtras: 'extras', extraIngredients: 'extra_ingredients', toppings: 'toppings', productToppings: 'product_toppings', discountPrograms: 'discount_programs', productDiscounts: 'product_discounts',
}
const FIELDS = Object.keys(CACHE_KEYS) as (keyof ProductData)[]
const fieldKey = (addressId: UUID | null, f: keyof ProductData) => buildCacheKey(addressId || 'default', CACHE_KEYS[f])
const readCache = (addressId: UUID | null) =>
    Object.fromEntries(FIELDS.map(f => [f, readJSON(fieldKey(addressId, f), EMPTY[f])])) as unknown as ProductData
const writeCache = (addressId: UUID | null, data: ProductData) =>
    FIELDS.forEach(f => writeJSON(fieldKey(addressId, f), data[f])) // writeJSON nuốt lỗi quota

// A quán-wifi blip during the one-shot product fetch used to require reopening
// the app (remounting ProductProvider) to recover — nothing else retried it.
// Bounded retry (same pattern as AuthContext's profile fetch) absorbs a
// transient failure without user intervention.
async function fetchProductDataWithRetry(addressId: UUID | null, attempts = 3): Promise<ProductData> {
    let lastError: unknown
    for (let i = 0; i < attempts; i++) {
        try {
            const [allProducts, recipes, { costs, units, rows, groups }, productExtras, toppings, discountPrograms] = await Promise.all([
                fetchProducts(addressId),
                fetchAllRecipes(addressId),
                fetchIngredientCostsAndUnits(addressId),
                fetchProductExtras(addressId),
                fetchToppings(addressId),
                fetchDiscountPrograms(addressId),
            ])
            const extraIds = Object.values(productExtras).flat().map(e => e.id)
            const [extraIngs, toppingLinks, discountLinks] = await Promise.all([
                fetchExtraIngredients(extraIds),
                fetchProductToppingLinks(toppings.map(t => t.id)),
                fetchDiscountProgramProductLinks(discountPrograms.map(p => p.id)),
            ])
            return {
                allProducts, recipes, ingredientCosts: costs, ingredientUnits: units,
                ingredientConfigs: (rows || []) as IngredientConfig[], ingredientGroups: (groups ?? null) as IngredientGroup[] | null,
                productExtras, extraIngredients: { ...extraIngs, ...toppingSourcesOf(toppings) },
                toppings, productToppings: linkMap(toppings, toppingLinks, 'topping_id'),
                discountPrograms, productDiscounts: linkMap(discountPrograms, discountLinks, 'discount_program_id'),
            }
        } catch (error) {
            lastError = error
            if (i < attempts - 1) await new Promise(res => setTimeout(res, 800))
        }
    }
    throw lastError
}

// ponytail: hook co-located with its Provider (standard context pattern) —
// splitting into its own file isn't worth the diff for a fast-refresh (dev-only HMR) nag.
// eslint-disable-next-line react-refresh/only-export-components
export function useProducts() {
    const ctx = useContext(ProductContext)
    if (!ctx) throw new Error('useProducts must be used within ProductProvider')
    return ctx
}

export function ProductProvider() {
    const { profile } = useAuth()
    const activeManagerId = profile?.role === 'manager' ? profile.id : profile?.manager_id
    const { addressId } = useAddress()

    const [data, setData] = useState<ProductData>(() => readCache(addressId))
    const { allProducts, ingredientConfigs } = data
    const products = useMemo(() => allProducts.filter(p => !p.is_batch), [allProducts])
    const batchProducts = useMemo(() => allProducts.filter(p => p.is_batch), [allProducts])
    const batchKeys = useMemo(() => new Set(batchProducts.map(p => normalizeIngredientKey(p.name))), [batchProducts])
    // Nạp tên hiển thị của ĐỊA CHỈ ĐANG CHỌN (kể cả từ cache lúc khởi động) ngay khi render, trước các con gọi ingredientLabel.
    // Không nạp trong service fetch vì nó chạy cho nhiều địa chỉ (prefetch, mẫu mặc định) và ghi đè nhau.
    useMemo(() => setIngredientDisplayNames(ingredientConfigs), [ingredientConfigs])
    // ponytail: chỉ 62 ngày gần nhất — báo cáo dài hơn thì mẻ cũ không được cộng; tải theo khoảng khi cần.
    const [productionRows, setProductionRows] = useState<(ProductionRow & Row)[]>([])
    const refreshProduction = useCallback(async () => {
        if (!addressId) { setProductionRows([]); return }
        setProductionRows(await fetchProduction(addressId, dateStringVN(addDaysVN(new Date(), -62))))
    }, [addressId])
    useEffect(() => { refreshProduction() }, [refreshProduction])
    const [loading, setLoading] = useState(true)
    const [loadError, setLoadError] = useState<unknown>(null)
    const loadGenRef = useRef(0) // bumped each effect run so a stale retry can no-op instead of writing over a newer address's data
    const freshAtRef = useRef(0) // lúc bắt đầu lần tải mạng gần nhất (0 = chưa có / vừa thất bại) — cho refreshProducts({ ifStale })

    useEffect(() => {
        const gen = ++loadGenRef.current

        // Instantly apply address-specific cache while fresh data loads. This is
        // also the offline-fallback path: if the fetch below fails (no network at
        // shift-open), this cache-hydrated state is simply left in place — the POS
        // screen still shows the last-known menu/prices/extras and orders queue
        // into the existing offline-order mechanism.
        setData(readCache(addressId))

        async function load() {
            try {
                setLoading(true)
                setLoadError(null)
                freshAtRef.current = Date.now()
                const fresh = await fetchProductDataWithRetry(addressId)
                if (loadGenRef.current !== gen) return // a newer address/profile change superseded this fetch
                setData(fresh)
                writeCache(addressId, fresh)
            } catch (error) {
                // Offline-at-shift-open fallback: deliberately do NOT clear products/
                // recipes/etc here. They're already holding the cache snapshot set
                // above, so the POS screen keeps showing the last-known menu/prices
                // instead of going blank. loadError only drives the UI copy ("offline,
                // will sync" vs "no menu yet") — see MenuGrid.
                console.error('Failed to load product data', error)
                if (loadGenRef.current !== gen) return
                freshAtRef.current = 0
                setLoadError(error)
            } finally {
                // Lần tải cũ bị thay thế không được tắt loading khi lần tải mới còn đang chạy —
                // không thì trang thấy "đã tải xong" mà chưa có món → nháy "Thực đơn đang trống".
                if (loadGenRef.current === gen) setLoading(false)
            }
        }
        load()
    }, [activeManagerId, addressId])

    // ifStale: dành cho refresh lúc mount trang — bỏ qua nếu vừa tải xong (9 request, 2 đợt nối
    // tiếp). Không truyền = luôn tải, như mọi nơi gọi sau khi sửa dữ liệu.
    const refreshProducts = useCallback(async ({ ifStale }: { ifStale?: boolean } = {}) => {
        if (ifStale && Date.now() - freshAtRef.current < FRESH_MS) return
        freshAtRef.current = Date.now()
        // Snapshot the generation so a slow refresh (e.g. the online-retry below,
        // which can be in flight for a while on a bad connection) can't clobber a
        // newer address's data if the user switches addresses before it resolves.
        const gen = loadGenRef.current
        const fresh = await fetchProductDataWithRetry(addressId, 1)
        if (loadGenRef.current !== gen) return
        setData(fresh)
        writeCache(addressId, fresh)
    }, [addressId])

    // Genuinely-offline case: retries above gave up, then connectivity actually
    // comes back while the tab stays open (no visibilitychange to trigger the
    // other effect's refetch below) — reconcile without waiting for a reload.
    useEffect(() => {
        if (!loadError) return
        const onOnline = () => { refreshProducts().then(() => setLoadError(null)).catch(() => { }) }
        window.addEventListener('online', onOnline)
        return () => window.removeEventListener('online', onOnline)
    }, [loadError, refreshProducts])

    // Refresh menu/recipe/cost/extras when tab becomes visible again.
    // Replaces a per-address realtime channel that previously held an open
    // WebSocket subscription on 4 tables for every signed-in client. Product
    // data changes infrequently, so an on-focus refetch is sufficient.
    useEffect(() => {
        if (!addressId) return

        // Only refetch the 5 product tables if the tab was actually away for a
        // while. Without this, every quick app-switch / lock-screen fires a herd
        // of reads that saturates a flaky connection (a key "lag after foreground"
        // aggravator). Product data changes infrequently → 30s is plenty.
        return onTabReturn(() => refreshProducts().catch(() => { }))
    }, [addressId, refreshProducts])

    const value = useMemo(() => ({
        ...data, products, batchProducts, batchKeys, productionRows, refreshProduction, refreshProducts, loading, loadError,
    }), [data, products, batchProducts, batchKeys, productionRows, refreshProduction, refreshProducts, loading, loadError])

    return (
        <ProductContext.Provider value={value}>
            <Outlet />
        </ProductContext.Provider>
    )
}
