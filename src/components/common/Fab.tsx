import type { ReactNode } from 'react'

// Nút nổi góc dưới phải của trang (thêm / lọc). Một chỗ duy nhất quy định vị trí và kích thước.
interface Props {
    onClick: () => void
    label: string
    tone?: 'primary' | 'danger'
    children: ReactNode
}

export default function Fab({ onClick, label, tone = 'primary', children }: Props) {
    return (
        <div className="fixed bottom-0 left-0 right-0 max-w-lg lg:max-w-[1280px] mx-auto pointer-events-none z-50">
            <div className="flex justify-end px-4 lg:px-8 pb-[max(env(safe-area-inset-bottom),16px)] [@media(display-mode:standalone)]:pb-[max(env(safe-area-inset-bottom),28px)]">
                <button
                    type="button"
                    onClick={onClick}
                    aria-label={label}
                    title={label}
                    className={`pointer-events-auto relative rounded-[12px] px-4 h-11 flex items-center justify-center gap-1.5 text-[13px] font-black uppercase text-bg active:scale-95 transition-all shadow-sm ${tone === 'danger' ? 'bg-danger hover:bg-danger/90' : 'bg-primary hover:bg-primary/90'}`}
                >
                    {children}
                </button>
            </div>
        </div>
    )
}
