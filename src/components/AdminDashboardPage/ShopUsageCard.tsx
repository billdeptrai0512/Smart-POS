import { useState } from 'react'
import { ChevronRight } from 'lucide-react'
import { agoText, planText } from '../../utils/shopUsage'
import ZaloButton from '../common/ZaloButton'
import type { ShopUsage, UsageKey } from '../../services/adminDashboardService'

const GROUPS: { key: UsageKey; label: string; stroke: string; dot: string }[] = [
    { key: 'full', label: 'Dùng đủ tính năng', stroke: 'stroke-success', dot: 'bg-success' },
    { key: 'no_cash', label: 'Không lưu thực thu', stroke: 'stroke-warning', dot: 'bg-warning' },
    { key: 'no_count', label: 'Không kiểm kê', stroke: 'stroke-info', dot: 'bg-info' },
    { key: 'sell_only', label: 'Chỉ bán đơn', stroke: 'stroke-danger', dot: 'bg-danger' },
    { key: 'stopped', label: 'Không có đơn', stroke: 'stroke-text-dim', dot: 'bg-text-dim' },
]

// Mỗi quán nằm đúng 1 nhóm theo 7 ngày qua (admin_shop_usage). Bấm một nhóm để xem tên quán.
export default function ShopUsageCard({ groups }: { groups: ShopUsage['groups'] }) {
    const [open, setOpen] = useState<UsageKey | null>(null)
    const now = new Date()
    const rows = GROUPS.map((g) => ({ ...g, shops: groups[g.key] ?? [] }))
    const total = rows.reduce((n, r) => n + r.shops.length, 0)
    const before = (i: number) => rows.slice(0, i).reduce((n, r) => n + r.shops.length, 0)

    return (
        <div className="bg-surface border border-border/60 rounded-[20px] p-4">
            <div className="flex items-baseline justify-between gap-2 pb-3 border-b border-border/60">
                <h3 className="text-[12px] font-black uppercase tracking-wide text-text-secondary">Cách dùng của quán</h3>
                <span className="text-[11px] font-medium text-text-dim">7 ngày qua</span>
            </div>
            <div className="flex items-center gap-4 pt-4">
                <div className="relative shrink-0 w-28 h-28 lg:w-36 lg:h-36">
                    {/* pathLength = tổng số quán → mỗi cung dài đúng bằng số quán của nhóm. */}
                    <svg viewBox="0 0 36 36" className="w-full h-full -rotate-90" aria-hidden="true">
                        <circle cx="18" cy="18" r="15" fill="none" strokeWidth="5" className="stroke-surface-light" />
                        {rows.map((r, i) => r.shops.length > 0 && (
                            <circle key={r.key} cx="18" cy="18" r="15" fill="none" strokeWidth="5" pathLength={total}
                                strokeDasharray={`${r.shops.length} ${total - r.shops.length}`} strokeDashoffset={-before(i)} className={r.stroke} />
                        ))}
                    </svg>
                    <div className="absolute inset-0 flex flex-col items-center justify-center">
                        <span className="text-[24px] font-black leading-none tabular-nums text-text">{total}</span>
                        <span className="text-[11px] font-bold text-text-secondary">quán</span>
                    </div>
                </div>
                <div className="flex-1 min-w-0">
                    {rows.map((r) => (
                        <button key={r.key} disabled={r.shops.length === 0} onClick={() => setOpen(open === r.key ? null : r.key)} aria-expanded={open === r.key}
                            className="w-full py-1.5 flex items-center gap-2 text-left text-[12px] disabled:opacity-40">
                            <i className={`shrink-0 w-2.5 h-2.5 rounded-full ${r.dot}`} />
                            <span className="flex-1 min-w-0 truncate font-bold text-text">{r.label}</span>
                            <span className="text-[14px] font-black tabular-nums text-text">{r.shops.length}</span>
                            <ChevronRight size={14} className={`shrink-0 text-text-dim transition-transform ${open === r.key ? 'rotate-90' : ''}`} />
                        </button>
                    ))}
                </div>
            </div>
            {open && (
                <ul className="mt-3 border-t border-border/40">
                    {(groups[open] ?? []).map((s, i) => (
                        <li key={i} className="py-2.5 border-b border-border/40 last:border-0 last:pb-0">
                            <div className="flex items-center gap-2">
                                <span className="flex-1 min-w-0 truncate text-[13px] font-bold text-text">{s.name}{s.group && <span className="font-medium text-text-dim"> · kho chung {s.group}</span>}</span>
                                <ZaloButton phone={s.phone} />
                            </div>
                            <p className="mt-0.5 text-[11px] text-text-secondary">{planText(s, now)}</p>
                            {s.last_order !== undefined && (
                                <dl className="mt-2 grid grid-cols-3 gap-2 text-[11px]">
                                    {([['Bán đơn', s.last_order], ['Lưu thực thu', s.last_cash], ['Kiểm kê', s.last_count]] as const).map(([label, at]) => (
                                        <div key={label}>
                                            <dt className="text-text-dim">{label}</dt>
                                            {/* Cùng mốc 7 ngày với cách chia nhóm của server. */}
                                            <dd className={`font-bold ${at && now.getTime() - Date.parse(at) < 7 * 86_400_000 ? 'text-success' : 'text-danger'}`}>{agoText(at, now)}</dd>
                                        </div>
                                    ))}
                                </dl>
                            )}
                        </li>
                    ))}
                </ul>
            )}
        </div>
    )
}
