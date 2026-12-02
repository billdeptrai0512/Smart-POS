import { useState, useEffect, useMemo, useRef } from 'react'
import { Trash2 } from 'lucide-react'
import { useNavigate, useParams, useLocation } from 'react-router-dom'
import { useProducts } from '../contexts/ProductContext'
import { useAuth } from '../contexts/AuthContext'
import { useAddress } from '../contexts/AddressContext'
import {
    upsertRecipe,
    upsertRecipes,
    upsertProductPrice,
    updateProductName,
    updateProductCountAsCup,
    insertProductExtra,
    updateProductExtraName,
    updateProductExtraPrice,
    updateExtrasSortOrder,
    deleteProductExtra,
    removeProductFromAddress,
    upsertExtraIngredient,
    deleteExtraIngredient,
    upsertIngredientCost,
    deleteRecipeRow,
    updateProductBatchYield,
} from '../services/orderService'
import { sortIngredients, getIngredientUnit, makeCategoryOf, registerNewIngredients, normalizeIngredientKey, ingredientLabel } from '../utils/ingredients'
import { useToast } from '../hooks/useToast'
import { useSavingAction } from '../hooks/useSavingAction'
import { useToppingDetail } from '../hooks/useToppingDetail'
import MenuTabsBar from '../components/common/MenuTabsBar'
import ToppingSourceSection from '../components/RecipeIngredientPage/ToppingSourceSection'
import ProductLinksSection from '../components/common/ProductLinksSection'
import { ICON_BTN_DANGER } from '../components/common/ModalShell'
import { capitalizeWords, formatVND } from '../utils'
import { useConfirm } from '../contexts/ConfirmContext'
import Toast from '../components/POSPage/Toast'
import EditableEntityHeader from '../components/common/EditableEntityHeader'
import InlineEditor from '../components/RecipeIngredientPage/InlineEditor'
import FastIngredientFill, { type CustomIngredient } from '../components/RecipeIngredientPage/FastIngredientFill'
import ExtrasSection, { type ExtraHandlers, type BaseItem } from '../components/RecipeIngredientPage/ExtrasSection'
import type { CartExtra } from '../types/domain'
import type { RecipeRow } from '../utils/inventory'
import { recipeBackUrl } from '../utils/recipeBackUrl'
import { suggestExtras } from '../utils/suggestExtras'
import { marginOf, ingredientsMissingCost, COST_WARN_PCT } from '../utils/margin'

export default function RecipeIngredientPage() {
    const navigate = useNavigate()
    const location = useLocation()
    // Cùng trang cho món, thành phẩm và topping: id nằm ở :productId (/category/recipes/:id) hoặc :toppingId (đường cũ /category/toppings/:id).
    const { productId: routeId, toppingId } = useParams()
    const productId = (routeId ?? toppingId) as string
    const {
        products, batchProducts, batchKeys, toppings, recipes: allRecipes,
        ingredientCosts, ingredientUnits,
        productExtras: contextExtras, extraIngredients: contextExtraIngs,
        ingredientConfigs, ingredientGroups, refreshProducts,
    } = useProducts()
    const { addressId, selectedAddress } = useAddress()
    const { isManager, isAdmin, isGuest } = useAuth()
    const { toast, showError, showToast } = useToast()
    const confirm = useConfirm()
    const canEdit = isManager || isAdmin

    const [recipes, setRecipes] = useState(allRecipes || [])
    const [extras, setExtras] = useState<CartExtra[]>([])
    const [extraIngs, setExtraIngs] = useState(contextExtraIngs || {})
    const { saving, withSaving } = useSavingAction(showError)
    const [toppingTab, setToppingTab] = useState('detail')
    const [productTab, setProductTab] = useState('detail')
    // Công tắc "tính ly" gạt ngay khi bấm (lạc quan), không đợi mạng; về null khi dữ liệu thật về / đổi món.
    const [cupOptimistic, setCupOptimistic] = useState<boolean | null>(null)
    const cupQueue = useRef<Promise<unknown>>(Promise.resolve())
    const cupPending = useRef(0)

    const product = useMemo(() => products.find(p => p.id === productId) ?? batchProducts.find(p => p.id === productId), [products, batchProducts, productId])
    // Thành phẩm: công thức này là CÔNG THỨC MẺ (sản lượng = batch_yield), không có giá bán/tùy chọn.
    const isBatch = !!product?.is_batch
    const isTopping = !product && toppings.some(t => t.id === productId)
    // Back / sau khi xoá: về đúng loại đang xem của danh sách.
    const backUrl = recipeBackUrl(productId, products, batchProducts, toppings)
    const td = useToppingDetail(isTopping ? productId : null, withSaving, backUrl, () => showToast('Đã lưu', 'success'))


    // Category lookup for the add-ingredient combobox (groups chips into Chính / Bao bì).
    const categoryOf = useMemo(() => makeCategoryOf(ingredientConfigs), [ingredientConfigs])
    const groupIdOf = useMemo(() => { const m = new Map(ingredientConfigs.map(c => [c.ingredient, c.group_id])); return (k: string) => m.get(k) }, [ingredientConfigs])

    // Fetch fresh data on mount to avoid showing stale localStorage cache.
    // ponytail: mount-only — refreshProducts already refetches on address change via
    // its own effect in ProductContext; adding it here would double-fetch.
    // eslint-disable-next-line react-hooks/exhaustive-deps
    useEffect(() => { refreshProducts?.({ ifStale: true }) }, [])

    // Sync from context when it updates
    useEffect(() => { setRecipes(allRecipes) }, [allRecipes])
    useEffect(() => { if (!cupPending.current) setCupOptimistic(null) }, [productId, product?.count_as_cup])
    useEffect(() => { setExtras(contextExtras?.[productId] || []) }, [contextExtras, productId])
    useEffect(() => { setExtraIngs(contextExtraIngs || {}) }, [contextExtraIngs])

    const prodRecipes = useMemo(
        () => recipes
            .filter(r => r.product_id === productId)
            .sort((a, b) => sortIngredients(a.ingredient, b.ingredient, selectedAddress?.ingredient_sort_order)),
        [recipes, productId, selectedAddress?.ingredient_sort_order]
    )

    const baseAmounts = useMemo(
        () => Object.fromEntries(prodRecipes.map(r => [r.ingredient, r.amount])),
        [prodRecipes]
    )

    // Gợi ý tùy chọn học từ các món khác của quán.
    const suggestions = useMemo(
        () => suggestExtras({ productId, products, extrasByProduct: { ...contextExtras, [productId]: extras }, extraIngs, recipes: allRecipes || [] }),
        [productId, products, contextExtras, extras, extraIngs, allRecipes]
    )

    const dbIngredients = useMemo(
        () => Object.keys(ingredientCosts)
            .filter(k => !isBatch || !batchKeys.has(k)) // thành phẩm chỉ làm từ nguyên liệu gốc
            .sort((a, b) => sortIngredients(a, b, selectedAddress?.ingredient_sort_order)),
        [ingredientCosts, isBatch, batchKeys, selectedAddress?.ingredient_sort_order]
    )

    // Giá vốn 1 đơn vị thành phẩm = Σ(giá vốn NVL × lượng) / sản lượng mẻ — để món dùng thành phẩm tính đúng lãi.
    // ponytail: unit_cost là số nguyên nên thành phẩm rất rẻ/đơn vị bị làm tròn; đổi sang numeric nếu cần chính xác hơn.
    async function syncBatchCost(nextRecipes: RecipeRow[], batchYield = Number(product?.batch_yield) || 0) {
        if (!isBatch || batchYield <= 0) return
        const key = normalizeIngredientKey(product!.name)
        const total = nextRecipes.filter(r => r.product_id === productId).reduce((sum, r) => sum + r.amount * (ingredientCosts[r.ingredient] || 0), 0)
        await upsertIngredientCost(key, Math.round(total / batchYield), addressId, null)
    }

    async function saveBatchYield(batchYield: number) {
        if (!(batchYield > 0)) return
        await withSaving('Lưu sản lượng mẻ', async () => {
            await updateProductBatchYield(productId, batchYield)
            await syncBatchCost(recipes, batchYield)
            refreshProducts?.()
        })
    }
    // ─── Base recipe handlers ─────────────────────────────────────────
    // Amount box only upserts (0 stays a 0-amount row, never deletes — removal is the
    // ✕ button). Optimistic state hiển thị ngay ở trang này; context vẫn phải làm tươi để thẻ công thức ở danh sách
    // (đọc recipes từ context) không đứng số cũ sau khi quay lại.
    async function setBaseAmount(ingredient: string, amount: number, unit: string) {
        await withSaving('Lưu công thức', async () => {
            await upsertRecipe(productId, ingredient, amount, addressId, unit)
            const exists = recipes.some(r => r.product_id === productId && r.ingredient === ingredient)
            const next = exists
                ? recipes.map(r => r.product_id === productId && r.ingredient === ingredient ? { ...r, amount } : r)
                : [...recipes, { product_id: productId, ingredient, amount, unit: unit || getIngredientUnit(ingredient) }]
            setRecipes(next)
            await syncBatchCost(next)
            refreshProducts?.() // không await: UI đã lạc quan; context cập nhật nền
        })
    }

    async function removeBaseIngredient(ingredient: string) {
        await withSaving('Xóa nguyên liệu khỏi công thức', async () => {
            await deleteRecipeRow(productId, ingredient, addressId)
            const next = recipes.filter(r => !(r.product_id === productId && r.ingredient === ingredient))
            setRecipes(next)
            await syncBatchCost(next)
            refreshProducts?.()
        })
    }

    async function saveProductPrice(newPrice: number) {
        if (!selectedAddress) return
        await withSaving('Lưu giá bán sản phẩm', async () => {
            await upsertProductPrice(productId, newPrice)
            refreshProducts?.()
        })
    }

    async function saveProductName(newName: string) {
        const trimmed = newName.trim()
        if (!trimmed || trimmed === product?.name) return
        await withSaving('Lưu tên món', async () => {
            await updateProductName(productId, trimmed)
            refreshProducts?.()
        })
    }

    function toggleCountAsCup() {
        const next = !(cupOptimistic ?? product?.count_as_cup !== false)
        setCupOptimistic(next)
        cupPending.current++
        // Ghi tuần tự: bấm liên tục thì server dừng đúng ở lần bấm cuối, và UI chỉ về dữ liệu thật khi hết hàng đợi.
        cupQueue.current = cupQueue.current.then(async () => {
            try { await updateProductCountAsCup(productId, next) }
            catch (err) { setCupOptimistic(null); showError(err, 'Cập nhật cờ đếm ly') }
            if (--cupPending.current === 0) refreshProducts?.()
        })
    }

    async function handleAddBaseIngredients(custom: CustomIngredient) {
        await withSaving('Thêm nguyên liệu vào công thức', async () => {
            // Guard against resetting an ingredient that already exists: only seed amount 0
            // when it's not yet in this recipe, and only register a cost row when it's
            // brand-new — else "Tạo mới" typed with an existing name would zero its amount
            // and (worse) its shared unit cost.
            const existingKeys = new Set(prodRecipes.map(r => r.ingredient))
            const fresh = await registerNewIngredients([custom], { existingKeys, ingredientCosts, addressId, upsertIngredientCost })
            if (fresh.length) {
                await upsertRecipes(fresh.map(({ key, unit }) => ({ productId, ingredient: key, amount: 0, addressId, unit })))
            }
            setRecipes(prev => prev.some(r => r.product_id === productId && r.ingredient === custom.key)
                ? prev
                : [...prev, { product_id: productId, ingredient: custom.key, amount: 0, unit: custom.unit }])
            refreshProducts?.()
        })
    }

    async function handleDeleteFromMenu() {
        const addrId = addressId || null
        if (!addrId && !isAdmin) return
        const targetName = addrId ? 'của chi nhánh này' : 'mặc định của hệ thống'
        if (!await confirm({ title: `Xóa "${product!.name}" khỏi menu ${targetName}?`, danger: true, confirmLabel: 'Xóa' })) return
        await withSaving('Xóa món khỏi menu', async () => {
            await removeProductFromAddress(productId, addrId)
            refreshProducts?.()
            navigate(backUrl, { state: location.state })
        })
    }

    // ─── Extras handlers ──────────────────────────────────────────────
    async function handleAddExtra(name: string, price: number, items: BaseItem[]) {
        if (extras.some(e => e.name.trim().toLowerCase() === name.trim().toLowerCase())) {
            showToast(`Đã có tùy chọn "${name.trim()}"`, 'warning')
            return
        }
        await withSaving('Thêm tùy chọn', async () => {
            const newExtra = await insertProductExtra(productId, name, price, addressId)
            for (const it of items) await upsertExtraIngredient(newExtra.id, it.ingredient, it.amount, it.unit)
            setExtras(prev => [...prev, { id: newExtra.id, name: newExtra.name, price: newExtra.price }])
            if (items.length) setExtraIngs(prev => ({ ...prev, [newExtra.id]: items.map(it => ({ extra_id: newExtra.id, ...it })) }))
            refreshProducts?.()
        })
    }

    async function saveExtraName(extraId: string, newName: string) {
        const trimmed = newName.trim()
        if (!trimmed) return
        await withSaving('Lưu tên tùy chọn', async () => {
            await updateProductExtraName(extraId, trimmed)
            setExtras(prev => prev.map(e => e.id === extraId ? { ...e, name: trimmed } : e))
            refreshProducts?.()
        })
    }

    async function saveExtraPrice(extraId: string, newPrice: number) {
        await withSaving('Lưu giá tùy chọn', async () => {
            await updateProductExtraPrice(extraId, newPrice)
            setExtras(prev => prev.map(e => e.id === extraId ? { ...e, price: newPrice } : e))
            refreshProducts?.()
        })
    }

    async function deleteExtra(extraId: string, extraName: string) {
        if (!await confirm({ title: `Xóa tùy chọn "${extraName}"?`, danger: true, confirmLabel: 'Xóa' })) return
        await withSaving('Xóa tùy chọn', async () => {
            await deleteProductExtra(extraId)
            setExtras(prev => prev.filter(e => e.id !== extraId))
            refreshProducts?.()
        })
    }

    async function saveExtrasSortOrder(orderedIds: string[]) {
        await withSaving('Lưu thứ tự tùy chọn', async () => {
            await updateExtrasSortOrder(orderedIds)
            await refreshProducts?.()
        })
    }

    async function handleAddExtraIngredients(extraId: string, { key, unit, category, displayName }: CustomIngredient) {
        const present = (extraIngs[extraId] || []).some(ei => ei.ingredient === key)
        await withSaving('Thêm nguyên liệu vào tùy chọn', async () => {
            // Same guard as the base recipe: don't zero an impact/cost that already exists.
            if (!present) await upsertExtraIngredient(extraId, key, 0, unit)
            // A brand-new ingredient created here must exist in ingredient_costs (with its
            // category) too, else it won't show in /inventory or the chip list.
            if (!(key in ingredientCosts)) await upsertIngredientCost(key, 0, addressId, unit, { category, displayName })
            if (!present) {
                setExtraIngs(prev => ({
                    ...prev,
                    [extraId]: [...(prev[extraId] || []), { extra_id: extraId, ingredient: key, amount: 0, unit }],
                }))
            }
            refreshProducts?.()
        })
    }

    async function saveExtraAmount(extraId: string, ingredient: string, newAmount: number) {
        await withSaving('Lưu lượng nguyên liệu tùy chọn', async () => {
            await upsertExtraIngredient(extraId, ingredient, newAmount)
            setExtraIngs(prev => ({
                ...prev,
                [extraId]: (prev[extraId] || []).map(ei =>
                    ei.ingredient === ingredient ? { ...ei, amount: newAmount } : ei
                ),
            }))
            refreshProducts?.() // extraIngredients của context cấp giá vốn/tiêu hao cho POS & kiểm kê
        })
    }

    async function deleteExtraIng(extraId: string, ingredient: string) {
        if (!await confirm({ title: 'Xóa tác động nguyên liệu này?', danger: true, confirmLabel: 'Xóa' })) return
        await withSaving('Xóa nguyên liệu khỏi tùy chọn', async () => {
            await deleteExtraIngredient(extraId, ingredient)
            setExtraIngs(prev => ({
                ...prev,
                [extraId]: (prev[extraId] || []).filter(ei => ei.ingredient !== ingredient),
            }))
            refreshProducts?.()
        })
    }

    if (td.topping) {
        const topping = td.topping
        return (
            <div className="flex flex-col h-full max-w-lg lg:max-w-4xl mx-auto bg-bg relative">
                <Toast toast={toast} />
                <EditableEntityHeader
                    name={topping.name}
                    nameTransform={capitalizeWords}
                    canEdit={canEdit}
                    onSaveName={td.batch ? () => showToast('Tên topping gắn với công thức nấu, không đổi được', 'warning') : td.saveName}
                    price={topping.price}
                    priceLabel="Giá cộng thêm:"
                    onSavePrice={td.savePrice}
                    action={canEdit && (
                        <button onClick={td.deleteSelf} className={ICON_BTN_DANGER} title="Xoá topping">
                            <Trash2 size={20} strokeWidth={2.5} />
                        </button>
                    )}
                >
                    <MenuTabsBar tabs={[{ key: 'detail', label: 'Chi tiết' }, { key: 'links', label: 'Món áp dụng' }]} activeTab={toppingTab} onSelect={setToppingTab} />
                </EditableEntityHeader>
                <main className="flex-1 overflow-y-auto px-4 max-[329px]:px-2 py-4 space-y-3 bg-bg">
                    {toppingTab === 'detail' && !isGuest && <ToppingSourceSection
                        source={td.source}
                        options={dbIngredients}
                        unitOf={(k) => getIngredientUnit(k, ingredientUnits?.[k], ingredientUnits)}
                        canEdit={canEdit}
                        onSave={td.saveSource}
                    />}
                    {toppingTab === 'links' && <ProductLinksSection links={td.links} products={products} canEdit={canEdit} saving={saving} onSave={td.saveLinks} />}
                </main>
                {saving && (
                    <div className="fixed bottom-4 right-4 z-50 pointer-events-none">
                        <span className="text-text-secondary text-[11px] animate-pulse">Đang lưu...</span>
                    </div>
                )}
            </div>
        )
    }

    if (!product) {
        return (
            <div className="flex flex-col items-center justify-center min-h-screen bg-bg px-6 gap-4">
                <span className="text-text-secondary text-[14px]">Không tìm thấy món này.</span>
                <button onClick={() => navigate(backUrl, { state: location.state })} className="text-primary font-bold text-[14px] underline">
                    ← Quay lại
                </button>
            </div>
        )
    }

    const countAsCup = cupOptimistic ?? product.count_as_cup !== false
    const onDetail = isBatch || productTab === 'detail'
    const cost = prodRecipes.reduce((sum, r) => sum + r.amount * (ingredientCosts[r.ingredient] || 0), 0)
    const margin = marginOf(product.price, cost)
    const missingCost = ingredientsMissingCost(prodRecipes, ingredientCosts)
    const deleteBtn = canEdit ? (
        <button onClick={handleDeleteFromMenu} className={ICON_BTN_DANGER} aria-label={isBatch ? 'Xóa thành phẩm' : 'Xóa món'} title={isBatch ? 'Xóa thành phẩm' : 'Xóa món'}>
            <Trash2 size={18} />
        </button>
    ) : undefined

    const extraHandlers: ExtraHandlers = {
        saveName: saveExtraName,
        savePrice: saveExtraPrice,
        deleteExtra,
        saveExtraAmount,
        deleteExtraIngredient: deleteExtraIng,
        addExtraIngredients: handleAddExtraIngredients,
    }

    return (
        <div className="flex flex-col h-full max-w-lg lg:max-w-4xl mx-auto bg-bg relative">
            <Toast toast={toast} />

            {isBatch ? (
                // Tên thành phẩm = khóa nguyên liệu nên không đổi tên ở đây (đổi sẽ tách nó khỏi tồn kho/công thức món).
                <EditableEntityHeader name={product.name} canEdit={false} onSaveName={() => { }} action={deleteBtn}>
                    <div className="flex items-center justify-center gap-1.5 text-[12px] font-bold text-text-secondary">
                        <span>1 mẻ ra:</span>
                        <InlineEditor
                            value={product.batch_yield}
                            canEdit={canEdit}
                            onSave={saveBatchYield}
                            type="number"
                            renderDisplay={(v: number) => <span className="text-success font-bold">{v} {ingredientUnits?.[normalizeIngredientKey(product.name)] || ''}</span>}
                            inputWidthClassName="w-[72px]"
                        />
                    </div>
                </EditableEntityHeader>
            ) : <EditableEntityHeader
                name={product.name}
                nameTransform={capitalizeWords}
                canEdit={canEdit}
                onSaveName={saveProductName}
                subtitle={productTab === 'extras' ? `${extras.length} tùy chọn thêm` : undefined}
            >
                <MenuTabsBar tabs={[{ key: 'detail', label: 'Định lượng' }, { key: 'extras', label: 'Tùy chọn thêm' }]} activeTab={productTab} onSelect={setProductTab} />
            </EditableEntityHeader>}

            <main className="flex-1 overflow-y-auto px-4 max-[329px]:px-2 py-4 space-y-3 bg-bg">
                {!isBatch && onDetail && (
                    <div className="bg-surface border border-border/60 rounded-[14px] px-3 py-2 grid grid-cols-2 items-center">
                        <div className="flex items-baseline gap-1.5 pr-2">
                            <span className="text-[11px] font-black uppercase tracking-wide text-text-secondary whitespace-nowrap">Giá bán</span>
                            <InlineEditor
                                value={product.price}
                                canEdit={canEdit}
                                onSave={saveProductPrice}
                                type="number"
                                renderDisplay={(v: number) => <span className="text-[15px] font-black tabular-nums text-success">{formatVND(v)}</span>}
                                inputWidthClassName="w-[96px]"
                            />
                        </div>
                        <div className="flex items-baseline justify-end gap-1.5 pl-3 border-l border-border/60">
                            <span className="text-[11px] font-black uppercase tracking-wide text-text-secondary whitespace-nowrap">Giá vốn</span>
                            <span className="text-[15px] font-black tabular-nums text-primary">{formatVND(cost)}</span>
                        </div>
                        {prodRecipes.length > 0 && (
                            <div className="col-span-2 mt-2 pt-2 border-t border-border/60 flex items-baseline justify-between gap-2 flex-wrap">
                                <span className="flex items-baseline gap-1.5">
                                    <span className="text-[11px] font-black uppercase tracking-wide text-text-secondary whitespace-nowrap">Lãi mỗi ly</span>
                                    <span className={`text-[15px] font-black tabular-nums ${margin.profit < 0 ? 'text-danger' : 'text-text'}`}>{formatVND(margin.profit)}</span>
                                </span>
                                {margin.costPct !== null && (
                                    <span className={`text-[12px] tabular-nums ${margin.costPct > COST_WARN_PCT ? 'text-warning font-bold' : 'text-text-secondary'}`}>
                                        Giá vốn = {margin.costPct}% giá bán{margin.costPct > COST_WARN_PCT ? ` (trên ${COST_WARN_PCT}%)` : ''}
                                    </span>
                                )}
                                {missingCost.length > 0 && (
                                    <span className="basis-full text-[12px] font-bold text-warning">
                                        Chưa có giá nhập: {missingCost.map(k => ingredientLabel(k)).join(', ')}. Lãi đang cao hơn thật, hãy Nhập kho để có giá vốn.
                                    </span>
                                )}
                            </div>
                        )}
                    </div>
                )}

                {onDetail && <FastIngredientFill
                    entries={prodRecipes}
                    dbIngredients={dbIngredients}
                    getUnit={(k) => getIngredientUnit(k, ingredientUnits?.[k], ingredientUnits)}
                    categoryOf={categoryOf}
                    groups={ingredientGroups}
                    groupIdOf={groupIdOf}
                    ingredientCosts={ingredientCosts}
                    canEdit={canEdit}
                    showCost
                    onSetAmount={setBaseAmount}
                    onRemove={removeBaseIngredient}
                    onAddCustom={handleAddBaseIngredients}
                />}

                {!isBatch && productTab === 'extras' && <ExtrasSection
                    extras={extras}
                    extraIngs={extraIngs}
                    ingredientUnits={ingredientUnits}
                    dbIngredients={dbIngredients}
                    canEdit={canEdit}
                    onAddExtra={handleAddExtra}
                    onSaveSortOrder={saveExtrasSortOrder}
                    extraHandlers={extraHandlers}
                    categoryOf={categoryOf}
                    baseAmounts={baseAmounts}
                    ingredientCosts={ingredientCosts}
                    suggestions={suggestions}
                />}

                {!isBatch && canEdit && onDetail && (<>
                    <hr className="border-border/40" />
                    <div className="bg-surface border border-border/60 rounded-[14px] p-3 flex items-center gap-3">
                        <p className="flex-1 min-w-0 text-[13px] font-black text-text">{countAsCup ? 'Món này cộng vào số ly bán' : 'Món này không cộng vào số ly bán'}</p>
                        <button
                            onClick={toggleCountAsCup}
                            role="switch"
                            aria-checked={countAsCup}
                            aria-label="Cộng vào số ly bán"
                            className={`relative w-12 h-7 rounded-full shrink-0 transition-colors duration-200 ease-out ${countAsCup ? 'bg-primary' : 'bg-border'}`}
                        >
                            <span className={`absolute top-1 left-1 w-5 h-5 rounded-full bg-white shadow transition-transform duration-200 ease-out ${countAsCup ? 'translate-x-5' : ''}`} />
                        </button>
                    </div>
                    <button onClick={handleDeleteFromMenu} className="w-full h-11 flex items-center justify-center gap-2 rounded-[14px] border border-danger/30 text-danger text-[13px] font-black hover:bg-danger/10 active:scale-[0.98] transition-all">
                        <Trash2 size={16} /> Xóa món
                    </button>
                </>)}
            </main>


            {saving && (
                <div className="fixed bottom-4 right-4 z-50 pointer-events-none">
                    <span className="text-text-secondary text-[11px] animate-pulse">Đang lưu...</span>
                </div>
            )}
        </div>
    )
}
