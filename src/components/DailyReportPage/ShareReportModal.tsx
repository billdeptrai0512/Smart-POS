import { useEffect, useRef, useState, type ReactNode } from 'react'
import { createPortal } from 'react-dom'
import { Dialog } from '../common/ModalShell'
import { formatVND } from '../../utils'
import { timeStringVN } from '../../utils/dateVN'
import { canvasToPngFile, safeFileName, shareImage } from '../../lib/shareImage'

export interface ShareReportData {
    addressName?: string | null
    dateLabel?: string
    revenue: number
    cups: number
    cash: number
    transfer: number
    totalExpenses: number
    takeHome: number | null // null = chưa nhập thực thu → "—"
    // Thực chi chia theo mục như panel Thực chi (Vận hành / Quản lý & khác / Tồn kho / Ngoài KD), mỗi nhãn 1 dòng.
    expenseSections: { title: string; lines: { label: string; amount: number }[] }[]
}

interface Props {
    data: ShareReportData
    onClose: () => void
    onError?: (err: unknown) => void
}

// Khổ ảnh: khung 360px chụp scale 3 → ảnh rộng 1080px, nét trên mọi điện thoại, nhẹ để gửi Zalo.
const FRAME_W = 360
const SCALE = 3
const ORANGE = '#f4774b'
const INK = '#16202e'
const MUTED = '#6b7a8c'
const LINE = '#e6e9ee'

// Ảnh báo cáo gửi Zalo: style inline (không Tailwind, không biến CSS) vì html2canvas chụp
// phần tử nằm ngoài màn hình — giống tờ in PrintPreview. Không có lợi nhuận/giá vốn: ảnh hay
// gửi cho nhân viên hoặc nhóm chung.
function ReportImage({ data, createdAt }: { data: ShareReportData; createdAt: string }) {
    const row = (label: string, value: ReactNode, strong = false) => (
        <div style={{ display: 'flex', justifyContent: 'space-between', gap: 12, padding: '5px 0', fontSize: strong ? 15 : 14, fontWeight: strong ? 800 : 500, color: strong ? INK : '#334155' }}>
            <span>{label}</span>
            <span style={{ whiteSpace: 'nowrap' }}>{value}</span>
        </div>
    )
    const section = (title: string, children: ReactNode) => (
        <div style={{ marginTop: 14, padding: '10px 14px', borderRadius: 14, border: `1px solid ${LINE}` }}>
            <div style={{ fontSize: 11, fontWeight: 800, letterSpacing: 1.2, textTransform: 'uppercase', color: MUTED, paddingBottom: 6, marginBottom: 6, borderBottom: `1px solid ${LINE}` }}>{title}</div>
            {children}
        </div>
    )
    return (
        <div style={{ fontFamily: "'Inter', Arial, sans-serif", color: INK, background: '#fff', lineHeight: 1.35 }}>
            <div style={{ background: ORANGE, color: '#fff', padding: '18px 20px 16px' }}>
                <div style={{ fontSize: 11, fontWeight: 800, letterSpacing: 1.5, textTransform: 'uppercase', opacity: 0.9 }}>Báo cáo bán hàng</div>
                {data.addressName && <div style={{ fontSize: 20, fontWeight: 800, marginTop: 4 }}>{data.addressName}</div>}
                <div style={{ fontSize: 13, fontWeight: 600, marginTop: 2, opacity: 0.95 }}>{data.dateLabel}</div>
            </div>
            <div style={{ padding: '16px 20px 18px' }}>
                <div style={{ display: 'flex', gap: 10 }}>
                    <div style={{ flex: 2, padding: '12px 14px', borderRadius: 14, background: '#fff4ef' }}>
                        <div style={{ fontSize: 11, fontWeight: 800, letterSpacing: 1.2, textTransform: 'uppercase', color: ORANGE }}>Doanh thu</div>
                        <div style={{ fontSize: 22, fontWeight: 800, marginTop: 2, whiteSpace: 'nowrap' }}>{formatVND(data.revenue)}</div>
                    </div>
                    <div style={{ flex: 1, padding: '12px 14px', borderRadius: 14, background: '#f3f5f8' }}>
                        <div style={{ fontSize: 11, fontWeight: 800, letterSpacing: 1.2, textTransform: 'uppercase', color: MUTED }}>Số ly</div>
                        <div style={{ fontSize: 22, fontWeight: 800, marginTop: 2 }}>{data.cups}</div>
                    </div>
                </div>
                {section('Dòng tiền', <>
                    {row('Tiền mặt', formatVND(data.cash))}
                    {row('Chuyển khoản', formatVND(data.transfer))}
                    {row('Thực chi', `${data.totalExpenses ? '-' : ''}${formatVND(data.totalExpenses)}`)}
                    <div style={{ borderTop: `1px solid ${LINE}`, margin: '4px 0' }} />
                    {row('Thực nhận', data.takeHome == null ? '—' : formatVND(data.takeHome), true)}
                </>)}
                {data.expenseSections.length > 0 && section('Thực chi', <>
                    {data.expenseSections.map((sec, i) => (
                        <div key={sec.title} style={{ marginTop: i ? 8 : 0 }}>
                            <div style={{ fontSize: 13, fontWeight: 700, color: INK, padding: '2px 0' }}>{sec.title}</div>
                            {sec.lines.map(l => (
                                <div key={l.label} style={{ display: 'flex', justifyContent: 'space-between', gap: 12, padding: '3px 0 3px 12px', fontSize: 13, color: '#334155' }}>
                                    <span style={{ minWidth: 0 }}>{l.label}</span>
                                    <span style={{ whiteSpace: 'nowrap' }}>-{formatVND(l.amount)}</span>
                                </div>
                            ))}
                        </div>
                    ))}
                    <div style={{ borderTop: `1px solid ${LINE}`, margin: '6px 0 2px' }} />
                    {row('Tổng thực chi', `${data.totalExpenses ? '-' : ''}${formatVND(data.totalExpenses)}`, true)}
                </>)}
                <div style={{ marginTop: 16, display: 'flex', justifyContent: 'space-between', fontSize: 11, color: MUTED }}>
                    <span style={{ fontWeight: 800, color: ORANGE, letterSpacing: 1 }}>KOPOS</span>
                    <span>Tạo lúc {createdAt}</span>
                </div>
            </div>
        </div>
    )
}

// Mở ra là dựng ảnh ngay (portal ngoài màn hình → html2canvas), hiện xem trước; bấm "Chia sẻ"
// mới gọi navigator.share với file đã dựng sẵn — giữ user activation (xem lib/shareImage).
export default function ShareReportModal({ data, onClose, onError }: Props) {
    const frameRef = useRef<HTMLDivElement>(null)
    const [createdAt] = useState(() => timeStringVN(new Date()))
    const [file, setFile] = useState<File | null>(null)
    const [previewUrl, setPreviewUrl] = useState<string | null>(null)
    const [sharing, setSharing] = useState(false)

    useEffect(() => {
        let cancelled = false
        let url: string | null = null
        ;(async () => {
            try {
                await document.fonts?.ready
                await new Promise(requestAnimationFrame)
                const el = frameRef.current
                if (!el || cancelled) return
                const { default: html2canvas } = await import('html2canvas')
                const canvas = await html2canvas(el, { backgroundColor: '#fff', scale: SCALE, ignoreElements: n => n.parentElement === document.body && n !== el })
                const f = await canvasToPngFile(canvas, safeFileName(`bao-cao ${data.addressName || ''} ${data.dateLabel || ''}`))
                if (cancelled) return
                url = URL.createObjectURL(f)
                setFile(f)
                setPreviewUrl(url)
            } catch (err) {
                if (!cancelled) { onError?.(err); onClose() }
            }
        })()
        return () => { cancelled = true; if (url) URL.revokeObjectURL(url) }
        // Dựng 1 lần lúc mở: số liệu là ảnh chụp tại thời điểm bấm.
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [])

    const handleShare = async () => {
        if (!file || sharing) return
        setSharing(true)
        try {
            const result = await shareImage(file)
            if (result !== 'cancelled') onClose()
        } catch (err) {
            onError?.(err)
        } finally {
            setSharing(false)
        }
    }

    return (
        <>
            {!file && createPortal(
                <div ref={frameRef} style={{ position: 'fixed', left: -9999, top: 0, width: FRAME_W, background: '#fff' }}>
                    <ReportImage data={data} createdAt={createdAt} />
                </div>,
                document.body,
            )}
            <Dialog onClose={onClose} panelClassName="w-[340px] max-w-[calc(100vw-32px)] max-h-[85dvh] flex flex-col bg-surface border border-border/60 rounded-[20px] shadow-2xl overflow-hidden">
                <div className="flex-1 overflow-y-auto p-3 pb-0">
                    {previewUrl
                        ? <img src={previewUrl} alt="Ảnh báo cáo" className="w-full rounded-[12px]" />
                        : <div className="h-[420px] rounded-[12px] bg-surface-light animate-pulse flex items-center justify-center text-[12px] text-text-secondary">Đang tạo ảnh…</div>}
                </div>
                <div className="shrink-0 flex gap-2 p-3">
                    <button onClick={onClose} className="flex-1 py-2.5 rounded-[12px] bg-surface-light border border-border/60 text-[12px] font-black uppercase tracking-wider text-text hover:border-primary/40 transition-colors">
                        Huỷ
                    </button>
                    <button onClick={handleShare} disabled={!file || sharing} className="flex-1 py-2.5 rounded-[12px] bg-primary text-bg text-[12px] font-black uppercase tracking-wider hover:bg-primary/90 transition-colors disabled:opacity-50">
                        Chia sẻ
                    </button>
                </div>
            </Dialog>
        </>
    )
}
