import { useState, useEffect, useCallback } from 'react'
import { useNavigate } from 'react-router-dom'
import { useAddress } from '../../contexts/AddressContext'
import { useAuth } from '../../contexts/AuthContext'
import { useStats } from '../../contexts/StatsContext'
import { useHistory } from '../../contexts/HistoryContext'
import { useProducts } from '../../contexts/ProductContext'
import { useGroupPrep } from '../../hooks/useGroupPrep'
import { fetchTodayExpenses } from '../../services/expenseService'
import type { UsageMap } from '../../utils/inventory'
import { buildHubBuyItems } from '../../utils/hubBuy'
import { buildTodayBoughtMap } from '../../utils/prepToday'
import { ingredientLabel } from '../../utils/ingredients'
import { writeOnboardingState } from '../../utils/onboardingStorage'
import { useOnboardingProgress } from '../../hooks/useOnboardingProgress'
import { HubBuyBody } from './HubBuyNotice'
import NoticeSheet from '../common/NoticeSheet'
import { useToast } from '../../hooks/useToast'
import Toast from '../POSPage/Toast'
import { fetchRestockSkips, setRestockSkip } from '../../services/restockSkipService'
import { STOCK_CACHE_KEY, type StockStat } from '../../hooks/useRestockOverview'
import { readJSON, writeJSON } from '../../utils/storage'

// Bảng "Việc cần làm" mở từ chuông trên TopNav: NVL/bao bì cần MUA thêm để đủ bán ngày mai. Chỉ chủ/quản lý; offline ẩn.
// hint: bước cuối guide khách dùng thử (onboarding/steps.ts) — khách nhập kho mẫu 1 món, app nhập nốt phần còn lại, xong bước.
interface Props {
    onOpenIngredient?: (ingredient: string) => void
    hint?: boolean
    onClose: () => void // đóng bảng → cha unmount
}

export default function WarehousePrepNotice({ onOpenIngredient, hint, onClose }: Props) {
    const { isGuest } = useAuth()
    const { addressId, warehouseRole, selectedAddress, siblingsByAddress } = useAddress()
    const { isOnline } = useStats()
    // Nhóm đã có kho tổng: số "cần mua" của từng chi nhánh so riêng với CÙNG 1 kho chung nên sai → kho tổng tính gộp cả nhóm,
    // chi nhánh thành viên không mua hàng nên ẩn.
    const blocked = !(isOnline && addressId) || warehouseRole === 'member' || warehouseRole === 'pending'
    // Không vẽ được (offline, chi nhánh thành viên) → báo cha đóng, kẻo cờ mở còn đó rồi sheet bật ra khi có mạng lại.
    useEffect(() => { if (blocked) onClose() }, [blocked]) // eslint-disable-line react-hooks/exhaustive-deps
    if (blocked) return null
    const hub = warehouseRole === 'hub'
    const members = hub && selectedAddress
        ? [selectedAddress, ...(siblingsByAddress[addressId!] ?? [])].map(a => ({ id: a.id!, name: a.name }))
        : [{ id: addressId!, name: '' }]
    return <Notice key={addressId} addressId={addressId!} members={members} hub={hub} cacheKey={restockCacheKey(hub, addressId!, selectedAddress?.warehouse_group_id)}
        onOpenIngredient={onOpenIngredient} hint={hint} onClose={onClose} />
}

// Khoá cache = khoá dòng kho ở /addresses (kho tổng → id nhóm), để huy hiệu chuông và danh sách bên đó cùng một số.
export const restockCacheKey = (hub: boolean, addressId: string, groupId?: string | null) => hub && groupId ? groupId : addressId

// Danh sách cần mua của 1 địa chỉ: cùng đường tính với dải "Việc cần làm" ở /addresses (useGroupPrep + buildHubBuyItems) → hai nơi luôn khớp.
// "Đã mua hôm nay" đọc thẳng theo địa chỉ (context lịch sử chỉ có số liệu khi trang nào đó tải nó).
function useBuyList(addressId: string, members = [{ id: addressId, name: '' }], minAsFloor = true) {
    const prep = useGroupPrep(members, minAsFloor)
    const [bought, setBought] = useState<UsageMap>() // undefined = chưa đọc xong: chưa tính để số đếm khỏi nhảy (món đã mua đủ chỉ có sau khi đọc)
    const loadBought = useCallback(
        () => fetchTodayExpenses(addressId).then(e => setBought(buildTodayBoughtMap(e))).catch(err => { console.error('fetchTodayExpenses', err); setBought(b => b ?? {}) }),
        [addressId])
    useEffect(() => { loadBought() }, [loadBought])
    const items = prep.plan && bought ? buildHubBuyItems(prep, bought, minAsFloor) : []
    return { prep, bought, loadBought, items, doneCount: items.filter(it => it.done).length }
}

// Chỉ để đếm cho huy hiệu chuông (khách dùng thử, bước cuối): mount khi cần, không vẽ gì — như PinBar của chuông ở /pos.
export function RestockCount({ addressId, onCount }: { addressId: string; onCount: (n: number) => void }) {
    const { items, doneCount } = useBuyList(addressId)
    useEffect(() => { onCount(items.length - doneCount) }, [onCount, items.length, doneCount])
    return null
}

// "Bỏ qua" hôm nay của địa chỉ (cùng bảng server với /addresses).
function useSkips(addressId: string) {
    const [skipped, setSkipped] = useState<Record<string, boolean>>({})
    useEffect(() => { fetchRestockSkips([addressId]).then(s => { if (s) setSkipped(s[addressId] ?? {}) }) }, [addressId])
    const toggleSkip = (ingredient: string) => {
        const next = !skipped[ingredient]
        setSkipped(s => ({ ...s, [ingredient]: next }))
        setRestockSkip(addressId, ingredient, next).catch(err => console.error('setRestockSkip', err))
    }
    return { skipped, toggleSkip }
}

function Notice({ addressId, members, hub, cacheKey, onOpenIngredient, hint, onClose }: Props & { addressId: string; members: { id: string; name: string }[]; hub: boolean; cacheKey: string }) {
    const { isGuest } = useAuth()
    const { refreshProducts } = useProducts()
    const { refreshTodayExpenses } = useHistory()
    const { prep, bought, loadBought, items } = useBuyList(addressId, members, !hub)
    const { skipped, toggleSkip } = useSkips(addressId)
    const doneCount = items.filter(it => it.done || skipped[it.ingredient]).length
    const ready = !!(prep.plan && bought)
    useEffect(() => {
        if (ready) writeJSON(STOCK_CACHE_KEY, { ...readJSON<Record<string, StockStat>>(STOCK_CACHE_KEY, {}), [cacheKey]: { total: items.length, need: items.length - doneCount } })
    }, [ready, cacheKey, items.length, doneCount])
    // Món đã mua đủ (done) vẫn nằm trong danh sách → đếm tiến độ "đã mua / tổng", mẫu số đứng yên suốt ngày.
    const total = items.length
    const progress = total > 0 ? `${doneCount}/${total} đã xong` : prep.error ? '!' : 0
    const restockProgress = useOnboardingProgress('restockProgress', { isGuest, addressId })
    const navigate = useNavigate()
    // Guide bước cuối: nhập kho xong, bấm Đóng → đi thẳng tới Báo cáo xem Thực chi (không bắt khách lần theo ‹ từng trang).
    const closeSheet = () => { onClose(); if (restockProgress.bought && !restockProgress.viewedNet) navigate('/report/cashflow', { state: { wizard: true } }) }
    const { toast, showToast } = useToast()

    return (
        <>
            <NoticeSheet
                icon={<span className="shrink-0 text-[12px] font-black text-primary tabular-nums">{progress}</span>}
                title="Việc cần làm"
                onClose={closeSheet}
                hintClose={restockProgress.bought && !restockProgress.viewedNet} // guide: nhập kho xong → sáng nút Đóng
            >
                <HubBuyBody
                    addressId={addressId}
                    prep={prep}
                    bought={bought}
                    minAsFloor={!hub}
                    skipped={skipped}
                    onSkip={toggleSkip}
                    onOpenIngredient={onOpenIngredient}
                    onAfterRestock={(bought) => {
                        showToast(bought.length > 1 ? `Đã nhập kho ${bought.length} món` : `Đã nhập kho ${ingredientLabel(bought[0])}`, 'success')
                        if (hint) writeOnboardingState(addressId, { restockProgress: { bought: true, viewedNet: false, ctaDismissed: false } })
                        return Promise.all([refreshProducts?.(), refreshTodayExpenses?.(), loadBought()])
                    }}
                    demoAutoBuy={hint}
                />
            </NoticeSheet>

            <Toast toast={toast} />
        </>
    )
}
