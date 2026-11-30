import type { ReactNode } from 'react'
import type { Row, UUID } from '../../types/domain'
import { useMonetizationEnabled } from '../../hooks/useEntitlement'
import { computeSubscriptionStatus, expiryTone } from '../../utils/subscriptionStatus'
import { countedLabelVN } from '../../utils/dateVN'

/**
 * Trạng thái gói cước của 1 address card — 1 dòng chấm màu + chữ. Ẩn hẳn khi monetization OFF.
 *
 * Thứ tự ưu tiên:
 *   - không bán hàng hôm nay (hasActivity=false) → "Chưa có đơn hôm nay", bên phải là gói + ngày hết hạn
 *   - chưa có gói (0 row) → "Chưa đăng ký"; hết trial/ân hạn → "Hết dùng thử"
 *   - có gói → "Đang dùng thử" (note='trial'|'grace') | "Đã đăng ký" + còn X ngày. Lấy dòng valid_to muộn nhất
 *     làm gói hiệu lực nên paid nối tiếp trial hiện "Đã đăng ký". Chấm: ≤3 đỏ, ≤7 vàng, còn lại xanh.
 *
 * loading = rows thật chưa về (lúc này rỗng nên sẽ sai thành "Chưa đăng ký") → không render; ẩn
 * hẳn thay vì skeleton để footer không nhảy chiều cao.
 * rows lấy 1 lần cho TẤT CẢ địa chỉ ở AddressStatsContext (tránh N+1 request).
 * Không tự bắt click: bấm footer = bấm card (BranchGrid), cổng gói tự mở paywall khi cần.
 */
interface Props {
    addressId?: UUID | null
    rows?: Row[] | null
    hasActivity?: boolean
    loading?: boolean
}

export default function SubscriptionBadge({ addressId, rows, hasActivity, loading }: Props) {
    const { enabled } = useMonetizationEnabled()

    // Monetization OFF, hoặc chưa có addressId, hoặc rows thật chưa về → không render
    if (!enabled || !addressId || loading) return null

    const { status, daysLeft = 0, validTo, trialEnded } = computeSubscriptionStatus(rows)
    const noneText = trialEnded ? 'Hết dùng thử' : 'Chưa đăng ký'

    if (!hasActivity) {
        const [right, rightClass] = status === 'none'
            ? [noneText, 'text-primary']
            : [`${status === 'trial' ? 'Dùng thử' : 'Đã trả'} đến ${countedLabelVN(validTo!)}`, expiryTone(daysLeft) === 'danger' ? 'text-danger' : 'text-text-secondary']
        return (
            <StatusLine
                id={`sub-badge-inactive-${addressId}`}
                dotClass="bg-text-secondary"
                textClass="text-text-secondary"
                right={right}
                rightClass={rightClass}
            >
                Chưa có đơn hôm nay
            </StatusLine>
        )
    }

    if (status === 'none') {
        return (
            <StatusLine
                id={`sub-badge-locked-${addressId}`}
                dotClass="bg-primary"
                textClass="text-primary"
            >
                {noneText}
            </StatusLine>
        )
    }

    const tone = expiryTone(daysLeft)
    const dotClass = { danger: 'bg-danger', warning: 'bg-warning', success: 'bg-success' }[tone]
    // Chữ trầm (subtitle) cho trạng thái bình thường; chỉ đỏ lên khi gấp (≤3 ngày).
    const textClass = tone === 'danger' ? 'text-danger' : 'text-text-secondary'

    return (
        <StatusLine
            id={`sub-badge-status-${addressId}`}
            dotClass={dotClass}
            textClass={textClass}
            right={`còn ${daysLeft} ngày`}
        >
            {status === 'trial' ? 'Đang dùng thử' : 'Đã đăng ký'}
        </StatusLine>
    )
}

// `right` (vd "còn X ngày") tách hẳn sang lề phải hàng; không truyền (Chưa đăng ký) thì layout co lại bám trái.
// rightClass: màu riêng cho `right`, mặc định theo textClass.
function StatusLine({ id, dotClass, textClass, right, rightClass = textClass, children }: { id: string; dotClass: string; textClass: string; right?: string; rightClass?: string; children: ReactNode }) {
    return (
        <span
            id={id}
            className="w-full flex items-center justify-between gap-2 text-[12px] font-bold"
        >
            <span className="inline-flex items-center gap-1.5">
                <span className={`w-1.5 h-1.5 rounded-full shrink-0 ${dotClass}`} />
                <span className={textClass}>{children}</span>
            </span>
            {right && <span className={rightClass}>{right}</span>}
        </span>
    )
}
