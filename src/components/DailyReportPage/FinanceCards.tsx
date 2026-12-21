import { useContext, useMemo, useState } from 'react'
import { formatVND, capFirst } from '../../utils'
import { dayMonthVN } from '../../utils/dateVN'
import type { ReactNode } from 'react'
import type { Row } from '../../types/domain'
import { buildCategoryBreakdown } from '../../utils/expenseCategoryBreakdown'
import { ReportPanel, SplitRow, BranchTotals } from './ReportPanel'
import { BranchSplit, makeSplit } from './branchSplit'
import { ingredientLabel } from '../../utils/ingredients'
import type { LossByIngredient } from '../../utils/inventory'

type Breakdown = ReturnType<typeof buildCategoryBreakdown>
type BreakdownRow = Breakdown['operatingRows'][number]
type Tone = 'success' | 'warning' | 'danger'

// "Chi phí khác" gom nhiều khoản lẻ → 1 dòng tổng đục. Cho bấm xổ ra từng khoản như
// báo cáo dòng tiền (nhưng KHÔNG phân biệt TM/CK). Dòng nhãn khác giữ LineItem phẳng.
// Báo cáo gộp (split): dòng nào cũng xổ theo chi nhánh thay vì từng khoản.
const renderRow = (section: string, split: boolean) => (r: BreakdownRow) =>
    r.name === 'Chi phí khác' && r.entries.length > 0 && !split
        ? <ExpandableLineItem key={r.id} label={r.name} amount={r.amount} entries={r.entries} />
        : <LineItem key={r.id} k={`${section}:${r.name}`} label={`· ${r.name}`} amount={r.amount} />

// Chia totalCOGS thành Nguyên liệu trực tiếp / Bao bì. Tools gộp vào bao bì; rescale để 2 dòng cộng đúng
// totalCOGS — giữ số khớp kể cả khi tỉ lệ theo công thức hiện tại lệch snapshot order.total_cost.
function splitCogs(cogsByCategory: Props['cogsByCategory'], totalCOGS: number) {
    const main = Math.max(0, cogsByCategory?.main || 0)
    const packTools = Math.max(0, (cogsByCategory?.packaging || 0) + (cogsByCategory?.tools || 0))
    const sum = main + packTools
    if (sum <= 0) return { direct: totalCOGS, packaging: 0 }
    const packagingScaled = Math.round(packTools * totalCOGS / sum)
    return { direct: totalCOGS - packagingScaled, packaging: packagingScaled }
}

// Giá vốn → lợi nhuận gộp → lợi nhuận vận hành: dùng chung cho thẻ và cho từng chi nhánh ở báo cáo gộp.
function profitLevels(revenue: number, totalCOGS: number, loss: number, nonRecipe: { value: number }[], deductions: number) {
    const cogs = totalCOGS + loss + nonRecipe.reduce((s, l) => s + (l.value || 0), 0)
    const gross = revenue - cogs
    return { cogs, gross, operating: gross - deductions }
}

// Giá trị mọi dòng theo khoá — báo cáo gộp tính cho từng chi nhánh để xổ dưới dòng gộp.
function lineValues(p: Props): Record<string, number> {
    const b = buildCategoryBreakdown({ expenses: p.expenses, expenseCategories: p.expenseCategories })
    const { cogs, gross, operating } = profitLevels(p.totalRevenue, p.totalCOGS, p.lossValue || 0, p.nonRecipeUsageLines || [], b.inventoryTotal + b.operatingTotal)
    const v: Record<string, number> = {
        sales: p.totalRevenue + (p.totalDiscount || 0), discount: -(p.totalDiscount || 0), loss: p.lossValue || 0, ...splitCogs(p.cogsByCategory, p.totalCOGS),
        tRev: p.totalRevenue, tCogs: cogs, pGross: gross, tInv: b.inventoryTotal, tOp: b.operatingTotal, tOh: b.overheadTotal, pOp: operating, pNet: p.netProfit,
    }
    for (const l of p.nonRecipeUsageLines || []) v[`nr:${l.ingredient}`] = l.value
    for (const [s, rows] of [['op', b.operatingRows], ['oh', b.overheadRows], ['inv', b.inventoryRows]] as const)
        for (const r of rows) v[`${s}:${r.name}`] = (v[`${s}:${r.name}`] || 0) + r.amount
    return v
}

// Per-period P&L breakdown. Replaces the hardcoded 6+3 row list with category-
// driven rendering: each expense_categories row is one line in either the
// Operating ("Chi phí vận hành") or Overhead ("Chi phí quản lý & khác") card.
//
// "Thực chi" model: every entry comes from a real expense row tagged with a
// category. No more template × days projection — what you spent is what you see.
//
// Inputs:
//   - totalRevenue / totalCOGS / netProfit: kept as scalar props since the parent
//     has the full picture (range scaling).
//   - expenses: raw rows for the period. We filter inside (skip NVL refills).
//   - expenseCategories: address's tag list. Categories missing from this list
//     (soft-deleted) fall back to "Chi phí khác" of the same group_section.
interface Props {
    totalRevenue: number
    totalDiscount?: number
    totalCOGS: number
    netProfit: number
    expenses?: Row[]
    expenseCategories?: Parameters<typeof buildCategoryBreakdown>[0]['expenseCategories']
    cogsByCategory?: { main?: number; packaging?: number; tools?: number } | null
    lossValue?: number
    lossByIngredient?: LossByIngredient[]
    nonRecipeUsageLines?: { ingredient: string; label: string; value: number }[]
    /** Báo cáo gộp: số liệu từng chi nhánh — mỗi dòng xổ ra số của từng quán. */
    branches?: { name: string; data: Props }[]
}

export default function FinanceCards({
    totalRevenue,
    totalDiscount = 0,
    totalCOGS,
    netProfit,
    expenses = [],
    expenseCategories = [],
    // Category split of totalCOGS — caller passes raw bucket; we normalize so lines sum to totalCOGS.
    // Tools is folded into packaging per UX decision ("Bao bì (ly, nắp, ống hút, dụng cụ...)").
    cogsByCategory = null,
    // Σ|hao hụt × unit_cost| over the period — added on top of totalCOGS as a separate line.
    lossValue = 0,
    lossByIngredient = [],
    // Tiêu hao của bao bì/vật tư KHÔNG nằm trong công thức (ống hút, bịch chữ T): mỗi
    // dòng { ingredient, label, value } — hiện theo tên trong COGS, tách khỏi "Hao hụt".
    nonRecipeUsageLines = [],
    branches,
}: Props) {
    const { operatingRows, overheadRows, inventoryRows, operatingTotal, overheadTotal, inventoryTotal } = useMemo(
        () => buildCategoryBreakdown({ expenses, expenseCategories }),
        [expenses, expenseCategories]
    )

    const cogsLines = splitCogs(cogsByCategory, totalCOGS)
    const split = makeSplit(branches, lineValues)

    const { cogs: cogsTotal, gross: grossProfit, operating: operatingProfit } = profitLevels(totalRevenue, totalCOGS, lossValue, nonRecipeUsageLines, inventoryTotal + operatingTotal)
    // Chi phí tồn kho (vật tư không kiểm kê) trừ sau Lợi nhuận gộp — KHÔNG lẫn COGS
    // (COGS tính từ tiêu hao công thức của hàng có kiểm kê), rồi mới tới vận hành.
    // Biên lợi nhuận — 3 banner cùng công thức, doanh thu 0 thì hiện 0.00 thay vì NaN.
    const margin = (amount: number) => (totalRevenue > 0 ? (amount / totalRevenue * 100).toFixed(2) : '0.00')

    return (
        <BranchSplit.Provider value={split}>
        <div className="grid grid-cols-2 gap-3.5">
            {/* 1. DOANH THU — "Bán hàng" is gross (net + discount); "Doanh thu thuần" stays net. */}
            <SimpleCard k="tRev" title="Doanh thu" totalLabel="Doanh thu thuần" totalAmount={totalRevenue} totalTone="success">
                <LineItem k="sales" label="· Bán hàng" amount={totalRevenue + totalDiscount} />
                <LineItem k="discount" label="· Giảm giá" amount={-totalDiscount || 0} />
            </SimpleCard>

            {/* 2. GIÁ VỐN (COGS) */}
            <SimpleCard k="tCogs" title="Giá vốn (COGS)" totalLabel="Tổng giá vốn" totalAmount={cogsTotal} totalTone="warning">
                <LineItem k="direct" label="· Nguyên liệu trực tiếp" amount={cogsLines.direct} />
                <LineItem k="packaging" label="· Bao bì" amount={cogsLines.packaging} />
                {nonRecipeUsageLines.map(l => (
                    <LineItem key={l.ingredient} k={`nr:${l.ingredient}`} label={`· ${l.label}`} amount={l.value} />
                ))}
                <LossBreakdown amount={lossValue} items={lossByIngredient} />
            </SimpleCard>

            {/* 3. LỢI NHUẬN GỘP */}
            <ProfitBanner k="pGross" label="Lợi nhuận gộp" amount={grossProfit} marginLabel="Biên lợi nhuận gộp" margin={margin(grossProfit)} />

            {/* 3b. CHI PHÍ TỒN KHO — vật tư mua không kiểm kê (chỉ hiện khi có chi). */}
            {inventoryTotal > 0 && (
                <SimpleCard k="tInv" title="Chi phí tồn kho" totalLabel="Tổng cộng" totalAmount={inventoryTotal} totalTone="danger">
                    {inventoryRows.map(renderRow('inv', !!split))}
                </SimpleCard>
            )}

            {/* 4. CHI PHÍ VẬN HÀNH — dynamic by category */}
            <SimpleCard k="tOp" title="Chi phí vận hành" totalLabel="Tổng cộng" totalAmount={operatingTotal} totalTone="danger">
                {operatingRows.length === 0
                    ? <span className="text-[12px] text-text-secondary italic pl-1">Chưa có chi phí vận hành</span>
                    : operatingRows.map(renderRow('op', !!split))
                }
            </SimpleCard>

            {/* 5. LỢI NHUẬN VẬN HÀNH */}
            <ProfitBanner k="pOp" label="Lợi nhuận vận hành" amount={operatingProfit} marginLabel="Biên vận hành" margin={margin(operatingProfit)} />

            {/* 6. CHI PHÍ QUẢN LÝ & KHÁC — dynamic by category */}
            <SimpleCard k="tOh" title="Chi phí quản lý & khác" totalLabel="Tổng cộng" totalAmount={overheadTotal} totalTone="danger">
                {overheadRows.length === 0
                    ? <span className="text-[12px] text-text-secondary italic pl-1">Chưa có chi phí quản lý & khác</span>
                    : overheadRows.map(renderRow('oh', !!split))
                }
            </SimpleCard>

            {/* 7. LỢI NHUẬN RÒNG (NET PROFIT) */}
            <ProfitBanner k="pNet" label="Lợi nhuận ròng" amount={netProfit} marginLabel="Biên ròng" margin={margin(netProfit)} />
        </div>
        </BranchSplit.Provider>
    )
}

// ─── Subcomponents ──────────────────────────────────────────────────────────
function SimpleCard({ k, title, totalLabel, totalAmount, totalTone, children }: { k: string; title: string; totalLabel: string; totalAmount: number; totalTone: Tone; children: ReactNode }) {
    const toneCls = totalTone === 'success' ? 'text-success' : totalTone === 'warning' ? 'text-warning' : 'text-danger'
    return (
        <ReportPanel className="col-span-2" title={title} total={{ label: totalLabel, value: formatVND(totalAmount), className: toneCls, k }}>
            <div className="flex flex-col gap-2 pl-2">{children}</div>
        </ReportPanel>
    )
}

function LineItem({ k, label, amount }: { k: string; label: string; amount: number }) {
    return <SplitRow k={k} label={label} value={formatVND(amount)} />
}

// Dòng nhãn bấm xổ ra các khoản con (· ngày · tên + số tiền). Chevron thay dấu "·".
function ExpandableLineItem({ label, amount, entries }: { label: string; amount: number; entries: Row[] }) {
    const [open, setOpen] = useState(false)
    return (
        <div className="flex flex-col gap-1.5">
            <button
                type="button"
                onClick={() => setOpen(o => !o)}
                className="w-full flex justify-between items-center text-left hover:opacity-85 active:scale-[0.99] transition-all"
            >
                <span className="flex items-center gap-1 text-[12px] font-bold text-text-secondary">
                    · {label}
                    <span className="text-text-dim font-medium">({entries.length})</span>
                </span>
                <span className="text-[13px] font-bold text-text tabular-nums">{formatVND(amount)}</span>
            </button>
            {open && entries.map(e => (
                <div key={e.id} className="flex justify-between items-center gap-2 pl-5">
                    <span className="text-[11px] font-medium text-text-secondary/90 min-w-0 truncate">
                        {e.created_at && <span className="text-text-dim tabular-nums">{dayMonthVN(e.created_at)} · </span>}
                        {capFirst(e.name || 'Chi phí khác')}
                    </span>
                    <span className="text-[11px] font-medium text-text/70 tabular-nums shrink-0">{formatVND(e.amount)}</span>
                </div>
            ))}
        </div>
    )
}

// "Hao hụt" bấm xổ ra từng nguyên liệu (nhiều → ít), bấm tiếp thấy từng ngày.
function LossBreakdown({ amount, items }: { amount: number; items: LossByIngredient[] }) {
    const [open, setOpen] = useState(false)
    const [openIng, setOpenIng] = useState<string | null>(null)
    const split = useContext(BranchSplit)
    if (items.length === 0 || split) return <LineItem k="loss" label="· Hao hụt" amount={amount} />
    return (
        <div className="flex flex-col gap-1.5">
            <button type="button" onClick={() => setOpen(o => !o)}
                className="w-full flex justify-between items-center text-left hover:opacity-85 active:scale-[0.99] transition-all">
                <span className="text-[12px] font-bold text-text-secondary">· Hao hụt <span className="text-text-dim font-medium">({items.length})</span></span>
                <span className="text-[13px] font-bold text-text tabular-nums">{formatVND(amount)}</span>
            </button>
            {open && items.map(it => (
                <div key={it.ingredient} className="flex flex-col gap-1 pl-5">
                    <button type="button" onClick={() => setOpenIng(o => o === it.ingredient ? null : it.ingredient)}
                        className="flex justify-between items-center gap-2 text-left">
                        <span className="text-[11px] font-medium text-text-secondary/90 min-w-0 truncate">{ingredientLabel(it.ingredient)}</span>
                        <span className="text-[11px] font-medium text-text/70 tabular-nums shrink-0">{formatVND(Math.round(it.value))}</span>
                    </button>
                    {openIng === it.ingredient && [...it.days].sort((a, b) => a.dayStr.localeCompare(b.dayStr)).map(d => (
                        <div key={d.dayStr} className="flex justify-between items-center gap-2 pl-4">
                            <span className="text-[10px] text-text-dim tabular-nums">{d.dayStr.slice(8)}/{d.dayStr.slice(5, 7)} · hụt {Math.round(d.qty * 10) / 10}</span>
                            <span className="text-[10px] text-text/60 tabular-nums">{formatVND(Math.round(d.value))}</span>
                        </div>
                    ))}
                </div>
            ))}
        </div>
    )
}

function ProfitBanner({ k, label, amount, marginLabel, margin }: { k: string; label: string; amount: number; marginLabel: string; margin: string }) {
    // Lợi nhuận âm → tô đỏ (danger) như NetProfitCard, không cứng màu xanh.
    const isPositive = amount >= 0
    return (
        <div
            className={`col-span-2 rounded-[24px] p-5 shadow-sm border flex flex-col justify-center relative overflow-hidden
                ${isPositive ? 'bg-success/[0.03] border-success/30' : 'bg-danger/[0.03] border-danger/30'}`}
        >
            <div className={`absolute top-0 left-0 w-1.5 h-full ${isPositive ? 'bg-success/60' : 'bg-danger/60'}`} />
            <div className="flex justify-between items-center pl-1">
                <span className="text-[13px] font-black text-text uppercase tracking-wide min-w-0 truncate">{label}</span>
                <span className={`text-[14px] font-black tabular-nums shrink-0 ml-2 ${isPositive ? 'text-success' : 'text-danger'}`}>{formatVND(amount)}</span>
            </div>
            <BranchTotals k={k} className="pl-1" />
            <div className="flex justify-between items-center mt-2 pl-1">
                <span className="text-[11px] font-bold text-text-secondary uppercase">{marginLabel}</span>
                <span className={`text-[13px] font-black tabular-nums ${isPositive ? 'text-success' : 'text-danger'}`}>{margin}%</span>
            </div>
            <BranchTotals k={k} pct className="pl-1" />
        </div>
    )
}

