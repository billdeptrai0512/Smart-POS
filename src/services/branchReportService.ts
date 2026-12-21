import type { ExpenseCategory, IngredientConfig, IngredientGroup, Row, UUID } from '../types/domain'
import { fetchReportByDate, fetchReportByRange } from './reportService'
import { fetchProducts, fetchProductExtras, fetchExtraIngredients } from './productService'
import { fetchAllRecipes } from './recipeService'
import { fetchIngredientCostsAndUnits } from './ingredientCostService'
import { fetchToppings, toppingSourcesOf } from './toppingService'
import { fetchExpenseCategories } from './expenseService'
import { fetchProduction } from './productionService'
import { computeReport, type ReportNumbers } from '../utils/branchReport'
import { dedupeShiftClosingsByDay } from '../utils/reportStats'
import { addDaysVN, dateStringVN } from '../utils/dateVN'

export interface BranchReport { numbers: ReportNumbers; expenses: Row[]; payments: Row[]; categories: ExpenseCategory[]; configs: IngredientConfig[]; groups: IngredientGroup[] | null }

// Dữ liệu không phụ thuộc ngày (thực đơn, công thức, giá vốn, nhãn chi phí): cache trong bộ nhớ vài phút —
// đổi ngày / tuần / tháng chỉ tải lại báo cáo, không tải lại 8 request/chi nhánh.
const CATALOG_TTL = 5 * 60_000
const catalogCache = new Map<UUID, { at: number; data: Promise<Awaited<ReturnType<typeof loadCatalog>>> }>()
async function loadCatalog(addressId: UUID) {
    const [products, recipes, costs, productExtras, toppings, categories] = await Promise.all([
        fetchProducts(addressId), fetchAllRecipes(addressId), fetchIngredientCostsAndUnits(addressId),
        fetchProductExtras(addressId), fetchToppings(addressId), fetchExpenseCategories(addressId),
    ])
    const extraIngredients = { ...await fetchExtraIngredients(Object.values(productExtras).flat().map(e => e.id)), ...toppingSourcesOf(toppings) }
    return { products: products.filter(p => !p.is_batch), recipes, costs, productExtras, extraIngredients, categories }
}
function catalogOf(addressId: UUID) {
    const hit = catalogCache.get(addressId)
    if (hit && Date.now() - hit.at < CATALOG_TTL) return hit.data
    const data = loadCatalog(addressId)
    catalogCache.set(addressId, { at: Date.now(), data })
    data.catch(() => catalogCache.delete(addressId)) // lỗi thì không cache
    return data
}

// Báo cáo 1 chi nhánh, chỉ đọc, cùng công thức trang Báo cáo (computeReport).
// ponytail: tính ở máy; lần đầu ~9 request/chi nhánh, về sau 2. Quá chậm ở tháng/nhiều quán thì chuyển sang RPC cộng sẵn trên server.
// Khác trang 1 chi nhánh ở "hôm nay": không có đơn offline của máy khác và không ước tính đầu kỳ cho hao hụt.
export async function fetchBranchReport(addressId: UUID, isDay: boolean, start: Date, end: Date, prevStart: Date, prevEnd: Date): Promise<BranchReport> {
    const [report, productionRows, { products, recipes, costs, productExtras, extraIngredients, categories }] = await Promise.all([
        isDay
            ? fetchReportByDate(addressId, dateStringVN(start))
            : fetchReportByRange(addressId, start.toISOString(), end.toISOString(), prevStart.toISOString(), prevEnd.toISOString()),
        fetchProduction(addressId, dateStringVN(addDaysVN(start, -1))),
        catalogOf(addressId),
    ])
    const expenses: Row[] = report?.target_expenses || []
    const payments: Row[] = report?.target_payments || []
    const dayClosing: Row | null = isDay ? report?.shift_closing || null : null
    const configs = (costs.rows || []) as IngredientConfig[]
    const numbers = computeReport({
        isDay,
        orders: report?.target_orders || [],
        expenses, payments,
        cashClosing: dayClosing,
        closings: isDay ? (dayClosing ? [dayClosing] : []) : dedupeShiftClosingsByDay(report?.target_shift_closings || []),
        prevClosings: isDay ? (report?.yesterday_closing ? [report.yesterday_closing] : []) : dedupeShiftClosingsByDay(report?.prev_shift_closings || []),
        products,
        recipes, extraIngredients, ingredientCosts: costs.costs, productExtras,
        ingredientConfigs: configs,
        productionRows, expenseCategories: categories,
    })
    return { numbers, expenses, payments, categories, configs, groups: (costs.groups ?? null) as IngredientGroup[] | null }
}

// Tải báo cáo nhiều chi nhánh, tối đa 4 chi nhánh cùng lúc (18 × 9 request song song làm nghẽn mạng/quota), báo tiến độ.
// Chi nhánh tải lỗi → null ở vị trí của nó (không làm hỏng cả báo cáo gộp).
export async function fetchBranchReports(ids: UUID[], args: [boolean, Date, Date, Date, Date], onProgress?: (done: number) => void) {
    const out: (BranchReport | null)[] = new Array(ids.length)
    let next = 0, done = 0
    const worker = async () => {
        while (next < ids.length) {
            const i = next++
            out[i] = await fetchBranchReport(ids[i], ...args).catch(e => { console.error('fetchBranchReport', ids[i], e); return null })
            onProgress?.(++done)
        }
    }
    await Promise.all(Array.from({ length: Math.min(4, ids.length) }, worker))
    return out
}
