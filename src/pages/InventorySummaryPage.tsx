import { useState, useEffect, useMemo, useCallback, useRef } from 'react'
import { useNavigate, useLocation, Navigate } from 'react-router-dom'
import { ChevronRight } from 'lucide-react'
import { useAddress } from '../contexts/AddressContext'
import { useEntitlement } from '../hooks/useEntitlement'
import { useProducts } from '../contexts/ProductContext'
import { useAuth } from '../contexts/AuthContext'
import { useHistory } from '../contexts/HistoryContext'
import { useConfirm } from '../contexts/ConfirmContext'
import { useToast } from '../hooks/useToast'
import { useSavingAction } from '../hooks/useSavingAction'
import { useCashClosedToday } from '../hooks/useCashClosedToday'
import { useOnRestock } from '../hooks/useOnRestock'
import { fetchUnpaidInvoices, type UnpaidInvoice } from '../services/debtService'
import { saveRestockEdit, cancelRestock } from '../services/restockService'
import { formatVND } from '../utils/money'
import { pack2Of } from '../utils/inventory'
import { ingredientLabel, getIngredientUnit } from '../utils/ingredients'
import { dateStringVN } from '../utils/dateVN'
import { restockInitialFrom } from '../utils/restockInitial'
import MenuPageHeader from '../components/common/MenuPageHeader'
import { CATALOG_TABS } from '../constants/menuTabs'
import Skeleton from '../components/common/Skeleton'
import Toast from '../components/POSPage/Toast'
import RestockModal, { type RestockPayload } from '../components/IngredientManagementPage/RestockModal'
import type { Row, UUID } from '../types/domain'

const LABEL = 'text-[11px] font-black uppercase tracking-wide text-text-secondary'
const day = (iso: string) => dateStringVN(new Date(iso)).split('-').reverse().join('/')
const ageLabel = (iso: string) => {
    const days = Math.round((Date.parse(dateStringVN()) - Date.parse(dateStringVN(new Date(iso)))) / 86_400_000)
    return days > 0 ? `${days} ngày trước` : 'Hôm nay'
}

// Tab "Công nợ" của trang Nguyên liệu: mọi đợt nhập còn nợ (không theo khoảng ngày), cũ nhất trước.
// Bấm một đợt → modal "Sửa phiếu nhập" (cùng modal và cùng cách lưu với Nhật ký của nguyên liệu).
export default function InventorySummaryPage() {
    const navigate = useNavigate()
    const location = useLocation()
    const { addressId, selectedAddress, siblingsByAddress } = useAddress()
    const { ingredientUnits, ingredientConfigs, refreshProducts } = useProducts()
    const { profile, isManager, isAdmin } = useAuth()
    const { refreshTodayExpenses } = useHistory()
    const confirm = useConfirm()
    const { toast, showToast, showError } = useToast()
    const { saving, withSaving } = useSavingAction(showError)
    const canView = isManager || isAdmin
    // Báo cáo chi/nợ nhập kho → cùng gate gói với Báo cáo (xem DailyReportPage).
    const { hasAccess, loading: entitlementLoading, enabled: monetizationEnabled } = useEntitlement()
    const locked = monetizationEnabled && !entitlementLoading && !hasAccess

    // Kho tổng chung = 1 kho: gộp cả nhóm; tên địa chỉ để biết đợt nhập ghi ở đâu.
    const siblings = addressId ? siblingsByAddress[addressId] : null
    const siblingKey = (siblings || []).map(a => a.id).join(',')
    const groupIds = useMemo(() => addressId ? [addressId, ...(siblingKey ? siblingKey.split(',') : [])] : [], [addressId, siblingKey])
    const nameOf = (id: UUID) => id === addressId ? selectedAddress?.name : siblings?.find(x => x.id === id)?.name

    // Kết quả gắn với nhóm địa chỉ đã tải: đổi nhóm thì tự coi như chưa có, sửa phiếu xong tải lại thì giữ danh sách cũ (khỏi nháy).
    const [loaded, setLoaded] = useState<{ ids: UUID[]; list: UnpaidInvoice[] | null }>() // list null = tải lỗi
    const [editing, setEditing] = useState<UnpaidInvoice | null>(null)
    const cashClosedToday = useCashClosedToday(editing?.address_id ?? null, !!editing)
    const idsRef = useRef(groupIds) // kết quả về muộn của nhóm địa chỉ cũ thì bỏ
    const load = useCallback(() => fetchUnpaidInvoices(groupIds)
        .then(list => { if (idsRef.current === groupIds) setLoaded({ ids: groupIds, list }) })
        .catch(err => { console.error('fetchUnpaidInvoices', err); if (idsRef.current === groupIds) setLoaded({ ids: groupIds, list: null }) }), [groupIds])
    useEffect(() => {
        idsRef.current = groupIds
        if (groupIds.length && !locked) load()
    }, [groupIds, locked, load])

    useOnRestock(() => { if (groupIds.length && !locked) load() })

    const current = loaded?.ids === groupIds ? loaded : undefined
    const invoices = current?.list
    const total = (invoices || []).reduce((s, i) => s + i.owing, 0)
    // Gom theo nguyên liệu; danh sách đã xếp cũ nhất trước nên nhóm nợ lâu nhất đứng đầu.
    const groups: Record<string, UnpaidInvoice[]> = {}
    for (const i of invoices || []) (groups[i.ingredient] ||= []).push(i)

    // Đợi cả danh sách mới về rồi mới mở khoá các dòng (saving) — bấm vào dòng cũ sẽ lưu số cũ.
    const reload = () => Promise.all([load(), refreshProducts?.(), refreshTodayExpenses?.()])

    const save = (inv: UnpaidInvoice, form: RestockPayload) => {
        setEditing(null)
        return withSaving('Sửa phiếu nhập kho', async () => {
            // Tải lại cả khi lỗi: có thể phiếu đã sửa xong mà ghi khoản trả mới thất bại.
            try { await saveRestockEdit(inv.address_id, inv.id, form, profile?.name) } finally { await reload() }
            showToast('Đã sửa phiếu nhập kho', 'success')
        })
    }

    const cancel = async (inv: UnpaidInvoice) => {
        setEditing(null)
        if (!await confirm({ title: `Hủy phiếu nhập ${ingredientLabel(inv.ingredient)}?`, detail: 'Tồn kho được hoàn lại, hoàn tiền đã trả, và tính lại giá vốn.', danger: true, confirmLabel: 'Hủy phiếu' })) return
        await withSaving('Hủy phiếu nhập kho', async () => {
            await cancelRestock(inv.address_id, inv.id, profile?.name)
            await reload()
            showToast('Đã hủy phiếu nhập kho', 'success')
        })
    }

    const cfg = (ingredientConfigs || []).find((c: Row) => c.ingredient === editing?.ingredient)

    if (locked) return <Navigate to="/subscription" replace state={{ preselectAddressId: addressId, from: '/inventory/stocking' }} />

    return (
        <div className="flex flex-col h-full max-w-lg lg:max-w-none mx-auto bg-bg relative">
            <Toast toast={toast} />
            <MenuPageHeader
                title="Nguyên liệu"
                tabs={canView ? CATALOG_TABS : undefined}
                activeTab="summary"
                onTabSelect={key => { if (key === 'stocking') navigate('/inventory/stocking', { replace: true, state: location.state }) }}
                count={invoices?.length}
                unitLabel={invoices ? 'đợt chưa trả' : ''}
            />

            <main className="flex-1 overflow-y-auto px-4 py-4 pb-24 bg-bg lg:px-8">
            <div className="flex flex-col gap-3 lg:max-w-[1280px] lg:mx-auto">
                {!canView ? (
                    <p className="text-text-secondary text-[13px] text-center py-10">Chỉ quản lý mới xem được công nợ.</p>
                ) : !groupIds.length ? (
                    <p className="text-text-secondary text-[13px] text-center py-10">Chọn một địa chỉ để xem công nợ.</p>
                ) : current && !current.list ? (
                    <p className="text-danger text-[13px] text-center py-10">Không tải được dữ liệu. Thử lại sau.</p>
                ) : !invoices ? (
                    [0, 1, 2].map(i => <Skeleton key={i} className="h-[96px] rounded-[16px]" />)
                ) : !invoices.length ? (
                    <p className="text-text-secondary text-[13px] text-center py-10 bg-surface-light rounded-[14px] border border-border/40">Không còn đợt nợ nào.</p>
                ) : (<>
                    <div className="bg-warning/10 rounded-[16px] border border-warning/30 p-4 flex items-baseline justify-between gap-3">
                        <span className={`${LABEL} text-warning`}>Tổng còn nợ{saving ? ' · Đang lưu...' : ''}</span>
                        <span className="text-[22px] font-black tabular-nums text-warning">{formatVND(total)}</span>
                    </div>
                    <div className="grid gap-3 lg:grid-cols-2 lg:items-start">
                        {Object.entries(groups).map(([ingredient, list]) => (
                            <section key={ingredient} className="bg-surface rounded-[16px] border border-border/60 overflow-hidden">
                                <div className="flex items-baseline justify-between gap-3 px-4 py-3 bg-surface-light border-b border-border/40">
                                    <span className="text-[15px] font-black text-text truncate">{ingredientLabel(ingredient)}</span>
                                    {list.length > 1 && <span className="text-[13px] font-bold tabular-nums text-text-secondary">{formatVND(list.reduce((s, i) => s + i.owing, 0))}</span>}
                                </div>
                                {list.map(inv => (
                                    <button key={inv.id} type="button" disabled={saving} onClick={() => setEditing(inv)} className="w-full text-left flex items-center gap-3 px-4 py-3 border-b border-border/40 last:border-0 active:bg-surface-light hover:bg-surface-light/60 transition-colors disabled:opacity-60">
                                        <span className="flex-1 min-w-0 flex flex-col">
                                            <span className="text-[14px] font-bold text-text tabular-nums">{day(inv.created_at)}</span>
                                            <span className="text-[11px] font-medium text-text-dim tabular-nums">
                                                {[ageLabel(inv.created_at), groupIds.length > 1 ? nameOf(inv.address_id) : null, inv.owing < inv.amount ? `Hoá đơn ${formatVND(inv.amount)}` : null].filter(Boolean).join(' · ')}
                                            </span>
                                        </span>
                                        <span className="text-[14px] font-bold tabular-nums text-warning">{formatVND(inv.owing)}</span>
                                        <ChevronRight size={16} className="shrink-0 text-text-dim" />
                                    </button>
                                ))}
                            </section>
                        ))}
                    </div>
                </>)}
            </div>
            </main>

            {editing && (
                <RestockModal
                    ingredient={editing.ingredient}
                    unit={getIngredientUnit(editing.ingredient, ingredientUnits[editing.ingredient])}
                    packSize={cfg?.pack_size}
                    packUnit={cfg?.pack_unit}
                    pack2={pack2Of(cfg)}
                    cashClosedToday={cashClosedToday}
                    mode="edit"
                    initial={restockInitialFrom(editing.entry)}
                    onConfirm={form => save(editing, form)}
                    onDelete={() => cancel(editing)}
                    onClose={() => setEditing(null)}
                />
            )}
        </div>
    )
}
