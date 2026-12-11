import { formatVND } from '../../utils'
import { marginOf, COST_WARN_PCT } from '../../utils/margin'
import { ingredientLabel } from '../../utils/ingredients'
import InlineEditor from './InlineEditor'

interface Props {
    price: number
    cost: number
    canEdit?: boolean
    /** Không truyền = giá chỉ xem (topping sửa giá ở header). */
    onSavePrice?: (v: number) => void
    /** Món đã có công thức chưa — chưa có thì giá vốn/lãi vô nghĩa, chỉ hiện giá bán. */
    hasRecipe: boolean
    /** Khoá NVL có lượng dương mà giá vốn 0 (chưa Nhập kho). */
    missingCost: string[]
    /** Nhãn cho topping: "Giá cộng thêm", "Lãi mỗi phần". */
    priceLabel?: string
    profitLabel?: string
    /** Câu nhắc khi chưa có công thức / nguồn. */
    emptyHint?: string
}

const LABEL = 'text-[11px] font-black uppercase tracking-wide text-text-secondary whitespace-nowrap'
const VALUE = 'text-[15px] font-black tabular-nums'

// Giá bán | Giá vốn | Lãi mỗi ly + thanh tỉ lệ vốn/lãi trên giá bán (Menu Engineering đợt 1).
// Chỉ hiển thị: giá vốn tính từ công thức × giá vốn NVL hiện tại, không đụng giá vốn đã chốt trong đơn.
export default function PriceMarginCard({
    price, cost, canEdit, onSavePrice, hasRecipe, missingCost,
    priceLabel = 'Giá bán', profitLabel = 'Lãi mỗi ly', emptyHint = 'Thêm nguyên liệu ở trên để tính giá vốn và lãi.',
}: Props) {
    const { profit, costPct } = marginOf(price, cost)
    const high = costPct !== null && costPct > COST_WARN_PCT

    return (
        <section className="bg-surface border border-border/60 rounded-[14px] p-3 space-y-3">
            <div className="grid grid-cols-3 divide-x divide-border/60">
                <div className="flex flex-col gap-0.5 pr-2 min-w-0">
                    <span className={LABEL}>{priceLabel}</span>
                    <InlineEditor
                        value={price}
                        canEdit={canEdit && !!onSavePrice}
                        onSave={v => onSavePrice?.(v)}
                        type="number"
                        renderDisplay={(v: number) => <span className={`${VALUE} text-success`}>{formatVND(v)}</span>}
                        inputWidthClassName="w-[88px]"
                    />
                </div>
                <div className="flex flex-col items-center gap-0.5 px-3 min-w-0">
                    <span className={LABEL}>Giá vốn</span>
                    <span className={`${VALUE} text-primary`}>{hasRecipe ? formatVND(Math.round(cost)) : '—'}</span>
                </div>
                <div className="flex flex-col items-end gap-0.5 pl-3 min-w-0">
                    <span className={LABEL}>{profitLabel}</span>
                    <span className={`${VALUE} ${profit < 0 ? 'text-danger' : 'text-text'}`}>{hasRecipe ? formatVND(profit) : '—'}</span>
                </div>
            </div>

            {hasRecipe && costPct !== null && <CostBar costPct={costPct} />}

            {hasRecipe && high && (
                <p className="text-[12px] text-warning">Vốn trên {COST_WARN_PCT}% giá bán. Cân nhắc tăng giá hoặc giảm định lượng.</p>
            )}
            {!hasRecipe && <p className="text-[12px] text-text-secondary">{emptyHint}</p>}
            {missingCost.length > 0 && (
                <p className="text-[12px] font-bold text-warning">
                    Chưa có giá nhập: {missingCost.map(k => ingredientLabel(k)).join(', ')}. Lãi đang cao hơn thật, hãy Nhập kho để có giá vốn.
                </p>
            )}
        </section>
    )
}

/** Thanh vốn | lãi trên giá bán: phần đậm là vốn (vàng khi > COST_WARN_PCT), phần nhạt còn lại là lãi. */
function CostBar({ costPct }: { costPct: number }) {
    const high = costPct > COST_WARN_PCT
    const w = Math.min(Math.max(costPct, 0), 100)
    return (
        <div className="space-y-1">
            <div className="h-2 rounded-full bg-success/25 overflow-hidden" role="img" aria-label={`Giá vốn chiếm ${costPct}% giá bán`}>
                <div className={`h-full rounded-full ${high ? 'bg-warning' : 'bg-primary'}`} style={{ width: `${w}%` }} />
            </div>
            <div className="flex justify-between text-[11px] tabular-nums">
                <span className={high ? 'text-warning font-bold' : 'text-text-secondary'}>Vốn {costPct}%</span>
                <span className="text-text-secondary">Lãi {100 - costPct}%</span>
            </div>
        </div>
    )
}
