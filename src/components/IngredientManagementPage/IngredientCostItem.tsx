import { formatPackedQty, netStockOf, stockStatusOf } from '../../utils/inventory'
import { ingredientLabel, getIngredientUnit } from '../../utils/ingredients'
import { countedLabelVN } from '../../utils/dateVN'
import type { Pack2 } from '../../utils/inventory'
import type { Row } from '../../types/domain'

interface Props {
    ingredient: string
    storedUnit?: string | null
    canEdit?: boolean
    minStock?: number | null
    minCounterStock?: number | null
    hubGroup?: boolean
    packSize?: number | null
    packUnit?: string | null
    pack2?: Pack2 | null
    tareWeight?: number | null
    stockData?: Row | null
    dailyContext?: { today_refill?: number | null; today_restock?: number | null } | null
    onOpen?: (ingredient: string) => void
}

/**
 * Compact ingredient card — read-only summary:
 *   ┌──────────────────────────┐
 *   │ Cà phê                   │  ← name (tap card to open detail)
 *   │ Kiểm kê lần cuối: 10:05 06/09 │  ← giờ + ngày kiểm kê quầy (manager only)
 *   │ Tồn đầu / Lấy ra / …     │  ← daily context
 *   │ Tồn quầy đang có 8g      │  ← counter stock (manager only)
 *   │ ──────────────────────── │
 *   │ Tổng cộng        9180 g  │  ← hero stock number (phải)
 *   │             = 9 bịch…    │  ← pack breakdown dưới số tổng (if pack configured)
 *   └──────────────────────────┘
 *
 * All edit affordances (name, stock, unit, pack, category, min-stock, cost,
 * nhập kho, xóa) live inside the /inventory/stocking/[key] detail page — card body
 * is a single click target that navigates there.
 */
export default function IngredientCostItem({
    ingredient,
    storedUnit,
    canEdit = true,
    minStock, minCounterStock, hubGroup,
    // Pack config (quy cách đóng gói) — edit moved to detail page;
    // packSize/packUnit kept for the inline "= X bịch + Y g" display.
    packSize, packUnit, pack2,
    tareWeight,
    // Stock display
    stockData,
    // Daily context (always inline)
    dailyContext,
    // Navigation — parent owns scroll-cache save before navigating to detail
    onOpen,
}: Props) {
    const displayUnit = getIngredientUnit(ingredient, storedUnit)

    const shownStock = netStockOf(stockData, tareWeight, displayUnit)
    const status = stockStatusOf(stockData, { tareWeight, minStock, minCounterStock, hubGroup }, displayUnit)
    const badges = [
        status.warehouse && (status.warehouse === 'out' ? 'Hết tồn kho' : 'Sắp hết tồn kho'),
        status.counter && (status.counter === 'out' ? 'Hết tồn quầy' : 'Sắp hết tồn quầy'),
    ].filter(Boolean) as string[]

    const countedOn = stockData?.counter_counted_on ? countedLabelVN(stockData.counter_counted_on, stockData.counter_counted_at) : null

    const todayRefill = Number(dailyContext?.today_refill || 0)
    const todayRestock = Number(dailyContext?.today_restock || 0)
    const warehouseNow = stockData?.warehouse_stock ?? 0
    const warehouseStart = warehouseNow + todayRestock - todayRefill
    const fmt = (n: number) => {
        // Negative values: collapse to base unit only — pack-breakdown of negative
        // numbers ("-4 hộp + -1.226 ml") reads awkwardly and isn't meaningful.
        if (n < 0) {
            const r = Math.round(n * 10) / 10
            return `${r.toLocaleString('vi-VN')} ${displayUnit}`
        }
        return formatPackedQty(n, packSize, packUnit, displayUnit, { compact: true, pack2 })
    }

    const warn = badges.length > 0
    const borderClass = warn ? 'border-danger/40' : 'border-border/60'
    const textClass = warn ? 'text-danger' : 'text-text'

    return (
        <div
            data-guide="ingredient-card"
            className={`bg-surface border rounded-[14px] p-3 flex flex-col gap-2 min-w-0 cursor-pointer hover:bg-surface-light/40 transition-colors ${borderClass}`}
            onClick={() => onOpen?.(ingredient)}
        >
            {/* Row 1: name + status badge (chiếm chỗ nút [+] nhập kho cũ) */}
            <div className="flex items-start gap-1.5 min-w-0">
                <div className="flex-1 min-w-0">
                    <span className="block text-[14.5px] font-black text-primary leading-tight line-clamp-2 break-words">
                        {ingredientLabel(ingredient)}
                    </span>
                    {canEdit && countedOn && <span className="block mt-0.5 text-[11px] text-text-dim">Kiểm kê lần cuối: {countedOn}</span>}
                </div>
                {warn && (
                    <div className="shrink-0 flex flex-col items-end gap-1">
                        {badges.map(label => (
                            <span key={label} className="text-[10px] font-black text-danger uppercase tracking-wide bg-danger/10 px-1.5 py-0.5 rounded-md">{label}</span>
                        ))}
                    </div>
                )}
            </div>

            <div className="mt-1.5 pt-2 border-t border-border/40 flex flex-col gap-1.5 text-[12px] tabular-nums">
                {/* Ngày chưa có biến động → đầu = cuối, chỉ cần 1 dòng. */}
                {(todayRestock > 0 || todayRefill > 0) && <Row label="Tồn kho đầu ngày" value={fmt(warehouseStart)} />}
                {todayRestock > 0 && <Row label="Lấy ra" value={fmt(todayRestock)} sign="-" accent="text-warning" />}
                {todayRefill > 0 && <Row label="Nhập mới" value={fmt(todayRefill)} sign="+" accent="text-success" />}
                <Row label="Tồn kho cuối ngày" value={fmt(warehouseNow)} bold accent={warehouseNow < 0 ? "text-danger" : undefined} />

                {/* Tồn quầy (manager only) — divider riêng tách khỏi cụm tồn kho để mắt quét 2 nơi chứa hàng.
                     Nhóm + Quy đổi đã chuyển sang trang chi tiết của ingredient. */}
                {canEdit && (
                    <div className="pt-2 border-t border-border/40 flex flex-col gap-1.5">
                        <Row label="Tồn quầy đang có" value={`${fmtRound(stockData?.counter_stock)} ${displayUnit}`} />
                    </div>
                )}
            </div>

            {/* Hero (đáy thẻ, dưới divider): tổng tồn kho number + unit + pack breakdown */}
            <div className="mt-auto pt-2 border-t border-border/40 flex justify-between items-center gap-2 min-w-0">
                <span className="text-[11px] font-bold uppercase tracking-wide text-text-dim leading-none">Tổng cộng</span>
                <div className="flex flex-col items-end gap-1 min-w-0">
                    {/* Có quy cách & tồn ≥ 1 bịch: "2 cây + 18 cái" là số chính, tổng đơn vị nhỏ nhất chỉ bổ trợ bên dưới */}
                    {shownStock !== null && packSize && packUnit && shownStock >= packSize ? (
                        <>
                            <span className={`text-[16px] font-black tabular-nums leading-none ${textClass}`}>
                                {formatPackedQty(shownStock, packSize, packUnit, displayUnit, { compact: true, pack2 })}
                            </span>
                            <span className="text-[11.5px] font-semibold text-text-dim tabular-nums leading-none">
                                = {shownStock} {displayUnit}
                            </span>
                        </>
                    ) : (
                        <div className="flex items-baseline gap-1.5">
                            <span className={`text-[16px] font-black tabular-nums leading-none ${textClass}`}>
                                {shownStock ?? '—'}
                            </span>
                            <span className="text-[12.5px] font-bold text-text-secondary leading-none">
                                {displayUnit}
                            </span>
                        </div>
                    )}
                </div>
            </div>
        </div>
    )
}

function fmtRound(n?: number | null) {
    return Math.round((n || 0) * 10) / 10
}

function Row({ label, value, sign = '', accent, bold }: { label: string; value: string; sign?: string; accent?: string; bold?: boolean }) {
    const valueClass = `${accent || 'text-text-secondary'} ${bold ? 'font-black' : 'font-bold'}`
    return (
        <div className="flex justify-between gap-2 items-baseline">
            <span className="text-text-dim">{label}</span>
            <span className={valueClass}>{sign && `${sign} `}{value}</span>
        </div>
    )
}
