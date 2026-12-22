import { useEffect, useRef, useState, type ReactNode } from 'react'
import { Link, Navigate, useSearchParams } from 'react-router-dom'
import { ArrowLeft, ArrowLeftRight, Check, ChevronDown, CircleAlert, CircleSlash, Clock, RotateCw, Search, Wallet } from 'lucide-react'
import { useAddress } from '../contexts/AddressContext'
import { useAddressStats } from '../contexts/AddressStatsContext'
import { useAuth } from '../contexts/AuthContext'
import { useMonetizationEnabled } from '../hooks/useEntitlement'
import { useDateScope } from '../hooks/useDateScope'
import { useToast } from '../hooks/useToast'
import HistoryHeader from '../components/HistoryPage/HistoryHeader'
import Toast from '../components/POSPage/Toast'
import AnchoredPanel from '../components/common/AnchoredPanel'
import Delta from '../components/common/Delta'
import { clearBranchReportCache, fetchBranchReports, type BranchReport } from '../services/branchReportService'
import AddressNotice from '../components/AddressSelectPage/AddressNotice'
import BellButton from '../components/common/BellButton'
import { fetchIngredientStocks } from '../services/ingredientStockService'
import { comparisonCutoff, mergeableBranches, stockValues, sumReports, type ReportNumbers } from '../utils/branchReport'
import { computeAccessGate } from '../utils/subscriptionStatus'
import { calcRangeWithPrev, calcRangeWithLabel } from '../utils/rangeCalc'
import { ingredientLabel, normalizeSearchText } from '../utils/ingredients'
import { deltaPct } from '../utils/deltaPct'
import { dateStringVN } from '../utils/dateVN'
import { formatVND } from '../utils'
import { NAV_ICON_BTN } from '../constants/navStyles'
import type { Address, Row, UUID } from '../types/domain'

const margin = (profit: number, revenue: number) => revenue ? `${Math.round(profit / revenue * 100)}%` : '—'
const MARGIN_WARN_RATIO = 0.1 // biên lợi nhuận dưới 10% thì cảnh báo
const CASH_GAP_WARN = 10_000 // tiền lệch dưới mức này thì bỏ qua

// Trang tổng hợp chuỗi (mở từ thẻ tổng ở /addresses): số mọi chi nhánh còn gói, chỉ đọc.
export default function ChainPage() {
    const { isStaff } = useAuth()
    const { addresses, warehouseGroups, loading } = useAddress()
    const { subscriptionRowsMap } = useAddressStats()
    const { enabled: monetization, loading: flagLoading } = useMonetizationEnabled()
    const { toast, showError } = useToast()
    const d = useDateScope()
    const [bellOpen, setBellOpen] = useState(false)
    const [pendingKho, setPendingKho] = useState(0)
    const { start, end, prevStart, prevEnd } = calcRangeWithPrev(d.scope, d.offset, d.customRange)
    const startISO = dateStringVN(start)
    const endISO = dateStringVN(end) > d.todayISO ? d.todayISO : dateStringVN(end)
    const isDay = d.scope === 'day'
    const available = mergeableBranches(addresses, subscriptionRowsMap, monetization || flagLoading)
    // ?gop=id,id = chỉ tổng hợp các chi nhánh đã tick; không có / toàn id lạ = cả chuỗi.
    const [params, setParams] = useSearchParams()
    const picked = new Set(params.get('gop')?.split(',') ?? [])
    const subset = available.filter(a => picked.has(a.id))
    const branches = subset.length ? subset : available
    const pick = (chosen: UUID[]) => setParams(p => { if (chosen.length === available.length) p.delete('gop'); else p.set('gop', chosen.join(',')); return p }, { replace: true })
    const ids = branches.map(b => b.id)
    const idsKey = ids.join(',')

    const [retry, setRetry] = useState(0)
    const reload = () => { clearBranchReportCache(); setRetry(r => r + 1) }
    const restocked = useRef(false) // nhập kho từ chuông → đóng bảng thì tải lại số
    const closeBell = () => { setBellOpen(false); if (restocked.current) { restocked.current = false; reload() } }
    const key = `${idsKey}|${isDay}|${startISO}|${endISO}|${retry}`
    const [data, setData] = useState<{ key: string; reports: (BranchReport | null)[] } | null>(null)
    const [prev, setPrev] = useState<{ key: string; byId: Record<string, ReportNumbers> } | null>(null)
    const [done, setDone] = useState(0)
    useEffect(() => {
        if (!ids.length) return
        let stale = false
        setDone(0)
        // Kỳ trước (hôm qua / tuần trước / tháng trước) tải SAU để số kỳ này hiện sớm. Đầu kỳ hao hụt của nó là kỳ trước nữa.
        const before = d.scope === 'custom'
            ? { prevStart: new Date(2 * prevStart.getTime() - start.getTime()), prevEnd: new Date(prevStart.getTime() - 1) }
            : calcRangeWithPrev(d.scope, d.offset - 1)
        fetchBranchReports(ids, [isDay, start, end, prevStart, prevEnd], n => { if (!stale) setDone(n) })
            .then(async reports => {
                if (stale) return
                setData({ key, reports })
                const old = await fetchBranchReports(ids, [isDay, prevStart, prevEnd, before.prevStart, before.prevEnd, comparisonCutoff(start, prevStart, prevEnd)])
                if (!stale) setPrev({ key, byId: Object.fromEntries(ids.flatMap((id, i) => old[i] ? [[id, old[i]!.numbers]] : [])) })
            })
            .catch(e => { if (!stale) showError(e, 'Tải tổng hợp chuỗi') })
        return () => { stale = true }
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [key])

    // Tồn kho là số hiện tại, không theo kỳ đang chọn.
    const [stocks, setStocks] = useState<Record<string, Row[] | null>>({}) // null = chi nhánh tải lỗi
    useEffect(() => {
        let stale = false
        Promise.all(ids.map(async id => [id, await fetchIngredientStocks(id).catch(e => { if (!stale) showError(e, 'Tải tồn kho'); return null })] as const))
            .then(all => { if (!stale) setStocks(Object.fromEntries(all)) })
        return () => { stale = true }
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [idsKey, retry])

    if (isStaff) return <Navigate to="/addresses" replace />

    const ready = !!data && data.key === key
    const loaded = ready ? branches.flatMap((branch, i) => data.reports[i] ? [{ branch, report: data.reports[i]! }] : []) : []
    const failed = ready ? branches.filter((_, i) => !data.reports[i]) : []

    return (
        <div className="flex flex-col h-full max-w-lg mx-auto bg-bg">
            <Toast toast={toast} />
            <AddressNotice bell={{ open: bellOpen, onClose: closeBell, onCount: setPendingKho, onRestocked: () => { restocked.current = true } }} />
            <div className="shrink-0 flex items-center gap-2 px-4 pt-3 bg-surface">
                <Link to="/addresses" aria-label="Trở về" className={NAV_ICON_BTN}><ArrowLeft size={19} /></Link>
                <BranchPicker
                    label={branches.length === 1 ? branches[0].name : subset.length && subset.length < available.length ? `Gộp ${branches.length} chi nhánh` : `Chuỗi · ${branches.length} chi nhánh`}
                    options={available} selected={ids} onApply={pick}
                />
                <BellButton count={pendingKho} open={bellOpen} onClick={() => setBellOpen(true)} />
                <button type="button" aria-label="Tải lại" onClick={reload} className={NAV_ICON_BTN}><RotateCw size={17} /></button>
            </div>
            <HistoryHeader
                title="Tổng hợp"
                rangeLabel={calcRangeWithLabel(d.scope, d.offset, d.customRange).label}
                scope={d.scope}
                canGoForward={d.canGoForwardPeriod}
                onOffsetPrev={d.goOffsetPrev}
                onOffsetNext={d.goOffsetNext}
                rangeStartISO={startISO}
                rangeEndISO={dateStringVN(end)}
                dayInputValue={d.dayInputValue}
                todayISO={d.todayISO}
                canGoForwardDay={d.canGoForwardDay}
                onPrevDay={d.goPrevDay}
                onNextDay={d.goNextDay}
                customRange={d.customRange}
                onRangeChange={d.applyRange}
                onShiftRange={d.shiftRange}
                canShiftRangeForward={d.canShiftRangeForward}
                onPresetSelect={d.applyPreset}
            />
            <main className="flex-1 overflow-y-auto px-4 py-4 flex flex-col gap-4">
                {!branches.length ? (
                    <p className="text-center text-sm font-bold text-text-secondary">{loading ? 'Đang tải…' : 'Chưa có chi nhánh nào để tổng hợp'}</p>
                ) : !ready ? (
                    <p className="text-center text-sm font-bold text-text-secondary tabular-nums">Đang tải {done}/{branches.length} chi nhánh…</p>
                ) : !loaded.length ? (
                    <p className="text-center text-sm font-bold text-danger">Không tải được số liệu. Bấm nút tải lại để thử lại.</p>
                ) : (<>
                    {/* Đặt đầu trang: tổng bên dưới đang thiếu các quán này. */}
                    {!!failed.length && <p role="alert" className="rounded-[14px] bg-danger/10 border border-danger/40 p-3 text-sm font-bold text-danger">Chưa cộng vào tổng vì tải lỗi: {failed.map(b => b.name).join(', ')}</p>}
                    <Sections
                        loaded={loaded} failed={failed} prevById={prev?.key === key ? prev.byId : {}} isDay={isDay} stocks={stocks}
                        poolOf={Object.fromEntries(branches.map(b => {
                            const gid = b.warehouse_group_id
                            const members = gid ? addresses.filter(a => a.warehouse_group_id === gid) : []
                            const hubId = warehouseGroups.find(g => g.id === gid)?.hub_address_id
                            const hub = members.find(a => a.id === hubId)
                            return [b.id, members.length > 1 ? { id: gid!, name: hub ? `Kho tổng · ${hub.name}` : 'Kho chung' } : null]
                        }))}
                        expiring={branches.filter(b => monetization && computeAccessGate(subscriptionRowsMap[b.id]) === 'remind')}
                    />
                </>)}
            </main>
        </div>
    )
}

// Ô địa chỉ (cùng kiểu AddressSwitcher trên thanh POS), nhưng luôn là chọn nhiều và không đổi địa chỉ đang làm việc.
function BranchPicker({ label, options, selected, onApply }: { label: string; options: Address[]; selected: UUID[]; onApply: (ids: UUID[]) => void }) {
    const [draft, setDraft] = useState<UUID[] | null>(null) // null = đang đóng
    const [q, setQ] = useState('')
    const shown = options.filter(a => normalizeSearchText(a.name).includes(normalizeSearchText(q.trim())))
    return (
        <>
            <button type="button" data-branch-picker onClick={() => { setQ(''); setDraft(selected) }} className="min-w-0 flex-1 h-10 px-3 flex items-center gap-2 rounded-[14px] bg-bg border border-border/60 active:bg-border/20 focus:outline-none focus-visible:ring-2 focus-visible:ring-primary/40">
                <span className="flex-1 min-w-0 truncate text-left text-[13px] font-black uppercase tracking-wide text-success">{label}</span>
                <ChevronDown size={14} strokeWidth={3} className="shrink-0 text-text-secondary" />
            </button>
            {draft && (
                <AnchoredPanel anchor="[data-branch-picker]" width={512} maxVh={80} onClose={() => setDraft(null)}>
                    <div className="shrink-0 flex items-center gap-2 p-3 border-b border-border/60">
                        <label className="flex-1 min-w-0 flex items-center gap-2 h-10 px-3 rounded-[14px] bg-bg border border-border/60">
                            <Search size={15} className="shrink-0 text-text-secondary" />
                            <input value={q} onChange={e => setQ(e.target.value)} placeholder="Tìm địa chỉ" className="flex-1 min-w-0 bg-transparent text-[14px] font-bold text-text placeholder:text-text-dim focus:outline-none" />
                        </label>
                        <button type="button" onClick={() => setDraft(draft.length === options.length ? [] : options.map(a => a.id))} className="h-10 px-3 shrink-0 rounded-[14px] bg-bg border border-border/60 text-[13px] font-black uppercase text-text-secondary active:bg-border/20">
                            {draft.length === options.length ? 'Bỏ chọn' : 'Tất cả'}
                        </button>
                    </div>
                    <div className="min-h-0 overflow-y-auto p-3 flex flex-col gap-1.5">
                        {shown.map(a => {
                            const on = draft.includes(a.id)
                            return (
                                <button key={a.id} type="button" aria-pressed={on} onClick={() => setDraft(on ? draft.filter(x => x !== a.id) : [...draft, a.id])} className={`flex items-center gap-2 px-3 py-3 rounded-[14px] border text-left ${on ? 'bg-success/10 border-success/40' : 'bg-bg border-border/60'}`}>
                                    <span className="flex-1 min-w-0 truncate text-[14px] font-black uppercase tracking-wide text-text">{a.name}</span>
                                    {on && <Check size={16} strokeWidth={3} className="shrink-0 text-success" />}
                                </button>
                            )
                        })}
                        {!shown.length && <span className="py-6 text-center text-[13px] font-bold text-text-secondary">Không có địa chỉ nào khớp</span>}
                    </div>
                    <div className="shrink-0 flex p-3 border-t border-border/60">
                        <button type="button" disabled={!draft.length} onClick={() => { onApply(draft); setDraft(null) }} className="flex-1 h-10 rounded-[14px] bg-primary text-white text-[13px] font-black disabled:opacity-40">
                            Xem {draft.length} chi nhánh
                        </button>
                    </div>
                </AnchoredPanel>
            )}
        </>
    )
}

function Sections({ loaded, failed, prevById, isDay, stocks, poolOf, expiring }: {
    loaded: { branch: Address; report: BranchReport }[]
    failed: Address[]; expiring: Address[]
    prevById: Record<string, ReportNumbers>; isDay: boolean
    stocks: Record<string, Row[] | null>
    poolOf: Record<string, { id: UUID; name: string } | null>
}) {
    const n = sumReports(loaded.map(l => l.report.numbers))
    const ranked = [...loaded].sort((a, b) => b.report.numbers.totalRevenue - a.report.numbers.totalRevenue)
    // Tổng kỳ trước chỉ có nghĩa khi đủ mọi chi nhánh ở cả hai kỳ; thiếu một quán thì % lệch → ẩn.
    const olds = loaded.flatMap(l => prevById[l.branch.id] ?? [])
    const prev = !failed.length && olds.length === loaded.length ? sumReports(olds) : undefined

    const [byIngredient, setByIngredient] = useState(false)
    // Tồn kho: đợi đủ mọi chi nhánh mới hiện, tránh tổng nhảy dần.
    const places = loaded.every(l => stocks[l.branch.id] !== undefined)
        ? stockValues(loaded.flatMap(({ branch, report }) => stocks[branch.id] ? [{ name: branch.name, pool: poolOf[branch.id], configs: report.configs, stocks: stocks[branch.id]! }] : []))
        : null
    const noStock = loaded.filter(l => stocks[l.branch.id] === null).map(l => l.branch.name)
    const stockTotal = places?.reduce((s, p) => s + p.value, 0)
    const ingredientCount = new Set(loaded.flatMap(l => l.report.configs.map(c => c.ingredient))).size

    const lossRows = byIngredient
        ? n.lossByIngredient.slice(0, 5).map(l => ({ key: l.ingredient, label: ingredientLabel(l.ingredient), value: l.value }))
        : loaded.filter(l => l.report.numbers.lossValue > 0).sort((a, b) => b.report.numbers.lossValue - a.report.numbers.lossValue)
            .map(({ branch, report }) => ({ key: branch.id, label: branch.name, value: report.numbers.lossValue }))

    // Chỉ liệt kê việc cần xử lý, nặng nhất lên đầu; nhóm trống thì ẩn. Lệch tiền = Thực thu − doanh thu như trang Báo cáo
    // (ngày chưa chốt thì chưa so).
    const unclosed = loaded.filter(l => isDay && !!l.report.numbers.totalCups && !l.report.cashEntered)
    const idle = loaded.filter(l => !l.report.numbers.totalCups)
    const sold = loaded.filter(l => l.report.numbers.totalCups)
    const gaps = sold.filter(l => !unclosed.includes(l))
        .map(l => ({ name: l.branch.name, diff: Math.round(l.report.numbers.cashGap) }))
        .filter(g => Math.abs(g.diff) >= CASH_GAP_WARN)
        .sort((a, b) => a.diff - b.diff)
    const groups = [
        {
            title: 'Lệch tiền', Icon: Wallet, color: 'text-warning',
            rows: gaps.map(g => ({ name: g.name, text: `${g.diff > 0 ? 'Dư' : 'Thiếu'} ${formatVND(Math.abs(g.diff))}`, tone: g.diff > 0 ? 'text-warning' : 'text-danger' })),
        },
        {
            title: 'Lợi nhuận thấp', Icon: CircleAlert, color: 'text-danger',
            rows: sold.filter(({ report: { numbers: r } }) => r.netProfit < r.totalRevenue * MARGIN_WARN_RATIO)
                .sort((a, b) => a.report.numbers.netProfit - b.report.numbers.netProfit)
                .map(({ branch, report: { numbers: r } }) => ({ name: branch.name, text: r.netProfit < 0 ? `Lỗ ${formatVND(-r.netProfit)}` : `Biên LN ${margin(r.netProfit, r.totalRevenue)}`, tone: 'text-danger' })),
        },
        { title: 'Chưa nhập thực thu', Icon: Clock, color: 'text-text-secondary', rows: unclosed.map(l => ({ name: l.branch.name, text: '', tone: undefined })) },
        { title: 'Không hoạt động', Icon: CircleSlash, color: 'text-text-secondary', rows: idle.map(l => ({ name: l.branch.name, text: '', tone: undefined })) },
    ].filter(g => g.rows.length)
    const notes = [
        ...expiring.map(b => ({ name: b.name, text: 'Gói sắp / vừa hết hạn' })),
    ]

    return (
        <>
            <Section title="Tổng quan toàn chuỗi">
                <Summary cur={n} old={prev} />
                <details open className="group mt-1">
                    {/* Nút thu gọn nằm ngay trên đường kẻ. */}
                    <summary aria-label={`Thu gọn / mở rộng ${ranked.length} chi nhánh`} className="flex items-center gap-2 py-1 cursor-pointer list-none [&::-webkit-details-marker]:hidden before:flex-1 before:h-px before:bg-border/60 after:flex-1 after:h-px after:bg-border/60">
                        <span className="w-7 h-7 flex items-center justify-center rounded-full border border-border/60 bg-bg text-text-secondary">
                            <ChevronDown size={16} className="transition-transform group-open:rotate-180" aria-hidden />
                        </span>
                    </summary>
                    <div className="flex flex-col gap-2 pt-1">
                        {ranked.map(({ branch, report }) => {
                            const old = prevById[branch.id]
                            return (
                                <details key={branch.id} className="group/branch rounded-[14px] bg-bg border border-border/60">
                                    <summary className="flex items-center gap-2 px-3 min-h-11 py-2 cursor-pointer list-none [&::-webkit-details-marker]:hidden">
                                        <span className="flex-1 min-w-0 text-[13px] font-bold text-text">{branch.name}</span>
                                        {/* Đang thu gọn: chỉ doanh thu; mở ra thì đủ 4 dòng nên ẩn đi. */}
                                        <span className="shrink-0 flex items-baseline gap-1.5 text-sm text-text tabular-nums group-open/branch:hidden">
                                            {formatVND(report.numbers.totalRevenue)}
                                            <Delta pct={old ? deltaPct(report.numbers.totalRevenue, old.totalRevenue) : null} title="So với kỳ trước" />
                                        </span>
                                        <ChevronDown size={16} className="shrink-0 text-text-secondary transition-transform group-open/branch:rotate-180" aria-hidden />
                                    </summary>
                                    <div className="px-3 pt-2 pb-3 border-t border-border/40 flex flex-col gap-1.5">
                                        <Summary cur={report.numbers} old={old} />
                                    </div>
                                </details>
                            )
                        })}
                    </div>
                </details>
            </Section>

            <Section title="Dòng tiền & Lợi nhuận">
                <CashBook n={n} />
            </Section>

            <Section title="Kho & Nguyên vật liệu">
                <Panel head={
                    <div className="grid grid-cols-2">
                        <div className="p-3 flex flex-col">
                            <span className="text-[12px] text-text-secondary">Nguyên vật liệu</span>
                            <span className="text-base font-black text-text tabular-nums">{ingredientCount.toLocaleString('vi-VN')} mã</span>
                        </div>
                        <div className="p-3 border-l border-border/60 flex flex-col text-right">
                            <span className="text-[12px] text-text-secondary">Tổng giá trị</span>
                            <span className="text-base font-black text-text tabular-nums">{stockTotal === undefined ? 'Đang tải…' : formatVND(stockTotal)}</span>
                        </div>
                    </div>
                }>
                    {places?.map((p, i) => <Line key={i} label={p.name} value={formatVND(p.value)} />)}
                    {!!noStock.length && <p className="text-sm text-danger">Chưa tính vì tải lỗi: {noStock.join(', ')}</p>}
                </Panel>
                <Panel head={
                    <div className="p-3 flex items-center justify-between gap-3">
                        {/* Một nút: ghi kiểu đang xem, bấm là nhảy qua kiểu còn lại. */}
                        <button type="button" onClick={() => setByIngredient(v => !v)} className="shrink-0 h-7 px-2.5 flex items-center gap-1 rounded-[10px] bg-surface border border-border/60 text-[11px] font-black uppercase text-text-secondary active:bg-border/20">
                            {byIngredient ? 'Nguyên liệu' : 'Chi nhánh'}
                            <ArrowLeftRight size={12} aria-hidden />
                        </button>
                        <div className="min-w-0 flex flex-col items-end">
                            <span className="text-[12px] text-text-secondary">Tổng giá trị hao hụt</span>
                            <span className="text-base font-black text-text tabular-nums">{formatVND(n.lossValue)}</span>
                        </div>
                    </div>
                }>
                    {lossRows.map(r => <Line key={r.key} label={r.label} value={formatVND(r.value)} />)}
                    {!lossRows.length && <p className="text-sm text-text-secondary">Không có hao hụt</p>}
                </Panel>
            </Section>

            <Section title="Vấn đề cần quan tâm">
                {groups.map(({ title, Icon, color, rows }) => (
                    <div key={title} className="rounded-[14px] bg-bg border border-border/60 p-3 flex flex-col gap-1.5">
                        <div className="flex items-center gap-2 pb-1.5 border-b border-border/40">
                            <Icon size={16} className={`shrink-0 ${color}`} aria-hidden />
                            <h3 className="flex-1 min-w-0 text-[13px] font-black text-text">{title}</h3>
                            <span className="shrink-0 text-[12px] text-text-secondary tabular-nums">{rows.length} quán</span>
                        </div>
                        {rows.map((r, i) => <Line key={i} label={r.name} value={r.text} tone={r.tone} />)}
                    </div>
                ))}
                {notes.map((a, i) => <Line key={i} label={a.name} value={a.text} />)}
                {!groups.length && !notes.length && <p className="text-sm text-text-secondary">Không có vấn đề nào</p>}
            </Section>
        </>
    )
}

// 4 dòng Bán / Doanh thu / Lợi nhuận / Biên LN kèm so kỳ trước — dùng cho cả chuỗi lẫn từng chi nhánh.
function Summary({ cur, old }: { cur: ReportNumbers; old?: ReportNumbers }) {
    const delta = (now: number, before: number | undefined) => <Delta pct={before === undefined ? null : deltaPct(now, before)} title="So với kỳ trước" />
    // Biên LN so bằng chênh lệch điểm %, không phải % của %.
    const points = old?.totalRevenue && cur.totalRevenue ? Math.round((cur.netProfit / cur.totalRevenue - old.netProfit / old.totalRevenue) * 100) : null
    return (
        <>
            <Line label="Bán" value={`${cur.totalCups.toLocaleString('vi-VN')} ly`} extra={delta(cur.totalCups, old?.totalCups)} />
            <Line label="Doanh thu" value={formatVND(cur.totalRevenue)} extra={delta(cur.totalRevenue, old?.totalRevenue)} />
            <Line label="Lợi nhuận" value={formatVND(cur.netProfit)} extra={delta(cur.netProfit, old?.netProfit)} />
            <Line label="Biên lợi nhuận" value={margin(cur.netProfit, cur.totalRevenue)} extra={<Delta pct={points} title="Chênh lệch điểm % so với kỳ trước" />} />
        </>
    )
}

// Sổ quỹ của kỳ: thu − chi = còn lại, tách tiền mặt / chuyển khoản. Còn lại = đúng Thực nhận trang Báo cáo
// (tiền chi trong ca đã rút khỏi két trước khi đếm nên tính vào cả thu lẫn chi tiền mặt).
function CashBook({ n }: { n: ReportNumbers }) {
    const cashIn = n.actualTotal - n.actualTransfer
    const cashLeft = n.takeHome - n.takeHomeTransfer
    const books = [
        { title: 'Tiền mặt', income: cashIn, out: cashIn - cashLeft, left: cashLeft },
        { title: 'Chuyển khoản', income: n.actualTransfer, out: n.actualTransfer - n.takeHomeTransfer, left: n.takeHomeTransfer },
    ]
    const signed = (v: number, sign: '+' | '-') => v ? `${sign}${formatVND(v)}` : formatVND(0)
    const row = (label: string, value: string, color: string) => (
        <div className="flex flex-col">
            <span className="text-[12px] text-text-secondary">{label}</span>
            <span className={`text-sm font-bold tabular-nums ${color}`}>{value}</span>
        </div>
    )
    return (
        <>
            <div className="grid grid-cols-2 gap-2">
                {books.map(b => (
                    <div key={b.title} className="rounded-[14px] bg-bg border border-border/60 p-3 flex flex-col gap-1.5 last:text-right">
                        <h3 className="text-[13px] font-black text-text pb-1.5 border-b border-border/40">{b.title}</h3>
                        {row('Thu vào', signed(b.income, '+'), 'text-success')}
                        {row('Chi ra', signed(b.out, '-'), 'text-danger')}
                        <div className="pt-1.5 border-t border-border/40">{row('Còn lại', formatVND(b.left), b.left < 0 ? 'text-danger' : 'text-text')}</div>
                    </div>
                ))}
            </div>
            <div className="rounded-[14px] bg-bg border border-border/60 p-3 flex flex-col gap-1.5">
                <Line label="Tổng thu" value={signed(n.actualTotal, '+')} />
                <Line label="Tổng chi" value={signed(n.actualTotal - n.takeHome, '-')} />
                <div className="pt-2 border-t border-border/40 flex items-baseline justify-between gap-3">
                    <span className="text-sm font-black uppercase text-text">Còn lại</span>
                    <span className={`text-xl font-black tabular-nums ${n.takeHome < 0 ? 'text-danger' : 'text-success'}`}>{formatVND(n.takeHome)}</span>
                </div>
            </div>
        </>
    )
}

function Section({ title, children }: { title: string; children: ReactNode }) {
    return (
        <section className="bg-surface rounded-[20px] border border-border/60 p-4 flex flex-col gap-1.5">
            <h2 className="text-sm font-black uppercase tracking-wide text-text pb-2.5 mb-1 border-b border-border/60">{title}</h2>
            {children}
        </section>
    )
}

// Phần trên là số tổng, dưới đường kẻ là chi tiết.
function Panel({ head, children }: { head: ReactNode; children: ReactNode }) {
    return (
        <div className="rounded-[14px] bg-bg border border-border/60 flex flex-col">
            {head}
            <div className="p-3 border-t border-border/60 flex flex-col gap-1.5">{children}</div>
        </div>
    )
}

function Line({ label, value, extra, tone = 'text-text' }: { label: string; value: string; extra?: ReactNode; tone?: string }) {
    return (
        <div className="flex items-baseline justify-between gap-3 text-sm">
            <span className="min-w-0 text-text-secondary">{label}</span>
            <span className={`shrink-0 flex items-baseline gap-1.5 tabular-nums ${tone}`}>{value}{extra}</span>
        </div>
    )
}
