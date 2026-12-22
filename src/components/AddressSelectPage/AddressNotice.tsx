import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import { useLocation, useNavigate } from 'react-router-dom'
import { ChevronDown, ChevronUp, Loader2 } from 'lucide-react'
import { useAddress } from '../../contexts/AddressContext'
import { useAddressStats } from '../../contexts/AddressStatsContext'
import { countPendingReferralRewards } from '../../utils/subscriptionStatus'
import ReferralRewardRow from './ReferralRewardRow'
import { useRestockOverview, type Loaded, type StockStat, type StockUnit } from '../../hooks/useRestockOverview'
import { useGroupPrep } from '../../hooks/useGroupPrep'
import { fetchTodayExpenses } from '../../services/expenseService'
import { buildTodayBoughtMap } from '../../utils/prepToday'
import type { UsageMap } from '../../utils/inventory'
import NoticeSheet, { SECTION_BAND } from '../common/NoticeSheet'
import { HubBuyBody } from '../IngredientManagementPage/HubBuyNotice'
import { ingredientDetailPath } from '../../utils/ingredients'
import { buildHubBuyItems } from '../../utils/hubBuy'
import type { Address } from '../../types/domain'

// "Việc cần làm" của quản lý trên /addresses: tồn kho cần bổ sung của từng kho. Tồn kho nặng (~5 request × kho) nên tính NỀN:
// sau khi stats tải xong (khỏi tranh băng thông), mỗi lần chạy tối đa STOCK_CONCURRENCY kho; kết quả
// lưu localStorage → lần vào sau có số cũ ngay, rồi cập nhật ngầm. Mở sheet chỉ đọc số đã có.
// Dữ liệu (danh sách kho, tiến độ, bỏ qua, thứ tự) nằm ở useRestockOverview; file này lo giao diện + điều hướng.
const STOCK_CONCURRENCY = 3

// bell: chuông của header /addresses — sheet do cha mở/đóng (open), nhưng bộ tải nền vẫn chạy để badge luôn tươi (onCount = số kho còn việc).
export default function AddressNotice({ bell }: { bell: { open: boolean; onClose: () => void; onCount: (n: number) => void; onRestocked?: () => void } }) {
    const { setSelectedAddress } = useAddress()
    const navigate = useNavigate()
    // Bấm tên nguyên liệu → sang trang chi tiết (trang này unmount); nút Back của trang đó về /addresses?reopen=<kho> → mở lại sheet + dòng kho đó.
    const { search } = useLocation()
    const [reopenKey] = useState(() => new URLSearchParams(search).get('reopen'))
    const openRef = useRef<HTMLDivElement>(null)
    const { open, onClose: close } = bell
    const [expanded, setExpanded] = useState<string | null>(reopenKey) // kho đang mở rộng (mặc định gập hết) — accordion: mở kho này thì kho kia tự đóng
    const { statsLoading, stats, skips, loaded, stockRows, total, doneCount, loadOrder, toggleSkip, onStock } = useRestockOverview(reopenKey, open)

    // Chọn địa chỉ đích của kho rồi vào thẳng trang chi tiết nguyên liệu; Back về /addresses.
    function openIngredient(unitKey: string, target: Address, ingredient: string) {
        setSelectedAddress(target)
        close()
        // URL luôn mang scope (?scope=month): không thì useDateScope tự ghi (replace) và làm rơi location.state → mất backTo.
        navigate(ingredientDetailPath(ingredient), { state: { backTo: `/addresses?reopen=${unitKey}` } })
    }

    // Thưởng giới thiệu chờ dùng: cộng vào số trên chuông, dòng riêng ở đầu sheet.
    const { subscriptionRowsMap } = useAddressStats()
    const pendingRewards = countPendingReferralRewards(subscriptionRowsMap)
    useEffect(() => { bell.onCount(total - doneCount + pendingRewards) }, [total, doneCount, pendingRewards]) // eslint-disable-line react-hooks/exhaustive-deps
    const reopenReady = !!(reopenKey && loaded[reopenKey])
    // Mở dòng (bấm, hoặc Back về) → cuộn dòng đó lên đầu sheet. Trong effect vì cuộn trước khi phần mở rộng được vẽ sẽ bị chặn.
    useEffect(() => { openRef.current?.scrollIntoView({ block: 'start', behavior: 'smooth' }) }, [expanded, reopenReady])

    return (
        <>
            {open && (
                <NoticeSheet icon={<span className="shrink-0 text-[12px] font-black text-primary tabular-nums">{doneCount}/{total}</span>} title="Việc cần làm" onClose={close}>
                    <ReferralRewardRow pending={pendingRewards} />
                    {stockRows.length > 0 && (
                        <div className="-mt-1 flex flex-col">
                            {stockRows.map(u => {
                                const st = stats[u.key]
                                const data = loaded[u.key]
                                const isOpen = expanded === u.key && !!data
                                return (
                                    <div key={u.key} ref={u.key === expanded ? openRef : undefined}>
                                        <Row
                                            name={u.name}
                                            progress={progressOf(st, !!data)}
                                            tone={toneOf(st, !!data)}
                                            expanded={isOpen}
                                            busy={!data}
                                            onClick={data ? () => setExpanded(isOpen ? null : u.key) : undefined}
                                        />
                                        {/* Thụt vào + vạch dọc cam: danh sách món thuộc về kho ngay phía trên, không lẫn với dòng kho kế tiếp. */}
                                        {isOpen && (
                                            <div className="ml-1.5 my-2 pl-3.5 border-l-2 border-primary/50">
                                                <HubBuyBody addressId={u.target.id} prep={data.prep} bought={data.bought} minAsFloor={!u.hub} skipped={skips[u.target.id]} onSkip={ing => toggleSkip(u.target.id, ing)} onOpenIngredient={ing => openIngredient(u.key, u.target, ing)} onAfterRestock={() => { bell.onRestocked?.(); return data.refreshBought() }} />
                                            </div>
                                        )}
                                    </div>
                                )
                            })}
                        </div>
                    )}
                </NoticeSheet>
            )}
            {/* Bộ tải nền: mount dần, mỗi lần tối đa STOCK_CONCURRENCY kho đang chạy */}
            {!statsLoading && loadOrder.slice(0, STOCK_CONCURRENCY + Object.keys(loaded).length).map(u => <StockLoader key={u.key} unit={u} skipped={skips[u.target.id]} onResult={onStock} />)}
        </>
    )
}

// Số ĐÃ XONG / tổng nguyên liệu của kho (cùng kiểu "4/4" của nhóm trong "Bạn cần chuẩn bị").
function progressOf(st: StockStat | undefined, hasData: boolean) {
    if (!st) return hasData ? 'Không tải được · bấm thử lại' : 'Đang tính…' // có data mà không có stat = StockLoader báo lỗi
    return `${st.total - st.need}/${st.total}`
}

// Màu chấm + số theo tiến độ: đỏ chưa làm gì, cam đang làm dở, xanh xong hết; chưa có số liệu thì xám. Nền dòng giữ trung tính.
function toneOf(st: StockStat | undefined, hasData: boolean) {
    if (!st) return hasData ? 'text-danger' : 'text-text-secondary'
    return st.need === 0 ? 'text-success' : st.need < st.total ? 'text-warning' : 'text-danger'
}

// Dòng kho. busy: chưa có số liệu chi tiết → chưa bấm mở được: vòng xoay thay mũi tên, tắt nút.
function Row({ name, progress, tone, expanded, busy, onClick }: { name: string; progress: string; tone: string; expanded: boolean; busy: boolean; onClick?: () => void }) {
    const chevron: ReactNode = busy ? <Loader2 size={16} className="animate-spin" /> : expanded ? <ChevronUp size={16} /> : <ChevronDown size={16} />
    return (
        <button type="button" onClick={onClick} disabled={busy} aria-expanded={busy ? undefined : expanded} className={`${SECTION_BAND} disabled:cursor-default border-b border-border/40 text-text`}>
            <span className={`shrink-0 w-2 h-2 rounded-full bg-current ${tone}`} />
            <span className="flex-1 min-w-0 truncate">{name}</span>
            <span className={`shrink-0 tabular-nums ${tone}`}>{progress}</span>
            {chevron}
        </button>
    )
}

// Không vẽ gì — chỉ tải số liệu 1 kho (hook theo cụm địa chỉ) + phần đã mua hôm nay của kho đích, rồi báo tiến độ lên cha.
function StockLoader({ unit, skipped, onResult }: { unit: StockUnit; skipped?: Record<string, boolean>; onResult: (key: string, stat: StockStat | null, data: Loaded) => void }) {
    const members = useMemo(() => unit.members.map(a => ({ id: a.id, name: a.name })), [unit.members])
    const prep = useGroupPrep(members, !unit.hub) // địa chỉ lẻ: min là sàn kho (như Lưu trữ); kho tổng nhóm: cộng chồng
    const { plan, error } = prep
    const [bought, setBought] = useState<UsageMap>()
    // Nhập kho ghi chi phí vào địa chỉ đích (kho tổng / địa chỉ lẻ) → đọc "đã mua hôm nay" ở đúng địa chỉ đó.
    const refreshBought = useCallback(
        () => fetchTodayExpenses(unit.target.id).then(e => setBought(buildTodayBoughtMap(e))).catch(err => console.error('fetchTodayExpenses', err)),
        [unit.target.id])
    useEffect(() => { refreshBought() }, [refreshBought])
    useEffect(() => {
        if (plan && bought) {
            const items = buildHubBuyItems(prep, bought, !unit.hub)
            onResult(unit.key, { total: items.length, need: items.filter(it => !it.done && !skipped?.[it.ingredient]).length }, { prep, bought, refreshBought })
        } else if (error) onResult(unit.key, null, { prep, bought: bought ?? {}, refreshBought })
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [plan, error, bought, skipped])
    return null
}
