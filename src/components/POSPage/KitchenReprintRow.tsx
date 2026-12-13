import { useState } from 'react'
import { ChefHat, Loader } from 'lucide-react'
import { useCart } from '../../contexts/CartContext'
import { useAddress } from '../../contexts/AddressContext'
import { nativePrinterIp } from '../../lib/escposBitmap'
import { printKitchenTicket } from '../common/KitchenTicket'
import { MenuRow } from '../common/CardMenu'
import type { TableRound } from '../../services/orderService'

// In lại phiếu bếp cho 1 đợt/đơn (dòng trong CardMenu của TableDetailModal, TakeawayListModal) —
// khi lần in tự động lúc tạo đơn bị lỗi (máy bếp tắt, rớt mạng) hoặc bếp làm mất phiếu. Phiếu
// mang tiêu đề "IN LẠI" để bếp không làm trùng món. Ẩn trên web / địa chỉ chưa cấu hình IP máy bếp.
export default function KitchenReprintRow({ round, tableName }: { round: Pick<TableRound, 'orderNo' | 'lines'>; tableName: string | null }) {
    const { showError } = useCart()
    const { selectedAddress } = useAddress()
    const [printing, setPrinting] = useState(false)
    const ip = nativePrinterIp(selectedAddress?.kitchen_printer_ip)
    if (!ip) return null

    const reprint = async () => {
        if (printing) return
        setPrinting(true)
        try {
            await printKitchenTicket(ip, { orderNo: round.orderNo, tableName, lines: round.lines, tag: 'IN LẠI' })
        } catch (err) {
            showError(err, 'In phiếu bếp')
        } finally {
            setPrinting(false)
        }
    }

    return <MenuRow label="In phiếu bếp" tone="text-primary" icon={printing ? <Loader size={16} className="animate-spin" /> : <ChefHat size={16} />} onClick={reprint} />
}
