import type { ReactNode } from 'react'
import { Dialog } from './ModalShell'

// Chạm thẻ đơn/đợt → thẻ nổi lên giữa màn hình + menu thao tác bên dưới, nằm NGOÀI thẻ
// (kiểu menu ngữ cảnh iOS). Dùng ở Nhật ký bán hàng, danh sách Mang đi, chi tiết bàn.
// stopPropagation: Dialog không portal, có thể nằm trong thẻ bấm được — chạm/gõ phím trong
// popup không được lan lên thẻ.
export function CardMenu({ card, onClose, children }: { card: ReactNode; onClose: () => void; children: ReactNode }) {
    return (
        <div onClick={e => e.stopPropagation()} onKeyDown={e => e.stopPropagation()} className="cursor-auto">
            <Dialog onClose={onClose} panelClassName="w-full max-w-sm mx-4 max-h-[calc(100dvh-2rem)] flex flex-col gap-3">
                <div className="relative bg-surface border border-border/60 rounded-[20px] p-4 flex flex-col gap-2 shadow-2xl overflow-y-auto min-h-0">
                    {card}
                </div>
                <div className="shrink-0 bg-surface border border-border/60 rounded-[16px] shadow-2xl overflow-hidden divide-y divide-border/40">
                    {children}
                </div>
            </Dialog>
        </div>
    )
}

// Một dòng menu: chữ trái, icon màu bên phải. tone = màu icon; danger = chữ đỏ (Xóa, để cuối).
export function MenuRow({ label, icon, tone, danger, onClick }: { label: string; icon: ReactNode; tone: string; danger?: boolean; onClick: () => void }) {
    return (
        <button
            onClick={onClick}
            className={`w-full flex items-center justify-between gap-3 px-4 py-3 text-left text-[15px] font-medium hover:bg-surface-light active:bg-border/30 transition-colors ${danger ? 'text-danger' : 'text-text'}`}
        >
            {label}
            <span className={tone}>{icon}</span>
        </button>
    )
}

