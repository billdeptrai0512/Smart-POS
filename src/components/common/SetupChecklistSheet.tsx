import { useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { Check, ChevronRight, Gift } from 'lucide-react'
import NoticeSheet, { SECTION_BAND } from './NoticeSheet'
import SaveAccountModal from './SaveAccountModal'
import { markSetupStep, SETUP_DAYS, type useSetupChecklist } from '../../utils/setupChecklist'
import { supabase } from '../../lib/supabaseClient'
import { PLAN } from '../../constants/monetization'
import { errorMessage } from '../../utils/errorMessage'

type Setup = NonNullable<ReturnType<typeof useSetupChecklist>>

// Bảng chuông của quán mới: 6 việc theo thứ tự ngày đầu — Tạo tài khoản (nhanh, giữ được thực đơn đã nhập), Tạo món mới, Tạo nguyên liệu
// mới, Kiểm kê (Tồn quầy + Tồn kho), Bán đơn đầu tiên, Nhập thực thu lúc đóng ca. Việc xong thì gạch + ✓. Xong đủ → nút Nhận quà
// (claim_setup_gift — server tự kiểm lại 6 việc, chỉ nhận trong 3 ngày dùng thử).
// beforeGo: /addresses chưa chọn quán → chọn trước khi sang trang của quán.
export default function SetupChecklistSheet({ setup, onClose, beforeGo }: { setup: Setup; onClose: () => void; beforeGo?: () => void }) {
    const navigate = useNavigate()
    const [saveOpen, setSaveOpen] = useState(false)
    const [claiming, setClaiming] = useState(false)
    const [claimError, setClaimError] = useState('')
    const claim = async () => {
        setClaiming(true)
        setClaimError('')
        const { error } = await supabase.rpc('claim_setup_gift', { p_address_id: setup.addressId })
        setClaiming(false)
        if (error) return setClaimError(errorMessage(error, 'Không nhận được quà, thử lại sau'))
        markSetupStep(setup.addressId, 'gift') // xong hẳn → chuông về như quán thường
        onClose()
    }
    const goTo = (path: string) => { onClose(); beforeGo?.(); navigate(path) }
    const rows = [
        { label: 'Tạo tài khoản', done: setup.account, count: `${setup.account ? 1 : 0}/1`, go: () => setSaveOpen(true) },
        { label: 'Tạo thực đơn mới', done: setup.product, count: `${+setup.product}/1`, go: () => goTo('/category/recipes') },
        { label: 'Tạo nguyên liệu mới', done: setup.ingredient, count: `${+setup.ingredient}/1`, go: () => goTo('/inventory/stocking') },
        // Việc mỗi ngày: x/3 = số ngày đã làm trong 3 ngày dùng thử. Kiểm kê: Tồn kho 1 lần (khai tồn ban đầu) rồi Tồn quầy mỗi ngày.
        { label: 'Kiểm kê tồn kho', done: setup.audit, count: `${setup.counterDays}/${SETUP_DAYS}`, go: () => goTo(`/inventory/${setup.warehouse ? 'management' : 'warehouse'}`) },
        { label: 'Bán đơn', done: setup.order, count: `${setup.orderDays}/${SETUP_DAYS}`, go: () => goTo('/pos') },
        { label: 'Nhập thực thu', done: setup.cash, count: `${setup.cashDays}/${SETUP_DAYS}`, go: () => goTo('/report/cashflow') },
    ]
    return (
        <NoticeSheet
            icon={<span className="shrink-0 text-[12px] font-black text-primary tabular-nums">{rows.length - setup.tasksLeft}/{rows.length}</span>}
            title="Việc cần làm"
            onClose={onClose}
            hideAccountRow
        >
            {/* Cùng khuôn bảng "Bạn cần chuẩn bị" (PrepPinBar/ShiftPrepCard): mỗi việc một dải nhóm, x/y bên phải. */}
            {rows.map((r, i) => (
                <button key={r.label} type="button" disabled={r.done} onClick={r.go} className={`${SECTION_BAND} ${i === 0 ? '-mt-1' : 'mt-2'} bg-surface-light text-text-secondary`}>
                    <span className={`flex-1 ${r.done ? 'line-through' : ''}`}>{r.label}</span>
                    <span className="tabular-nums opacity-70">{r.count}</span>
                    {r.done ? <Check size={16} className="text-success" /> : <ChevronRight size={16} />}
                </button>
            ))}
            {/* Quà: làm đủ 6 việc (3 việc mỗi ngày đủ 3 ngày) thì bấm nhận 1 tháng (giá gói), nối tiếp sau 3 ngày dùng thử. */}
            <button type="button" disabled={setup.tasksLeft > 0 || claiming} onClick={claim}
                className={`${SECTION_BAND} mt-2 ${setup.tasksLeft ? 'bg-surface-light text-text-secondary opacity-60' : 'bg-primary text-white'}`}>
                <Gift size={16} />
                <span className="flex-1">{claiming ? 'Đang nhận quà…' : `Nhận quà ${PLAN.price.toLocaleString('en-US')}đ · ${PLAN.periodLabel}`}</span>
            </button>
            <p className="mt-2 text-[12px] text-text-secondary">{claimError || 'Kiểm kê, bán đơn và nhập thực thu mỗi ngày, đủ 3 ngày dùng thử để nhận 1 tháng miễn phí.'}</p>
            {saveOpen && <SaveAccountModal onClose={() => setSaveOpen(false)} />}
        </NoticeSheet>
    )
}
