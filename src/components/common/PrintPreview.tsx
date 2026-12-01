import { useRef, type ReactNode, type Ref } from 'react'
import { createPortal } from 'react-dom'
import { OFFSCREEN_FRAME_CSS, captureOffscreen, printBillJob } from '../../lib/escposBitmap'
import { timeStringVN } from '../../utils/dateVN'
import { Dialog } from './ModalShell'
import type { PrintBillHandle } from './PrintBill'

interface Props {
    title: string
    addressName?: string | null
    dateLabel?: string
    children: ReactNode // nội dung dưới tiêu đề
    printerIp?: string | null
    onClose: () => void
    onError?: (err: unknown) => void
}

// Xem trước + in 1 tờ báo cáo (Dòng tiền, Kiểm kê). Cùng hợp đồng { print, captureImage } với PrintBill để dùng lại
// printBillJob (web: hộp in trình duyệt qua @media print #print-bill; native: chụp bitmap gửi máy in quầy).
// Bấm lại lúc đang in đã có khoá printBusy trong printBillJob chặn ("Máy in đang bận").
// ponytail: mượn id #print-bill của bill — trang dùng component này không mount PrintBill. Cần cả hai thì tách CSS in theo class.
export default function PrintPreview({ title, addressName, dateLabel, children, printerIp, onClose, onError }: Props) {
    const printElRef = useRef<HTMLDivElement>(null)
    const printedAtRef = useRef<HTMLSpanElement>(null)
    const confirmPrint = () => {
        const stamp = () => { if (printedAtRef.current) printedAtRef.current.textContent = timeStringVN(new Date()) }
        const target: PrintBillHandle = {
            print() { stamp(); window.print() },
            async captureImage() {
                stamp()
                const el = printElRef.current
                if (!el) return null
                el.className = ''
                el.style.cssText = OFFSCREEN_FRAME_CSS // font/cỡ chữ do sheet() tự đặt
                try {
                    return await captureOffscreen(el)
                } finally {
                    el.className = 'hidden'
                    el.removeAttribute('style')
                }
            },
        }
        printBillJob({ current: target }, printerIp).then(onClose, onError)
    }

    // Dựng cho cả bản in ẩn lẫn modal xem trước để xem trước khớp đúng thứ sẽ in. stampRef chỉ gắn ở bản in.
    // Font Inter (font app, đã nạp đủ 400–800 + dấu tiếng Việt) thay Arial của #print-bill:
    // Arial không có nét 800 nên trình duyệt tự làm đậm giả, dấu chữ hoa bị méo.
    const sheet = (stampRef?: Ref<HTMLSpanElement>) => (
        <div style={{ fontFamily: "'Inter', Arial, sans-serif", fontSize: 12, lineHeight: 1.35, fontVariantNumeric: 'tabular-nums' }}>
            <div style={{ textAlign: 'center', fontWeight: 700, fontSize: 14, textTransform: 'uppercase' }}>{title}</div>
            <div style={{ textAlign: 'center', fontSize: 11, marginTop: 2 }}>
                {addressName && <div>{addressName}</div>}
                <div>{dateLabel} · In lúc <span ref={stampRef}>{timeStringVN(new Date())}</span></div>
            </div>
            <PrintRule />
            {children}
        </div>
    )

    return (
        <>
            {createPortal(<div id="print-bill" ref={printElRef} className="hidden">{sheet(printedAtRef)}</div>, document.body)}
            {/* Tờ giấy trắng 300px (= khung chụp OFFSCREEN_FRAME_CSS của bản in native), modal ôm sát tờ giấy. */}
            <Dialog onClose={onClose} panelClassName="w-[324px] max-w-[calc(100vw-32px)] max-h-[85dvh] flex flex-col bg-surface border border-border/60 rounded-[20px] shadow-2xl overflow-hidden">
                <div className="flex-1 overflow-y-auto p-3 pb-0">
                    <div className="rounded-[10px] bg-white text-black px-3 py-2.5">{sheet()}</div>
                </div>
                <div className="shrink-0 flex gap-2 p-3">
                    <button onClick={onClose} className="flex-1 py-2.5 rounded-[12px] bg-surface-light border border-border/60 text-[12px] font-black uppercase tracking-wider text-text hover:border-primary/40 transition-colors">
                        Huỷ
                    </button>
                    <button onClick={confirmPrint} className="flex-1 py-2.5 rounded-[12px] bg-primary text-bg text-[12px] font-black uppercase tracking-wider hover:bg-primary/90 transition-colors">
                        In
                    </button>
                </div>
            </Dialog>
        </>
    )
}

// Tờ in: style inline (không Tailwind) vì html2canvas chụp ngoài @media print.
export const PrintRule = () => <div style={{ borderTop: '1px solid #000', margin: '8px 0' }} />
export function PrintRow({ label, strong, children }: { label: string; strong?: boolean; children: ReactNode }) {
    return (
        <div style={{ display: 'flex', justifyContent: 'space-between', gap: 8, fontWeight: strong ? 700 : 400 }}>
            {/* Tên dài xuống dòng (pre-wrap giữ thụt đầu dòng), số tiền luôn 1 hàng. */}
            <span style={{ minWidth: 0, whiteSpace: 'pre-wrap' }}>{label}</span>
            <span style={{ flexShrink: 0, whiteSpace: 'pre' }}>{children}</span>
        </div>
    )
}
