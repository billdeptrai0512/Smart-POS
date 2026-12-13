import { useState, useMemo, useEffect, useRef } from 'react'
import { X, Trash2 } from 'lucide-react'
import { ingredientLabel } from '../../utils/ingredients'
import { unitTiersOf } from '../../utils/inventory'
import MoneyInput from '../common/MoneyInput'
import { parseVNDInput, formatVND, formatVNDInput, computeDiscount } from '../../utils'
import { dateStringVN, timeStringVN } from '../../utils/dateVN'
import DatePicker from '../common/DatePicker'
import TimeInput from '../common/TimeInput'
import { BottomSheet } from '../common/ModalShell'
import SegmentedControl from '../common/SegmentedControl'
import type { Discount } from '../../types/domain'

export type PayMethod = 'cash' | 'transfer'
export type CashPhase = 'in_shift' | 'post_close'

/** Phiếu nhập gốc khi sửa (mode = 'edit'). */
export interface RestockInitial {
    qty?: number | null
    subtotal?: number | null
    purchaseDate?: string | null
    purchaseTime?: string | null
    discount?: number | null
    extraCost?: number | null
    paid?: number | null
    paymentMethod?: PayMethod | null
    cashPhase?: CashPhase | null
}

/** Dữ liệu form gửi lên caller khi xác nhận (purchaseDate = ISO hoặc null → server dùng NOW). */
export interface RestockPayload {
    ingredient: string
    qty: number
    subtotal: number
    discount: number
    extraCost: number
    paid: number
    paymentMethod: PayMethod
    cashPhase: CashPhase
    purchaseDate: string | null
    /** Chỉ mode 'edit', khi "Đã thanh toán" tăng: phần trả thêm là một lần trả riêng, ngày và hình thức của riêng nó. */
    newPayment?: { amount: number; paidAt: string; method: PayMethod; cashPhase: CashPhase; invoiceChanged: boolean }
    /** Chỉ mode 'edit': số đã trả lúc mở form — caller so lại trước khi lưu, tránh đè lần trả vừa ghi ở nơi khác. */
    paidBefore?: number
}

interface Props {
    ingredient: string
    unit: string
    packSize?: number | null
    packUnit?: string | null
    pack2?: { size: number; unit: string } | null
    cashClosedToday?: boolean
    onConfirm: (payload: RestockPayload) => unknown
    onClose: () => void
    /** Chỉ mode 'edit': nút Hủy phiếu ở header (caller tự confirm + đóng modal). */
    onDelete?: () => void
    mode?: 'create' | 'edit'
    initial?: RestockInitial | null
    initialQty?: number | null
}

export default function RestockModal({
    ingredient,
    unit,
    packSize,
    packUnit,
    pack2 = null,   // { size, unit } cấp 2 (1 thùng = 12 hộp) | null
    cashClosedToday = false,
    onConfirm,
    onClose,
    onDelete,
    mode = 'create',
    initial = null,
    // Gợi ý số lượng cần mua (vd needPacks từ card "Chuẩn bị ngày mai") — mớm sẵn để
    // đỡ gõ tay khi user mua đúng số dự báo (đa số trường hợp). Chỉ áp dụng create mode.
    initialQty = null,
}: Props) {
    const today = dateStringVN()
    const hasPack = !!(packSize && packUnit)
    const units = hasPack ? unitTiersOf(packSize, packUnit, pack2, unit) : []
    // Edit mode: auto-chọn đơn vị lớn nhất mà qty chia hết (user nhập theo thùng/lốc/hộp).
    // Create mode: default cấp 1 (hộp) như cũ.
    const editUnit = mode === 'edit' && hasPack && initial?.qty != null
        ? units.find(u => u.mult > 1 && Number(initial.qty) % u.mult === 0) : null
    const [qtyUnit, setQtyUnit] = useState<string>(
        !hasPack ? 'base' : mode === 'edit' && (initial?.qty ?? 0) > 0 ? (editUnit?.key ?? 'base') : 'pack'
    )
    // Edit mode: hiển thị số theo đơn vị đó thay vì base unit.
    const initQty = () => {
        if (initial?.qty == null) return initialQty != null ? String(initialQty) : ''
        if (editUnit) return String(Number(initial.qty) / editUnit.mult)
        return String(initial.qty)
    }
    const [qty, setQty] = useState(initQty)
    const qtyInputRef = useRef<HTMLInputElement>(null)
    const subtotalInputRef = useRef<HTMLInputElement>(null)
    // Số lượng đã mớm sẵn (từ card "Chuẩn bị ngày mai") → khỏi cần sửa số lượng nữa,
    // nhảy thẳng focus qua Tổng tiền để gõ tiếp.
    useEffect(() => {
        if (initialQty != null) subtotalInputRef.current?.focus()
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [])
    // Mọi ô nhập trong form rộng bằng ô Số lượng (3 đơn vị thì toggle cần thêm chỗ).
    const boxWidth = units.length > 2 ? 'w-52' : 'w-40'
    const [subtotal, setSubtotal] = useState(initial?.subtotal ? formatVNDInput(initial.subtotal) : '')
    const [purchaseDate, setPurchaseDate] = useState(initial?.purchaseDate || today)
    // Giờ mua — edit: giữ giờ gốc của phiếu; create: default giờ VN hiện tại.
    const [purchaseTime, setPurchaseTime] = useState(() => initial?.purchaseTime || timeStringVN())
    const [userTouchedTime, setUserTouchedTime] = useState(false)
    const [discountMode, setDiscountMode] = useState<Discount['type']>('amount')
    const [discountInput, setDiscountInput] = useState(initial?.discount ? formatVNDInput(initial.discount) : '')
    const [extraCostInput, setExtraCostInput] = useState(initial?.extraCost ? formatVNDInput(initial.extraCost) : '')
    const [paidInput, setPaidInput] = useState(initial?.paid !== undefined && initial?.paid !== null ? formatVNDInput(initial.paid) : '')
    const [userTouchedPaid, setUserTouchedPaid] = useState(mode === 'edit')
    const [paymentMethod, setPaymentMethod] = useState<PayMethod>(initial?.paymentMethod || 'cash')
    const [cashPhase, setCashPhase] = useState<CashPhase>(initial?.cashPhase || (cashClosedToday ? 'post_close' : 'in_shift'))
    const [userTouchedPhase, setUserTouchedPhase] = useState(mode === 'edit')
    const [submitting, setSubmitting] = useState(false)
    // Khoản trả thêm (edit): không thừa hưởng hình thức của phiếu gốc, mặc định theo lúc đang trả.
    const [paidDate, setPaidDate] = useState(today)
    const [newMethod, setNewMethod] = useState<PayMethod>('cash')
    const [newPhase, setNewPhase] = useState<CashPhase | null>(null)

    const actualQty = Number(qty) * (units.find(u => u.key === qtyUnit)?.mult ?? 1)
    const subtotalNum = parseVNDInput(subtotal)
    const extraCostNum = parseVNDInput(extraCostInput)

    const discountAmount = useMemo(() => {
        if (!discountInput) return 0
        const value = discountMode === 'percent' ? (Number(discountInput) || 0) : parseVNDInput(discountInput)
        return computeDiscount(subtotalNum, { type: discountMode, value }).discountAmount
    }, [discountInput, discountMode, subtotalNum])

    // Cần trả NCC = subtotal − discount + extra. Clamp ≥ 0 đề phòng user nhập discount > tổng.
    const amountDue = Math.max(0, subtotalNum - discountAmount + extraCostNum)

    // Default "Tiền trả" = Cần trả NCC. User chưa touch input → auto-sync mỗi khi amountDue đổi.
    useEffect(() => {
        if (!userTouchedPaid) {
            setPaidInput(amountDue > 0 ? formatVNDInput(amountDue) : '')
        }
    }, [amountDue, userTouchedPaid])

    const paidNum = parseVNDInput(paidInput)
    const owing = Math.max(0, amountDue - paidNum)

    const isValid = qty && Number(qty) > 0 && subtotalNum > 0
    const isBackdated = purchaseDate && purchaseDate !== today
    const extraPaid = mode === 'edit' ? Math.max(0, Math.min(paidNum, amountDue) - (initial?.paid || 0)) : 0
    // Ngày trả không được trước ngày mua (RPC cũng chặn).
    const payDate = paidDate < purchaseDate ? purchaseDate : paidDate

    // Mặc định cash_phase: chốt rồi hôm nay, hoặc nhập lùi ngày (quá khứ) → 'post_close';
    // còn lại (đang trong ca, chưa chốt) → 'in_shift'. Không ghi đè nếu user đã tự chọn.
    useEffect(() => {
        if (userTouchedPhase) return
        setCashPhase(cashClosedToday || isBackdated ? 'post_close' : 'in_shift')
    }, [cashClosedToday, isBackdated, userTouchedPhase])

    // Đang trả thêm thì hai nút bên dưới là của khoản đó, không phải của phiếu gốc.
    const payPhase: CashPhase = newPhase ?? (cashClosedToday || payDate !== today ? 'post_close' : 'in_shift')
    const shownMethod = extraPaid > 0 ? newMethod : paymentMethod
    const shownPhase = extraPaid > 0 ? payPhase : cashPhase
    // Chỉ tiền mặt mới ảnh hưởng két (CK không cộng Thực thu) → chỉ hỏi phase khi trả tiền mặt.
    const showPhaseToggle = shownMethod === 'cash'

    const handleSubmit = async () => {
        if (submitting) return
        if (!isValid) {
            // Nút không disabled cứng nữa (bấm vào lúc thiếu field mà không có phản hồi gì
            // dễ trông như app treo) — focus field còn thiếu để user thấy ngay cần sửa gì.
            if (!qty || Number(qty) <= 0) qtyInputRef.current?.focus()
            else subtotalInputRef.current?.focus()
            return
        }
        // Phiếu có đổi gì ngoài chuyện trả thêm không.
        const invoiceChanged = mode === 'edit' && (actualQty !== Number(initial?.qty) || subtotalNum !== (initial?.subtotal || 0)
            || discountAmount !== (initial?.discount || 0) || extraCostNum !== (initial?.extraCost || 0)
            || purchaseDate !== initial?.purchaseDate || purchaseTime !== initial?.purchaseTime)
        // Không sửa gì thì đóng luôn: lưu lại sẽ gộp và dời các lần trả cũ về ngày mua.
        if (mode === 'edit' && !invoiceChanged && Math.min(paidNum, amountDue) === (initial?.paid || 0)
            && paymentMethod === (initial?.paymentMethod || 'cash') && cashPhase === (initial?.cashPhase || cashPhase)) { onClose(); return }
        setSubmitting(true)
        try {
            await onConfirm({
                ingredient,
                qty: actualQty,
                subtotal: subtotalNum,
                discount: discountAmount,
                extraCost: extraCostNum,
                paid: Math.min(paidNum, amountDue),
                paymentMethod,
                // Phân loại cố định trên phiếu: chỉ 'in_shift' (tiền mặt, trước chốt) mới
                // cộng vào Thực thu. CK / sau chốt → 'post_close'.
                cashPhase: paymentMethod === 'cash' ? cashPhase : 'post_close',
                // Edit: luôn gửi timestamp đầy đủ để giữ giờ gốc của phiếu (trước đây gửi null
                // khi date = hôm nay → RPC reset created_at về NOW/noon). Create: chỉ gửi khi
                // lùi ngày hoặc user tự chỉnh giờ — còn lại giữ default NOW() server-side.
                purchaseDate: mode === 'edit' || isBackdated || userTouchedTime
                    ? new Date(`${purchaseDate}T${purchaseTime || '12:00'}:00+07:00`).toISOString()
                    : null,
                newPayment: extraPaid > 0 ? {
                    amount: extraPaid, paidAt: new Date(`${payDate}T${timeStringVN()}:00+07:00`).toISOString(),
                    method: newMethod, cashPhase: newMethod === 'cash' ? payPhase : 'post_close', invoiceChanged,
                } : undefined,
                paidBefore: mode === 'edit' ? initial?.paid ?? 0 : undefined,
            })
            onClose()
        } catch {
            // Error handled by parent
        } finally {
            setSubmitting(false)
        }
    }

    return (
        <BottomSheet
            onClose={onClose}
            panelClassName="w-full max-w-lg bg-surface rounded-t-[24px] border-t border-border/60 shadow-2xl p-5 pb-8 flex flex-col gap-5 animate-slide-up max-h-[92vh] overflow-y-auto"
        >
                {/* Header */}
                <div className="flex items-center justify-between">
                    <div className="flex flex-col">
                        <span className="text-[11px] font-black text-text-secondary uppercase tracking-wider">{mode === 'edit' ? 'Sửa phiếu nhập' : 'Nhập kho'}</span>
                        <span className="text-[18px] font-black text-text leading-tight">{ingredientLabel(ingredient)}</span>
                    </div>
                    <div className="flex items-center gap-2">
                        {mode === 'edit' && onDelete && (
                            <button
                                onClick={onDelete}
                                disabled={submitting}
                                aria-label="Hủy phiếu"
                                className="w-9 h-9 flex items-center justify-center rounded-full bg-danger/10 border border-danger/30 text-danger hover:bg-danger/20 active:scale-95 transition-all disabled:opacity-50"
                            >
                                <Trash2 size={16} />
                            </button>
                        )}
                        <button
                            onClick={onClose}
                            className="w-9 h-9 flex items-center justify-center rounded-full bg-surface-light border border-border/60 text-text-secondary hover:text-text hover:bg-border/40 active:scale-95 transition-all"
                        >
                            <X size={18} />
                        </button>
                    </div>
                </div>

                {/* Form */}
                <div className="flex flex-col gap-4">
                    <div className="flex flex-col gap-3 p-3 bg-surface-light rounded-[14px] border border-border/40">
                        {/* Ngày mua */}
                        {/* relative: anchor cho popover calendar (anchor="parent") — căn giữa theo cả row, cân với modal */}
                        <div className="relative flex items-center justify-between gap-3">
                            <span className="text-[12px] font-bold text-text-secondary uppercase tracking-wide whitespace-nowrap">Ngày mua</span>
                            {/* Ngày | giờ chung 1 khối — cùng pattern toggle-trong-ô của Số lượng / Giảm giá.
                                KHÔNG overflow-hidden: popover calendar của DatePicker nằm absolute bên trong, sẽ bị cắt. */}
                            <div className={`flex items-center bg-surface border border-border/60 rounded-[8px] hover:border-primary/50 focus-within:border-primary/50 transition-colors ${boxWidth}`}>
                                <DatePicker className="flex-1 min-w-0"
                                    value={purchaseDate}
                                    max={today}
                                    onChange={setPurchaseDate}
                                    presets={false}
                                    align="center"
                                    anchor="parent"
                                    trigger={(label, toggle) => (
                                        <button
                                            type="button"
                                            onClick={toggle}
                                            className="w-full px-2 py-2 text-[13px] font-bold text-text text-center tabular-nums"
                                        >
                                            {label}
                                        </button>
                                    )}
                                />
                                <span className="w-px self-stretch bg-border/60" />
                                <TimeInput
                                    value={purchaseTime}
                                    onChange={v => { setUserTouchedTime(true); setPurchaseTime(v) }}
                                    aria-label="Giờ mua"
                                    className="w-16 shrink-0 bg-transparent px-1.5 py-2 text-[13px] font-bold text-text text-center tabular-nums placeholder:text-text-dim focus:outline-none"
                                />
                            </div>
                        </div>
                        {isBackdated && extraPaid === 0 && (
                            <p className="text-[11px] text-warning leading-snug text-right">
                                Sẽ ghi vào {purchaseTime || '12:00'} ngày {purchaseDate.split('-').reverse().join('/')}, không phải hôm nay.
                            </p>
                        )}

                        {/* Số lượng nhập — toggle đơn vị nằm trong ô, sát phải */}
                        <div className="flex items-center justify-between gap-3 pt-2 border-t border-border/40">
                            <span className="text-[12px] font-bold text-text-secondary uppercase tracking-wide">Số lượng</span>
                            <div className="flex flex-col items-end gap-0.5">
                                <div className={`flex items-center bg-surface border border-border/60 rounded-[8px] overflow-hidden focus-within:border-primary/50 transition-colors ${boxWidth}`}>
                                    <input
                                        ref={qtyInputRef}
                                        type="text"
                                        inputMode="decimal"
                                        placeholder="0"
                                        value={qty}
                                        onChange={e => {
                                            const v = e.target.value.replace(',', '.')
                                            if (v === '' || /^\d*\.?\d*$/.test(v)) setQty(v)
                                        }}
                                        className="w-full bg-transparent px-3 py-2 text-[13px] font-bold text-text text-right tabular-nums focus:outline-none no-spin"
                                        onKeyDown={e => { if (e.key === 'Enter') handleSubmit() }}
                                    />
                                    {hasPack ? (
                                        <SegmentedControl
                                            options={units.map(u => ({ value: u.key, label: u.label }))}
                                            value={qtyUnit}
                                            onChange={k => { if (k !== qtyUnit) { setQtyUnit(k); setQty('') } }}
                                            className="mr-1.5 shrink-0 bg-surface-light border border-border/60 rounded-md"
                                            buttonClassName="px-2 py-0.5 text-[11px]"
                                        />
                                    ) : (
                                        <span className="text-[11px] font-bold text-text-secondary pr-3 shrink-0 pointer-events-none">{unit}</span>
                                    )}
                                </div>
                                {qtyUnit !== 'base' && qty && Number(qty) > 0 && (
                                    <span className="text-[10px] text-text-dim tabular-nums leading-none">= {actualQty} {unit}</span>
                                )}
                            </div>
                        </div>

                        {/* Tổng tiền hàng */}
                        <div className="flex items-center justify-between gap-3">
                            <span className="text-[12px] font-bold text-text-secondary uppercase tracking-wide">Tổng tiền</span>
                            <MoneyInput
                                inputRef={subtotalInputRef}
                                value={subtotal}
                                onChange={setSubtotal}
                                onKeyDown={e => { if (e.key === 'Enter') handleSubmit() }}
                                size="sm"
                                className={boxWidth}
                            />
                        </div>

                        {/* Chi phí thêm */}
                        <div className="flex items-center justify-between gap-3">
                            <span className="text-[12px] font-bold text-text-secondary uppercase tracking-wide">Chi phí</span>
                            <MoneyInput value={extraCostInput} onChange={setExtraCostInput} size="sm" className={boxWidth} />
                        </div>

                        {/* Giảm giá — toggle đ/% nằm trong ô, sát phải */}
                        <div className="flex items-center justify-between gap-3">
                            <span className="text-[12px] font-bold text-text-secondary uppercase tracking-wide">Giảm giá</span>
                            <div className="flex flex-col items-end gap-0.5">
                                {discountMode === 'percent' && discountAmount > 0 && (
                                    <span className="text-[10px] text-text-dim tabular-nums leading-none">= {formatVND(discountAmount)}</span>
                                )}
                                <div className={`flex items-center bg-surface-light border border-border/60 rounded-[12px] overflow-hidden focus-within:border-primary/40 transition-colors ${boxWidth}`}>
                                    <input
                                        type="text"
                                        inputMode="numeric"
                                        value={discountInput}
                                        placeholder="0"
                                        // percent: clamp 0–100 ngay tại input (CHECK ở RPC không phải catch); amount: format nghìn.
                                        onChange={e => {
                                            if (discountMode === 'percent') {
                                                const v = e.target.value
                                                if (v === '' || (Number(v) >= 0 && Number(v) <= 100)) setDiscountInput(v)
                                            } else {
                                                setDiscountInput(formatVNDInput(e.target.value))
                                            }
                                        }}
                                        className="w-full bg-transparent px-3 py-2 text-[13px] font-bold text-text text-right tabular-nums placeholder:text-text-secondary/40 focus:outline-none"
                                    />
                                    <SegmentedControl
                                        options={[{ value: 'amount' as Discount['type'], label: 'đ' }, { value: 'percent' as Discount['type'], label: '%' }]}
                                        value={discountMode}
                                        onChange={m => {
                                            if (m === discountMode) return
                                            // Giữ số đã gõ khi đổi đ ⇄ %. Quá 100 thì không thành % được → để trống.
                                            const n = discountMode === 'percent' ? Math.round(Number(discountInput)) : Number(discountInput.replace(/\D/g, ''))
                                            setDiscountMode(m)
                                            setDiscountInput(!n || (m === 'percent' && n > 100) ? '' : m === 'percent' ? String(n) : formatVNDInput(n))
                                        }}
                                        className="mr-1.5 shrink-0 bg-surface border border-border/60 rounded-md"
                                        buttonClassName="px-2 py-0.5 text-[11px]"
                                    />
                                </div>
                            </div>
                        </div>

                        {/* Tổng cộng — chỉ hiện khi có chi phí/giảm giá (lúc đó mới khác Tổng tiền) */}
                        {(discountAmount > 0 || extraCostNum > 0) && (
                            <div className="flex items-center justify-between gap-3">
                                <span className="text-[12px] font-bold text-text-secondary uppercase tracking-wide">Tổng cộng</span>
                                <div className={`bg-surface-light border border-border/60 rounded-[12px] px-2.5 py-1.5 text-right text-[13px] font-black text-primary tabular-nums ${boxWidth}`}>{formatVNDInput(Math.round(amountDue))}<span className="pl-2.5 text-[12px] font-bold text-text-secondary">đ</span></div>
                            </div>
                        )}

                        {/* Đã thanh toán — mặc định = phải trả; trạng thái chỉ hiện khi user tự sửa */}
                        <div className="flex items-center justify-between gap-3 pt-2 border-t border-border/40">
                            <span className="text-[12px] font-bold text-text-secondary uppercase tracking-wide">Đã thanh toán</span>
                            <MoneyInput
                                value={paidInput}
                                onChange={v => { setUserTouchedPaid(true); setPaidInput(v) }}
                                onBlur={() => { if (paidNum > amountDue && amountDue > 0) setPaidInput(formatVNDInput(amountDue)) }}
                                size="sm"
                                className="w-32"
                            />
                        </div>

                        {/* Còn nợ / Đã trả đủ — chỉ khi user sửa số tiền trả khác mặc định */}
                        {userTouchedPaid && amountDue > 0 && (
                            owing > 0 ? (
                                <div className="flex items-center justify-between gap-3">
                                    <span className="text-[12px] font-bold text-text-secondary uppercase tracking-wide">Còn nợ</span>
                                    <div className={`bg-surface-light border border-border/60 rounded-[12px] px-2.5 py-1.5 text-right text-[13px] font-black text-warning tabular-nums ${boxWidth}`}>{formatVNDInput(Math.round(owing))}<span className="pl-2.5 text-[12px] font-bold text-text-secondary">đ</span></div>
                                </div>
                            ) : (
                                <div className="flex items-center justify-between gap-3">
                                    <span className="text-[12px] font-bold text-text-secondary uppercase tracking-wide">Trạng thái</span>
                                    <div className={`bg-surface-light border border-border/60 rounded-[12px] px-2.5 py-1.5 text-right text-[13px] font-black text-success tabular-nums ${boxWidth}`}>Đã trả đủ ✓</div>
                                </div>
                            )
                        )}

                        {/* Trả thêm vào phiếu cũ → chọn ngày trả; tiền ra tính vào Dòng tiền đúng ngày đó. */}
                        {extraPaid > 0 && (
                            <div className="relative flex flex-col gap-1">
                                <div className="flex items-center justify-between gap-3">
                                    <span className="text-[12px] font-bold text-text-secondary uppercase tracking-wide">Ngày trả</span>
                                    <DatePicker
                                        value={payDate}
                                        min={purchaseDate}
                                        max={today}
                                        onChange={setPaidDate}
                                        presets={false}
                                        align="center"
                                        anchor="parent"
                                        trigger={(label, toggle) => (
                                            <button type="button" onClick={toggle} className="px-3 py-1.5 bg-surface border border-border/60 rounded-[8px] text-[13px] font-bold text-text tabular-nums">
                                                {label}
                                            </button>
                                        )}
                                    />
                                </div>
                                <p className="text-[11px] text-text-secondary leading-snug text-right">
                                    {formatVND(extraPaid)} tính vào Dòng tiền ngày {payDate.split('-').reverse().join('/')}.
                                </p>
                            </div>
                        )}

                        {/* Phương thức + Thời điểm — toggle full-width không nhãn (giống modal chi phí).
                            Thời điểm chỉ áp dụng tiền mặt → chỉ hiện khi method = cash.
                            Trả 0đ (ghi nợ toàn bộ) → không có tiền nào đi nên ẩn cả khối. */}
                        {paidNum > 0 && (
                        <div className="flex flex-col gap-2 pt-2 border-t border-border/40">
                            <SegmentedControl
                                options={[{ value: 'cash' as PayMethod, label: 'Tiền mặt' }, { value: 'transfer' as PayMethod, label: 'Bank' }]}
                                value={shownMethod}
                                onChange={extraPaid > 0 ? setNewMethod : setPaymentMethod}
                                className="w-full bg-surface border border-border/60 rounded-lg"
                            />
                            {showPhaseToggle && (
                                <SegmentedControl
                                    options={[{ value: 'in_shift' as CashPhase, label: 'Trong ca' }, { value: 'post_close' as CashPhase, label: 'Sau chốt' }]}
                                    value={shownPhase}
                                    onChange={p => { if (extraPaid > 0) { setNewPhase(p) } else { setUserTouchedPhase(true); setCashPhase(p) } }}
                                    className="w-full bg-surface border border-border/60 rounded-lg"
                                />
                            )}
                        </div>
                        )}
                    </div>
                </div>

                {/* Submit */}
                <button
                    onClick={handleSubmit}
                    disabled={submitting}
                    className={`w-full py-3.5 rounded-[14px] text-white text-[15px] font-black uppercase tracking-wide active:scale-[0.98] transition-all disabled:cursor-not-allowed shadow-lg shadow-primary/20 ${
                        isValid ? 'bg-primary hover:bg-primary/90 active:bg-primary/80' : 'bg-primary/40 disabled:opacity-100'
                    }`}
                >
                    {submitting ? 'Đang xử lý...' : mode === 'edit' ? 'Lưu thay đổi' : 'Xác nhận nhập kho'}
                </button>
        </BottomSheet>
    )
}
