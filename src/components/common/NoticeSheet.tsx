import { useState, type ReactNode } from 'react'
import { createPortal } from 'react-dom'
import { Check, ChevronRight } from 'lucide-react'
import { useAuth } from '../../contexts/AuthContext'
import { onboardingHintClass } from '../../utils/onboardingHint'
import { BottomSheet } from './ModalShell'
import AnchoredPanel from './AnchoredPanel'
import SaveAccountModal from './SaveAccountModal'

// Khung của dải notice: bảng mở từ CHUÔNG xổ từ trên xuống ngay dưới hàng địa chỉ (giống menu điều hướng);
// fromBottom = bảng mở từ chỗ khác trên trang, vẫn là bottom-sheet. Header đứng yên, chỉ danh sách cuộn.
// Bảng xổ: khung AnchoredPanel (chung với menu điều hướng), đầu một dòng.
// hintClose: guide khách dùng thử sáng nút đóng khi việc đã xong (bảng xổ chỉ hiện nút "Xong" lúc này).
interface Props { icon: ReactNode; title: string; count?: number | string; onClose: () => void; children: ReactNode; hintClose?: boolean; fromBottom?: boolean; hideAccountRow?: boolean }

// Dải tiêu đề nhóm/dòng full-bleed trong thân sheet (bù px-5 của khung này); màu/margin do nơi dùng thêm.
export const SECTION_BAND = '-mx-5 w-[calc(100%+2.5rem)] px-5 py-3.5 flex items-center gap-2 text-left text-[12px] font-black uppercase tracking-wider'

// Thân sheet tính bất đồng bộ: lỗi → nút "Thử lại"; đang tính → chữ chờ; xong thì vẽ children.
export function SheetBody({ error, loading, onRetry, children }: { error: unknown; loading: boolean; onRetry: () => void; children: ReactNode }) {
    if (error) {
        return (
            <div className="py-6 text-center flex flex-col items-center gap-2">
                <span className="text-[14px] font-bold text-danger">Không tải được số liệu</span>
                <button type="button" onClick={onRetry} className="text-[13px] font-bold text-primary">Thử lại</button>
            </div>
        )
    }
    return loading ? <SheetSkeleton /> : <>{children}</>
}

// Khung xương mô phỏng dòng "tên + 2 dòng phụ | nút" của danh sách → đỡ cảm giác chờ so với chữ "Đang tính…".
function SheetSkeleton() {
    return (
        <div className="flex flex-col animate-pulse" aria-busy="true" aria-label="Đang tính">
            {[0, 1, 2, 3].map(i => (
                <div key={i} className="flex items-center justify-between gap-4 py-3 border-b border-border/30 last:border-0">
                    <div className="flex flex-col gap-2">
                        <div className="h-4 w-28 rounded bg-surface-light" />
                        <div className="h-3 w-40 rounded bg-surface-light" />
                    </div>
                    <div className="h-11 w-28 rounded-[14px] bg-surface-light" />
                </div>
            ))}
        </div>
    )
}

// Portal ra body: dải notice nằm TRONG header POS (relative z-20 = stacking context riêng), không portal thì sheet z-[100]
// bị kẹt ở tầng 20 của header và nút ✕/số lượng (z-20) trên thẻ món đè lên sheet.
export default function NoticeSheet({ icon, title, count, onClose, children, hintClose = false, fromBottom = false, hideAccountRow = false }: Props) {
    const { isAnonymous } = useAuth()
    const [saveOpen, setSaveOpen] = useState(false)
    const body = (pad: string) => <div className={`min-h-0 overflow-y-auto px-5 pt-1 ${pad}`}>{children}</div>
    if (!fromBottom) {
        return (
            <AnchoredPanel anchor='[aria-label="Việc cần làm"]' width={512} maxVh={80} onClose={onClose}>
                {/* h-[46px] = chiều cao SECTION_BAND, để header và dải section bằng nhau. */}
                <div className="flex items-center justify-between gap-3 px-5 h-[46px] border-b border-border/60 shrink-0">
                    <p className="min-w-0 truncate text-text font-black text-[13px] uppercase tracking-wide">{title}</p>
                    <span className="shrink-0 text-[12px] font-bold text-text-secondary tabular-nums">{count ?? icon}</span>
                </div>
                {/* Quán tạo bằng Đăng ký → Tạo quán (tài khoản ẩn danh): việc đầu tiên của mọi chuông là lưu tài khoản,
                    không thì đổi máy / xoá dữ liệu trình duyệt là mất quán. Lưu xong (isAnonymous tắt) dòng tự biến mất. */}
                {isAnonymous && !hideAccountRow && ( // hideAccountRow: checklist quán mới (SetupChecklistSheet) tự có dòng Tạo tài khoản
                    <button type="button" onClick={() => setSaveOpen(true)} className="shrink-0 flex items-center gap-2 px-5 py-3.5 border-b border-border/60 bg-primary/10 text-left active:bg-primary/20">
                        <span className="flex-1 min-w-0 text-[12px] font-black uppercase tracking-wider text-text">Lưu tài khoản để không mất quán</span>
                        <ChevronRight size={16} className="shrink-0 text-primary" />
                    </button>
                )}
                {saveOpen && <SaveAccountModal onClose={() => setSaveOpen(false)} />}
                {/* Dòng cuối là SECTION_BAND có border-b: không pb, -mb-px giấu border đó dưới viền panel (overflow-hidden). */}
                {body('-mb-px')}
                {hintClose && (
                    <button onClick={onClose} className={`shrink-0 mx-5 mb-3 min-h-[44px] rounded-[12px] bg-bg border border-border/60 text-[13px] font-black uppercase text-text ${onboardingHintClass(true, 'solid')}`}>
                        Xong
                    </button>
                )}
            </AnchoredPanel>
        )
    }
    return createPortal(
        <BottomSheet
            onClose={onClose}
            panelClassName="w-full max-w-lg bg-surface rounded-t-[24px] border-t border-border/60 shadow-2xl flex flex-col animate-slide-up max-h-[85dvh] overflow-hidden"
        >
            {/* Cùng kiểu header "Điều hướng" (TopNav): ô vuông 40px hai bên, tiêu đề in hoa ở giữa. */}
            <div className="flex items-center justify-between gap-2 px-5 pt-5 pb-4 border-b border-border/40 shrink-0">
                <span className="w-10 h-10 shrink-0 flex items-center justify-center rounded-[14px] bg-bg border border-border/60">{icon}</span>
                {/* Tiêu đề dài thì cắt bớt, số đếm đứng ngoài phần cắt để không bị mất. */}
                <p className="flex-1 min-w-0 flex items-center justify-center gap-2 text-text font-black text-sm leading-6 uppercase tracking-wide">
                    <span className="truncate">{title}</span>
                    {count !== undefined && count !== '' && <span className="shrink-0 text-text-secondary tabular-nums">{count}</span>}
                </p>
                <button
                    onClick={onClose}
                    aria-label="Xác nhận"
                    className={`w-10 h-10 shrink-0 flex items-center justify-center rounded-[14px] bg-bg border border-border/60 active:bg-border/20 text-text-secondary hover:text-text transition-all`}
                >
                    <Check size={19} strokeWidth={3} />
                </button>
            </div>
            {body('pb-[max(env(safe-area-inset-bottom),16px)]')}
        </BottomSheet>,
        document.body,
    )
}
