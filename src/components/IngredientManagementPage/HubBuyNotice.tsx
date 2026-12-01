import { useState, useMemo } from 'react'
import { useAuth } from '../../contexts/AuthContext'
import type { useGroupPrep } from '../../hooks/useGroupPrep'
import { useCashClosedToday } from '../../hooks/useCashClosedToday'
import { processIngredientRestock } from '../../services/orderService'
import { buildHubBuyItems } from '../../utils/hubBuy'
import { lookupByLabel } from '../../utils/ingredients'
import { pack2Of, type UsageMap } from '../../utils/inventory'
import { SheetBody } from '../common/NoticeSheet'
import ShiftPrepCard from '../DailyReportPage/ShiftPrepCard'
import RestockModal from './RestockModal'
import type { Row } from '../../types/domain'

export type Prep = ReturnType<typeof useGroupPrep>
// Demo tự mua: số lượng (đơn vị gốc) × giá vốn, làm tròn nghìn.
const demoCost = (qty: number, cfg?: Row) => Math.round(qty * (Number(cfg?.unit_cost) || 0) / 1000) * 1000

// Phần danh sách "Mua" + phiếu Nhập kho, không kèm khung sheet — nhúng được vào chỗ khác (vd. dòng mở rộng ở /addresses).
// demoAutoBuy (guide khách dùng thử): sáng nút Mua của món đầu; bấm vào là coi như xác nhận — KHÔNG mở phiếu Nhập kho, app nhập luôn
// cả danh sách (đủ số gợi ý, giá vốn hiện tại, trả tiền mặt sau chốt) — làm mẫu 1 lần là đủ hiểu, khỏi bắt điền từng phiếu.
export function HubBuyBody({ addressId, prep, bought, minAsFloor, skipped, onSkip, onOpenIngredient, onAfterRestock, demoAutoBuy }: { addressId: string; prep: Prep; bought?: UsageMap; minAsFloor?: boolean; skipped?: Record<string, boolean>; onSkip?: (ingredient: string) => void; onOpenIngredient?: (ingredient: string) => void; onAfterRestock?: (bought: string[]) => unknown; demoAutoBuy?: boolean }) {
    const { profile, isGuest } = useAuth()
    const { plan, pool, cfgOf, error, reload } = prep
    const [restock, setRestock] = useState<{ ingredient: string; qty: number | null } | null>(null)
    const cashClosedToday = useCashClosedToday(addressId, !!restock)
    const items = useMemo(() => buildHubBuyItems({ plan, cfgOf, pool }, bought, minAsFloor), [plan, cfgOf, pool, bought, minAsFloor])
    const cfg = restock ? cfgOf[restock.ingredient] : undefined
    const [busy, setBusy] = useState(false)
    const demoBuyAll = async () => {
        if (busy) return
        setBusy(true)
        try {
            const bought: string[] = []
            for (const it of items) {
                const q = it.done ? 0 : it.fillQty || it.need || 0
                if (q <= 0) continue
                bought.push(it.ingredient)
                const before = lookupByLabel<number | null>(it.ingredient, pool, null)
                await processIngredientRestock(addressId, it.ingredient, q, profile?.name ?? null, {
                    subtotal: demoCost(q, cfgOf[it.ingredient]), paymentMethod: 'cash',
                    ...(before != null ? { beforeStock: before } : {}),
                })
            }
            // Kho đổi → tươi lại số kho nhóm, giá vốn (context sản phẩm), chi phí hôm nay và list tồn của trang cha.
            await Promise.all([reload(), onAfterRestock?.(bought)])
        } finally { setBusy(false) }
    }

    return (
        <>
            <SheetBody error={error} loading={!plan} onRetry={reload}>
                <ShiftPrepCard
                    packVerb="Mua"
                    threeFields
                    skipped={skipped}
                    onSkip={onSkip}
                    onOpen={onOpenIngredient}
                    haveLabel="Cả nhóm rút ngày mai"
                    emptyTitle="Kho tổng đủ cho mai!"
                    emptyHint="Không cần đi chợ đắp thêm cho ngày mai."
                    items={items}
                    hintNext={demoAutoBuy}
                    expandDone={isGuest} // dùng thử: khỏi gom "Đã mua đủ (N)", thấy lại từng món vừa nhập
                    onRestock={(ingredient, qty) => demoAutoBuy ? demoBuyAll() : setRestock({ ingredient, qty: qty > 0 ? qty : null })}
                />
            </SheetBody>
            {restock && (
                <RestockModal
                    ingredient={restock.ingredient}
                    unit={cfg?.unit || 'đv'}
                    packSize={cfg?.pack_size}
                    packUnit={cfg?.pack_unit}
                    pack2={pack2Of(cfg)}
                    initialQty={restock.qty}
                    cashClosedToday={cashClosedToday}
                    onClose={() => setRestock(null)}
                    onConfirm={async ({ ingredient: ing, qty, subtotal, discount, extraCost, paid, paymentMethod, cashPhase, purchaseDate }) => {
                        const wh = lookupByLabel<number | null>(ing, pool, null)
                        const result = await processIngredientRestock(addressId, ing, qty, profile?.name ?? null, {
                            subtotal, discount, extraCost, paid, paymentMethod, cashPhase, purchaseDate,
                            ...(wh != null ? { beforeStock: wh } : {}),
                        })
                        const bought = [ing] // tên NVL đã nhập lần này — trang cha báo lại (toast)
                        // Kho đổi → tươi lại số kho nhóm, giá vốn (context sản phẩm), chi phí hôm nay và list tồn của trang cha.
                        await Promise.all([reload(), onAfterRestock?.(bought)])
                        return result
                    }}
                />
            )}
        </>
    )
}
