import { memo, useState, type ReactNode } from 'react'
import type { Discount, Row, UUID } from '../../types/domain'
import type { HistoryOrder, HistoryOrderItem } from '../../hooks/useFormatHistoryOrders'
import { useNavigate } from 'react-router-dom'
import { Percent, Trash2, Printer, Loader, Pencil, ArrowLeft } from 'lucide-react'
import { formatVND, computeDiscount, discountToPercent, NO_DISCOUNT } from '../../utils'
import { dateShortVN, timeStringVN } from '../../utils/dateVN'
import { priceLineFor } from '../../utils/billLines'
import { resolveDiscountedPrice } from '../../utils/discountPrograms'
import { useDiscountEditing } from '../../hooks/useDiscountEditing'
import { useToast } from '../../hooks/useToast'
import { bumpOrderPrintCount } from '../../services/orderService'
import { usePrintArmed } from '../../hooks/usePrintArmed'
import { useConfirm } from '../../contexts/ConfirmContext'
import { useProducts } from '../../contexts/ProductContext'
import { useAddress } from '../../contexts/AddressContext'
import DiscountEditor from '../POSPage/DiscountEditor'
import PrintBill from '../common/PrintBill'
import Toast from '../POSPage/Toast'
import { CardMenu, MenuRow } from '../common/CardMenu'
import { tapProps } from '../../utils/tapProps'
import { useCart } from '../../contexts/CartContext'


// Pill nhỏ dùng cho giờ/mã đơn/tên bàn/tên nhân viên trên thẻ đơn — cùng khuôn
// nền/viền/bo tròn, ghép thêm modifier riêng (uppercase, tabular-nums, truncate...) tại
// chỗ dùng. PILL_LG = pill hàng footer, to hơn 1 chút so với pill header (đã yêu cầu).
const PILL = 'shrink-0 bg-surface-light border border-border/60 rounded-full px-2 py-0.5 text-[11px] font-bold text-text-secondary'
const PILL_LG = 'shrink-0 bg-surface-light border border-border/60 rounded-full px-2.5 py-1 text-[11px] font-bold text-text-secondary'

const PAGE_SIZE = 40

interface CardActions {
    onDeleteOrder: (id: UUID) => Promise<unknown>
    onUpdateDiscount: (orderId: UUID, total: number, discountAmount: number, itemDiscounts?: { id: UUID; discount_amount: number }[]) => unknown
    onDeleteOffline: (createdAtKey: string) => void
    setDeletingId: (id: UUID | null) => void
}

interface Props extends CardActions {
    orders: HistoryOrder[]
    /** Thẻ tổng kết (SalesCard) — luôn là item đầu danh sách. */
    summary: ReactNode
    isLoading?: boolean
    isTodayScope?: boolean
    pendingOrders: Row[]
    isSyncing?: boolean
    onRetrySync: () => void
    deletingId: UUID | null
    justArrivedIds?: Set<UUID> | null
}

export default function OrdersList({
    orders, summary, isLoading, isTodayScope,
    pendingOrders, isSyncing, onRetrySync, onDeleteOffline,
    onDeleteOrder, onUpdateDiscount, deletingId, setDeletingId,
    justArrivedIds,
}: Props) {
    // Tháng đông khách có hàng nghìn đơn — chỉ dựng PAGE_SIZE thẻ đầu, còn lại bấm "Xem thêm".
    // Tổng cộng/biểu đồ ở `summary` vẫn tính trên toàn bộ đơn.
    const [shown, setShown] = useState(PAGE_SIZE)
    return (
        <main className="flex-1 overflow-y-auto px-4 py-5 pb-4 bg-bg lg:px-8"><div className="grid gap-3 lg:grid-cols-[minmax(0,5fr)_minmax(0,6fr)] lg:gap-4 lg:items-start lg:max-w-[1280px] lg:mx-auto">
            {/* Card đầu danh sách — nằm trong luồng cuộn bình thường như mọi card khác,
                chỉ cần luôn là item ĐẦU TIÊN nên đơn mới không bao giờ chèn lên trên nó. */}
            {/* Laptop+: thống kê trái (dính đầu khung cuộn) | danh sách đơn dọc bên phải. */}
            <div className="lg:sticky lg:top-0">{summary}</div>
            <div className="space-y-3 min-w-0">

            {pendingOrders.length > 0 && (
                <div className="bg-warning/10 border border-warning/40 rounded-[14px] px-4 py-3 flex items-center justify-between gap-3">
                    <div className="flex flex-col min-w-0">
                        <span className="text-[13px] font-black text-warning">{pendingOrders.length} đơn chờ đồng bộ</span>
                        <span className="text-[11px] text-text-dim mt-0.5">Đơn offline chưa lên hệ thống</span>
                    </div>
                    <button
                        onClick={onRetrySync}
                        disabled={isSyncing}
                        className="shrink-0 bg-warning text-bg text-[12px] font-black px-3 py-1.5 rounded-lg disabled:opacity-60"
                    >
                        {isSyncing ? 'Đang sync...' : 'Thử lại'}
                    </button>
                </div>
            )}

            {isLoading ? (
                /* Skeleton giữ chỗ theo hình dáng OrderCard — cùng pattern ExpensePanel/DailyReport */
                <div className="flex flex-col gap-3 animate-pulse">
                    {[0, 1, 2].map(i => (
                        <div key={i} className="bg-surface-light rounded-[20px] h-32 w-full" />
                    ))}
                </div>
            ) : orders.length === 0 ? (
                <div className="flex justify-center py-10">
                    <span className="text-text-secondary font-medium">{isTodayScope ? 'Chưa có đơn hàng nào hôm nay.' : 'Không có đơn hàng trong khoảng này.'}</span>
                </div>
            ) : (
                <>
                    {orders.slice(0, shown).map(order => (
                        <OrderCard
                            key={order.id}
                            order={order}
                            isDeleting={deletingId === order.id}
                            setDeletingId={setDeletingId}
                            onDeleteOrder={onDeleteOrder}
                            onUpdateDiscount={onUpdateDiscount}
                            onDeleteOffline={onDeleteOffline}
                            isNew={justArrivedIds?.has(order.id) || false}
                        />
                    ))}
                    {orders.length > shown && (
                        <button
                            type="button"
                            onClick={() => setShown(n => n + PAGE_SIZE)}
                            className="w-full py-3 rounded-[14px] bg-surface border border-border/60 text-[12px] font-bold text-text-secondary hover:text-text"
                        >
                            Xem thêm ({orders.length - shown} đơn)
                        </button>
                    )}
                </>
            )}
            </div>
            </div>
        </main>
    )
}

// memo + per-card isDeleting (not the raw shared deletingId, which would change
// for every card whenever ANY order starts/stops deleting) — otherwise deleting
// one order re-renders the entire day's order list.
const OrderCard = memo(function OrderCard({ order, isDeleting, setDeletingId, onDeleteOrder, onUpdateDiscount, onDeleteOffline, isNew }: CardActions & { order: HistoryOrder; isDeleting: boolean; isNew: boolean }) {
    const navigate = useNavigate()
    const confirm = useConfirm()
    const { products, productExtras, productDiscounts, toppings } = useProducts()
    const { selectedAddress } = useAddress()
    const { toast, showError } = useToast()
    const { editOrderInCart } = useCart()
    const [open, setOpen] = useState(false) // popup thao tác của đơn
    const [discounting, setDiscounting] = useState(false) // bấm "Giảm giá" → hiện nút % từng món trên thẻ nổi
    // Cùng pattern CartListModal (giỏ hàng chưa gửi), áp cho đơn ĐÃ CHỐT.
    const { editingId: editingItemId, preview, setPreview, toggleEditing } = useDiscountEditing()
    const date = new Date(order.createdAt)
    const time = timeStringVN(date)

    const discountAmount = order.discountAmount || 0
    const subtotal = order.total + discountAmount // pre-discount price (cho tổng gạch ngang + bill in)
    // Giảm giá CẢ ĐƠN chưa gán vào dòng nào (đơn cũ trước khi có giảm theo dòng). Không hiện riêng thì
    // thẻ ghi tổng 0đ mà dòng món vẫn ghi giá đủ — trông như sai tiền.
    const orderLevelDiscount = Math.max(0, discountAmount - (order.items || []).reduce((s, it) => s + (it.discountAmount || 0), 0))
    // Online, non-deleted orders are the only ones we can edit/discount against the DB. Hàng lạc quan
    // (vừa tạo/sửa, chưa có id order_items thật) cũng chưa — xem syncOrderRow ở POSContext.
    const editable = !order.deletedAt && !order.isOffline && !order.isOptimistic

    const { billRef, printArmed, arm } = usePrintArmed(
        selectedAddress?.counter_printer_ip,
        (err) => showError(err, 'In hoá đơn')
    )

    // Đơn giá bán từng dòng — order_items không lưu giá, tính lại từ giá món/topping
    // ĐANG hiệu lực trong menu (giống bill in) — dùng chung cho hiển thị lẫn sửa giảm
    // giá theo dòng ở dưới.
    function lineSubtotal(item: HistoryOrderItem) {
        return priceLineFor(item, products, productExtras, toppings).unitPrice * item.quantity
    }

    // Giá + trạng thái giảm giá hiển thị của 1 dòng trong danh sách món.
    function deriveItem(item: HistoryOrderItem) {
        const { name: itemName, extras: itemExtras, unitPrice } = priceLineFor(item, products, productExtras, toppings)
        const itemSubtotal = unitPrice * item.quantity
        const committedAmount = item.discountAmount || 0
        const { pct: itemPct, exact: itemPctExact } = discountToPercent(itemSubtotal, committedAmount)
        const seedDiscount: Discount = !committedAmount
            ? NO_DISCOUNT
            : itemPctExact ? { type: 'percent', value: itemPct } : { type: 'amount', value: committedAmount }
        const editing = editable && editingItemId === item.id
        const displayDiscount = editing && preview ? preview : seedDiscount
        const { discountAmount: liveDiscount, finalTotal: liveFinal } = computeDiscount(itemSubtotal, displayDiscount)
        // Từ migration 20260916, giảm giá của discount_programs nằm chung trong item.discountAmount
        // — sửa/bỏ ở ô này là ghi đè luôn phần đó (món về giá gốc trong khi khách đã trả giá chương
        // trình), nên nói thẳng cho người bấm biết.
        const listPrice = products.find(p => p.id === item.productId)?.price || 0
        const programAmount = Math.max(0, listPrice - (resolveDiscountedPrice(listPrice, productDiscounts[item.productId], order.tableName || null, order.createdAt) ?? listPrice)) * item.quantity
        const discountNote = committedAmount > 0 && programAmount > 0
            ? `Đang gồm ${formatVND(programAmount)} giảm giá chương trình — sửa ở đây là ghi đè phần đó.`
            : null
        return { itemName, itemExtras, itemSubtotal, seedDiscount, editing, displayDiscount, liveDiscount, liveFinal, discountNote }
    }

    const deletedTimeStr = order.deletedAt ? (() => {
        const d = new Date(order.deletedAt)
        return `${timeStringVN(d)} ${dateShortVN(d)}`
    })() : ''

    async function handleDelete() {
        if (isDeleting) return
        const text = order.items?.map(i => i.text).join(', ') || ''
        if (await confirm({ title: `Xóa đơn ${text} (${formatVND(order.total)})?`, detail: 'Hành động này không thể hoàn tác!', danger: true, confirmLabel: 'Xóa' })) {
            closePopup()
            setDeletingId(order.id)
            onDeleteOrder(order.id).finally(() => setDeletingId(null))
        }
    }

    // Sửa tại chỗ: nạp món vào giỏ POS ở chế độ sửa, bấm Lưu sửa là ghi đè đúng đơn này (giữ số,
    // giờ, bàn). Không in phiếu bếp — đơn đã lên Nhật ký thường là món đã làm. Luôn sang /pos: lỗi
    // (giỏ đang có món, mất mạng) hiện ở toast bên đó, cạnh cái giỏ cần dọn.
    function handleEdit() {
        editOrderInCart({
            id: order.id, orderNo: order.orderNo ?? null, tableName: order.tableName, createdAt: order.createdAt,
            total: order.total, discountAmount: order.discountAmount || 0,
            items: order.items.map(it => ({
                productId: it.productId, qty: it.quantity, extraIds: it.extraIds, toppingIds: it.toppingIds || [],
                note: it.note, discountAmount: it.discountAmount || 0,
            })),
        }, false)
        navigate('/pos')
    }

    // Giảm giá riêng dòng `item` — ghi lại dòng đó VÀ tổng đơn (cộng dồn tất cả dòng)
    // trong một lệnh (xem update_order_discount RPC) để không lệch giữa chừng.
    function handleItemDiscount(item: HistoryOrderItem, d: Discount) {
        const itemDiscount = computeDiscount(lineSubtotal(item), d).discountAmount
        const nextItems = (order.items || []).map(it => it.id === item.id ? { ...it, discountAmount: itemDiscount } : it)
        const grossTotal = nextItems.reduce((sum, it) => sum + lineSubtotal(it), 0)
        // + orderLevelDiscount: giảm một dòng không được xoá mất phần giảm giá cả đơn đang có.
        // Kẹp ở tiền hàng: giảm thêm dòng trên đơn đã giảm cả đơn không được ra tổng âm.
        const nextDiscountTotal = Math.min(grossTotal, nextItems.reduce((sum, it) => sum + (it.discountAmount || 0), 0) + orderLevelDiscount)
        onUpdateDiscount(order.id, grossTotal - nextDiscountTotal, nextDiscountTotal, [{ id: item.id!, discount_amount: itemDiscount }])
        toggleEditing(item.id!)
    }

    // Danh sách món. Đang sửa giảm giá một dòng thì dòng đó hiện giá xem trước (preview).
    const itemRows = () => (
        <div className="pl-2 flex flex-col gap-1.5">
            {order.items?.length > 0 ? order.items.map((item, idx) => {
                const { itemName, itemExtras, itemSubtotal, liveDiscount, liveFinal } = deriveItem(item)
                return (
                    <div key={item.id ?? idx} className="flex flex-col gap-1.5 w-full">
                        <div className="flex items-start gap-2 w-full">
                            <div className="flex-1 min-w-0 flex flex-col gap-0.5">
                                <span className={`text-[14px] leading-snug font-medium whitespace-pre-wrap text-text ${order.deletedAt ? 'line-through' : ''}`}>{item.quantity} {itemName}</span>
                                {itemExtras.map(e => (
                                    <span key={e.id} className={`pl-2.5 text-[12px] leading-snug text-text-secondary/70 ${order.deletedAt ? 'line-through' : ''}`}>• {e.name}</span>
                                ))}
                                {item.note && (
                                    <span className={`pl-2.5 text-[12px] leading-snug italic text-text-secondary break-words ${order.deletedAt ? 'line-through' : ''}`}>Ghi chú: {item.note}</span>
                                )}
                            </div>
                            <span className="shrink-0 flex items-center gap-1.5">
                                {liveDiscount > 0 && (
                                    <span className="text-[10px] font-bold text-text-secondary/60 line-through tabular-nums">{formatVND(itemSubtotal)}</span>
                                )}
                                <span className="text-[12px] font-bold tabular-nums text-text"> {formatVND(liveFinal)}</span>
                            </span>
                        </div>
                    </div>
                )
            }) : (
                <span className="text-text text-[14px] leading-snug font-medium whitespace-pre-wrap">Không có chi tiết</span>
            )}
            {orderLevelDiscount > 0 && (
                <div className="flex items-center justify-between gap-2 text-[12px] font-bold">
                    <span className="text-text-secondary">Giảm giá</span>
                    <span className="tabular-nums text-warning">-{formatVND(orderLevelDiscount)}</span>
                </div>
            )}
        </div>
    )

    const editedPill = order.editedAt && !order.deletedAt && (
        <span className="shrink-0 bg-warning/10 border border-warning/40 rounded-full px-2 py-0.5 text-[11px] font-bold uppercase tracking-wide text-warning">Đã sửa</span>
    )

    // Nội dung thẻ — dùng chung cho thẻ trong danh sách (chỉ đọc) và thẻ nổi lên trong popup
    // (interactive: thêm nút % giảm giá từng dòng + các bản trước khi sửa).
    const closePopup = () => { setOpen(false); setDiscounting(false); if (editingItemId) toggleEditing(editingItemId) }
    // Giảm giá: khối lựa chọn dưới thẻ đổi thành ô giảm giá. 1 món → mở thẳng ô của món đó;
    // nhiều món → danh sách món để chọn.
    const editingItem = discounting ? order.items.find(it => it.id && it.id === editingItemId) : undefined
    const editingRow = editingItem && { item: editingItem, ...deriveItem(editingItem) }
    function startDiscount() {
        setDiscounting(true)
        const only = order.items.length === 1 ? order.items[0].id : null
        if (only && editingItemId !== only) toggleEditing(only)
    }

    const cardContent = (interactive: boolean) => (
        <>
            {order.deletedAt && (
                <div className="absolute top-0 left-0 bg-danger/10 text-danger text-[10px] font-bold px-3 py-1.5 rounded-br-[14px] border-r border-b border-danger/10 flex items-center gap-1.5 uppercase tracking-wider z-10">
                    <span className="w-1.5 h-1.5 rounded-full bg-danger animate-pulse" />
                    <span>Đã xóa{order.deletedBy ? ` bởi ${order.deletedBy}` : ''} · {deletedTimeStr}</span>
                </div>
            )}
            {order.isOffline && !order.deletedAt && (
                <div className="absolute top-0 right-0 bg-warning/20 text-warning text-[10px] font-black px-2 py-1 rounded-bl-[14px] uppercase tracking-wider">
                    Offline
                </div>
            )}

            <div className={`flex flex-col gap-2 ${order.deletedAt ? 'opacity-40 grayscale select-none' : ''}`}>
                {/* Tên bàn/Mang đi + giờ bên trái, tiền của đơn bên phải. Mã đơn (#id) dồn
                    xuống hàng footer chung với tên nhân viên — chỉ để tra cứu/đối chiếu. */}
                <div>
                    <div className="flex items-center justify-between gap-2">
                        <div className="flex items-center gap-1.5 flex-wrap min-w-0">
                            <span className={`${PILL} tabular-nums`}>{time}</span>
                            {order.tableName ? (
                                // Bàn còn đang mở (openTables) thì bấm nhảy thẳng tới modal chi tiết của
                                // bàn đó ở /pos — bàn đã tính tiền/đóng thì chỉ mở lưới chọn bàn (TableModal
                                // tự bỏ qua "detail" không khớp openTables, không lỗi).
                                <button
                                    type="button"
                                    onClick={(e) => { e.stopPropagation(); navigate('/pos', { state: { openTableDetail: order.tableName } }) }}
                                    className={`${PILL} uppercase tracking-wide hover:text-primary hover:border-primary/40 transition-colors`}
                                >
                                    {order.tableName}
                                </button>
                            ) : (
                                <span className={`${PILL} uppercase tracking-wide`}>Mang đi</span>
                            )}
                            {editedPill}
                        </div>
                        {!order.deletedAt && (
                            <span className="shrink-0 text-primary leading-none text-[14px] font-bold tabular-nums">
                                + {formatVND(order.total)}
                            </span>
                        )}
                    </div>
                    <div className="border-t border-border/40 my-1.5" />
                </div>
                {itemRows()}

                {/* Các bản TRƯỚC khi sửa — mới nhất lên trên, món + tổng cũ gạch ngang. */}
                {interactive && order.editedAt && (
                    <div className="rounded-[14px] bg-surface-light/60 border border-warning/25 p-3 flex flex-col gap-3">
                        {[...(order.editHistory || [])].reverse().map(v => (
                            <div key={v.replaced_at} className="flex flex-col gap-1">
                                <div className="flex items-center justify-between gap-2 text-[11px] font-bold">
                                    <span className="min-w-0 truncate text-warning">
                                        Sửa lúc {timeStringVN(new Date(v.replaced_at))} {dateShortVN(new Date(v.replaced_at))}{v.replaced_by ? ` · ${v.replaced_by}` : ''}
                                    </span>
                                    <span className="shrink-0 tabular-nums text-text-secondary/60 line-through">{formatVND(v.total)}</span>
                                </div>
                                {v.items.map((it, i) => (
                                    <span key={i} className="pl-2 text-[12px] leading-snug text-text-secondary/60 line-through">
                                        {it.quantity} {it.name}{it.options ? ` (${it.options.split(', ').join(' - ')})` : ''}{it.note ? ` — ${it.note}` : ''}
                                    </span>
                                ))}
                            </div>
                        ))}
                    </div>
                )}

                {(order.orderNo != null || order.staffName) && (
                    <div className="border-t border-border/40 pt-2 flex items-center gap-1.5 min-w-0 leading-none">
                        {order.orderNo != null && (
                            <span className={`${PILL_LG} tabular-nums`}>#{order.orderNo}</span>
                        )}
                        {order.staffName && (
                            <span className={`${PILL_LG.replace('shrink-0', 'ml-auto min-w-0')} truncate`}>{order.staffName}</span>
                        )}
                    </div>
                )}
            </div>
        </>
    )

    return (
        <div
            // Chạm thẻ = thẻ nổi lên giữa màn hình + khối lựa chọn (In / Sửa / Xóa hóa đơn) bên dưới,
            // nằm NGOÀI thẻ. Đơn đã xoá thì không còn gì để làm.
            {...tapProps(!order.deletedAt, () => setOpen(true))}
            className={`relative bg-surface border rounded-[20px] p-4 flex flex-col gap-2 shadow-sm overflow-hidden transition-[box-shadow,border-color] duration-[1500ms] ${order.deletedAt ? '' : 'cursor-pointer hover:border-primary/30'} ${isNew ? 'border-primary shadow-[0_0_16px_rgba(255,107,53,0.45)]' : 'border-border/60'}`}
        >
            {!open && <Toast toast={toast} />}
            {cardContent(false)}

            {open && (
                <CardMenu card={<><Toast toast={toast} />{cardContent(true)}</>} onClose={closePopup}>
                    {!discounting ? (
                        <>
                        <MenuRow label="In hóa đơn" tone="text-primary" icon={printArmed ? <Loader size={16} className="animate-spin" /> : <Printer size={16} />} onClick={() => { if (!printArmed) arm() }} />
                        {editable && <MenuRow label="Giảm giá" tone="text-success" icon={<Percent size={16} />} onClick={startDiscount} />}
                        {editable && <MenuRow label="Sửa hóa đơn" tone="text-warning" icon={<Pencil size={16} />} onClick={handleEdit} />}
                        <MenuRow
                            label={order.isOffline ? 'Xóa đơn offline' : 'Xóa hóa đơn'}
                            icon={<Trash2 size={16} />}
                            tone="text-danger"
                            danger
                            onClick={order.isOffline ? () => { closePopup(); onDeleteOffline(order.createdAt_key!) } : handleDelete}
                        />
                        </>
                    ) : editingRow ? (
                        <div className="p-4 space-y-3">
                            <p className="text-[13px] font-bold text-text">Giảm giá · {editingRow.item.quantity} {editingRow.itemName}</p>
                            <DiscountEditor
                                discount={editingRow.seedDiscount}
                                note={editingRow.discountNote}
                                onPreview={setPreview}
                                secondaryLabel="Hủy"
                                onSecondary={() => { toggleEditing(editingRow.item.id!); if (order.items.length === 1) setDiscounting(false) }}
                                onApply={(d) => { handleItemDiscount(editingRow.item, d); setDiscounting(false) }}
                            />
                        </div>
                    ) : (
                        <>
                            {order.items.filter(it => it.id).map(it => {
                                const { itemName, displayDiscount, liveDiscount } = deriveItem(it)
                                return (
                                    <MenuRow
                                        key={it.id}
                                        label={`${it.quantity} ${itemName}`}
                                        tone="text-warning"
                                        icon={liveDiscount > 0
                                            ? <span className="text-[12px] font-black tabular-nums">-{displayDiscount.type === 'percent' ? `${displayDiscount.value}%` : formatVND(displayDiscount.value)}</span>
                                            : <Percent size={16} className="text-text-secondary" />}
                                        onClick={() => toggleEditing(it.id!)}
                                    />
                                )
                            })}
                            <MenuRow label="Quay lại" tone="text-text-secondary" icon={<ArrowLeft size={16} />} onClick={() => setDiscounting(false)} />
                        </>
                    )}
                </CardMenu>
            )}

            {/* Chỉ mount khi đang in (printArmed) — nếu mount thường trực ở MỌI thẻ mang
                đi thì nhiều thẻ cùng có id="print-bill" một lúc, CSS @media print (index.css)
                chọn theo id sẽ hiện chồng hết lên nhau. */}
            {printArmed && (
                <PrintBill
                    ref={billRef}
                    orderNo={order.orderNo}
                    tableName={order.tableName}
                    openedAt={order.createdAt}
                    staffName={order.staffName}
                    lines={(order.items || []).map(it => ({
                        key: it.id ?? it.text, qty: it.quantity, discountAmount: it.discountAmount || 0,
                        ...priceLineFor(it, products, productExtras, toppings),
                    }))}
                    subtotal={subtotal}
                    discountTotal={discountAmount}
                    total={order.total}
                    printCount={order.printCount ?? 0}
                    // Đơn offline chưa lên DB (id giả "offline-...") — không có gì để đọc/ghi.
                    onPrinted={() => order.isOffline ? null : bumpOrderPrintCount(order.id, order.printCount ?? 0)}
                />
            )}
        </div>
    )
})
