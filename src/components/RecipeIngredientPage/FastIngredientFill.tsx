import { useState, useEffect, useMemo, useRef } from 'react'
import { Search } from 'lucide-react'
import { formatVND } from '../../utils'
import { ingredientLabel, normalizeSearchText } from '../../utils/ingredients'
import { SignedBox, SIGNED_INPUT_CLASS } from './SignedMoneyInput'
import IngredientPicker from './IngredientPicker'

export interface CustomIngredient { key: string; unit: string; category: string; displayName?: string; unitCost?: number }

interface Props {
    entries: { ingredient: string; amount: number }[]
    dbIngredients: string[]
    getUnit: (ingredient: string) => string
    categoryOf?: (ingredient: string) => string | null | undefined
    /** Nhóm nguyên liệu (đã sắp thứ tự) + nhóm của từng nguyên liệu: bảng chọn chia theo nhóm thay vì 1 dải dài. */
    groups?: { id: string; name: string }[] | null
    groupIdOf?: (ingredient: string) => string | null | undefined
    ingredientCosts?: Record<string, number>
    canEdit?: boolean
    showCost?: boolean
    allowNegative?: boolean
    /** Có = đang vẽ extra: hiện tổng thực pha (định mức gốc + mức lệch). */
    baseAmounts?: Record<string, number>
    onSetAmount: (ingredient: string, amount: number, unit: string) => void
    onRemove: (ingredient: string) => void
    onAddCustom: (ingredient: CustomIngredient) => void
    /** Có cặp này = cha điều khiển bảng thêm nguyên liệu và tự đặt nút "Thu gọn" (ExtraCard thay vào chỗ nút Xóa tùy chọn). */
    addOpen?: boolean
    onAddOpenChange?: (open: boolean) => void
    /** Nút / bảng thêm nguyên liệu nằm TRÊN danh sách (trang chi tiết món) thay vì dưới. */
    addFirst?: boolean
    /** Gọn: chỉ một ô tìm, gõ mới hiện chip khớp (modal tạo món — kho nhiều nguyên liệu không bung cả bảng). */
    compact?: boolean
}

const CATS = [
    { key: 'main', label: 'Nguyên liệu chính' },
    { key: 'packaging', label: 'Bao bì' },
]

// Compact fast-fill used by both the base recipe and each extra. Ingredients already
// in use are single-line rows with an amount box; the rest are click chips grouped by
// category — tap to add, then type the quantity. No name-typing in the daily flow.
// Each category has its own "create new" so a brand-new ingredient lands in the right one.
export default function FastIngredientFill({
    entries, dbIngredients, getUnit, categoryOf = () => 'main', groups, groupIdOf,
    ingredientCosts, canEdit, showCost = false, allowNegative = false,
    baseAmounts, onSetAmount, onRemove, onAddCustom,
    addOpen: addOpenProp, onAddOpenChange, addFirst = false, compact = false,
}: Props) {
    const [revealed, setRevealed] = useState<Set<string>>(() => new Set()) // chip-tapped, not yet saved
    const [creatingCat, setCreatingCat] = useState<string | null>(null) // 'main' | 'packaging' while typing a new name
    const [query, setQuery] = useState('')
    const [addOpenLocal, setAddOpenLocal] = useState(false) // chip palette hidden until tapped — keeps the screen tidy
    const addOpen = compact || (addOpenProp ?? addOpenLocal)
    const setAddOpen = onAddOpenChange ?? setAddOpenLocal

    const amountByKey = useMemo(() => {
        const m: Record<string, number> = {}
        for (const e of entries) m[e.ingredient] = e.amount
        return m
    }, [entries])

    // Rows = saved entries ∪ chip-revealed keys.
    const rowKeys = useMemo(() => {
        const set = new Set(entries.map(e => e.ingredient))
        for (const k of revealed) set.add(k)
        return [...set]
    }, [entries, revealed])

    const reveal = (k: string) => { setRevealed(prev => new Set(prev).add(k)); if (compact) setQuery('') }
    const drop = (k: string) => setRevealed(prev => { const n = new Set(prev); n.delete(k); return n })

    const available = dbIngredients.filter(k => !rowKeys.includes(k))
    const q = normalizeSearchText(query)
    const itemsOf = (catKey: string) => available.filter(k =>
        (catKey === 'packaging' ? categoryOf(k) === 'packaging' : categoryOf(k) !== 'packaging') && (!q || normalizeSearchText(ingredientLabel(k)).includes(q)))
    const bucketsOf = (items: string[]) => {
        if (!groups?.length || !groupIdOf) return [{ id: 'all', name: '', items }]
        const byGroup = groups.map(g => ({ id: g.id, name: g.name, items: items.filter(k => groupIdOf(k) === g.id) }))
        return [...byGroup, { id: 'none', name: 'Chưa phân nhóm', items: items.filter(k => !groups.some(g => g.id === groupIdOf(k))) }].filter(b => b.items.length)
    }

    const rowsEl = (
        <>
            {rowKeys.length > 0 && (
                <div className="space-y-1.5">
                    {rowKeys.map(k => (
                        <FillRow
                            key={k}
                            ingredient={k}
                            amount={amountByKey[k]}
                            unit={getUnit(k)}
                            unitCost={ingredientCosts?.[k] || 0}
                            canEdit={canEdit}
                            showCost={showCost}
                            allowNegative={allowNegative}
                            baseAmount={baseAmounts && (baseAmounts[k] ?? 0)}
                            autoFocus={revealed.has(k) && !(amountByKey[k] != null)}
                            onCommit={onSetAmount}
                            onRemove={() => { onRemove(k); drop(k) }}
                        />
                    ))}
                </div>
            )}
        </>
    )
    const addEl = (
        <>
            {canEdit && !addOpen && (
                <button onClick={() => setAddOpen(true)}
                    className="w-full text-[12px] border border-dashed border-border/70 text-text-secondary px-2.5 py-1.5 rounded-lg font-medium hover:text-primary hover:border-primary/50 transition-colors">
                    + Thêm nguyên liệu / bao bì
                </button>
            )}

            {canEdit && addOpen && (compact || available.length > 8) && (
                <div className="relative">
                    <Search size={16} className="absolute left-3 top-1/2 -translate-y-1/2 text-text-dim pointer-events-none" />
                    <input
                        type="search"
                        value={query}
                        onChange={e => setQuery(e.target.value)}
                        aria-label="Tìm nguyên liệu"
                        placeholder={compact ? 'Thêm nguyên liệu / bao bì…' : undefined}
                        className="w-full h-10 pl-9 pr-3 rounded-[12px] bg-bg border border-border/60 text-text text-[14px] focus:outline-none focus:border-primary/60"
                    />
                </div>
            )}

            {canEdit && addOpen && (!compact || q) && CATS.filter(c => !compact || itemsOf(c.key).length || CATS.every(x => !itemsOf(x.key).length)).map((cat, i) => (
                <div key={cat.key} className="rounded-[12px] border border-border/60 bg-surface p-3 space-y-2">
                    <div className="flex items-center gap-2">
                        <span className="text-[12px] font-black uppercase tracking-widest text-text-secondary">{cat.label}</span>
                        <span className="text-[11px] font-bold text-text-dim">{itemsOf(cat.key).length}</span>
                        {i === 0 && !onAddOpenChange && !compact && (
                            <button onClick={() => setAddOpen(false)}
                                className="ml-auto text-[12px] text-text-secondary px-1 py-0.5 font-medium hover:text-text transition-colors">
                                Thu gọn
                            </button>
                        )}
                    </div>
                    {bucketsOf(itemsOf(cat.key)).map(b => (
                        <div key={b.id} className="space-y-1.5">
                            {b.name && <div className="text-[11px] font-bold uppercase tracking-wider text-text-dim">{b.name}</div>}
                            <div className="flex flex-wrap gap-1.5">
                                {b.items.map(k => (
                                    <button key={k} onClick={() => reveal(k)}
                                        className="text-[12px] border border-primary/20 bg-primary/10 text-primary px-2.5 py-1.5 rounded-lg font-medium hover:bg-primary/20 active:bg-primary/30 transition-colors">
                                        + {ingredientLabel(k)}
                                    </button>
                                ))}
                            </div>
                        </div>
                    ))}
                    {creatingCat !== cat.key && (
                        <div className="flex flex-wrap gap-1.5">
                            <button onClick={() => setCreatingCat(cat.key)}
                                className="text-[12px] border border-dashed border-border/70 text-text-secondary px-2.5 py-1.5 rounded-lg font-medium hover:text-primary hover:border-primary/50 transition-colors">
                                + Tạo mới
                            </button>
                        </div>
                    )}
                    {creatingCat === cat.key && (
                        <IngredientPicker
                            existingIngredients={dbIngredients}
                            label={cat.key === 'packaging' ? 'Tạo bao bì mới' : 'Tạo nguyên liệu chính mới'}
                            onConfirm={(ingredient) => {
                                onAddCustom({ ...ingredient, category: cat.key })
                                setCreatingCat(null)
                            }}
                            onCancel={() => setCreatingCat(null)}
                        />
                    )}
                </div>
            ))}
        </>
    )

    return (
        <div className="space-y-2">
            {addFirst ? <>{addEl}{rowsEl}</> : <>{rowsEl}{addEl}</>}
        </div>
    )
}

interface FillRowProps {
    ingredient: string
    amount?: number
    unit: string
    unitCost: number
    canEdit?: boolean
    showCost: boolean
    allowNegative: boolean
    baseAmount?: number
    autoFocus: boolean
    onCommit: Props['onSetAmount']
    onRemove: () => void
}

function FillRow({ ingredient, amount, unit, unitCost, canEdit, showCost, allowNegative, baseAmount, autoFocus, onCommit, onRemove }: FillRowProps) {
    // Khi có nút ±, dấu chỉ sống ở nút — ô số luôn là trị tuyệt đối, tránh đọc thành "− (−1)".
    const toDraft = (a?: number | null) => a ? String(allowNegative ? Math.abs(a) : a) : '' // 0/chưa có → ô trống (placeholder —), không phải số 0
    const [draft, setDraft] = useState(() => toDraft(amount))
    const [negative, setNegative] = useState((amount || 0) < 0)
    // Re-sync when the saved amount changes elsewhere (copy-from, context refresh).
    // Intentional prop→state sync, not a cascade: only fires when `amount` itself changes.
    // eslint-disable-next-line react-hooks/set-state-in-effect
    useEffect(() => { setDraft(toDraft(amount)); setNegative((amount || 0) < 0) }, [amount]) // eslint-disable-line react-hooks/exhaustive-deps

    const parseDraft = () => parseFloat(draft.replace(',', '.')) || 0 // VN keyboards send "0,5"
    const signed = (n: number, neg: boolean) => neg ? -Math.abs(n) : n // gõ tay "-1" ở chế độ + vẫn ra âm

    // Phản hồi sau khi lưu: viền xanh + dấu ✓ ~1.2s (Enter chỉ blur ô nhập nên không có gì đổi trên màn).
    const [saved, setSaved] = useState(false)
    const savedTimer = useRef<ReturnType<typeof setTimeout>>(undefined)
    useEffect(() => () => clearTimeout(savedTimer.current), [])
    const flashSaved = () => {
        setSaved(true)
        clearTimeout(savedTimer.current)
        savedTimer.current = setTimeout(() => setSaved(false), 1200)
    }

    const commit = () => {
        const v = signed(parseDraft(), negative)
        if (v === (amount || 0)) return // unchanged — skip the write
        onCommit(ingredient, v, unit)
        flashSaved()
    }

    const toggleSign = () => {
        const next = !negative
        setNegative(next)
        const n = Math.abs(parseDraft())
        if (n) { onCommit(ingredient, next ? -n : n, unit); flashSaved() } // ghi ngay: bấm nút không gây blur
    }

    // Giá trị đang gõ, không phải `amount` đã lưu (lưu chỉ xảy ra khi blur) — để tổng/chi phí đổi theo từng phím.
    const val = signed(parseDraft(), negative)

    const inExtra = baseAmount != null // hàng của tùy chọn: ✕ đầu hàng (thẳng dưới ✕ xóa tùy chọn), kết quả "= N đv" dồn mép phải để quét dọc cùng cột với định lượng chính
    const w = inExtra ? 'w-8' : 'w-5'
    const removeEl = canEdit && (saved ? (
        <span className={`text-success text-[13px] font-bold shrink-0 ${w} flex items-center justify-center`} aria-label="Đã lưu">✓</span>
    ) : (
        <button onClick={onRemove} className={`text-danger/60 hover:text-danger text-[13px] shrink-0 ${w} flex items-center justify-center`} title="Bỏ khỏi công thức">
            ✕
        </button>
    ))

    return (
        // Hàng tùy chọn: 3 cột [tên + ✕ | ô nhập (giữa hàng) | kết quả (sát mép phải)] — cột kết quả cùng mép với định lượng chính phía trên.
        <div className={`${inExtra ? 'grid grid-cols-[1fr_auto_minmax(4.25rem,auto)] pl-0 pr-3 max-[329px]:pr-2' : 'flex px-3 max-[329px]:px-2'} items-center gap-2 max-[329px]:gap-1.5 py-2 rounded-[12px] bg-surface-light`}>
            {inExtra ? (
                <div className="min-w-0 flex items-center gap-0">
                    {removeEl}
                    <span className="min-w-0 text-[13px] text-text truncate">{ingredientLabel(ingredient)}</span>
                </div>
            ) : (
                <span className="flex-1 min-w-0 text-[13px] text-text truncate">{ingredientLabel(ingredient)}</span>
            )}
            {allowNegative && canEdit ? (
                // ± + ô số gom 1 khối (bàn phím decimal trên mobile không có phím "-"). Dùng cho extra
                // "bớt nguyên liệu". Nút dấu chặn mousedown để không blur→commit khi bấm.
                <SignedBox negative={negative} onToggle={toggleSign} saved={saved} suffix={unit} className="w-[88px] max-[329px]:w-[80px]">
                    <input
                                type="text"
                                inputMode="decimal"
                                autoFocus={autoFocus}
                                value={draft}
                                disabled={!canEdit}
                                onChange={e => setDraft(e.target.value)}
                                onKeyDown={e => { if (e.key === 'Enter') e.currentTarget.blur() }}
                                onBlur={commit}
                                placeholder="—"
                                className={SIGNED_INPUT_CLASS}
                            />
                </SignedBox>
            ) : (
                <input
                            type="text"
                            inputMode="decimal"
                            autoFocus={autoFocus}
                            value={draft}
                            disabled={!canEdit}
                            onChange={e => setDraft(e.target.value)}
                            onKeyDown={e => { if (e.key === 'Enter') e.currentTarget.blur() }}
                            onBlur={commit}
                            placeholder="—"
                            className={`w-[60px] max-[329px]:w-11 bg-bg border ${saved ? 'border-success' : 'border-border/60'} rounded-lg px-2 py-1.5 text-[13px] text-text text-right focus:outline-none focus:border-primary disabled:opacity-60 no-spin`}
                        />
            )}
            {baseAmount != null ? (
                // Tổng thực pha = định mức gốc + mức lệch của tùy chọn. Chỉ hiện ở extra;
                // ô này mang luôn đơn vị nên hàng không lặp đơn vị lần nữa.
                <span className="shrink-0 justify-self-end flex items-baseline gap-1 text-[11px] text-text-secondary tabular-nums">
                    <span>=</span>
                    <span className="text-[13px] text-text">{baseAmount + val}</span>
                    <span>{unit}</span>
                </span>
            ) : (
                <span className="text-[11px] text-text-secondary w-6 shrink-0">{unit}</span>
            )}
            {showCost && (
                <span className="text-[10px] text-text-dim tabular-nums w-[52px] text-right shrink-0">
                    {val ? formatVND(val * unitCost) : ''}
                </span>
            )}
            {!inExtra && removeEl}
        </div>
    )
}
