import { useEffect, useState } from 'react'
import { useLocation, useNavigate, Navigate } from 'react-router-dom'
import { Gift, Share2 } from 'lucide-react'
import { createAddressShareCode } from '../services/backupService'
import { copyText } from '../utils/clipboard'
import Skeleton from '../components/common/Skeleton'
import SubscriptionScreen from '../components/common/SubscriptionScreen'
import { useMonetizationEnabled } from '../hooks/useEntitlement'
import { useAddress } from '../contexts/AddressContext'
import { useAddressStats } from '../contexts/AddressStatsContext'
import { useAuth } from '../contexts/AuthContext'
import { computeAccessGate } from '../utils/subscriptionStatus'
import { restartSetupGift } from '../utils/setupChecklist'
import { supabase } from '../lib/supabaseClient'

/**
 * SubscriptionPage — route /subscription. Vỏ mỏng đọc nav state rồi render
 * <SubscriptionScreen> (UI đăng ký gói dùng chung). Dùng cho luồng từ
 * SubscriptionBadge, cổng gói ở AddressSelectPage và trang báo cáo bị khoá.
 *
 * Nav state: { preselectAddressId, from, locked?, skipTo?, skipState? }
 *   "Bỏ qua" (và "Xong" sau khi trả tiền) → vào địa chỉ preselect, tới skipTo (mặc định /pos).
 *   Khoá cứng (tính tại chỗ từ rows, không tin nav state) → "Bỏ qua" bị disable. Admin luôn bỏ qua được.
 */
export default function SubscriptionPage() {
    const location = useLocation()
    const navigate = useNavigate()
    const { addresses, setSelectedAddress } = useAddress()
    const { subscriptionRowsMap, refreshSubscriptionStatuses } = useAddressStats()
    const { isAdmin } = useAuth()
    const { enabled, loading } = useMonetizationEnabled()
    const { preselectAddressId, from, locked, skipTo = '/pos', skipState } = location.state || {}
    // Quán mới lỡ thử thách quà (hết dùng thử ở đây) mà còn lượt → mời Chơi lại thay vì chỉ có trả phí (restart_setup_gift).
    const [canRetry, setCanRetry] = useState(false)
    const [retrying, setRetrying] = useState(false)
    const [retryError, setRetryError] = useState('')
    const [invite, setInvite] = useState<'idle' | 'busy' | 'copied' | 'error'>('idle')
    // Link mời tạo SẴN lúc vào trang: navigator.share (Safari) đòi chạy ngay trong cú chạm — await RPC trước đó làm mất quyền,
    // bấm mà không có sheet. RPC tạo-hoặc-dùng-lại nên mở trang nhiều lần vẫn 1 mã/địa chỉ. Lỗi (vd nhân viên) thì để sendInvite tự xử.
    const [refUrl, setRefUrl] = useState('')
    useEffect(() => {
        if (!preselectAddressId) return
        supabase.rpc('setup_gift_status', { p_address_id: preselectAddressId }).then(({ data }) => setCanRetry(!!data?.can_retry))
        createAddressShareCode(preselectAddressId).then(code => setRefUrl(`${window.location.origin}/login?ref=${code}`)).catch(() => {})
    }, [preselectAddressId])

    // Đang đọc server flag → chờ (tránh redirect nhầm trước khi biết trạng thái).
    // Cùng khung xương với PageLoading (App.tsx) → chuyển từ fallback lazy sang đây không nháy trắng.
    if (loading) return (
        <div className="flex flex-col items-center justify-center min-h-screen bg-bg px-6">
            <div className="w-full max-w-sm space-y-3">
                <Skeleton className="h-14 w-full" />
                <Skeleton className="h-14 w-full" />
                <Skeleton className="h-10 w-3/4 mx-auto" />
            </div>
        </div>
    )
    // Monetization OFF (client build hoặc server app_config) → không có trang đăng ký: đi tiếp tới đích (vd Danh mục
    // của địa chỉ vừa tạo, đã chọn sẵn) thay vì /pos.
    if (!enabled) return <Navigate to={skipTo} replace state={skipState} />
    const addr = addresses.find(a => a.id === preselectAddressId)
    const enter = addr
        ? () => { setSelectedAddress(addr); navigate(skipTo, { replace: skipTo === '/pos', state: skipState }) }
        : undefined
    // locked (từ cổng /addresses) chỉ làm chặt hơn, không nới được → nav state giả cũng không lách được.
    const hard = !isAdmin && (locked || computeAccessGate(subscriptionRowsMap[preselectAddressId]) === 'hard')

    // Mời bạn (section "Giới thiệu", luôn hiện khi có địa chỉ). Một chạm → sheet chia sẻ hệ điều hành (Zalo, Messenger, tin nhắn…),
    // link tách riêng khỏi lời nhắn. Không có sheet (máy tính, webview) hoặc share bị từ chối → chép link.
    // Người nhận mở /login?ref=MÃ: tên quán mở sẵn, mã khóa cứng, KHÔNG chép cấu hình.
    const sendInvite = async (addressId: string) => {
        setInvite('busy')
        try {
            // refUrl chưa kịp có (mạng chậm) → tạo ở đây; share sau await có thể bị Safari từ chối → rơi xuống chép link.
            const url = refUrl || `${window.location.origin}/login?ref=${await createAddressShareCode(addressId)}`
            if (navigator.share) {
                try { await navigator.share({ text: 'Mình đang dùng KOPOS để quản lý quán, bạn thử xem nhé', url }); return setInvite('idle') }
                catch (e) { if ((e as Error).name === 'AbortError') return setInvite('idle') } // user hủy; lỗi khác → chép link
            }
            if (await copyText(url)) { setInvite('copied'); setTimeout(() => setInvite('idle'), 2000) }
            else { window.prompt('Chép link này gửi bạn bè', url); setInvite('idle') } // ponytail: webview chặn clipboard → hộp thoại có sẵn link để chọn-chép
        } catch { setInvite('error') }
    }

    const retry = async () => {
        setRetrying(true)
        setRetryError('')
        const err = await restartSetupGift(preselectAddressId)
        if (err === null) await refreshSubscriptionStatuses() // dòng dùng thử mới → cổng gói mở
        setRetrying(false)
        if (err !== null) return setRetryError(err || 'Không chơi lại được, thử lại sau')
        enter?.()
    }

    return (
        <SubscriptionScreen
            referral={addr && (
                <button type="button" disabled={invite === 'busy'} onClick={() => sendInvite(addr.id)}
                    className="w-full p-4 rounded-[16px] bg-surface border border-border/50 flex items-center gap-3 text-left active:scale-[0.99] transition disabled:opacity-60">
                    <span className="flex-1 min-w-0">
                        <span className="block text-[13px] font-bold text-text">Tạo mã giới thiệu</span>
                        <span className={`block text-[12px] ${invite === 'error' ? 'text-danger' : 'text-text-dim'}`}>
                            {invite === 'busy' ? 'Đang tạo…' : invite === 'copied' ? 'Đã chép link' : invite === 'error' ? 'Không tạo được, bấm để thử lại' : 'Họ trả tiền lần đầu, bạn được +1 tháng'}
                        </span>
                    </span>
                    <Share2 size={18} className="shrink-0 text-text-secondary" />
                </button>
            )}
            banner={canRetry && enter && (
                <div className="mb-4 p-4 rounded-[16px] bg-surface border border-primary/30">
                    <div className="flex items-center gap-3">
                        <Gift size={22} className="shrink-0 text-primary" />
                        <div className="flex-1 min-w-0">
                            <p className="text-[13px] font-bold text-text">Lỡ thử thách nhận 88.888đ?</p>
                            <p className="text-[12px] text-text-dim">Chơi lại 3 ngày dùng thử để nhận quà</p>
                        </div>
                        <button type="button" disabled={retrying} onClick={retry}
                            className="shrink-0 px-4 py-2.5 rounded-[12px] bg-primary text-white text-[12px] font-black uppercase active:scale-[0.98] transition disabled:opacity-60">
                            {retrying ? '…' : 'Chơi lại'}
                        </button>
                    </div>
                    {retryError && <p className="mt-2 text-[12px] text-danger">{retryError}</p>}
                </div>
            )}
            backTo={from || '/addresses'}
            preselectAddressId={preselectAddressId}
            onSkip={hard ? undefined : enter} // hard: chỉ vào được sau khi trả tiền (onDone)
            onDone={enter}
        />
    )
}
