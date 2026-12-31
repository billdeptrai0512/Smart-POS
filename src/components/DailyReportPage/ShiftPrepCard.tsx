import { Fragment, useState } from 'react'
import type { PrepItem } from '../../utils/prepToday'
import { Check, X, RotateCcw, Pencil, Plus, Minus, ChevronUp, ChevronDown } from 'lucide-react'
import { ingredientLabel } from '../../utils/ingredients'
import { formatPackCount, formatPackedQty, unitTiersOf } from '../../utils/inventory'
import { SECTION_BAND } from '../common/NoticeSheet'

// Viên thuốc CTA dùng chung cho cả 2 card (Lấy / Mua) — màu theo trạng thái do từng nơi ghép thêm.
const PILL = 'shrink-0 min-h-[44px] min-w-[124px] px-3 flex items-center justify-center gap-1 rounded-xl text-[12px] font-black transition'

// Danh sách checklist dùng chung cho 2 dải notice: "Chuẩn bị hôm nay" (/pos — đưa hàng ra quầy) và
// "Bổ sung tồn kho" (/inventory — đi chợ đắp kho). Mỗi dòng có viên thuốc CTA (Lấy = tick, Mua = nhập kho)
// + so sánh "Còn" (tồn hiện có) vs "Cần" (lượng cần thêm) + quy đổi ra bịch. Chỉ vẽ phần danh sách —
// header/khung do caller (NoticeSheet) lo; tick/bỏ qua do parent giữ.
//
// items: [{ ingredient, have, need, needPacks, unit, packUnit, pack2 }]
interface Props {
    items?: PrepItem[]
    checked?: Record<string, boolean>
    // qty = số nhân viên sửa tay (không có → theo gợi ý). có onToggle → dòng CHƯA tick có chip ✎ mở ô sửa số; dòng đã lấy thì ẩn ✎ (bỏ tick rồi sửa lại).
    onToggle?: (ingredient: string, qty?: number) => void
    onRestock?: (ingredient: string, qty: number) => void
    onOpen?: (ingredient: string) => void
    skipped?: Record<string, boolean>
    onSkip?: (ingredient: string) => void
    haveLabel?: string
    emptyTitle?: string
    emptyHint?: string
    packVerb: string
    // Card Mua: gộp 4 ô (lưới 2×2) thành 1 hàng 3 nhãn — Tồn kho | Tối thiểu | Cần rút ra quầy (số = `have`).
    threeFields?: boolean
    // Card Soạn của /pos: tick = TRỪ kho dự trữ → kho = 0 thì không tick được (viên "Nhập kho" nếu có onOpen, không thì "Hết kho"), kho thiếu thì nhãn ghi số lấy được.
    stockGate?: boolean
}

// PrepItem có nhiều số tuỳ chọn (mỗi nguồn danh sách điền một phần) — chuẩn hoá về 0 một lần ở đầu
// để phần vẽ không phải `?? 0` từng chỗ.
const withDefaults = (it: PrepItem) => ({
    ...it,
    have: it.have ?? 0, need: it.need ?? 0, needPacks: it.needPacks ?? 0, tare: it.tare ?? 0, minCounter: it.minCounter ?? 0, minStock: it.minStock ?? 0,
    forecast: it.forecast ?? 0, boughtToday: it.boughtToday ?? 0, restock: it.restock ?? 0,
})
type Item = ReturnType<typeof withDefaults>

export default function ShiftPrepCard({
    items = [],
    checked = {},
    onToggle,
    // Khi set → viên thuốc mỗi dòng thành nút "Mua N …" mở phiếu Nhập kho (card "Bổ sung tồn
    // kho"). Bấm nút "Mua N …" gọi onRestock(ingredient, qty). Không set → giữ hành vi tick như cũ.
    onRestock,
    // Chỉ dùng cùng onRestock: bấm tên nguyên liệu → onOpen(ingredient) (mở trang chi tiết).
    onOpen,
    // Khi set (card Soạn) → mỗi dòng thêm nút "bỏ qua" (✕): đánh dấu "đã xem, không cần
    // lấy" để vẫn hoàn tất ca; bấm lại (↩) để hủy. skipped: { [ingredient]: true }.
    skipped = {},
    onSkip,
    // Nhãn cho số tồn quầy ở dòng phụ: card Soạn = tồn quầy đầu ca ("Quầy"),
    // card Chuẩn bị kho = tồn quầy cuối ca.
    haveLabel,
    emptyTitle,
    emptyHint = '',
    // Động từ CTA: "Lấy" (soạn ra quầy) / "Mua" (đi chợ). Dòng lớn = "<packVerb> N bịch"
    // nếu có pack_size, không thì "<packVerb> X <đơn vị>".
    packVerb,
    threeFields = false,
    stockGate = false,
}: Props) {
    // Có onToggle = dạng checklist "Lấy/Soạn" (Chuẩn bị hôm nay, Soạn cho ngày mai); có thêm onSkip thì mới có nút ✕ bỏ qua.
    const skipMode = typeof onToggle === 'function'
    // Card Soạn gộp 2 nguồn: món soạn đầu ca lên đầu, món hết giữa ca (cần lấy ngay) xuống dưới; chỉ chia
    // tiêu đề khi cả 2 nhóm cùng có mặt. Trong mỗi nhóm, món còn việc lên trước, món đã xử lý (tick/bỏ qua)
    // xuống đáy (card Mua cũng vậy: món đã mua đủ `done` xuống đáy). Sort ổn định nên thứ tự còn lại giữ nguyên.
    // "Đã xử lý" chỉ chốt lúc mở card: tick xong dòng đứng yên (đổi màu tại chỗ) để không nhảy dưới ngón tay,
    // đóng sheet mở lại mới xuống đáy.
    const rows = items.map(withDefaults)
    const isUrgent = (it: Item) => it.kind === 'depleted'
    const [handledOnOpen] = useState(() => new Set(
        rows.filter(it => checked[it.ingredient] || skipped[it.ingredient] || it.done).map(it => it.ingredient)))
    // Card Mua: trong nhóm còn việc, hết hẳn (kho = 0) lên trước, rồi dưới tối thiểu, rồi còn lại — mắt đọc từ gấp nhất xuống.
    const low = (it: Item) => it.warehouse != null && it.warehouse + (it.counter ?? 0) < it.minStock
    const tier = (it: Item) => skipMode ? 0 : it.warehouse === 0 ? 0 : low(it) ? 1 : 2
    const ordered = [...rows].sort((a, b) => Number(isUrgent(a)) - Number(isUrgent(b)) || Number(!!a.locked || handledOnOpen.has(a.ingredient)) - Number(!!b.locked || handledOnOpen.has(b.ingredient)) || tier(a) - tier(b))
    const [groupToggled, setGroupToggled] = useState<Record<string, boolean>>({}) // nhóm nào đã được người dùng bấm mở/thu (khoá = isUrgent)
    const [editing, setEditing] = useState<string | null>(null)
    const [draft, setDraft] = useState(0) // số đang sửa (đơn vị gốc) của dòng `editing`
    const [unitKey, setUnitKey] = useState<string | null>(null) // đơn vị đang chọn trong ô sửa (null = mặc định: bịch nếu có quy cách, không thì đơn vị gốc)
    const split = skipMode && ordered.some(isUrgent) && ordered.some(it => !isUrgent(it))
    // Card Mua: món đã mua đủ gom thành 1 dòng "Đã mua đủ (N)" ở đáy, mặc định đóng — vẫn nằm trong items nên mẫu số tiến độ
    // đứng yên suốt ngày, chỉ không chiếm ~155px mỗi món. Bấm dòng đó để xem lại từng món.
    const [doneOpen, setDoneOpen] = useState(false)
    const doneCount = skipMode ? 0 : ordered.filter(it => it.done).length

    return (
            items.length === 0 ? (
                <div className="py-3 text-center flex flex-col items-center gap-1">
                    <span className="text-[13px] font-bold text-success">{emptyTitle}</span>
                    {emptyHint && <span className="text-[11px] text-text-secondary">{emptyHint}</span>}
                </div>
            ) : (
                <div className="flex flex-col">
                    {ordered.map((it, i) => {
                        if (!skipMode && it.done && !doneOpen && ordered[i - 1]?.done) return null
                        // `checked` (= đã xử lý) gồm cả món bỏ qua, nên phải tách bỏ qua ra trước, không thì nó hiện "Đã lấy 0".
                        // Dòng sáng đã lấy mà cờ bỏ qua bật (bỏ qua phần "Cần lấy thêm") thì vẫn là "đã lấy".
                        const isSkipped = !it.locked && !!skipped[it.ingredient] && !(it.kind !== 'depleted' && it.restock > 0)
                        const isDone = !!it.locked || (!!checked[it.ingredient] && !isSkipped)
                        const rowKey = `${it.kind ?? 'prep'}:${it.ingredient}` // món soạn sáng + dòng "Cần lấy thêm" cùng tên không được trùng key
                        const tareTail = it.tare > 0 && <> + ({it.tare} {it.unit})</> // bì hiện sau lượng thật
                        const muted = isDone || isSkipped || !!it.done // đã xử lý (nhập, bỏ qua hoặc đã mua đủ) → mờ + gạch ngang
                        // Số lượng theo quy cách đóng gói ("2 hộp", "1 bịch + 350 g"), cùng kiểu với viên CTA; không có quy cách thì đơn vị gốc.
                        const fmt = (n: number) => formatPackedQty(n, it.packSize, it.packUnit, it.unit, { compact: true, pack2: it.pack2 })
                        // Kho không đủ cho NHU CẦU hôm nay (kho < Cần) → tô đỏ: soạn hết kho vẫn thiếu, cần mua thêm.
                        // Chỉ đọc ở nhánh skipMode (card Soạn) bên dưới, và dòng "Tồn kho" ở đó chỉ vẽ khi chưa xử lý.
                        const shortfall = it.warehouse != null && it.warehouse < it.need

                        const name = (
                            <span className={`block text-[14px] font-bold leading-tight ${muted ? 'text-text-dim line-through' : 'text-text'}`}>
                                {ingredientLabel(it.ingredient)}
                            </span>
                        )
                        const warehouseCls = it.done ? 'text-success' : low(it) ? 'text-danger' : 'text-text'
                        // Các dòng dưới cùng nằm NGOÀI hàng có viên thuốc → chạy hết chiều ngang, không bị bẻ dòng bởi viên.
                        // Món đã mua đủ thì viên "Đã mua N" đã nói số đã mua — khỏi lặp.
                        const showBought = it.boughtToday > 0 && !it.done
                        const tail = showBought && (
                            <div className="text-[11px] text-text-dim">
                                <span className="block text-success">Đã mua hôm nay: {fmt(it.boughtToday)}</span>
                            </div>
                        )

                        // Không cấu hình pack_size (mua rời, vd Ống hút) → đếm theo đơn vị gốc.
                        // Có phiếu chia của kho tổng → nút lấy đúng số kho đã soạn (không phải số theo dự báo).
                        // stockGate: kho còn ít hơn nhu cầu → nhãn ghi đúng số lấy được (confirmPrep kẹp theo kho), không hứa quá.
                        const short = stockGate && it.warehouse != null && it.warehouse < it.need
                        const qty = it.done ? '' : it.sent ? fmt(it.sent) : short && it.warehouse! > 0 ? fmt(it.warehouse!) : it.needPacks > 0 ? formatPackCount(it.needPacks, it.packUnit, it.pack2) : `${it.need} ${it.unit}`
                        const ctaLabel = `${packVerb}${it.kind === 'depleted' ? ' thêm' : ''} ${qty}`

                        // Card Soạn (skipMode): ✎ và ✕/↩ nằm góc phải dòng tên; viên thuốc bên phải các dòng tồn,
                        // vừa là CTA "Lấy N …" vừa là trạng thái tick (cam → xanh "✓ Đã lấy N …" → xám "Bỏ qua"). Viên là span
                        // (không phải button) để tránh lồng button trong button; bấm cả dòng vẫn tick/bỏ tick.
                        if (skipMode) {
                            const groupStart = split && (i === 0 || isUrgent(ordered[i - 1]) !== isUrgent(it))
                            // Dòng cuối của nhóm: dải tiêu đề nhóm sau đã là ranh giới, bỏ gạch chân để khỏi thành 2 đường liền nhau.
                            const groupEnd = split && !!ordered[i + 1] && isUrgent(ordered[i + 1]) !== isUrgent(it)
                            // Dải full-bleed (bù px-5 + pt-1 của NoticeSheet); nền xám trung tính, nhóm gấp thêm chấm đỏ.
                            // Không kèm số đếm: tiến độ đã có ở "x/y" trên header sheet.
                            // Nhóm thu gọn được (chỉ khi có tiêu đề): mặc định mở, trừ khi lúc mở card cả nhóm đã xử lý xong.
                            const urgent = isUrgent(it)
                            const group = ordered.filter(o => isUrgent(o) === urgent)
                            const groupOpen = !split || (groupToggled[String(urgent)] ?? !group.every(o => o.locked || handledOnOpen.has(o.ingredient)))
                            const heading = groupStart && (
                                <button
                                    type="button"
                                    onClick={() => setGroupToggled(o => ({ ...o, [String(urgent)]: !groupOpen }))}
                                    className={`${SECTION_BAND} ${i === 0 ? '-mt-1' : 'mt-2'} bg-surface-light text-text-secondary`}
                                >
                                    <span className="flex-1">{urgent ? 'Cần lấy thêm' : 'Soạn đầu ca'}</span>
                                    {/* Đã xử lý / tổng của nhóm — thu gọn rồi vẫn thấy còn bao nhiêu việc. */}
                                    <span className="tabular-nums opacity-70">{group.filter(o => o.locked || checked[o.ingredient] || skipped[o.ingredient] || o.done).length}/{group.length}</span>
                                    {groupOpen ? <ChevronUp size={16} /> : <ChevronDown size={16} />}
                                </button>
                            )
                            if (!groupOpen) return heading && <Fragment key={rowKey}>{heading}</Fragment>
                            // Đang sửa số: dòng thành div (ô nhập không được nằm trong button) và ô nhập thay cho chip ✎ + viên CTA.
                            // Kho = 0: không có gì để lấy. Có thể hết thật, hoặc đã mua bù mà chưa nhập sổ → viên thành "Nhập kho", mở trang nguyên liệu để nhập/mua.
                            const pending = !isDone && !isSkipped
                            const noStock = pending && short && it.warehouse! <= 0
                            const editable = pending && !noStock && !it.locked
                            const ed = editing === it.ingredient && !isDone
                            const inert = ed || !!it.locked
                            const meta = ed ? qtyMeta(it, draft, unitKey) : null   // chỉ dòng đang sửa mới cần
                            const shown = meta ? Math.round(draft / meta.step * 10) / 10 : 0
                            const Row = (inert ? 'div' : 'button') as 'button'
                            // Quầy đang dưới sàn (chưa lấy, cả món "Cần lấy thêm"): kể "đang có" trước, "cần tối thiểu" sau.
                            const belowMin = !isDone && (it.minCounter ?? 0) > 0 && (it.have ?? 0) < it.minCounter!
                            // Lấy vì dự báo bán (mức này cao hơn sàn quầy): mức cần = số cần lấy + đang có (kẹp 0) = dự báo còn lại hôm nay.
                            const target = pending && it.kind !== 'depleted' && it.sent == null && it.minCounter !== undefined
                                ? Math.round((it.need + Math.max(0, it.have ?? 0)) * 10) / 10 : null
                            const forecast = target != null && target > it.minCounter! ? target : null
                            const offPlan = it.kind !== 'depleted' && it.fillQty != null && (it.taken ?? it.restock) !== it.fillQty
                            return (
                                <Fragment key={rowKey}>
                                {heading}
                                <Row
                                    {...(inert ? {} : { type: 'button' as const, onClick: () => noStock ? onOpen?.(it.ingredient) : onToggle?.(it.ingredient) })}
                                    className={`w-full py-2.5 ${groupEnd ? '' : 'border-b border-border/20'} last:border-0 text-left active:scale-[0.99] transition ${isSkipped ? 'opacity-60' : ''}`}
                                >
                                    <div className="flex-1 min-w-0">
                                        <div className="flex items-center gap-4">
                                            <span className={`flex-1 min-w-0 text-[14px] font-bold leading-tight ${muted ? 'text-text-dim line-through' : 'text-text'}`}>
                                                {ingredientLabel(it.ingredient)}
                                            </span>
                                            {editable && !ed && (
                                                <span
                                                    onClick={(e) => { e.stopPropagation(); setEditing(it.ingredient); setUnitKey(null); setDraft(it.sent ?? it.fillQty ?? it.need) }} // setUnitKey(null): dòng kế tiếp không dính đơn vị của dòng trước
                                                    title="Sửa số lượng"
                                                    className="relative after:absolute after:-inset-2 shrink-0 w-7 h-7 flex items-center justify-center rounded-full border border-border/60 text-text-dim hover:text-text active:scale-95 transition"
                                                >
                                                    <Pencil size={13} />
                                                </span>
                                            )}
                                            {/* Đã tick xong thì không còn gì để "bỏ qua" — ẩn ✕; món đã bỏ qua vẫn giữ ↩ hoàn tác. */}
                                            {!isDone && onSkip && !it.locked && (
                                                <span
                                                    onClick={(e) => { e.stopPropagation(); onSkip(it.ingredient) }}
                                                    title={isSkipped ? 'Hoàn tác bỏ qua' : 'Bỏ qua — không cần lấy'}
                                                    // after:-inset-2: vùng chạm 44px, hình 28px — bấm trượt là trúng dòng = lấy hàng thật.
                                                    className={`relative after:absolute after:-inset-2 shrink-0 w-7 h-7 flex items-center justify-center rounded-full border border-border/60 active:scale-95 transition ${isSkipped ? 'text-primary hover:bg-primary/10' : 'text-text-dim hover:text-text hover:bg-border/40'}`}
                                                >
                                                    {isSkipped ? <RotateCcw size={13} /> : <X size={13} />}
                                                </span>
                                            )}
                                        </div>
                                        <div className="mt-1 flex items-center gap-2">
                                        <div className="flex-1 min-w-0 text-[11px] text-text-dim">
                                            {/* Tồn kho luôn hiện: trước khi lấy để biết đủ hàng không, lấy xong để thấy kho vơi đi. */}
                                            {it.warehouse != null && (
                                                <span className="block">
                                                    {/* Đã lấy: kho là ảnh chụp đầu ca (kho còn lại + phần vừa lấy) rồi trừ phần lấy → "6 bịch - 2 bịch". */}
                                                    Tồn kho: {muted && it.restock > 0
                                                        ? <>{fmt(it.warehouse + it.restock)} - <span className="text-danger font-bold">{fmt(it.restock)}</span></>
                                                        : <span className={shortfall ? 'text-danger font-bold' : ''}>{fmt(it.warehouse)}</span>}
                                                </span>
                                            )}
                                            {/* Kho tổng đã chia số này cho chi nhánh; nhận khác số đó (đã Nhập thêm xong) → cam để đối chiếu. */}
                                            {it.sent != null && (
                                                <span className={`block ${isDone && it.restock !== it.sent ? 'text-warning font-bold' : ''}`}>
                                                    Kho tổng chia: {fmt(it.sent)}{it.sentPacked && ` ✓ đã soạn${it.by ? ` bởi ${it.by}` : ''}`}{isDone && it.restock !== it.sent && ` · nhận ${fmt(it.restock)}`}
                                                </span>
                                            )}
                                            {meta?.over && <span className="block text-danger font-bold">Vượt kho — chỉ lấy tối đa {fmt(meta.out)}</span>}
                                            {it.minCounter > 0 && !isDone && !belowMin && forecast == null && it.sent == null && <span className="block">Tồn quầy cần tối thiểu: {fmt(it.minCounter)}</span>}
                                            {/* Đã lấy thêm → "đầu kỳ + phần vừa lấy" trên một dòng. */}
                                            {forecast != null ? (
                                                <>
                                                    <span className="block">Tồn quầy hiện có: {fmt(it.have)}{tareTail}</span>
                                                    <span className="block">Dự báo sử dụng hôm nay: {fmt(forecast)}</span>
                                                </>
                                            ) : belowMin ? (
                                                <>
                                                    <span className="block">{it.haveLabel || 'Tồn quầy hiện có'}: {fmt(it.have)}{tareTail}</span>
                                                    {/* Kho tổng đã chia số thì lấy theo số đó, khỏi kể mức tối thiểu. */}
                                                    {it.sent == null && <span className="block">Tồn quầy cần tối thiểu: {fmt(it.minCounter)}</span>}
                                                </>
                                            ) : muted && it.restock > 0 ? (
                                                <span className="block">Tồn quầy: {fmt(it.have)}{tareTail} + <span className="text-success font-bold">{fmt(it.restock)}</span></span>
                                            ) : (
                                                <span className="block">{it.haveLabel || haveLabel}: {fmt(it.have)}{tareTail}</span>
                                            )}
                                            {/* Lệch gợi ý + người soạn chung một dòng: mỗi món tối đa 3 dòng nhỏ. */}
                                            {isDone && it.sent == null && (offPlan || it.by) && (
                                                <span className="block">
                                                    {offPlan && <span className="text-warning font-bold">Nên chuẩn bị: {fmt(it.fillQty!)}</span>}
                                                    {offPlan && it.by && ' · '}{it.by && `Đã soạn bởi ${it.by}`}
                                                </span>
                                            )}
                                        </div>
                                        {/* relative: nằm trên vùng chạm nới rộng của ✎/✕ ngay phía trên, bấm mép nút không dính "bỏ qua". */}
                                        {!ed && <span
                                            className={`relative ${PILL} !min-w-[104px] !px-2.5 max-w-[55%] text-center ${
                                            isDone ? 'bg-success/15 text-success'
                                                : isSkipped ? 'bg-border/30 text-text-dim'
                                                    : noStock ? 'bg-danger/10 text-danger'
                                                        : 'bg-primary/10 text-primary'}`}>
                                            {isDone && <Check size={13} strokeWidth={3} />}
                                            <span>
                                                {isDone ? `Đã ${packVerb.toLowerCase()} ${fmt(it.taken ?? it.restock)}` : isSkipped ? 'Bỏ qua' : noStock ? (onOpen ? 'Nhập kho' : 'Hết kho') : ctaLabel}
                                            </span>
                                        </span>}
                                        </div>
                                    </div>
                                    {ed && meta && (
                                        // Cùng kích thước viên Lấy. Chạm ra ngoài / Esc = đóng, chưa ✓ thì chưa ghi gì.
                                        <div
                                            className={`mt-2 flex items-stretch w-full h-11 overflow-hidden rounded-xl bg-surface border ${meta.over ? 'border-danger' : 'border-border/60 focus-within:border-primary/60'}`}
                                            onBlur={(e) => { if (!e.currentTarget.contains(e.relatedTarget)) setEditing(null) }}
                                            onKeyDown={(e) => { if (e.key === 'Escape') setEditing(null) }}
                                        >
                                            <div className="shrink-0 w-7 m-1 flex flex-col overflow-hidden rounded-lg bg-border/30 divide-y divide-border/50">
                                                {[1, -1].map(dir => (
                                                    <button
                                                        key={dir} type="button" title={dir > 0 ? 'Tăng' : 'Giảm'}
                                                        onMouseDown={(e) => e.preventDefault()}
                                                        onClick={() => setDraft(Math.max(0, Math.round((draft + dir * meta.step) * 10) / 10))}
                                                        className="flex-1 flex items-center justify-center text-text active:bg-border/60"
                                                    >
                                                        {dir > 0 ? <Plus size={13} strokeWidth={3} /> : <Minus size={13} strokeWidth={3} />}
                                                    </button>
                                                ))}
                                            </div>
                                            <div className="flex-1 min-w-0 flex items-center justify-center gap-1">
                                                <input
                                                    type="number" inputMode="decimal" min={0} step="any" autoFocus
                                                    value={shown}
                                                    style={{ width: `${String(shown).length}ch` }}
                                                    onChange={(e) => setDraft(Math.max(0, Math.round(Number(e.target.value) * meta.step * 10) / 10))}
                                                    className="min-w-0 bg-transparent text-right text-[16px] font-black outline-none [appearance:textfield] [&::-webkit-inner-spin-button]:appearance-none"
                                                />
                                                {/* Nhiều đơn vị (thùng / bịch / gốc): chạm nhãn để đổi — giữ nguyên lượng, chỉ đổi cách đọc. */}
                                                <button
                                                    type="button" title="Đổi đơn vị" disabled={meta.tiers.length < 2}
                                                    onMouseDown={(e) => e.preventDefault()}
                                                    onClick={() => setUnitKey(meta.next)}
                                                    className="shrink-0 text-[12px] font-bold text-primary underline decoration-dotted underline-offset-2 active:scale-95 disabled:text-text-secondary disabled:no-underline disabled:font-normal"
                                                >
                                                    {meta.unitLabel}
                                                </button>
                                            </div>
                                            <button
                                                type="button" title={`${packVerb} ${fmt(meta.out)}`} disabled={meta.out <= 0}
                                                onMouseDown={(e) => e.preventDefault()} // giữ focus ở ô nhập để onBlur không đóng trước khi click
                                                onClick={() => { setEditing(null); onToggle?.(it.ingredient, meta.out) }}
                                                className="shrink-0 w-10 flex items-center justify-center bg-primary/10 text-primary border-l border-primary/20 disabled:opacity-40 active:scale-90 transition"
                                            >
                                                <Check size={20} strokeWidth={3} />
                                            </button>
                                        </div>
                                    )}
                                </Row>
                                </Fragment>
                            )
                        }

                        // Còn lại là card "Chuẩn bị tồn kho" (không skipMode): bấm nút "Mua N …" mở phiếu Nhập kho,
                        // bấm tên mở chi tiết nguyên liệu (onOpen; không set → cũng mở phiếu Nhập kho).
                        const restock = () => onRestock?.(it.ingredient, it.needPacks > 0 ? it.needPacks : it.need)
                        const open = onOpen ? () => onOpen(it.ingredient) : restock
                        // Nút CTA ở cuối dòng: "Đã mua N" khi đủ, không thì "Mua N …" mở phiếu Nhập kho.
                        const cta = isSkipped ? null : it.done ? (
                            <span className={`self-center ${PILL} bg-success/15 text-success`}>
                                <Check size={13} strokeWidth={3} />
                                Đã mua {fmt(it.boughtToday)}
                            </span>
                        ) : (
                            <button
                                type="button"
                                onClick={restock}
                                title="Nhập kho"
                                className={`self-center ${PILL} bg-primary/10 text-primary active:scale-95`}
                            >
                                {ctaLabel}
                            </button>
                        )
                        const firstDone = !!it.done && !ordered[i - 1]?.done
                        return (
                            <Fragment key={rowKey}>
                            {firstDone && (
                                <button
                                    type="button"
                                    onClick={() => setDoneOpen(o => !o)}
                                    aria-expanded={doneOpen}
                                    className="w-full py-2.5 border-b border-border/20 last:border-0 flex items-center gap-2 text-success text-[12px] font-black uppercase tracking-wide active:scale-[0.99] transition"
                                >
                                    <span className="flex-1 text-left">Đã mua đủ ({doneCount})</span>
                                    <Check size={16} strokeWidth={3} />
                                </button>
                            )}
                            {(!it.done || doneOpen) && (
                            <div className={`flex items-start gap-3 py-2.5 border-b border-border/20 last:border-0 ${it.done || isSkipped ? 'opacity-60' : ''}`}>
                                <div className="flex-1 min-w-0">
                                    <div className="flex items-center gap-1">
                                        <button type="button" onClick={open} className="min-w-0 text-left active:scale-[0.99] transition">{name}</button>
                                        {/* Bỏ qua: đã xem, không mua — nguyên liệu mờ + gạch ngang, vẫn có ↩ để hoàn tác. */}
                                        {onSkip && !it.done && (
                                            <button
                                                type="button"
                                                onClick={() => onSkip(it.ingredient)}
                                                title={isSkipped ? 'Hoàn tác bỏ qua' : 'Bỏ qua — không cần mua'}
                                                className={`shrink-0 w-6 h-6 flex items-center justify-center rounded-lg active:scale-95 transition ${isSkipped ? 'text-primary hover:bg-primary/10' : 'text-text-dim hover:text-text hover:bg-border/40'}`}
                                            >
                                                {isSkipped ? <RotateCcw size={13} /> : <X size={13} />}
                                            </button>
                                        )}
                                    </div>
                                    {/* Mỗi số một dòng "Nhãn: số" như card Soạn; bấm vào mở chi tiết nguyên liệu. */}
                                    <button type="button" onClick={open} className="block w-full text-left text-[11px] text-text-dim mt-0.5 active:scale-[0.99] transition">
                                        {it.warehouse != null && (
                                            <span className="block">{threeFields ? 'Tồn kho' : 'Tồn kho cuối kỳ'}: {it.done && it.boughtToday > 0
                                                // Đã mua đủ: kho hiện tại đã gồm số vừa mua → tách "trước khi mua + đã mua"; âm = kho đã bị lấy ra quầy bớt sau khi mua.
                                                ? <><span className="font-bold">{it.warehouse === it.boughtToday ? 0 : fmt(it.warehouse - it.boughtToday)}</span> + <span className="font-bold text-success">{fmt(it.boughtToday)}</span></>
                                                : <span className={`font-bold ${warehouseCls}`}>{fmt(it.warehouse)}</span>}</span>
                                        )}
                                        {it.counter != null && <span className="block">Tồn quầy: {fmt(it.counter)}</span>}
                                        {it.minStock > 0 && <span className="block">{threeFields ? 'Cần tối thiểu' : 'Tồn kho tối thiểu'}: {fmt(it.minStock)}</span>}
                                        {/* Số rút = 0 thì dòng này chỉ gây khó hiểu cạnh nút Mua (mua vì kho dưới tối thiểu, không phải vì quầy sẽ lấy). */}
                                        {(it.have > 0 || it.tare > 0) && <span className="block">{threeFields ? 'Cần rút ra quầy' : haveLabel}: {it.tare > 0 && <>{it.tare} + </>}{fmt(it.have)}</span>}
                                        {!threeFields && it.forecast > 0 && <span className="block">Ngày mai sử dụng: {fmt(it.forecast)}</span>}
                                    </button>
                                    {tail && <button type="button" onClick={open} className="block w-full text-left active:scale-[0.99] transition">{tail}</button>}
                                </div>
                                {cta}
                            </div>
                            )}
                            </Fragment>
                        )
                    })}
                </div>
            )
    )
}

// Đơn vị đang chọn của ô sửa (thùng / bịch / gốc, mặc định bịch) + số thực sự ghi (kẹp theo kho); next = đơn vị kế khi chạm nhãn.
// ponytail: chỉ 1 ô số (đơn vị lớn có thể lẻ), chưa tách ô "bịch + lẻ g" — thêm khi nhân viên cần.
function qtyMeta(it: Item, draft: number, unitKey: string | null) {
    const tiers = unitTiersOf(it.packSize, it.packUnit, it.pack2, it.unit || '')
    const i = Math.max(0, tiers.findIndex(t => t.key === (unitKey ?? 'pack')))
    const tier = tiers[i]
    const over = it.warehouse != null && draft > it.warehouse
    return { tiers, step: tier.mult, unitLabel: tier.label || '', next: tiers[(i + 1) % tiers.length].key, over, out: over ? it.warehouse! : draft }
}
