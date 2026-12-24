import { useState, useEffect } from 'react'
import { Power } from 'lucide-react'
import { useAuth } from '../../contexts/AuthContext'
import { fetchMonetizationEnabled, setMonetizationEnabled } from '../../services/adminService'
import ToggleSwitch from '../common/ToggleSwitch'
import { errorMessage } from '../../utils/errorMessage'

/**
 * MonetizationToggle — công tắc bật/tắt monetization runtime (server kill switch).
 * CHỈ admin thấy. Ghi vào app_config.monetization_enabled qua RPC admin_set_app_config
 * (bảng chỉ có RLS SELECT → phải qua RPC SECURITY DEFINER).
 *
 * Đổi xong reload trang để toàn app (cache server flag ở useEntitlement) nhận trạng thái mới.
 */
export default function MonetizationToggle() {
    const { isAdmin } = useAuth()
    const [on, setOn] = useState<boolean | null>(null)   // null = đang tải
    const [busy, setBusy] = useState(false)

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
        <div className="bg-surface border border-border/60 rounded-[20px] p-3 flex items-center gap-3">
            <div className={`w-9 h-9 rounded-full flex items-center justify-center shrink-0 ${on ? 'bg-primary/10' : 'bg-surface-light'}`}>
                <Power size={16} className={on ? 'text-primary' : 'text-text-secondary'} />
            </div>
            <div className="flex-1 min-w-0">
                <p className="text-text text-sm font-black">Tính tiền user</p>
            </div>
            <ToggleSwitch checked={!!on} onChange={handleToggle} disabled={busy || on === null} label="Bật/tắt thu phí (server)" />
        </div>
    )
}
