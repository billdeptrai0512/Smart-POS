import { useEffect, useState } from 'react'
import { RotateCw } from 'lucide-react'
import CashFlowCard from './CashFlowCard'
import FinanceCards from './FinanceCards'
import { VIEW_PROFIT } from './ReportViewFilter'
import { fetchBranchReports, type BranchReport } from '../../services/branchReportService'
import { mergeCategories, mergeIngredientGroups, sumReports } from '../../utils/branchReport'
import { dateStringVN } from '../../utils/dateVN'
import type { Address, ExpenseCategory, Row } from '../../types/domain'

interface Props {
    branches: Address[]
    view: string
    isDay: boolean
    start: Date; end: Date; prevStart: Date; prevEnd: Date
    rangeLabel: string
    onError: (err: unknown, context: string) => void
}

// Báo cáo gộp nhiều chi nhánh (?gop=id,id): tính từng chi nhánh bằng đúng công thức trang Báo cáo
// (computeReport) rồi cộng lại — số gộp luôn bằng tổng các báo cáo lẻ. Chỉ đọc: không nhập thực thu, không sửa chi phí.
export default function MultiBranchReport({ branches, view, isDay, start, end, prevStart, prevEnd, rangeLabel, onError }: Props) {
    const [retry, setRetry] = useState(0)
    const key = `${branches.map(b => b.id).join(',')}|${isDay}|${start.toISOString()}|${end.toISOString()}|${retry}`
    const [data, setData] = useState<{ key: string; reports: (BranchReport | null)[] } | null>(null)
    const [done, setDone] = useState(0)
    useEffect(() => {
        let stale = false
        setDone(0)
        fetchBranchReports(branches.map(b => b.id), [isDay, start, end, prevStart, prevEnd], n => { if (!stale) setDone(n) })
            .then(reports => { if (!stale) setData({ key, reports }) })
            .catch(e => { if (!stale) onError(e, 'Tải báo cáo gộp') })
        return () => { stale = true }
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [key])

    if (!data || data.key !== key) return (
        <div className="flex flex-col gap-3 items-center">
            <div className="w-full bg-surface-light rounded-[24px] h-52 animate-pulse" />
            <span className="text-[12px] font-bold text-text-secondary tabular-nums">Đang tải {done}/{branches.length} chi nhánh</span>
        </div>
    )

    const loaded = branches.flatMap((branch, i) => data.reports[i] ? [{ branch, report: data.reports[i]! }] : [])
    const failed = branches.filter((_, i) => !data.reports[i])
    const failedNote = failed.length > 0 && (
        <div className="flex items-center gap-2 rounded-[14px] border border-danger/40 bg-danger/10 px-3 py-2">
            <span className="flex-1 text-[12px] font-bold text-danger">Chưa tải được {failed.length} chi nhánh: {failed.map(b => b.name).join(', ')}. Số dưới đây chưa gồm các chi nhánh này.</span>
            <button type="button" onClick={() => setRetry(r => r + 1)} className="shrink-0 h-8 px-3 flex items-center gap-1.5 rounded-[10px] bg-bg border border-border/60 text-[12px] font-black text-text active:bg-border/20">
                <RotateCw size={13} /> Thử lại
            </button>
        </div>
    )
    if (!loaded.length) return failedNote

    const reports = loaded.map(l => l.report)
    const n = sumReports(reports.map(r => r.numbers))
    const { categories, expenses } = mergeCategories(reports)
    const { configs, groups } = mergeIngredientGroups(reports)
    const profit = view === VIEW_PROFIT
    // Mỗi dòng xổ ra số từng chi nhánh (doanh thu giảm dần) — biết quán nào kéo tổng lên/xuống.
    const perBranch = <T,>(data: (r: BranchReport) => T) => [...loaded]
        .sort((a, b) => b.report.numbers.totalRevenue - a.report.numbers.totalRevenue)
        .map(({ branch, report }) => ({ name: branch.name, data: data(report) }))
    const finance = (x: typeof n, expenses: Row[], categories: ExpenseCategory[]) => ({
        totalRevenue: x.totalRevenue, totalDiscount: x.totalDiscount, totalCOGS: x.totalCOGS, netProfit: x.netProfit,
        expenses, expenseCategories: categories, cogsByCategory: x.cogsByCategory,
        lossValue: x.lossValue, lossByIngredient: x.lossByIngredient, nonRecipeUsageLines: x.nonRecipeUsageLines,
    })
    const cash = (x: typeof n, expenses: Row[], payments: Row[], categories: ExpenseCategory[], cfg: typeof configs, grp: typeof groups) => ({
        actualCash: x.actualCash, actualTransfer: x.actualTransfer, dailyExpense: x.dailyExpense, revenue: x.totalRevenue, refillFreeForm: x.refillFreeForm,
        expenses, payments, expenseCategories: categories, ingredientConfigs: cfg, ingredientGroups: grp,
    })

    return (
        <div className={`flex flex-col gap-4 ${profit ? 'lg:max-w-4xl lg:w-full lg:mx-auto' : ''}`}>
            {failedNote}
            {profit ? (
                <div>
                    <FinanceCards
                        {...finance(n, expenses, categories)}
                        branches={perBranch(r => finance(r.numbers, r.expenses, r.categories))}
                    />
                    {isDay && dateStringVN(start) === dateStringVN() && (
                        <p className="mt-3 px-2 text-[11px] font-medium text-text-dim">Hao hụt hôm nay ở bản gộp chưa dùng tồn đầu kỳ ước tính như khi xem từng quán, có thể lệch nhẹ. Ngày đã qua thì khớp.</p>
                    )}
                </div>
            ) : (
                <CashFlowCard
                    {...cash(n, expenses, reports.flatMap(r => r.payments), categories, configs, groups)}
                    branches={perBranch(r => cash(r.numbers, r.expenses, r.payments, r.categories, r.configs, r.groups))}
                    printInfo={{ addressName: `Gộp ${loaded.length} chi nhánh`, dateLabel: rangeLabel, revenue: n.totalRevenue, cups: n.totalCups }}
                    onPrintError={e => onError(e, 'In báo cáo')}
                    onShareError={e => onError(e, 'Chia sẻ báo cáo')}
                />
            )}
        </div>
    )
}
