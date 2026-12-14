import type { ReactNode } from 'react'
import { X, Loader, ChevronLeft, type LucideIcon } from 'lucide-react'
import { useVisualViewportBox } from '../../hooks/useVisualViewportBox'

// Shared overlay shell behind every bottom-sheet / centered-dialog modal in the
// app — the "fixed inset-0 + backdrop + panel" boilerplate was copy-pasted into
// 15+ files. Panel content/classes stay fully caller-owned (panelClassName);
// only the overlay + backdrop + dismiss-on-backdrop-click wiring is shared.

interface ShellProps {
    onClose?: () => void  // undefined = backdrop không đóng (vd đang lưu)
    zIndexClass?: string
    className?: string
    panelClassName?: string
    children: ReactNode
}

// Slides up from the bottom (mobile action-sheet style). Backdrop click closes;
// clicking the panel itself does not (stopPropagation), since the outer wrapper
// — not the backdrop — owns the close handler here.
export function BottomSheet({ onClose, zIndexClass = 'z-[100]', className = '', panelClassName, children }: ShellProps) {
    return (
        <div className={`fixed inset-0 ${zIndexClass} flex items-end justify-center ${className}`} onClick={onClose}>
            <div className="absolute inset-0 bg-black/40 backdrop-blur-sm" />
            <div className={`relative ${panelClassName}`} onClick={e => e.stopPropagation()}>
                {children}
            </div>
        </div>
    )
}

// Centered dialog. The backdrop (not the wrapper) owns the close handler, so the
// panel needs no stopPropagation — it's a sibling, never a bubble target of a
// backdrop click.
export function Dialog({ onClose, zIndexClass = 'z-50', className = '', panelClassName, children }: ShellProps) {
    const vvBox = useVisualViewportBox()
    return (
        <div className={`fixed inset-0 ${zIndexClass} flex items-center justify-center ${className}`} style={vvBox}>
            <div className="absolute inset-0 bg-black/60 backdrop-blur-sm" onClick={onClose} />
            <div className={`relative ${panelClassName}`}>
                {children}
            </div>
        </div>
    )
}

// panelClassName dùng chung cho các Dialog kiểu "trang con có nút quay lại" (chọn bàn
// đích, danh sách đơn mang đi, chi tiết bàn) — cùng khung bottom-sheet-trên-desktop nên
// tách 1 lần thay vì mỗi modal tự khai lại chuỗi class.
// panelClassName chuẩn của BottomSheet kiểu form (tạo/sửa nhanh). Cần thêm max-h/overflow thì nối chuỗi.
export const SHEET_PANEL = 'w-full max-w-lg bg-surface rounded-t-[24px] border-t border-border/60 shadow-2xl p-5 pb-8 flex flex-col gap-4 animate-slide-up'
// Khung chung của menu ⋮ địa chỉ và mọi trang con của nó (đổi tên, máy in…) — cùng 1 khung để
// chuyển qua lại trông như 1 modal, không nhảy kích thước.
export const ACTION_PANEL = 'w-full max-w-sm mx-4 my-4 bg-surface border border-border/60 rounded-[24px] shadow-2xl overflow-hidden max-h-[calc(100dvh-2rem)] flex flex-col'
// Popup form tạo (món / nguyên liệu): giữa màn hình, cuộn bên trong khi dài.
// max-h theo % khung Dialog (= vùng nhìn thấy khi bàn phím mở), KHÔNG dùng dvh: dvh không co theo bàn phím
// → panel cao hơn vùng thấy, vuốt lên kéo cả trang, Dialog bám visualViewport nhảy theo → giật.
// overscroll-contain: cuộn tới mép không lan ra trang.
export const FORM_DIALOG_PANEL = 'w-full max-w-lg mx-4 max-h-[90%] overflow-y-auto overscroll-contain bg-surface rounded-[24px] border border-border/60 shadow-2xl p-5 flex flex-col gap-4'
export const MODAL_PANEL = 'w-full max-w-md mx-4 max-h-[85%] flex flex-col bg-surface border border-border/60 rounded-[24px] shadow-2xl overflow-hidden'

// Khuôn nút chip tròn (trạng thái ra món, nút hành động nhỏ trên mỗi đợt/đơn) — dùng ở
// TableDetailModal + TakeawayListModal.
// Nút gửi chính của form (Đăng nhập, Tạo…): xám nổi, rê chuột thành cam.
export const SUBMIT_BTN = 'w-full py-3.5 rounded-[14px] bg-surface-light border border-border-light text-text uppercase font-black text-sm hover:bg-primary hover:text-bg active:scale-[0.98] transition-all disabled:opacity-50 disabled:cursor-not-allowed shadow-[0_4px_12px_rgba(0,0,0,0.25)]'
export const CHIP = 'h-[26px] whitespace-nowrap rounded-full border text-[11px] font-black uppercase tracking-wider transition-colors'
export const CHIP_IDLE = `${CHIP} bg-surface-light border-border/60 text-text-secondary`
export const ROUND_ICON_BTN = 'shrink-0 w-[26px] h-[26px] rounded-full border bg-surface-light border-border/60 flex items-center justify-center transition-colors'

// Nút icon vuông 40px ở header trang (Trở về / Tiếp / Tải lại / Xoá...). BASE cho biến thể riêng
// (primary), ICON_BTN(_MUTED) = nền xám, ICON_BTN_DANGER = viền đỏ.
const ICON_BTN_BASE = 'w-10 h-10 flex items-center justify-center rounded-[14px] shadow-sm focus:outline-none shrink-0'
const ICON_BTN_GHOST = `${ICON_BTN_BASE} bg-surface-light border border-border/60 hover:bg-border/40 active:bg-border/60 transition-colors`
export const ICON_BTN = `${ICON_BTN_GHOST} text-text`
export const ICON_BTN_MUTED = `${ICON_BTN_GHOST} text-text-secondary`
export const ICON_BTN_DANGER = `${ICON_BTN_BASE} border border-danger/20 text-danger hover:bg-danger/10 active:scale-95 transition-all`

// Pill ngày/giờ mở đợt/đơn — tách riêng ngày và giờ thành 2 pill cạnh nhau (thay vì 1
// chuỗi text) để dễ quét mắt hơn khi liệt kê nhiều đợt/đơn liên tiếp. Cùng h-[26px] với
// CHIP để pill và nút chip tròn đứng cạnh nhau (xem TableDetailModal) cao bằng nhau.
export const TIME_PILL = 'h-[26px] whitespace-nowrap inline-flex items-center rounded-full bg-surface-light border border-border/60 px-2.5 text-[11px] font-bold text-text-secondary/70 leading-none'

// Header dùng chung cho modal dạng panel: icon vuông (tuỳ chọn) + tiêu đề (+ dòng phụ
// tuỳ chọn) + nút đóng — cùng 1 khối markup lặp lại y hệt ở 8+ modal trước đây.
// hideClose (thay vì disabled) khi đang xử lý (lưu/xoá) — người dùng không đóng ngang
// giữa lúc thao tác chưa xong.
interface ModalHeaderProps {
    icon?: LucideIcon
    iconColorClass?: string
    iconBgClass?: string
    title: ReactNode
    subtitle?: ReactNode
    subtitleClassName?: string
    onClose?: () => void // bỏ qua được khi hideClose
    hideClose?: boolean
    onBack?: () => void // có → nút ‹ bên trái (trang con quay về menu cha); ẩn cùng hideClose
    className?: string
}

export function ModalHeader({ icon: Icon, iconColorClass = 'text-primary', iconBgClass = 'bg-primary/10', title, subtitle, subtitleClassName = '', onClose, hideClose = false, onBack, className = '' }: ModalHeaderProps) {
    return (
        <div className={`flex items-center justify-between px-5 pt-5 pb-4 border-b border-border/40 ${className}`}>
            <div className="flex items-center gap-2.5 min-w-0">
                {onBack && !hideClose && (
                    <button type="button" onClick={onBack} aria-label="Quay lại" className="-ml-2 p-1.5 text-text-secondary hover:text-text transition-colors rounded-lg hover:bg-surface-light shrink-0">
                        <ChevronLeft size={18} />
                    </button>
                )}
                {Icon && (
                    <div className={`w-8 h-8 rounded-[10px] ${iconBgClass} flex items-center justify-center`}>
                        <Icon size={15} className={iconColorClass} />
                    </div>
                )}
                {subtitle ? (
                    <div>
                        <p className="text-text font-black text-sm leading-none">{title}</p>
                        <p className={`text-text-secondary text-xs mt-0.5 ${subtitleClassName}`}>{subtitle}</p>
                    </div>
                ) : (
                    <p className={`text-text font-black leading-none ${Icon ? 'text-sm' : 'text-base'}`}>{title}</p>
                )}
            </div>
            {!hideClose && (
                <button
                    type="button"
                    onClick={onClose}
                    className="p-1.5 text-text-secondary hover:text-text transition-colors rounded-lg hover:bg-surface-light"
                >
                    <X size={16} />
                </button>
            )}
        </div>
    )
}

// Header dùng cho bottom-sheet đơn giản (chỉ tiêu đề, không icon vuông) + nút đóng
// tròn viền — dáng khác ModalHeader (ghost icon-button, dùng trong Dialog có icon
// vuông); pattern này lặp lại y hệt ở 10+ sheet trước đây.
export function SheetHeader({ title, onClose, closeDisabled = false, className = '' }: { title: ReactNode; onClose: () => void; closeDisabled?: boolean; className?: string }) {
    return (
        <div className={`flex items-center justify-between ${className}`}>
            <span className="text-[16px] font-black text-text">{title}</span>
            <button
                onClick={onClose}
                disabled={closeDisabled}
                className="w-8 h-8 flex items-center justify-center rounded-full bg-surface-light border border-border/60 text-text-secondary hover:text-text transition-all disabled:opacity-50 shrink-0"
            >
                <X size={16} />
            </button>
        </div>
    )
}

// Cặp nút Hủy/Xác nhận dùng chung cho modal dạng form/confirm — lặp lại y hệt ở 6+
// modal trước đây. confirmType='submit' cho modal bọc trong <form onSubmit>
// (không gắn onClick, để form tự submit); 'button' thì gọi onConfirm trực tiếp.
interface ModalActionsProps {
    confirmLabel: ReactNode
    onCancel: () => void
    onConfirm?: () => void // bỏ qua được khi confirmType='submit'
    confirmType?: 'button' | 'submit'
    loading?: boolean
    confirmDisabled?: boolean
    danger?: boolean
}

export function ModalActions({ confirmLabel, onCancel, onConfirm, confirmType = 'button', loading = false, confirmDisabled = false, danger = false }: ModalActionsProps) {
    return (
        <div className="flex gap-2">
            <button
                type="button"
                disabled={loading}
                onClick={onCancel}
                className="flex-1 py-3 rounded-[14px] bg-bg border border-border/60 text-text-secondary font-bold text-sm hover:bg-surface-light transition-colors disabled:opacity-50"
            >
                Hủy
            </button>
            <button
                type={confirmType}
                disabled={loading || confirmDisabled}
                onClick={confirmType === 'button' ? onConfirm : undefined}
                className={`flex-1 py-3 rounded-[14px] font-black text-sm transition-colors disabled:opacity-50 flex items-center justify-center gap-2 ${danger ? 'bg-danger text-white hover:bg-danger/90' : 'bg-primary text-black hover:bg-primary/90'}`}
            >
                {loading ? <Loader size={14} className="animate-spin" /> : confirmLabel}
            </button>
        </div>
    )
}

// Popup "tạo mới" dạng form: Dialog + ModalHeader + thân cuộn + footer Hủy/Tạo. Đang
// saving thì không đóng được (backdrop/nút X) — trang chỉ truyền các ô nhập làm children.
interface FormDialogProps {
    title: ReactNode
    saving: boolean
    canSubmit: boolean
    onClose: () => void
    onConfirm: () => void
    confirmLabel?: string
    children: ReactNode
}

export function FormDialog({ title, saving, canSubmit, onClose, onConfirm, confirmLabel = 'Tạo', children }: FormDialogProps) {
    return (
        <Dialog onClose={() => !saving && onClose()} panelClassName={MODAL_PANEL}>
            <ModalHeader title={title} onClose={onClose} hideClose={saving} />
            <div className="overflow-y-auto overscroll-contain p-5 flex flex-col gap-3 [&>*]:shrink-0">{children}</div>
            <div className="p-5 pt-3 border-t border-border/40">
                <ModalActions confirmLabel={confirmLabel} onCancel={onClose} onConfirm={onConfirm} loading={saving} confirmDisabled={!canSubmit} />
            </div>
        </Dialog>
    )
}
