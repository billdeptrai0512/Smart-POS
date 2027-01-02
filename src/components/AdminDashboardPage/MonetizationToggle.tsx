import { useState, useEffect } from 'react'
import { useAuth } from '../../contexts/AuthContext'
import { fetchMonetizationEnabled, setMonetizationEnabled } from '../../services/adminService'
import ToggleSwitch from '../common/ToggleSwitch'
import { errorMessage } from '../../utils/errorMessage'

/**
 * MonetizationToggle — công tắc nổi góc phải dưới, bật/tắt monetization runtime (server kill switch).
 * CHỈ admin thấy. Ghi vào app_config.monetization_enabled qua RPC admin_set_app_config
 * (bảng chỉ có RLS SELECT → phải qua RPC SECURITY DEFINER).
 *
 * Đổi xong reload trang để toàn app (cache server flag ở useEntitlement) nhận trạng thái mới.
 */
export default function MonetizationToggle() {
    const { isAdmin } = useAuth()
    const [on, setOn] = useState<boolean | null>(null)   // null = đang tải
    const [busy, setBusy] = useState(false)
    const [confirming, setConfirming] = useState(false) // chạm 2 lần mới đổi: nút nổi dễ bấm nhầm mà ảnh hưởng mọi khách

    useEffect(() => {
        if (!isAdmin) return
        let cancelled = false
        // Lỗi đọc = coi như đang tắt (giữ hành vi cũ), không để công tắc kẹt ở trạng thái đang tải.
        fetchMonetizationEnabled().catch(() => false).then((enabled) => {
            if (!cancelled) setOn(enabled)
        })
        return () => { cancelled = true }
    }, [isAdmin])

    if (!isAdmin) return null

    const handleToggle = async () => {
        if (busy || on === null) return
        if (!confirming) {
            setConfirming(true)
            setTimeout(() => setConfirming(false), 4000)
            return
        }
        setConfirming(false)
        setBusy(true)
        try {
            await setMonetizationEnabled(!on)
            // Reload để cache server flag + toàn bộ gate nhận trạng thái mới.
            window.location.reload()
        } catch (e) {
            alert('Lỗi: ' + errorMessage(e, 'không rõ nguyên nhân'))
            setBusy(false)
        }
    }

    return (
        <div className={`fixed right-4 bottom-[max(env(safe-area-inset-bottom),16px)] z-40 bg-surface border ${confirming ? 'border-warning' : 'border-border-light'} rounded-full shadow-xl pl-4 pr-2 py-2 flex items-center gap-3`}>
            <span className={`text-[13px] font-black ${confirming ? 'text-warning' : 'text-text'}`}>{confirming ? `Chạm lần nữa để ${on ? 'tắt' : 'bật'}` : 'Tính tiền user'}</span>
            <ToggleSwitch checked={!!on} onChange={handleToggle} disabled={busy || on === null} label="Bật/tắt thu phí (server)" />
        </div>
    )
}
