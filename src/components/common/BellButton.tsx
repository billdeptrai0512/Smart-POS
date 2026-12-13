import { useSyncExternalStore } from 'react'
import { Bell } from 'lucide-react'
import { NAV_ICON_BTN } from '../../constants/navStyles'
import { onboardingHintClass } from '../../utils/onboardingHint'
import { isTourActive, subscribeTour } from '../../utils/tourState'

// Chuông "Việc cần làm" dùng chung mọi trang. Còn việc (và bảng đang đóng) → viền chớp trước, ô số bật sau (.badge-after-hint).
export default function BellButton({ count: pending, open, onClick }: { count: number; open: boolean; onClick: () => void }) {
    // Đang xem guide trang → chuông im (chưa chớp, chưa hiện số); guide xong mới chạy.
    const count = useSyncExternalStore(subscribeTour, isTourActive) ? 0 : pending
    return (
        <button type="button" aria-label="Việc cần làm" onClick={onClick} className={`${NAV_ICON_BTN} ${onboardingHintClass(count > 0 && !open, 'calm')}`}>
            <Bell size={19} className={count > 0 ? `text-primary ${open ? '' : 'bell-shake'}` : ''} />
            {/* 1 chữ số: ô vuông 20×20 → tròn hẳn; ≥2 chữ số: giãn ngang thành viên thuốc */}
            {count > 0 && (
                <span className={`badge-after-hint absolute -top-1.5 -right-1.5 h-5 ${count > 9 ? 'px-1.5' : 'w-5 pl-px'} rounded-full bg-primary text-white text-[11px] font-black flex items-center justify-center leading-none pt-px tabular-nums ring-2 ring-surface`}>{count}</span>
            )}
        </button>
    )
}
