import { useEffect, useState } from 'react'
import CashFlowCard from './CashFlowCard'
import FinanceCards from './FinanceCards'
import { VIEW_PROFIT } from './ReportViewFilter'
import { fetchBranchReports, type BranchReport } from '../../services/branchReportService'
import { mergeCategories, mergeIngredientGroups, sumReports } from '../../utils/branchReport'
import { dateStringVN } from '../../utils/dateVN'

interface Props {
    ids: string[]
    view: string
    isDay: boolean
    start: Date; end: Date; prevStart: Date; prevEnd: Date
    rangeLabel: string
    onError: (err: unknown, context: string) => void
}

// Báo cáo gộp nhiều chi nhánh (?gop=id,id): tính từng chi nhánh bằng đúng công thức trang Báo cáo
// (computeReport) rồi cộng lại — số gộp luôn bằng tổng các báo cáo lẻ. Chỉ đọc: không nhập thực thu, không sửa chi phí.
export default function MultiBranchReport({ ids, view, isDay, start, end, prevStart, prevEnd, rangeLabel, onError }: Props) {
    const key = `${ids.join(',')}|${isDay}|${start.toISOString()}|${end.toISOString()}`
    const [data, setData] = useState<{ key: string; reports: BranchReport[] | null } | null>(null)
    const [done, setDone] = useState(0)
    useEffect(() => {
        let stale = false
        setDone(0)
        fetchBranchReports(ids, [isDay, start, end, prevStart, prevEnd], n => { if (!stale) setDone(n) })
            .then(reports => { if (!stale) setData({ key, reports }) })
            .catch(e => { if (!stale) { setData({ key, reports: null }); onError(e, 'Tải báo cáo gộp') } })
        return () => { stale = true }
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [key])

    if (!data || data.key !== key) return (
        <div className="flex flex-col gap-3 items-center">
            <div className="w-full bg-surface-light rounded-[24px] h-52 animate-pulse" />
            <span className="text-[12px] font-bold text-text-secondary tabular-nums">Đang tải {done}/{ids.length} chi nhánh</span>
        </div>
    )
    if (!data.reports) return <p className="py-10 text-center text-[13px] font-bold text-text-secondary">Không tải được báo cáo gộp</p>

    const n = sumReports(data.reports.map(r => r.numbers))
    const { categories, expenses } = mergeCategories(data.reports)
    const { configs, groups } = mergeIngredientGroups(data.reports)
    return view === VIEW_PROFIT ? (
        <div className="lg:max-w-4xl lg:w-full lg:mx-auto">
            <FinanceCards
                totalRevenue={n.totalRevenue} totalDiscount={n.totalDiscount} totalCOGS={n.totalCOGS} netProfit={n.netProfit}
                expenses={expenses} expenseCategories={categories} cogsByCategory={n.cogsByCategory}
                lossValue={n.lossValue} lossByIngredient={n.lossByIngredient} nonRecipeUsageLines={n.nonRecipeUsageLines}
            />
            {isDay && dateStringVN(start) === dateStringVN() && (
                <p className="mt-3 px-2 text-[11px] font-medium text-text-dim">Hao hụt hôm nay ở bản gộp chưa dùng tồn đầu kỳ ước tính như khi xem từng quán, có thể lệch nhẹ. Ngày đã qua thì khớp.</p>
            )}
        </div>
    ) : (
        <CashFlowCard
            actualCash={n.actualCash} actualTransfer={n.actualTransfer}
            dailyExpense={n.dailyExpense} revenue={n.totalRevenue} refillFreeForm={n.refillFreeForm}
            expenses={expenses} payments={data.reports.flatMap(r => r.payments)} expenseCategories={categories}
            ingredientConfigs={configs} ingredientGroups={groups}
            printInfo={{ addressName: `Gộp ${ids.length} chi nhánh`, dateLabel: rangeLabel, revenue: n.totalRevenue, cups: n.totalCups }}
            onPrintError={e => onError(e, 'In báo cáo')}
            onShareError={e => onError(e, 'Chia sẻ báo cáo')}
        />
    )
}
