import type { ReactNode } from 'react'

interface Props {
    title: string
    subtitle?: string | null
    viewMode?: string
    onViewModeChange?: (mode: string) => void
    /** Bộ chọn khoảng ngày của tab Nhật ký (DateRangePicker) — nằm trong ô tiêu đề. */
    dateNav?: ReactNode
}

const TABS = [
    { key: 'details', label: 'Thông tin' },
    { key: 'history', label: 'Nhật ký' },
]

// Mirrors MenuPageHeader layout but swaps the 3-way MenuTabsBar (Công thức/
// Nguyên liệu/Bao bì — the user is already drilled into a specific NVL, that
// switch is noise here) for a 2-way Thông tin/Nhật ký tab bar in the same style.
export default function IngredientDetailHeader({
    title,
    subtitle,
    viewMode = 'details',
    onViewModeChange,
    dateNav,
}: Props) {
    return (
        <header className="shrink-0 pt-3 pb-3 bg-surface border-b border-border/60 shadow-sm relative z-20 flex flex-col px-4 gap-3">
            <div className={`bg-primary/5 border border-primary/10 shadow-sm rounded-[14px] px-2 ${dateNav ? 'py-[5px]' : 'py-2'} flex flex-col items-center justify-center text-center min-w-0`}>
                <span className="text-[12px] font-black text-primary uppercase line-clamp-1 truncate w-full">{title}</span>
                {dateNav}
                {subtitle && (
                    <span className="text-[12px] font-bold text-text/80 leading-none mt-1 tabular-nums">{subtitle}</span>
                )}
            </div>

            {onViewModeChange && (
                <div className="bg-surface-light border border-border/50 rounded-[14px] flex p-1 gap-1 shadow-sm">
                    {TABS.map(tab => {
                        const active = viewMode === tab.key
                        return (
                            <button
                                key={tab.key}
                                onClick={() => onViewModeChange(tab.key)}
                                className={`flex-1 flex items-center justify-center py-2 rounded-[10px] transition-all duration-200 ${active ? 'bg-primary shadow-sm' : 'hover:bg-border/30'}`}
                            >
                                <span className={`text-[11px] font-black uppercase tracking-wider transition-colors ${active ? 'text-bg' : 'text-text-secondary'}`}>
                                    {tab.label}
                                </span>
                            </button>
                        )
                    })}
                </div>
            )}
        </header>
    )
}
