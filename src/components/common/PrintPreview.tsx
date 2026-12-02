import { useEffect, useRef, useState, type ReactNode, type Ref } from 'react'
import { createPortal } from 'react-dom'
import { OFFSCREEN_FRAME_CSS, captureOffscreen, printBillJob } from '../../lib/escposBitmap'
import { timeStringVN } from '../../utils/dateVN'
import { canvasToPngFile, safeFileName, shareImage } from '../../lib/shareImage'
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
    /** Có → thêm nút "Chia sẻ": gửi đúng tờ đang xem trước thành ảnh PNG (vd. gửi Zalo). Giá trị = tên file. */
    shareName?: string
    /** false → bỏ vạch kẻ giữa tiêu đề (ngày) và nội dung — nội dung tự mở đầu bằng bảng có vạch đầu cột. */
    headerRule?: boolean
}

// Xem trước + in 1 tờ báo cáo (Dòng tiền, Kiểm kê). Cùng hợp đồng { print, captureImage } với PrintBill để dùng lại
// printBillJob (web: hộp in trình duyệt qua @media print #print-bill; native: chụp bitmap gửi máy in quầy).
// Bấm lại lúc đang in đã có khoá printBusy trong printBillJob chặn ("Máy in đang bận").
// ponytail: mượn id #print-bill của bill — trang dùng component này không mount PrintBill. Cần cả hai thì tách CSS in theo class.
export default function PrintPreview({ title, addressName, dateLabel, children, printerIp, onClose, onError, shareName, headerRule = true }: Props) {
    const printElRef = useRef<HTMLDivElement>(null)
    // Chia sẻ: chụp sẵn tờ xem trước (đang hiện trên màn hình) ngay khi mở, để lúc bấm "Chia sẻ"
    // gọi navigator.share tức thì — Web Share cần user activation còn hiệu lực (xem lib/shareImage).
    const previewRef = useRef<HTMLDivElement>(null)
    const [shareFile, setShareFile] = useState<File | null>(null)
    const [sharing, setSharing] = useState(false)
    useEffect(() => {
        if (!shareName) return
        let cancelled = false
        ;(async () => {
            try {
                await document.fonts?.ready
                await new Promise(requestAnimationFrame)
                const el = previewRef.current
                if (!el || cancelled) return
                const { default: html2canvas } = await import('html2canvas')
                const canvas = await html2canvas(el, { backgroundColor: '#fff', scale: 3 })
                const f = await canvasToPngFile(canvas, safeFileName(shareName))
                if (!cancelled) setShareFile(f)
            } catch (err) {
                if (!cancelled) onError?.(err)
            }
        })()
        return () => { cancelled = true }
        // Chụp 1 lần lúc mở: tờ xem trước không đổi trong lúc modal mở.
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [])
    const handleShare = async () => {
        if (!shareFile || sharing) return
        setSharing(true)
        try {
            if (await shareImage(shareFile) !== 'cancelled') onClose()
        } catch (err) {
            onError?.(err)
        } finally {
            setSharing(false)
        }
    }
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
        <div style={{ fontFamily: "'Inter', Arial, sans-serif", fontSize: 12, lineHeight: 1.35 }}>
            <div style={{ textAlign: 'center', fontWeight: 700, fontSize: 14, textTransform: 'uppercase' }}>{title}</div>
            <div style={{ textAlign: 'center', fontSize: 11, marginTop: 2 }}>
                {addressName && <div>{addressName}</div>}
                <div>{dateLabel} · In lúc <span ref={stampRef}>{timeStringVN(new Date())}</span></div>
            </div>
            {headerRule ? <PrintRule /> : <div style={{ height: 8 }} />}
            {children}
        </div>
    )

    return (
        <>
            {createPortal(<div id="print-bill" ref={printElRef} className="hidden">{sheet(printedAtRef)}</div>, document.body)}
            {/* Tờ giấy trắng 300px (= khung chụp OFFSCREEN_FRAME_CSS của bản in native), modal ôm sát tờ giấy. */}
            <Dialog onClose={onClose} panelClassName="w-[324px] max-w-[calc(100vw-32px)] max-h-[85dvh] flex flex-col bg-surface border border-border/60 rounded-[20px] shadow-2xl overflow-hidden">
                <div className="flex-1 overflow-y-auto p-3 pb-0">
                    <div ref={previewRef} className="rounded-[10px] bg-white text-black px-3 py-2.5">{sheet()}</div>
                </div>
                <div className="shrink-0 flex gap-2 p-3">
                    <button onClick={onClose} className="flex-1 py-2.5 rounded-[12px] bg-surface-light border border-border/60 text-[12px] font-black uppercase tracking-wider text-text hover:border-primary/40 transition-colors">
                        Huỷ
                    </button>
                    {shareName && (
                        <button onClick={handleShare} disabled={!shareFile || sharing} className="flex-1 py-2.5 rounded-[12px] bg-surface-light border border-primary/50 text-[12px] font-black uppercase tracking-wider text-primary hover:bg-primary/10 transition-colors disabled:opacity-50">
                            Chia sẻ
                        </button>
                    )}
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
