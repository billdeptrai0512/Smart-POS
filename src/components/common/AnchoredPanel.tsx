import { useEffect, useState, type ReactNode } from 'react'
import { createPortal } from 'react-dom'

// Bảng xổ từ nút trên hàng địa chỉ (chuông "Việc cần làm", menu điều hướng): viền cam quanh nút, mũi nhọn,
// lớp mờ nhẹ chỉ từ dưới hàng đó. Bấm ra ngoài — kể cả lại đúng nút — là đóng.
interface Props {
    anchor: string          // selector của nút mở bảng
    width: number           // trần bề ngang; màn hẹp hơn thì chừa 12px mỗi bên
    maxVh?: number
    onClose: () => void
    children: ReactNode     // tự cuộn bên trong (khung là flex cột, overflow-hidden)
}

export default function AnchoredPanel({ anchor, width: maxWidth, maxVh = 100, onClose, children }: Props) {
    // Đo nút (hàng địa chỉ mỗi trang cao thấp khác nhau nên không đặt cứng).
    // ponytail: đo 1 lần lúc mở; xoay máy giữa chừng thì đóng mở lại.
    const [pos] = useState(() => {
        const rect = document.querySelector(anchor)?.getBoundingClientRect()
        const vw = window.innerWidth
        const width = Math.min(vw - 24, maxWidth)
        const right = rect?.right ?? vw - 12
        // Mép phải bảng thẳng mép phải nút, kẹp trong màn hình.
        const left = Math.max(12, Math.min(right - width, vw - width - 12))
        return { rect, width, left, top: (rect?.bottom ?? 52) + 12 }
    })
    const { rect, width, left, top } = pos
    // Viền cam đặt lên CHÍNH nút (index.css) để huy hiệu số vẫn nằm trên viền.
    useEffect(() => {
        const el = document.querySelector(anchor)
        el?.setAttribute('data-panel-open', '')
        return () => el?.removeAttribute('data-panel-open')
    }, [anchor])

    return createPortal(
        <div className="fixed inset-0 z-[100]" onClick={onClose}>
            <div className="absolute inset-x-0 bottom-0 bg-black/40" style={{ top: rect ? rect.bottom + 4 : 0 }} />
            <div className="absolute animate-drop-in" style={{ top, left, width }} onClick={e => e.stopPropagation()}>
                <div
                    className="bg-surface rounded-[16px] border border-border shadow-2xl flex flex-col overflow-hidden"
                    style={{ maxHeight: `min(${maxVh}dvh, calc(100dvh - ${top + 12}px))` }}
                >
                    {children}
                </div>
                {rect && <span className="absolute -top-[6px] w-3 h-3 rotate-45 bg-surface border-l border-t border-border" style={{ left: rect.left + rect.width / 2 - left - 6 }} />}
            </div>
        </div>,
        document.body,
    )
}
