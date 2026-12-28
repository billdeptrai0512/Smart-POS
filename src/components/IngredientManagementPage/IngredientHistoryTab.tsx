import type { ReactNode } from 'react'
import { ChevronDown, ChevronRight, Download, Factory, PackageMinus, PackagePlus, SlidersHorizontal, Trash2, User } from 'lucide-react'
import IngredientLogChip from '../common/IngredientLogChip'
import { ROUND_ICON_BTN } from '../common/ModalShell'
import { formatVND } from '../../utils'
import { packHint } from '../../utils/inventory'
import { ingredientLabel } from '../../utils/ingredients'
import { dateFullVN, dateShortVN, dateStringVN, timeStringVN } from '../../utils/dateVN'
import type { Pack2 } from '../../utils/inventory'
import type { Row } from '../../types/domain'

/** Tổng hợp khoảng ngày đang xem (IngredientDetailPage tính từ history). */
interface RestockSummary { totalQty: number; totalSpent: number; totalOwing: number; withdrawQty: number; withdrawValue: number; madeQty?: number; usedQty?: number }

interface PackProps {
    unit: string
    packSize?: number | null
    packUnit?: string | null
    pack2?: Pack2 | null
}

interface Props extends PackProps {
    loading: boolean
    summary: RestockSummary
    history: Row[]
    rangeLabel: string
    onOpenPayment?: (entry: Row) => void
    onCancelRestock?: (entry: Row) => void
    onEditRestock?: (entry: Row) => void
    addressNameById?: Record<string, string> | null
    /** Đơn vị từng nguyên liệu + lối mở nhật ký của nguyên liệu khác — cho thẻ Sản xuất (công thức / thành phẩm liên quan). */
    ingredientUnits?: Record<string, string>
    onOpenIngredient?: (key: string) => void
    onCancelProduction?: (entry: Row) => void
}

// Nhật ký 1 nguyên liệu: gom theo ngày (gập được), mỗi giao dịch 1 dòng — icon + loại + số thay đổi (+ xanh / − đỏ),
// dòng dưới là người làm và "Tồn X → Y". Phiếu nhập bấm để sửa; pill còn nợ mở sheet thanh toán (parent giữ sheet).
export default function IngredientHistoryTab({
    loading, summary, history, unit,
    packSize, packUnit, pack2,
    rangeLabel,
    onOpenPayment, onCancelRestock, onEditRestock,
    addressNameById, // {id: name} — chỉ truyền khi địa chỉ thuộc 1 warehouse group (kho tổng chung)
    ingredientUnits, onOpenIngredient, onCancelProduction,
}: Props) {
    return (
        <>
            <MonthSummaryCard showStats={!loading && history.length > 0} summary={summary} unit={unit} packSize={packSize} packUnit={packUnit} pack2={pack2} />

            {loading ? (
                <div className="flex flex-col gap-3 animate-pulse">
                    {[1, 2, 3].map(i => <div key={i} className="bg-surface-light rounded-[20px] h-24" />)}
                </div>
            ) : history.length === 0 ? (
                <div className="text-center text-text-secondary text-[13px] py-10 bg-surface-light rounded-[14px] border border-border/40">
                    Chưa có lịch sử nhập kho trong {rangeLabel}.
                </div>
            ) : (
                <div className="flex flex-col gap-3">
                    {groupByDay(history).map(([day, entries]) => (
                        <details key={day} open className="group bg-surface border border-border/60 rounded-[16px] overflow-hidden">
                            <summary className="flex items-center gap-2.5 px-3 py-2.5 bg-surface-light cursor-pointer list-none [&::-webkit-details-marker]:hidden">
                                <span className="flex-1 min-w-0 truncate text-[14px] font-black text-text">{dayLabel(day)}</span>
                                <span className="text-[11px] font-bold text-text-secondary tabular-nums">{entries.length} giao dịch</span>
                                <ChevronDown size={16} className="text-text-dim shrink-0 transition-transform group-open:rotate-180" />
                            </summary>
                            <div className="divide-y divide-border/40">
                                {entries.map(entry => entry.is_production ? (
                                    <ProductionRow
                                        key={entry.id}
                                        entry={entry}
                                        unit={unit}
                                        unitOf={k => ingredientUnits?.[k] || ''}
                                        onOpenIngredient={onOpenIngredient}
                                        onCancel={onCancelProduction}
                                        addressName={addressNameById?.[entry.address_id]}
                                    />
                                ) : (
                                    <HistoryRow
                                        key={entry.id}
                                        entry={entry}
                                        unit={unit}
                                        pack={{ packSize, packUnit, pack2 }}
                                        onOpenPayment={onOpenPayment}
                                        onCancelRestock={onCancelRestock}
                                        onEditRestock={onEditRestock}
                                        addressName={addressNameById?.[entry.address_id]}
                                    />
                                ))}
                            </div>
                        </details>
                    ))}
                </div>
            )}
        </>
    )
}

// ── Summary card ──────────────────────────────────────────────────────────────
// Tổng khối lượng | Rút ra quầy, rồi Tổng tiền | Còn nợ (luôn hiện, kể cả 0đ).
// Chỉ có lượt rút (vd lọc theo địa chỉ) → ẩn Tổng khối lượng toàn số 0.
function MonthSummaryCard({ showStats, summary, unit, packSize, packUnit, pack2 }: PackProps & { showStats: boolean; summary: RestockSummary }) {
    if (!showStats) return null
    const hasWithdraw = summary.withdrawQty > 0
    const hasProd = (summary.madeQty ?? 0) > 0 || (summary.usedQty ?? 0) > 0
    const hasRestock = summary.totalSpent > 0 || summary.totalQty > 0 || (!hasWithdraw && !hasProd)
    // Số chính = đơn vị nhỏ nhất (như tab Thông tin); quy đổi ra bịch/hộp chỉ là gợi ý nhỏ bên dưới.
    const qtyProps = (n: number) => ({ value: `${Math.round(n * 10) / 10} ${unit}`, hint: packHint(n, packSize, packUnit, unit, pack2) })
    return (
        <div className="bg-surface rounded-[16px] border border-border/60 overflow-hidden">
            <div className="grid gap-3 grid-cols-2 p-4">
                {/* Ô vắng giữ chỗ để cột không nhảy. Thành phẩm / topping chỉ có mẻ sản xuất (không qua kho tổng → không mua, không rút, không nợ): chỉ hiện hàng sản xuất. */}
                {(hasRestock || hasWithdraw) && (
                    <>
                        {hasRestock ? <Stat label="Tổng khối lượng" {...qtyProps(summary.totalQty)} align="start" /> : <div />}
                        {hasWithdraw ? <Stat label="Rút ra quầy" {...qtyProps(summary.withdrawQty)} align="end" /> : <div />}
                        <div className="col-span-2 border-t border-border/60" />
                        {/* Tổng tiền = tiền nhập (đi với Tổng khối lượng). Chỉ có lượt rút (lọc theo chi nhánh) → giá trị hàng đã lấy, ước theo giá vốn. */}
                        {hasRestock ? <Stat label="Tổng tiền" value={formatVND(summary.totalSpent)} align="start" /> : <Stat label="Giá trị đã rút" value={formatVND(Math.round(summary.withdrawValue))} align="start" />}
                        <Stat label="Còn nợ" value={formatVND(summary.totalOwing)} tone={summary.totalOwing > 0 ? 'warning' : undefined} align="end" />
                        {hasProd && <div className="col-span-2 border-t border-border/60" />}
                    </>
                )}
                {hasProd && (
                    <>
                        {(summary.madeQty ?? 0) > 0 && <Stat label="Sản xuất" tone="primary" {...qtyProps(summary.madeQty!)} align="start" />}
                        {(summary.usedQty ?? 0) > 0 && <Stat label="Dùng sản xuất" {...qtyProps(summary.usedQty!)} align={(summary.madeQty ?? 0) > 0 ? 'end' : 'start'} />}
                    </>
                )}
            </div>
        </div>
    )
}

// [màu nhãn, màu giá trị]
const STAT_TONE: Record<string, [string, string]> = {
    success: ['text-success', 'text-success'],
    warning: ['text-warning', 'text-warning'],
    primary: ['text-text-secondary', 'text-primary'],
}

function Stat({ label, value, hint, tone, align = 'center' }: { label: string; value: string; hint?: string | null; tone?: 'success' | 'warning' | 'primary'; align?: 'start' | 'end' | 'center' }) {
    const [labelCls, valueCls] = STAT_TONE[tone ?? ''] ?? ['text-text-secondary', 'text-text']
    return (
        <div className={`flex flex-col ${align === 'start' ? 'items-start' : align === 'end' ? 'items-end' : 'items-center'}`}>
            <span className={`text-[11px] font-black uppercase tracking-wide ${labelCls}`}>{label}</span>
            <span className={`text-[16px] font-black tabular-nums mt-0.5 ${valueCls}`}>{value}</span>
            {hint && <span className="text-[11px] font-medium tabular-nums text-text-dim mt-0.5">{hint}</span>}
        </div>
    )
}

const num = (n: number) => (Math.round(n * 10) / 10).toLocaleString('vi-VN')
const WEEKDAY = ['Chủ nhật', 'Thứ 2', 'Thứ 3', 'Thứ 4', 'Thứ 5', 'Thứ 6', 'Thứ 7']

// history đã xếp mới → cũ nên Map giữ đúng thứ tự ngày.
function groupByDay(history: Row[]) {
    const days = new Map<string, Row[]>()
    for (const e of history) {
        const day = dateStringVN(new Date(e.created_at))
        days.set(day, [...(days.get(day) ?? []), e])
    }
    return [...days]
}

function dayLabel(day: string) {
    const d = new Date(`${day}T12:00:00+07:00`)
    return `${day === dateStringVN() ? 'Hôm nay' : WEEKDAY[d.getUTCDay()]}, ${dateFullVN(d)}`
}

const TONE = {
    success: 'bg-success/15 text-success',
    danger: 'bg-danger/15 text-danger',
    warning: 'bg-warning/15 text-warning',
    dim: 'bg-surface-light text-text-dim line-through',
}

// Khung chung 1 dòng: icon | loại + mô tả | số thay đổi; chân: người làm (+ pill) | tồn trước → sau.
function LogRow({ Icon, tone, title, sub, delta, unit, staff, stock, action, onClick, faded }: {
    Icon: typeof Download; tone: keyof typeof TONE; title: string; sub: ReactNode; delta: number; unit: string; staff: string
    stock?: [number, number] | null; action?: ReactNode; onClick?: () => void; faded?: boolean
}) {
    return (
        <div
            role={onClick ? 'button' : undefined}
            tabIndex={onClick ? 0 : undefined}
            onClick={onClick}
            onKeyDown={onClick && ((e) => { if (e.target === e.currentTarget && (e.key === 'Enter' || e.key === ' ')) { e.preventDefault(); onClick() } })}
            className={`px-3 py-2.5 flex flex-col gap-1.5 ${faded ? 'opacity-50 grayscale select-none' : ''} ${onClick ? 'cursor-pointer active:bg-surface-light' : ''}`}
        >
            <div className="flex items-center gap-2.5">
                <span className={`shrink-0 w-9 h-9 rounded-[10px] grid place-items-center ${TONE[tone]}`}><Icon size={18} /></span>
                <div className="flex-1 min-w-0">
                    <div className="text-[14px] font-black text-text leading-tight">{title}</div>
                    <div className="text-[12px] font-medium text-text-secondary tabular-nums">{sub}</div>
                </div>
                {delta !== 0 && (
                    <span className={`shrink-0 px-2 py-1 rounded-lg text-[13px] font-black tabular-nums whitespace-nowrap ${TONE[tone]}`}>
                        {delta > 0 ? '+' : '−'}{num(Math.abs(delta))} {unit}
                    </span>
                )}
                {action ?? (onClick && <ChevronRight size={16} className="shrink-0 text-text-dim" />)}
            </div>
            <div className="flex flex-wrap items-center gap-x-2 gap-y-1 text-[11px] font-medium text-text-secondary">
                <span className="inline-flex items-center gap-1 min-w-0"><User size={12} className="shrink-0" /><span className="truncate">{staff}</span></span>
                {stock && <span className="ml-auto tabular-nums whitespace-nowrap">Tồn: {num(stock[0])} → <span className="font-bold text-text">{num(stock[1])} {unit}</span></span>}
            </div>
        </div>
    )
}

function TrashButton({ label, onClick }: { label: string; onClick: () => void }) {
    return (
        <button type="button" onClick={onClick} aria-label={label} className={`${ROUND_ICON_BTN} text-text-dim hover:text-danger active:scale-95`}>
            <Trash2 size={13} />
        </button>
    )
}

// ── Nhập / rút / hiệu chỉnh ───────────────────────────────────────────────────
//   • restock    — phiếu mua: số lượng + công nợ + hình thức trả.
//   • adjustment — sửa tồn tay (amount 0), hủy được.
//   • withdrawal — "Rút ra quầy": mỗi lần "Nhập thêm" đổi là 1 dòng; qty âm = "Trả lại kho"; sửa ở báo cáo ca.
//   • cancelled  — phiếu đã hủy bị zero trong DB; số GỐC nằm ở metadata.cancelled_qty/_amount, hiện mờ + gạch.
function HistoryRow({ entry, unit, pack, onOpenPayment, onCancelRestock, onEditRestock, addressName }: { entry: Row; unit: string; pack: Omit<PackProps, 'unit'>; onOpenPayment?: (entry: Row) => void; onCancelRestock?: (entry: Row) => void; onEditRestock?: (entry: Row) => void; addressName?: string }) {
    const cancelled = !!entry.metadata?.cancelled
    const cancelledBy = entry.metadata?.cancelled_by
    const isWithdrawal = !!entry.is_withdrawal
    const isAdjust = !!entry.metadata?.adjustment
    const isRestock = !isAdjust && !isWithdrawal
    const packedBy = entry.metadata?.packed_by as { packed_by_name: string | null; packed_at: string } | undefined

    const qty = Number(cancelled ? entry.metadata?.cancelled_qty : entry.metadata?.qty) || 0
    const before = entry.metadata?.before_stock
    const after = entry.metadata?.after_stock
    const hasSnapshot = Number.isFinite(before) && Number.isFinite(after)
    const delta = hasSnapshot ? after - before : isWithdrawal ? -qty : qty

    const liveRestock = isRestock && !cancelled
    const paid = (entry.payments || []).reduce((sum: number, p: Row) => sum + (p.amount || 0), 0)
    const owing = liveRestock ? Math.max(0, (entry.amount || 0) - paid) : 0

    const hint = packHint(Math.abs(delta), pack.packSize, pack.packUnit, unit, pack.pack2)
    const sub = [
        timeStringVN(new Date(entry.created_at)),
        cancelled ? `Đã hủy${cancelledBy ? ` bởi ${cancelledBy}` : ''}` : !owing && hint?.replace(/^= /, ''),
        liveRestock && !owing && (entry.payment_method === 'transfer' ? 'Chuyển khoản' : 'Tiền mặt'),
        // Rút ra quầy: ai SOẠN hôm trước — người NHẬN là staff ở chân dòng.
        packedBy && `Soạn: ${packedBy.packed_by_name || '—'} ${dateShortVN(new Date(packedBy.packed_at))} ${timeStringVN(new Date(packedBy.packed_at))}`,
    ].filter(Boolean).join(' · ')

    return (
        <LogRow
            Icon={isWithdrawal ? (qty < 0 ? PackagePlus : PackageMinus) : isAdjust ? SlidersHorizontal : Download}
            tone={cancelled ? 'dim' : isAdjust ? 'warning' : delta < 0 ? 'danger' : 'success'}
            title={isWithdrawal ? (qty < 0 ? 'Trả lại kho' : 'Rút ra quầy') : isAdjust ? 'Hiệu chỉnh tồn' : 'Nhập kho'}
            // Còn nợ: thế chỗ quy cách + hình thức trả ở dòng phụ (vừa 1 hàng); bấm mở sheet thanh toán, không mở modal Sửa.
            sub={owing > 0 ? <>{sub} · <button type="button" onClick={(e) => { e.stopPropagation(); onOpenPayment?.(entry) }} className="font-bold text-warning whitespace-nowrap active:scale-95">Nợ {formatVND(owing)}</button></> : sub}
            delta={delta}
            unit={unit}
            staff={[addressName, entry.staff_name || '—'].filter(Boolean).join(' · ')}
            stock={hasSnapshot ? [before, after] : null}
            faded={cancelled}
            // Chỉ phiếu nhập còn hiệu lực sửa được (Hủy nằm trong modal đó).
            onClick={onEditRestock && liveRestock ? () => onEditRestock(entry) : undefined}
            action={onCancelRestock && isAdjust && !cancelled ? <TrashButton label="Hủy phiếu" onClick={() => onCancelRestock(entry)} /> : undefined}
        />
    )
}

// ── Sản xuất ──────────────────────────────────────────────────────────────────
// Mẻ nhìn từ MỘT nguyên liệu: thành phẩm thì "+qty" + công thức đã dùng; nguyên liệu gốc thì "−qty" + thành phẩm đã làm.
// Mỗi nguyên liệu liên quan là chip bấm vào được. Không tiền, không đụng tồn kho tổng. Mẻ đã hủy vẫn hiện mờ.
function ProductionRow({ entry, unit, unitOf, onOpenIngredient, onCancel, addressName }: { entry: Row; unit: string; unitOf: (key: string) => string; onOpenIngredient?: (key: string) => void; onCancel?: (entry: Row) => void; addressName?: string }) {
    const { role, qty, batches, product, outputQty, inputs, cancelled } = entry.metadata as { cancelled: boolean; role: 'output' | 'input'; qty: number; batches: number; product: string; outputQty: number; inputs: Record<string, number> }
    const made = role === 'output'
    const chip = (key: string, text: string) => <IngredientLogChip key={key} text={text} onOpen={onOpenIngredient && (() => onOpenIngredient(key))} />
    return (
        <LogRow
            Icon={Factory}
            tone={cancelled ? 'dim' : made ? 'success' : 'danger'}
            title={made ? 'Sản xuất' : 'Dùng sản xuất'}
            sub={<>
                {timeStringVN(new Date(entry.created_at))} · {cancelled ? 'Đã hủy' : made ? `${num(batches)} mẻ · từ` : `Dùng cho ${num(batches)} mẻ`}
                <div className="mt-1 flex flex-wrap gap-1">
                    {made
                        ? Object.entries(inputs || {}).map(([k, v]) => chip(k, `${ingredientLabel(k)} ${num(Number(v))} ${unitOf(k)}`.trim()))
                        : chip(product, `${ingredientLabel(product)} +${num(outputQty)} ${unitOf(product)}`.trim())}
                </div>
            </>}
            delta={made ? qty : -qty}
            unit={unit}
            staff={[addressName, entry.staff_name || '—'].filter(Boolean).join(' · ')}
            faded={cancelled}
            action={onCancel && !cancelled ? <TrashButton label="Hủy mẻ" onClick={() => onCancel(entry)} /> : undefined}
        />
    )
}
