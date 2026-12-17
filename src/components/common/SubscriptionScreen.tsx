import { useNavigate } from 'react-router-dom'
import type { ReactNode } from 'react'
import type { UUID } from '../../types/domain'
import { ArrowLeft, ArrowRight } from 'lucide-react'
import SubscriptionPanel from './SubscriptionPanel'
import { ICON_BTN } from './ModalShell'

/**
 * SubscriptionScreen — trang đăng ký gói full-screen DÙNG CHUNG.
 * Header form giống /history: nút back bo góc trái + chip tiêu đề canh giữa.
 * 1 gói duy nhất (88.888đ / tháng) → không còn chọn chu kỳ.
 *
 * Một UI duy nhất cho mọi luồng:
 *   - Route /subscription (từ SubscriptionBadge / cổng gói) → backTo = /addresses
 *   - View báo cáo bị khoá (DailyReportPage early-return) → backTo = /pos
 *
 * Props: backTo, preselectAddressId, onDone
 */
// onSkip: nút "Bỏ qua" (mũi tên phải) góc phải header — luôn hiện, không truyền = disable (khoá cứng).
// banner: khối hiện trên bảng gói (vd. mời Chơi lại thử thách quà — SubscriptionPage).
interface Props { backTo?: string; preselectAddressId?: UUID; onDone?: () => void; onSkip?: () => void; banner?: ReactNode; referral?: ReactNode }

export default function SubscriptionScreen({ backTo = '/addresses', preselectAddressId, onDone, onSkip, banner, referral }: Props) {
    const navigate = useNavigate()

    return (
        <div className="flex flex-col h-full max-w-lg mx-auto bg-bg">
            {/* Header: [back] [chip tiêu đề] [Bỏ qua] */}
            <header className="shrink-0 pt-6 pb-4 bg-surface border-b border-border/60 shadow-sm relative z-20 flex items-center px-4 gap-3">
                <button
                    onClick={() => navigate(backTo)}
                    aria-label="Quay lại"
                    className={ICON_BTN}
                >
                    <ArrowLeft size={20} strokeWidth={2.5} />
                </button>

                <div className="flex-1 min-w-0 bg-primary/5 border border-primary/10 shadow-sm rounded-[14px] px-3 py-2.5 flex items-center justify-center">
                    <span className="text-[12px] font-black text-primary uppercase tracking-wide">Đăng ký sử dụng</span>
                </div>

                <button onClick={onSkip} disabled={!onSkip} aria-label="Bỏ qua" className={`${ICON_BTN} disabled:opacity-40 disabled:pointer-events-none`}>
                    <ArrowRight size={20} strokeWidth={2.5} />
                </button>
            </header>

            <div className="flex-1 flex flex-col overflow-y-auto px-4 pt-4">
                {banner}
                <SubscriptionPanel
                    preselectAddressId={preselectAddressId}
                    referral={referral}
                    onDone={onDone || (() => navigate(backTo))}
                />
            </div>
        </div>
    )
}
