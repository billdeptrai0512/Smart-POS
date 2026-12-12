import type { ReactNode } from 'react'
import MenuTabsBar, { type MenuTab } from './MenuTabsBar'

// Header dùng chung cho /inventory (Tồn kho) và /category (Công thức) — chỉ khác tiêu đề,
// đơn vị đếm ("loại" vs "món") và bộ tab. subtitle (tuỳ chọn) thay dòng đếm — vd. chọn ngày của Kiểm kê.
interface Props {
    title: string
    count?: number
    unitLabel?: string
    subtitle?: ReactNode
    tabs?: MenuTab[]
    activeTab?: string
    onTabSelect?: (key: string) => void
    children?: ReactNode // hàng phụ dưới tiêu đề (vd ô tìm ở /category)
}

export default function MenuPageHeader({ title, count, unitLabel, subtitle, tabs, activeTab, onTabSelect, children }: Props) {
    return (
        <header className="shrink-0 pt-3 pb-4 bg-surface border-b border-border/60 shadow-sm relative z-20 px-4 lg:px-8">
            <div className="flex flex-col gap-3 lg:max-w-[1280px] lg:mx-auto">
            <div className="flex items-center gap-3">
                <div className="flex-1 bg-primary/5 border border-primary/10 shadow-sm rounded-[14px] px-2 py-2 flex flex-col items-center justify-center text-center">
                    <span className="text-[12px] font-black text-primary uppercase line-clamp-1">{title}</span>
                    {subtitle ?? <span className="text-[12px] font-bold text-text/80 leading-none mt-1 tabular-nums">{count} {unitLabel}</span>}
                </div>
            </div>

            {tabs && <MenuTabsBar tabs={tabs} activeTab={activeTab} onSelect={onTabSelect} />}
            {children}
            </div>
        </header>
    )
}
