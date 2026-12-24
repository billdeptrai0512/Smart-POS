// Tab bar dùng chung cho /inventory (Tồn quầy | Tồn kho) và /category (Bao quát | Danh mục) —
// danh sách tab nằm ở constants/menuTabs.ts, tab đang chọn nằm trên URL.
export interface MenuTab { key: string; label: string; activeColor?: string } // activeColor: mặc định bg-primary

interface Props { tabs: MenuTab[]; activeTab: string | undefined; onSelect?: (key: string) => void }

export default function MenuTabsBar({ tabs, activeTab, onSelect }: Props) {
    return (
        <div className="bg-surface-light border border-border/50 rounded-[14px] flex p-1 gap-1 shadow-sm">
            {tabs.map(tab => {
                const active = activeTab === tab.key
                return (
                    <button
                        key={tab.key}
                        onClick={() => onSelect?.(tab.key)}
                        className={`flex-1 flex items-center justify-center py-2 rounded-[10px] transition-all duration-200 ${active ? `${tab.activeColor ?? 'bg-primary'} shadow-sm` : 'hover:bg-border/30'}`}
                    >
                        <span className={`text-[11px] font-black uppercase tracking-wider transition-colors ${active ? 'text-bg' : 'text-text-secondary'}`}>
                            {tab.label}
                        </span>
                    </button>
                )
            })}
        </div>
    )
}
