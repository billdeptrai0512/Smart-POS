import { memo, useState, useRef } from 'react'
import { ChevronDown } from 'lucide-react'
import { formatVND } from '../../utils'
import { STORAGE_KEYS } from '../../constants/storageKeys'
import { useClickOutside } from '../../hooks/useClickOutside'
import CupsRevenueSummary from '../common/CupsRevenueSummary'
import type { Row } from '../../types/domain'

/** 1 cột giờ của biểu đồ doanh thu (do DailyReportPage dựng). */
export interface HourBucket { hour: string; hourRevenue: number; items?: { qty: number; name: string }[]; cups?: number }
// Số ly in trên đầu cột: bucket tự khai (đã loại món không tính ly) hoặc tổng số lượng các món của cột.
const bucketCups = (d: HourBucket) => d.cups ?? (d.items || []).reduce((s, i) => s + i.qty, 0)
interface ProductStat { qty: number; revenue: number; variants?: Record<string, number> }

interface Props {
    totalCups: number
    products: Row[]
    soldProducts: Set<string>
    totalRevenue: number
    productStats?: Record<string, ProductStat>
    lineChartData: HourBucket[]
    showChart?: boolean
    className?: string
}

// memo: parent (DailyReportPage) re-renders on every cash/inventory keystroke;
// all props here come from page-level useMemo / stable setters, so memo lets the
// chart subtree bail out instead of re-rendering per keystroke.
function SalesCard({
    totalCups,
    products,
    soldProducts,
    totalRevenue,
    productStats,
    lineChartData,
    showChart = true,
    className = '',
}: Props) {
    const [open, setOpen] = useState(() => localStorage.getItem(STORAGE_KEYS.SALES_CARD_COLLAPSED) !== '1')
    const toggleOpen = () => {
        const next = !open
        setOpen(next)
        localStorage.setItem(STORAGE_KEYS.SALES_CARD_COLLAPSED, next ? '0' : '1')
    }
    const [expandedId, setExpandedId] = useState<string | null>(null)
    const [showAllProducts, setShowAllProducts] = useState(false)
    // Bấm cột để chọn/bỏ chọn; chọn nhiều cột thì tooltip cộng dồn. Bấm chỗ khác để bỏ hết.
    // Thứ tự = thứ tự bấm; cột bấm sau cùng là chỗ neo tooltip.
    const [selected, setSelected] = useState<number[]>([])
    const wrapperRef = useRef<HTMLDivElement>(null)

    useClickOutside(wrapperRef, () => setSelected([]))
    // Đổi dữ liệu (lọc khung giờ, đơn mới) thì chỉ số cột cũ vô nghĩa → bỏ chọn.
    const [prevData, setPrevData] = useState(lineChartData)
    if (prevData !== lineChartData) { setPrevData(lineChartData); setSelected([]) }

    const peakRevenue = lineChartData.length > 0 ? Math.max(...lineChartData.map(d => d.hourRevenue)) : 0
    const barPct = (d: HourBucket) => (peakRevenue ? (d.hourRevenue / peakRevenue) * 100 : 0)
    const anchorIdx = selected.length ? selected[selected.length - 1] : null
    const active = anchorIdx == null ? null : (() => {
        const picked = [...selected].sort((a, b) => a - b).map(i => lineChartData[i])
        const items: Record<string, number> = {}
        for (const d of picked) for (const it of d.items || []) items[it.name] = (items[it.name] || 0) + it.qty
        return {
            label: picked.length > 3 ? `${picked.length} khung` : picked.map(d => d.hour).join(' + '),
            revenue: picked.reduce((sum, d) => sum + d.hourRevenue, 0),
            cups: picked.reduce((sum, d) => sum + bucketCups(d), 0),
            items: Object.entries(items).map(([name, qty]) => ({ name, qty })).sort((a, b) => b.qty - a.qty),
            pct: barPct(lineChartData[anchorIdx]),
            pos: ((anchorIdx + 0.5) / lineChartData.length) * 100,
        }
    })()
    // Nhiều cột (theo giờ ~17) thì nhãn "x ly" trên đầu cột đè nhau → chỉ giữ ở cột cao nhất & cột đang chọn.
    const crowded = lineChartData.length > 12

    const rankedProducts = Object.entries(productStats || {})
        .filter(([id]) => soldProducts.has(id))
        .sort((a, b) => b[1].revenue - a[1].revenue)
        .map(([id, stats]) => ({ id, name: products.find(p => p.id === id)?.name || '', ...stats }))

    return (
        <div data-guide="sales-card" className={`bg-surface rounded-[24px] p-5 shadow-sm border border-border/60 flex flex-col gap-4 ${className}`}>
            <button
                type="button"
                onClick={toggleOpen}
                aria-expanded={open}
                aria-label={open ? 'Thu gọn' : 'Mở rộng'}
                className="flex items-center gap-2 w-full text-left"
            >
                <div className="flex-1 min-w-0"><CupsRevenueSummary cups={totalCups} revenue={totalRevenue} /></div>
                <ChevronDown size={16} className={`shrink-0 text-text-secondary transition-transform ${open ? 'rotate-180' : ''}`} />
            </button>

            {open && rankedProducts.length > 0 && (<>
                <div className="h-[1px] bg-border/30 -mx-1" />
                <div>
                    <div className="flex items-center justify-between mb-2">
                        <h3 className="text-[11px] font-black uppercase text-text-secondary tracking-widest">Trong đó</h3>
                        {rankedProducts.length > 3 && (
                            <button
                                type="button"
                                onClick={() => setShowAllProducts(v => !v)}
                                aria-label={showAllProducts ? 'Thu gọn' : 'Xem thêm'}
                                className="text-text-secondary hover:text-primary transition-colors"
                            >
                                <ChevronDown size={16} className={`transition-transform ${showAllProducts ? 'rotate-180' : ''}`} />
                            </button>
                        )}
                    </div>
                    <div className="flex flex-col gap-1">
                        {(showAllProducts ? rankedProducts : rankedProducts.slice(0, 3)).map((p) => {
                            const isExpanded = expandedId === p.id
                            // >1 check, not >0: a single-variant product (everything bucketed
                            // under 'Thường') would just repeat the qty already shown above.
                            const variants = p.variants && Object.keys(p.variants).length > 1
                                ? Object.entries(p.variants).sort((a, b) => {
                                    if (a[0] === 'Thường') return -1
                                    if (b[0] === 'Thường') return 1
                                    return b[1] - a[1]
                                })
                                : []
                            return (
                                <button
                                    key={p.id}
                                    type="button"
                                    onClick={() => setExpandedId(isExpanded ? null : p.id)}
                                    className="flex flex-col text-left rounded-lg -mx-1 px-1 py-1"
                                >
                                    <div className="flex items-center justify-between">
                                        <span className="text-[12px] font-bold truncate text-text">
                                            {p.name} <span className="text-text-secondary font-medium">x {p.qty} ly</span>
                                        </span>
                                        <span className="text-[13px] font-black text-primary tabular-nums shrink-0 ml-2">{formatVND(p.revenue)}</span>
                                    </div>
                                    {isExpanded && variants.length > 0 && (
                                        <div className="flex flex-col gap-0.5">
                                            {variants.map(([label, qty]) => (
                                                <span key={label} className="text-[11px] text-text-secondary tabular-nums">
                                                    <span className="text-[8px] leading-none text-text-dim">●</span> <span className="font-black text-text">{label}</span>: {qty} ly
                                                </span>
                                            ))}
                                        </div>
                                    )}
                                </button>
                            )
                        })}
                    </div>
                </div>
            </>)}

            {/* Revenue chart — hidden on range scopes (bar chart shown separately) */}
            {open && showChart && (<>
            <div>
                {lineChartData.length > 0 ? (
                    <div
                        className="w-full h-[200px] relative flex flex-col pt-5"
                        ref={wrapperRef}
                        onClick={() => setSelected([])}
                    >
                        <div className="relative flex-1 flex">
                            {[0, 25, 50, 75].map(p => (
                                <div key={p} className="absolute inset-x-0 border-t border-dashed border-[#44403c]" style={{ top: `${p}%` }} />
                            ))}
                            {active && (
                                // Luôn nằm trên đỉnh cột (đặt dưới/đè sẽ che các cột khác). Danh sách món cao tối đa 120px rồi cuộn
                                // trong tooltip → tổng ~180px, vừa chỗ phía trên biểu đồ kể cả cột cao nhất.
                                // left p% + translateX(-p%) giữ tooltip trong 2 mép ở mọi bề rộng mà không cần đo.
                                <div
                                    className="absolute z-50 w-max min-w-[140px] max-w-[220px]"
                                    onClick={e => e.stopPropagation()} // cuộn/bấm trong tooltip không đóng nó
                                    style={{ left: `${active.pos}%`, bottom: `calc(${active.pct}% + 14px)`, transform: `translateX(-${active.pos}%)` }}
                                >
                                    <div className="bg-[#1c1917] border border-[#44403c] rounded-[14px] px-3 py-2.5 shadow-xl">
                                        <div className="flex items-center justify-between gap-3 pb-2 mb-2 border-b border-[#44403c]">
                                            <span className="text-[11px] font-black text-warning uppercase tracking-wider">{active.label}{active.cups > 0 && ` · ${active.cups} ly`}</span>
                                            <span className="text-[11px] font-black text-warning">+{formatVND(active.revenue)}</span>
                                        </div>
                                        {!active.items.length ? (
                                            <span className="text-[12px] text-[#a8a29e]">Không có đơn</span>
                                        ) : (
                                            <div className="flex flex-col gap-1 max-h-[120px] overflow-y-auto overscroll-contain pr-1">
                                                {active.items.map((item, i) => (
                                                    <span key={i} className="text-[12px] text-[#fafaf9] font-medium leading-snug">
                                                        {item.qty} {item.name}
                                                    </span>
                                                ))}
                                            </div>
                                        )}
                                    </div>
                                </div>
                            )}
                            {lineChartData.map((d, i) => {
                                const isPeak = peakRevenue > 0 && d.hourRevenue === peakRevenue
                                const isSel = selected.includes(i)
                                return (
                                    <div
                                        key={d.hour}
                                        className="flex-1 flex items-end justify-center cursor-pointer"
                                        onClick={(e) => { e.stopPropagation(); setSelected(cur => cur.includes(i) ? cur.filter(x => x !== i) : [...cur, i]) }}
                                    >
                                        <div
                                            className={`relative w-[90%] rounded-[4px] ${isSel || (isPeak && !selected.length) ? 'bg-[#f59e0b]' : 'bg-[#57534e]'}`}
                                            style={{ height: `max(${barPct(d)}%, 1px)` }}
                                        >
                                            {bucketCups(d) > 0 && (!crowded || isPeak || isSel) && (
                                                <span className={`absolute bottom-full left-1/2 -translate-x-1/2 mb-1 text-[10px] font-black whitespace-nowrap ${isPeak ? 'text-[#f59e0b]' : 'text-[#a8a29e]'}`}>{bucketCups(d)} ly</span>
                                            )}
                                        </div>
                                    </div>
                                )
                            })}
                        </div>
                        <div className="flex pt-2.5">
                            {lineChartData.map((d, i) => (
                                // ponytail: >12 cột thì chỉ ghi nhãn cách 1 để khỏi đè nhau trên màn hẹp.
                                <span key={d.hour} className="flex-1 text-center text-[10px] text-[#a8a29e] whitespace-nowrap">
                                    {lineChartData.length <= 12 || i % 2 === 0 ? d.hour : ''}
                                </span>
                            ))}
                        </div>
                    </div>
                ) : (
                    <div className="text-center text-text-secondary text-[12px] py-4 bg-surface-light rounded-xl border border-border/40">
                        Chưa có dòng tiền trong ngày
                    </div>
                )}
            </div>
            </>)}
        </div>
    )
}

export default memo(SalesCard)
