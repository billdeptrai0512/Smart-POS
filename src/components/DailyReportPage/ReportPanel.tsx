import { useContext, useState, type ReactNode, type Ref } from 'react'
import { ExternalLink } from 'lucide-react'
import { formatVND } from '../../utils'
import { BranchSplit } from './branchSplit'

interface PanelProps {
    title: string
    /** Chú thích nhỏ bên phải tiêu đề (vd giờ nhập). */
    subtitle?: ReactNode
    /** Dòng tổng cuối panel, sau một vạch kẻ. */
    total?: { label: string; value: ReactNode; className: string; k?: string }
    className?: string
    panelRef?: Ref<HTMLDivElement>
    children: ReactNode
}

// Khung panel của báo cáo (Thực thu / Thực chi / Thực nhận / các thẻ Doanh thu, Giá vốn…): tiêu đề, nội dung, vạch, dòng tổng.
export function ReportPanel({ title, subtitle, total, className = '', panelRef, children }: PanelProps) {
    return (
        <div ref={panelRef} data-panel={title} className={`w-full bg-surface rounded-[24px] p-5 shadow-sm border border-border/60 flex flex-col justify-center relative overflow-hidden group ${className}`}>
            <div className="flex items-center justify-between gap-2 pl-1 pb-3 mb-4 border-b border-border/60">
                <h3 className="text-[14px] font-black text-text/90 uppercase tracking-wider">{title}</h3>
                {subtitle && <span className="inline-flex items-center gap-1 rounded-full border border-primary/20 bg-primary/[0.075] px-2 py-0.5 text-[11px] font-bold text-primary/75">{subtitle}</span>}
            </div>
            {children}
            {total && (
                <>
                    <div className="w-full h-[1px] bg-border/60 rounded-full my-3" />
                    <div className="flex justify-between items-center mt-1 pl-1">
                        <span className="text-[13px] font-black text-text uppercase tracking-wide leading-none">{total.label}</span>
                        <span className={`text-[14px] font-black tabular-nums leading-none ${total.className}`}>{total.value}</span>
                    </div>
                    {total.k && <BranchTotals k={total.k} />}
                </>
            )}
        </div>
    )
}

export function PanelRow({ label, value, valueClassName = 'text-text' }: { label: ReactNode; value: ReactNode; valueClassName?: string }) {
    return (
        <div className="flex justify-between items-center">
            <span className="text-[12px] font-bold text-text-secondary">{label}</span>
            <span className={`text-[13px] font-bold tabular-nums ${valueClassName}`}>{value}</span>
        </div>
    )
}

// Báo cáo gộp: số của dòng khoá k ở từng chi nhánh (bỏ quán = 0). Ngoài báo cáo gộp không hiện gì.
export function BranchSubRows({ k, pct, onOpen }: { k: string; pct?: boolean; onOpen?: (i: number) => void }) {
    const split = useContext(BranchSplit)
    return split?.names.map((name, i) => {
        const v = split.values[i][k] ?? 0
        return v ? (
            <div key={name} className="flex justify-between items-center gap-2 pl-5">
                <span className="min-w-0 flex items-center gap-1.5 text-[11px] font-medium text-text-secondary/90">
                    <span className="truncate">{name}</span>
                    {onOpen && <button type="button" aria-label={`Kiểm đếm ${name}`} onClick={() => onOpen(i)} className="shrink-0 active:opacity-60"><ExternalLink size={11} /></button>}
                </span>
                <span className="text-[11px] font-medium text-text/70 tabular-nums shrink-0">{pct ? `${(v / split.values[i].tRev * 100).toFixed(2)}%` : formatVND(v)}</span>
            </div>
        ) : null
    })
}

// Số từng chi nhánh dưới 1 dòng tổng (chỉ báo cáo gộp).
export function BranchTotals({ k, pct, className = '' }: { k: string; pct?: boolean; className?: string }) {
    return useContext(BranchSplit) && <div className={`flex flex-col gap-1.5 mt-2.5 ${className}`}><BranchSubRows k={k} pct={pct} /></div>
}

// PanelRow có khoá k: trong báo cáo gộp xổ sẵn số từng chi nhánh, bấm để thu gọn / mở lại.
export function SplitRow({ k, onBranch, ...row }: { k: string; onBranch?: (i: number) => void } & Parameters<typeof PanelRow>[0]) {
    const split = useContext(BranchSplit)
    const [open, setOpen] = useState(true)
    if (!split) return <PanelRow {...row} />
    return (
        <div className="flex flex-col gap-1.5">
            <div role="button" tabIndex={0} onClick={() => setOpen(o => !o)} onKeyDown={e => e.key === 'Enter' && setOpen(o => !o)} className="text-left active:opacity-70 cursor-pointer"><PanelRow {...row} /></div>
            {open && <BranchSubRows k={k} onOpen={onBranch} />}
        </div>
    )
}
