import { Fragment, useEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import { createPortal } from 'react-dom'
import { Dialog } from '../common/ModalShell'
import { formatVND } from '../../utils'
import { timeStringVN } from '../../utils/dateVN'
import { useShareImage } from '../../lib/shareImage'

interface ShareReportData {
    addressName?: string | null
    dateLabel?: string
    revenue: number
    cups: number
    cash: number
    transfer: number
    totalExpenses: number
    takeHome: number | null // null = chưa nhập thực thu → "—"
    // Thực thu như panel Thực thu: TM + CK + chi tiền mặt trong ca (dựng lại doanh thu tiền mặt) = Tổng thực thu.
    inShiftByGroup: { key: string; label: string; total: number }[]
    inShiftRefillCash: number
    actualTotal: number | null
    takeHomeCash: number | null // tách Thực nhận như panel Thực nhận; null cùng lúc với takeHome
    takeHomeTransfer: number | null
    // Thực chi chia theo mục như panel Thực chi (Vận hành / Quản lý & khác / Tồn kho / Ngoài KD), mỗi nhãn 1 dòng.
    expenseSections: { title: string; lines: { label: string; amount: number }[] }[]
}

interface Props {
    data: ShareReportData
    onClose: () => void
    onError?: (err: unknown) => void
}

// Khổ ảnh: khung 360px chụp scale 3 (useShareImage) → ảnh rộng 1080px, nét trên mọi điện thoại, nhẹ để gửi Zalo.
const FRAME_W = 360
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
    const vnd = (v: number | null) => (v == null ? '—' : formatVND(v))
    const totalExpenses = `${data.totalExpenses ? '-' : ''}${formatVND(data.totalExpenses)}`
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
                {section('Thực thu', <>
                    {row('Tiền mặt', formatVND(data.cash))}
                    {row('Chuyển khoản', formatVND(data.transfer))}
                    {data.inShiftByGroup.filter(g => g.total > 0).map(g => <Fragment key={g.key}>{row(g.label, formatVND(g.total))}</Fragment>)}
                    {data.inShiftRefillCash > 0 && row('Mua NVL trong ca', formatVND(data.inShiftRefillCash))}
                    <div style={{ borderTop: `1px solid ${LINE}`, margin: '4px 0' }} />
                    {row('Tổng thực thu', vnd(data.actualTotal), true)}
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
                    {row('Tổng thực chi', totalExpenses, true)}
                </>)}
                {section('Thực nhận', <>
                    {row('Tiền mặt', vnd(data.takeHomeCash))}
                    {row('Chuyển khoản', vnd(data.takeHomeTransfer))}
                    <div style={{ borderTop: `1px solid ${LINE}`, margin: '4px 0' }} />
                    {row('Tổng thực nhận', vnd(data.takeHome), true)}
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
    // Lỗi dựng ảnh / chia sẻ → báo lỗi và đóng (không để kẹt ở "Đang tạo ảnh…").
    const { file, sharing, share: handleShare } = useShareImage(frameRef, `bao-cao ${data.addressName || ''} ${data.dateLabel || ''}`,
        onClose, err => { onError?.(err); onClose() })
    const previewUrl = useMemo(() => file && URL.createObjectURL(file), [file])
    useEffect(() => () => { if (previewUrl) URL.revokeObjectURL(previewUrl) }, [previewUrl])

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
