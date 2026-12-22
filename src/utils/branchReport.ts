import type { Address, ExpenseCategory, IngredientConfig, IngredientGroup, Product, Row } from '../types/domain'
import { aggregateOrderStats, buildExtraMaps, computeCashFlowTotals, splitExpenses } from './reportStats'
import { computeAccessGate } from './subscriptionStatus'
import {
    calculateEstimatedConsumption, splitCogsByCategory, calculateLossValue, buildRecipeIngredientSet,
    isLiveOrder, orderItemsOf, netStockOf, type ExtraIngredients, type RecipeRow,
} from './inventory'
import { overlayProduction, type ProductionRow } from './production'
import { getIngredientUnit, ingredientLabel } from './ingredients'
import { dateStringVN } from './dateVN'

// Tiền mặt / chuyển khoản dự kiến từ đơn khi chưa có phiếu chốt ca: payment_method khác 'cash' tính là chuyển khoản.
const splitByMethod = (orders: Row[]) => {
    let cash = 0, transfer = 0
    for (const o of orders) {
        if (o.payment_method === 'cash') cash += o.total || 0
        else transfer += o.total || 0
    }
    return { cash, transfer }
}

// Phiếu chốt chỉ kiểm kho (chưa nhập Thực thu) mang actual 0/0 — không được coi là thu 0đ.
const hasCash = (s: Row) => !!(s.cash_closed_at || s.actual_cash || s.actual_transfer)

// Thực thu cho cả view ngày lẫn khoảng: ngày đã nhập thì lấy số đã nhập, chưa nhập thì rơi về tổng đơn của ngày đó.
// counted(at): mốc `at` có rơi vào ngày đã nhập Thực thu không.
function calculateSyncedCashFlow(isDay: boolean, singleClosing: Row | null | undefined, rangeClosings: Row[], orders: Row[]) {
    const live = orders.filter(isLiveOrder)
    if (isDay) {
        const entered = !!singleClosing && hasCash(singleClosing)
        const v = entered ? { cash: singleClosing!.actual_cash || 0, transfer: singleClosing!.actual_transfer || 0 } : splitByMethod(live)
        return { ...v, counted: (_at: string) => entered }
    }
    const closingByDay = new Map<string, { cash: number; transfer: number }>()
    for (const s of rangeClosings.filter(hasCash)) {
        const day = dateStringVN(new Date(s.closed_at || s.created_at))
        const val = closingByDay.get(day) ?? { cash: 0, transfer: 0 }
        val.cash += s.actual_cash || 0
        val.transfer += s.actual_transfer || 0
        closingByDay.set(day, val)
    }
    const ordersByDay = new Map<string, Row[]>()
    for (const o of live) {
        const day = dateStringVN(new Date(o.created_at || o.createdAt))
        ;(ordersByDay.get(day) ?? ordersByDay.set(day, []).get(day)!).push(o)
    }
    let cash = 0, transfer = 0
    for (const day of new Set([...closingByDay.keys(), ...ordersByDay.keys()])) {
        const v = closingByDay.get(day) ?? splitByMethod(ordersByDay.get(day) || [])
        cash += v.cash
        transfer += v.transfer
    }
    return { cash, transfer, counted: (at: string) => closingByDay.has(dateStringVN(new Date(at))) }
}

export interface ReportInput {
    isDay: boolean
    /** Đơn của kỳ (hôm nay: gồm cả đơn offline chưa đồng bộ). */
    orders: Row[]
    expenses: Row[]
    /** expense_payments của kỳ (theo paid_at) — để ra Tổng thực thu / Thực nhận như thẻ Dòng tiền. */
    payments: Row[]
    /** Thực thu ngày: phiếu chốt của ngày đang xem (null = chưa có). */
    cashClosing: Row | null
    /** Phiếu chốt dùng tính hao hụt — ngày: [phiếu hợp lệ] hoặc []; khoảng: mọi phiếu trong kỳ. */
    closings: Row[]
    prevClosings: Row[]
    openingOverrideMap?: Record<string, number> | null
    products: Product[]
    recipes: RecipeRow[]
    extraIngredients: ExtraIngredients
    ingredientCosts: Record<string, number>
    productExtras: Record<string, Row[]>
    ingredientConfigs: IngredientConfig[]
    productionRows: ProductionRow[]
    expenseCategories: ExpenseCategory[]
}

// Mọi con số trang Báo cáo hiện cho MỘT chi nhánh — dùng chung cho DailyReportPage và
// báo cáo gộp nhiều chi nhánh (cộng kết quả từng chi nhánh, nên số gộp = tổng số lẻ).
export function computeReport(i: ReportInput) {
    const productMap = new Map(i.products.map(p => [p.id, p]))
    const extraMaps = buildExtraMaps(i.productExtras)
    const { totalRevenue, totalDiscount, totalCOGS, productStats } = aggregateOrderStats({
        orders: i.orders, productMap, extraPriceMap: extraMaps.priceMap, extraNameMap: extraMaps.nameMap,
        recipes: i.recipes, extraIngredients: i.extraIngredients, ingredientCosts: i.ingredientCosts,
    })
    // Món count_as_cup=false không tính là ly.
    const totalCups = Object.entries(productStats).reduce(
        (n, [pid, st]) => productMap.get(pid)?.count_as_cup === false ? n : n + st.qty, 0)

    const { dailyExpense, refillFreeForm } = splitExpenses(i.expenses)
    // Chi phí nhãn "Ngoài kinh doanh" không vào lợi nhuận. Bỏ qua đúng luật của buildCategoryBreakdown:
    // NVL refill (is_refill & !free_form) + adjustment; free-form refill (sau ca) VẪN xét.
    const nonOpIds = new Set(i.expenseCategories.filter(c => c.group_section === 'non_operating').map(c => c.id))
    let nonOperatingExpense = 0
    for (const e of i.expenses) {
        if ((e.is_refill && !e.metadata?.free_form) || e.metadata?.adjustment) continue
        if (e.category_id && nonOpIds.has(e.category_id)) nonOperatingExpense += e.amount || 0
    }
    // Vận hành = trong ca + free-form sau ca; chi phí tồn kho GIỮ (chi phí thật, ngoài COGS).
    const operationalExpense = dailyExpense + refillFreeForm - nonOperatingExpense

    const categoryByIngredient = new Map(i.ingredientConfigs.map(c => [c.ingredient, c.category || null]))
    const cogsByCategory = splitCogsByCategory(i.orders, i.recipes, i.extraIngredients, i.ingredientCosts, categoryByIngredient)

    let lossValue = 0
    let nonRecipeUsageLines: { ingredient: string; label: string; value: number }[] = []
    let lossByIngredient: ReturnType<typeof calculateLossValue>['lossByIngredient'] = []
    if (i.closings.length) {
        // Gom đơn theo ngày VN để calculateLossValue tra tiêu hao từng ngày.
        const itemsByDay: Record<string, ReturnType<typeof orderItemsOf>> = {}
        for (const o of i.orders) {
            if (!isLiveOrder(o)) continue
            ;(itemsByDay[dateStringVN(new Date(o.created_at || o.createdAt))] ||= []).push(...orderItemsOf(o))
        }
        let dailyConsumption: Record<string, ReturnType<typeof calculateEstimatedConsumption>> = {}
        for (const [day, items] of Object.entries(itemsByDay)) dailyConsumption[day] = calculateEstimatedConsumption(items, i.recipes, i.extraIngredients)
        dailyConsumption = overlayProduction(dailyConsumption, i.productionRows, true) // mẻ sản xuất: nguyên liệu gốc dùng thật, không phải hao hụt
        const r = calculateLossValue({
            shiftClosings: i.closings,
            prevShiftClosings: i.prevClosings,
            openingOverrideMap: i.openingOverrideMap ?? null,
            dailyConsumption,
            ingredientConfigs: i.ingredientConfigs,
            recipeIngredients: buildRecipeIngredientSet(i.recipes, i.extraIngredients),
        })
        // Làm tròn VND nguyên (hao hụt = qty lẻ × giá vốn hay ra .5).
        lossValue = Math.round(r.loss)
        lossByIngredient = r.lossByIngredient
        // Bao bì/vật tư không công thức: tiêu hao tách riêng theo tên, không gộp vào "Hao hụt / hủy".
        nonRecipeUsageLines = Object.entries(r.consumption)
            .map(([ingredient, value]) => ({ ingredient, label: ingredientLabel(ingredient), value: Math.round(value) }))
            .filter(l => l.value > 0)
            .sort((a, b) => b.value - a.value)
    }
    const nonRecipeUsageTotal = nonRecipeUsageLines.reduce((s, l) => s + l.value, 0)

    // P&L = Doanh thu − COGS − Hao hụt − Tiêu hao bao bì ngoài công thức − chi phí vận hành.
    const netProfit = totalRevenue - totalCOGS - lossValue - nonRecipeUsageTotal - operationalExpense
    const { cash: actualCash, transfer: actualTransfer, counted } = calculateSyncedCashFlow(i.isDay, i.cashClosing, i.isDay ? [] : i.closings, i.orders)
    // Cùng cách thẻ Dòng tiền tách chi phí: trong ca = không phải refill; sau ca = refill ghi tay (free_form).
    const { actualTotal, takeHome, takeHomeTransfer } = computeCashFlowTotals({
        liveCash: actualCash, liveTransfer: actualTransfer, payments: i.payments,
        shiftExpenses: i.expenses.filter(e => !e.is_refill),
        afterShiftExpenses: i.expenses.filter(e => e.is_refill && e.metadata?.free_form),
    })

    // Lệch tiền chỉ có nghĩa ở ngày đã nhập: ngày chưa nhập lấy số từ đơn, khoản chi trong ca cộng vào sẽ thành "dư" giả.
    const { inShiftCashOut: uncountedSpend } = computeCashFlowTotals({
        payments: i.payments.filter(p => !counted(p.paid_at)),
        shiftExpenses: i.expenses.filter(e => !e.is_refill && !counted(e.created_at)),
    })
    const cashGap = actualTotal - totalRevenue - uncountedSpend

    return {
        cashGap, totalRevenue, totalDiscount, totalCOGS, totalCups, dailyExpense, refillFreeForm,
        cogsByCategory, lossValue, lossByIngredient, nonRecipeUsageLines, netProfit, actualCash, actualTransfer, actualTotal, takeHome, takeHomeTransfer,
    }
}

export type ReportNumbers = ReturnType<typeof computeReport>

// Mốc cắt của kỳ so sánh: kỳ đang chạy dở thì kỳ trước chỉ tính đến cùng điểm (cùng thứ / ngày / giờ), kỳ đã xong thì trọn kỳ.
export const comparisonCutoff = (start: Date, prevStart: Date, prevEnd: Date, now = Date.now()) =>
    Math.min(prevEnd.getTime(), prevStart.getTime() + (now - start.getTime()))

// Chi nhánh nào cũng có nhãn chi phí / nhóm nguyên liệu riêng (id khác, tên trùng): lấy bản gặp đầu tiên của mỗi key làm
// đại diện, kèm bảng id gốc → id đại diện.
function canonical<T extends { id: string }>(items: T[], keyOf: (t: T) => string) {
    const byKey = new Map<string, T>()
    const remap = new Map<string, string>()
    for (const t of items) {
        const rep = byKey.get(keyOf(t)) ?? t
        byKey.set(keyOf(t), rep)
        remap.set(t.id, rep.id)
    }
    return { list: [...byKey.values()], remap }
}

// Gộp nhãn chi phí theo (nhóm, tên) để thẻ Thực chi / Lợi nhuận hiện "Điện nước" 1 dòng thay vì 18 dòng.
export function mergeCategories(perBranch: { categories: ExpenseCategory[]; expenses: Row[] }[]) {
    const { list, remap } = canonical(perBranch.flatMap(b => b.categories), c => `${c.group_section}|${c.name}`)
    const expenses = perBranch.flatMap(b => b.expenses.map(e => (e.category_id && remap.has(e.category_id) ? { ...e, category_id: remap.get(e.category_id) } : e)))
    return { categories: list, expenses }
}

// Cộng kết quả computeReport của nhiều chi nhánh. Danh sách theo nguyên liệu gộp theo key nguyên liệu.
export function sumReports(list: ReportNumbers[]): ReportNumbers {
    const num = (k: keyof ReportNumbers) => list.reduce((s, r) => s + (r[k] as number), 0)
    const cogs: Record<string, number> = {}
    for (const r of list) for (const [k, v] of Object.entries(r.cogsByCategory || {})) cogs[k] = (cogs[k] || 0) + (v || 0)
    // Gộp dòng cùng nguyên liệu của các chi nhánh, nhiều → ít.
    const mergeBy = <T extends { ingredient: string; value: number; days?: unknown[] }>(lists: T[][]) => {
        const m = new Map<string, T>()
        for (const l of lists.flat()) {
            const a = m.get(l.ingredient)
            m.set(l.ingredient, a ? { ...a, value: a.value + l.value, ...(a.days && { days: [...a.days, ...l.days!] }) } : l)
        }
        return [...m.values()].sort((a, b) => b.value - a.value)
    }
    return {
        totalRevenue: num('totalRevenue'), totalDiscount: num('totalDiscount'), totalCOGS: num('totalCOGS'), totalCups: num('totalCups'),
        dailyExpense: num('dailyExpense'), refillFreeForm: num('refillFreeForm'), lossValue: num('lossValue'), netProfit: num('netProfit'),
        actualCash: num('actualCash'), actualTransfer: num('actualTransfer'), actualTotal: num('actualTotal'), takeHome: num('takeHome'), takeHomeTransfer: num('takeHomeTransfer'), cashGap: num('cashGap'),
        cogsByCategory: cogs as ReportNumbers['cogsByCategory'],
        lossByIngredient: mergeBy(list.map(r => r.lossByIngredient)),
        nonRecipeUsageLines: mergeBy(list.map(r => r.nonRecipeUsageLines)),
    }
}

// Nhóm nguyên liệu cũng theo từng chi nhánh (group_id khác nhau, tên trùng) — gộp theo tên nhóm; mỗi nguyên liệu lấy cấu hình
// của chi nhánh gặp đầu tiên. Không chi nhánh nào chia nhóm → groups = null (thẻ Dòng tiền chia theo danh mục Nguyên liệu chính / Bao bì).
export function mergeIngredientGroups(perBranch: { configs: IngredientConfig[]; groups: IngredientGroup[] | null }[]) {
    const { list, remap } = canonical(perBranch.flatMap(b => b.groups || []), g => g.name)
    const configs = new Map<string, IngredientConfig>()
    for (const c of perBranch.flatMap(b => b.configs)) {
        if (!configs.has(c.ingredient)) configs.set(c.ingredient, { ...c, group_id: c.group_id ? remap.get(c.group_id) ?? null : null })
    }
    return { configs: [...configs.values()], groups: list.length ? list : null }
}

// Chi nhánh được đưa vào báo cáo gộp: thuộc quyền mình (có trong danh sách địa chỉ) và chưa bị khoá gói —
// cùng cổng với bộ chọn địa chỉ ('remind' vẫn xem được, chỉ 'hard' bị chặn). gateOn = false khi tắt thu phí.
export function mergeableBranches(addresses: Address[], rowsMap: Record<string, Row[]>, gateOn: boolean) {
    return addresses.filter(a => !gateOn || computeAccessGate(rowsMap[a.id]) !== 'hard')
}

// Giá trị tồn kho hiện tại = tồn × giá vốn (quầy đã trừ bì, số âm tính 0). Kho chung của nhóm (pool): RPC trả cùng một số
// tồn kho cho mọi chi nhánh trong nhóm → mỗi nguyên liệu chỉ cộng một lần, thành dòng riêng.
export function stockValues(branches: { name: string; pool: { id: string; name: string } | null; configs: IngredientConfig[]; stocks: Row[] }[]) {
    const pools = new Map<string, { name: string; byIngredient: Map<string, number> }>()
    const own = branches.map(b => {
        let value = 0
        const pool = b.pool && (pools.get(b.pool.id) ?? pools.set(b.pool.id, { name: b.pool.name, byIngredient: new Map() }).get(b.pool.id)!)
        for (const c of b.configs) {
            const row = b.stocks.find(s => s.ingredient === c.ingredient)
            if (!row) continue
            const cost = c.unit_cost || 0
            const warehouse = Number(row.warehouse_stock) || 0
            const counter = (netStockOf(row, c.tare_weight, getIngredientUnit(c.ingredient, c.unit)) ?? 0) - warehouse
            value += Math.max(0, counter) * cost
            if (!pool) value += Math.max(0, warehouse) * cost
            else if (!pool.byIngredient.has(c.ingredient)) pool.byIngredient.set(c.ingredient, Math.max(0, warehouse) * cost)
        }
        return { name: b.name, value: Math.round(value) }
    })
    const shared = [...pools.values()].map(p => ({ name: p.name, value: Math.round([...p.byIngredient.values()].reduce((s, v) => s + v, 0)) }))
    return [...shared, ...own.sort((a, b) => b.value - a.value)]
}
