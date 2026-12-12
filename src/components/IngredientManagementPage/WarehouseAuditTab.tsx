import { useRef, useState } from 'react'
import { Check, ChevronDown } from 'lucide-react'
import { useAuth } from '../../contexts/AuthContext'
import { useHistory } from '../../contexts/HistoryContext'
import { useProducts } from '../../contexts/ProductContext'
import { useSavingAction } from '../../hooks/useSavingAction'
import type { useToast } from '../../hooks/useToast'
import { adjustIngredientStock } from '../../services/restockService'
import { fetchIngredientStocks } from '../../services/orderService'
import { formatPackedQty, pack2Of, r1 } from '../../utils/inventory'
import { ingredientLabel, getIngredientUnit, normalizeIngredientCategory, INGREDIENT_CATEGORIES } from '../../utils/ingredients'
import { formatVND } from '../../utils/money'
import { dateStringVN, timeStringVN } from '../../utils/dateVN'
import { readJSON, writeJSON } from '../../utils/storage'
import { warehouseCountKey } from '../../constants/storageKeys'
import CollapsibleCard from '../DailyReportPage/CollapsibleCard'
import type { IngredientConfig, Row, UUID } from '../../types/domain'
import { markSetupStep } from '../../utils/setupChecklist'

// Tab "Tồn kho" của trang Kiểm kê, theo tab Tồn quầy: gõ Thực tế là giữ nháp (chưa đụng kho), bấm "Xác nhận" thì số
// đếm mới thành tồn kho — mỗi dòng lệch ghi một phiếu hiệu chỉnh. Ô trống = không đếm, giữ nguyên.
// Bố cục: mỗi nhóm một thẻ thu gọn (như thẻ Tồn quầy), cuối thẻ có hàng "Đã đếm · Xác nhận" riêng — xác nhận nhóm nào ghi nhóm đó.
// Mỗi dòng bấm mở ra ô nhập.
interface Props {
    addressId: UUID | null
    ingredients: string[]
    stockByIngredient: Map<string, Row>
    configByIngredient: Map<string, IngredientConfig>
    ingredientUnits: Record<string, string | null | undefined>
    ingredientCosts: Record<string, number>
    reload: () => Promise<void>
    showToast: ReturnType<typeof useToast>['showToast']
    showError: ReturnType<typeof useToast>['showError']
}

const filled = (v?: string) => v !== undefined && v !== '' && v !== '.'

// before = lý thuyết lúc đếm. Xác nhận ghi (value − before), nên nhập/lấy kho sau lúc đếm vẫn cộng trừ tiếp.
interface Counted { before: number; value: string; applied?: boolean }
// ponytail: nháp nằm ở localStorage của máy này — cần đếm chung nhiều máy thì đưa vào DB.
// Qua ngày: lượt đã xác nhận xong thì bỏ, còn dòng chưa xác nhận thì giữ và báo ngày đếm.
// confirmed: giờ xác nhận theo id nhóm. confirmedAt: bản cũ xác nhận cả tab một lần — coi như mọi nhóm.
interface Count { date: string; items: Record<string, Counted>; confirmed?: Record<string, string>; confirmedAt?: string }

export default function WarehouseAuditTab({ addressId, ingredients, stockByIngredient, configByIngredient, ingredientUnits, ingredientCosts, reload, showToast, showError }: Props) {
    const { profile } = useAuth()
    const { refreshTodayExpenses } = useHistory()
    const { ingredientGroups: dbGroups } = useProducts()
    const { saving, withSaving } = useSavingAction(showError)
    const [toggled, setToggled] = useState<Record<string, boolean>>({})
    const storageKey = warehouseCountKey(addressId)
    const [count, setCount] = useState<Count>(() => {
        const today = dateStringVN()
        const stored = readJSON<Count | null>(storageKey, null)
        const unconfirmed = Object.values(stored?.items || {}).some(i => !i.applied && filled(i.value))
        return stored && (stored.date === today || unconfirmed) ? stored : { date: today, items: {} }
    })
    // Ghi qua ref + storage ngay: đổi tab giữa lúc đang xác nhận thì dòng đã ghi vẫn được đánh dấu.
    const countRef = useRef(count)
    const update = (fn: (c: Count) => Count) => {
        countRef.current = fn(countRef.current)
        writeJSON(storageKey, countRef.current)
        setCount(countRef.current)
    }

    const type = (ing: string, value: string, current: number) => update(c => {
        const { [ing]: prev, ...rest } = c.items
        if (value === '') return { ...c, items: rest }
        // Sửa dòng đã xác nhận = lượt đếm mới, tính từ tồn kho hiện tại.
        const before = prev && !prev.applied ? prev.before : current
        return { ...c, items: { ...rest, [ing]: { before, value } } }
    })

    const isPending = (i?: Counted) => !!i && !i.applied && filled(i.value)
    const pending = Object.entries(count.items).filter(([, i]) => isPending(i))

    // Chia nhóm như tab Tồn quầy: nhóm nguyên liệu của địa chỉ, không có thì theo danh mục.
    const groups = dbGroups?.length ? dbGroups : INGREDIENT_CATEGORIES.map(c => ({ id: c.key, name: c.label }))
    const gid = (ing: string) => {
        const cfg = configByIngredient.get(ing)
        const id = dbGroups?.length ? cfg?.group_id : normalizeIngredientCategory(cfg?.category)
        return groups.some(g => g.id === id) ? id : 'none'
    }
    const sections = [...groups, { id: 'none', name: 'Chưa phân nhóm' }]
        .map(g => ({ id: g.id, name: g.name, items: ingredients.filter(ing => gid(ing) === g.id) }))
        .filter(sec => sec.items.length)
    const defaultOpenId = sections.find(sec => sec.items.some(i => !filled(count.items[i]?.value)))?.id
    const confirmedAtOf = (c: Count, id: string) => c.confirmed?.[id] ?? c.confirmedAt
    const isConfirmed = (c: Count, sec: typeof sections[number]) => !!confirmedAtOf(c, sec.id) && !sec.items.some(i => isPending(c.items[i]))

    const confirmSection = (sec: typeof sections[number]) => withSaving('Xác nhận kiểm kho', async () => {
        // Số kho mới nhất chỉ để Nhật ký vẽ đúng "Tồn X → Y".
        const stocks = new Map<string, Row>(((await fetchIngredientStocks(addressId)) ?? []).map((s: Row) => [s.ingredient, s] as [string, Row]))
        for (const [ing, { before, value }] of pending.filter(([ing]) => sec.items.includes(ing))) {
            const beforeStock = Number(stocks.get(ing)?.warehouse_stock) || 0
            await adjustIngredientStock(addressId, ing, r1(Number(value) - before), profile?.name ?? null, { beforeStock })
            // Đánh dấu từng dòng đã ghi: lỗi giữa chừng thì bấm lại chỉ ghi phần còn lại.
            update(c => ({ ...c, items: { ...c.items, [ing]: { before, value, applied: true } } }))
        }
        update(c => ({ ...c, date: dateStringVN(), confirmed: { ...c.confirmed, [sec.id]: new Date().toISOString() } }))
        await Promise.all([reload(), refreshTodayExpenses?.()])
        // Checklist quán mới: Tồn kho xong khi mọi nhóm đã xác nhận.
        if (sections.every(s => isConfirmed(countRef.current, s))) markSetupStep(addressId, 'warehouse')
        showToast(`Đã xác nhận ${sec.name.toLowerCase()}`, 'success')
    })

    if (!sections.length) return <p className="text-text-secondary text-[13px] text-center py-6">Chưa có nguyên liệu nào.</p>

    return (
        <div className="flex flex-col gap-3">
            {count.date !== dateStringVN() && pending.length > 0 && (
                <p className="flex items-center justify-between gap-2 px-1 text-[11px] font-bold text-warning">
                    Số đếm từ ngày {count.date.split('-').reverse().join('/')}, chưa xác nhận.
                    <button type="button" disabled={saving} onClick={() => update(() => ({ date: dateStringVN(), items: {} }))} className="shrink-0 underline">Đếm lại</button>
                </p>
            )}
            {sections.map(sec => {
                const done = sec.items.filter(i => filled(count.items[i]?.value)).length
                const secPending = sec.items.some(i => isPending(count.items[i]))
                const confirmedAt = confirmedAtOf(count, sec.id)
                const confirmed = isConfirmed(count, sec)
                const open = toggled[sec.id] ?? sec.id === defaultOpenId
                return (
                    <CollapsibleCard
                        key={sec.id}
                        title={sec.name}
                        titleExtra={done === sec.items.length && <Check size={13} className="text-success" />}
                        count={`${done}/${sec.items.length}`}
                        open={open}
                        // Ghim cả nhóm đang tự mở: không thì gõ đủ nhóm là nó tự đóng giữa chừng.
                        onToggle={() => setToggled(t => ({ ...t, [sec.id]: !open }))}
                    >
                        <div className="flex flex-col" onFocus={() => setToggled(t => t[sec.id] ? t : { ...t, [sec.id]: true })}>
                            {sec.items.map(ing => {
                                const current = r1(Number(stockByIngredient.get(ing)?.warehouse_stock) || 0)
                                return (
                                    <WarehouseRow
                                        key={ing}
                                        ingredient={ing}
                                        unit={getIngredientUnit(ing, ingredientUnits[ing])}
                                        config={configByIngredient.get(ing)}
                                        current={count.items[ing]?.before ?? current}
                                        unitCost={ingredientCosts[ing] || 0}
                                        value={count.items[ing]?.value ?? ''}
                                        disabled={saving}
                                        onChange={v => type(ing, v, current)}
                                    />
                                )
                            })}
                        </div>
                        {/* Cùng khuôn hàng xác nhận của thẻ Tồn quầy (InventoryReportCard). */}
                        <div className={`mt-3 rounded-[14px] border px-3 py-2.5 ${confirmed ? 'border-success/40 bg-success/10' : 'border-primary/40 bg-primary/10'}`}>
                            {confirmed ? (
                                <p className="flex items-center gap-1.5 text-[12px] font-bold text-success">
                                    <Check size={14} /> Đã xác nhận lúc {timeStringVN(new Date(confirmedAt!))}
                                </p>
                            ) : (
                                <div className="flex items-center justify-between gap-3">
                                    <span className="text-[12px] font-bold text-text tabular-nums">Đã đếm {done}/{sec.items.length} {sec.id === 'none' ? 'nguyên liệu' : sec.name.toLowerCase()}</span>
                                    <button
                                        type="button"
                                        disabled={saving || !secPending}
                                        onClick={() => confirmSection(sec)}
                                        className="shrink-0 rounded-[10px] px-3 py-2 text-[12px] font-bold disabled:opacity-40 bg-primary text-bg"
                                    >
                                        {saving ? 'Đang lưu...' : confirmedAt ? 'Cập nhật' : 'Xác nhận'}
                                    </button>
                                </div>
                            )}
                        </div>
                    </CollapsibleCard>
                )
            })}
        </div>
    )
}

interface RowProps {
    ingredient: string
    unit: string
    config?: IngredientConfig
    current: number
    unitCost: number
    value: string
    disabled: boolean
    onChange: (value: string) => void
}

function WarehouseRow({ ingredient, unit, config, current, unitCost, value, disabled, onChange }: RowProps) {
    const [open, setOpen] = useState(false)
    const diff = filled(value) ? r1(Number(value) - current) : null
    const money = diff && diff < 0 && unitCost > 0 ? ` · ${formatVND(Math.round(-diff * unitCost))}` : ''
    const [badge, tone] = diff === null ? ['Chưa nhập', 'bg-surface-light text-text-secondary border-border/60']
        : diff === 0 ? ['Khớp', 'bg-success/10 text-success border-success/30']
        : diff < 0 ? [`Hụt ${-diff} ${unit}${money}`, 'bg-danger/10 text-danger border-danger/30']
        : [`Dư ${diff} ${unit}`, 'bg-warning/10 text-warning border-warning/30']
    const packed = current < 0 ? `${current} ${unit}` : formatPackedQty(current, config?.pack_size, config?.pack_unit, unit, { compact: true, pack2: pack2Of(config) })

    return (
        <div className="border-b border-border/20 last:border-0">
            <button type="button" onClick={() => setOpen(o => !o)} className="w-full flex items-center justify-between gap-2 py-2.5">
                <span className="text-[14px] font-bold text-text text-left">{ingredientLabel(ingredient)}</span>
                <span className="flex items-center gap-2 shrink-0">
                    <span className={`text-[10px] font-black px-2 py-0.5 rounded-full border tabular-nums ${tone}`}>{badge}</span>
                    <ChevronDown size={14} className={`text-text-dim ${open ? 'rotate-180' : ''}`} />
                </span>
            </button>
            {open && (
                <div className="grid grid-cols-2 gap-2 pb-3 text-center">
                    <div className="flex flex-col">
                        <span className="mb-1 text-[10px] font-black uppercase text-text-secondary">Lý thuyết</span>
                        <span className="rounded-[10px] py-1.5 px-2 text-[13px] font-bold border bg-surface-light border-border/60 text-text-secondary tabular-nums">{current} {unit}</span>
                        {packed !== `${current} ${unit}` && <span className="mt-0.5 text-[10px] font-medium text-text-dim tabular-nums">= {packed}</span>}
                    </div>
                    <label className="flex flex-col">
                        <span className="mb-1 text-[10px] font-black uppercase text-text-secondary">Thực tế</span>
                        <span className="flex items-center justify-center gap-1 rounded-[10px] px-1.5 py-1.5 bg-primary/10 border border-primary/50 focus-within:border-primary">
                            <input
                                type="text"
                                inputMode="decimal"
                                placeholder="-"
                                value={value}
                                disabled={disabled}
                                onBlur={() => { if (filled(value)) setOpen(false) }} // đếm xong → thu dòng, như Tồn quầy
                                onKeyDown={e => { if (e.key === 'Enter') e.currentTarget.blur() }}
                                onChange={e => onChange(e.target.value.replace(',', '.').replace(/[^\d.]/g, '').replace(/(\..*)\./g, '$1'))}
                                style={{ width: `${Math.max(value.length, 1)}ch` }}
                                className="min-w-0 bg-transparent text-[13px] font-black text-center text-text focus:outline-none"
                            />
                            <span className="text-[10px] font-medium text-text-dim">{unit}</span>
                        </span>
                    </label>
                </div>
            )}
        </div>
    )
}
