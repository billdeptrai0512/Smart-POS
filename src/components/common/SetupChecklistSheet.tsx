import { useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { Check, ChevronRight } from 'lucide-react'
import NoticeSheet, { SECTION_BAND } from './NoticeSheet'
import SaveAccountModal from './SaveAccountModal'
import type { useSetupChecklist } from '../../utils/setupChecklist'

type Setup = NonNullable<ReturnType<typeof useSetupChecklist>>

// Bảng chuông của quán mới: 4 việc theo thứ tự ngày đầu — Tạo tài khoản (nhanh, giữ được thực đơn đã nhập), Kiểm kê (Tồn quầy + Tồn kho),
// Bán đơn đầu tiên, Nhập thực thu lúc đóng ca. Việc xong thì gạch + ✓.
// beforeGo: /addresses chưa chọn quán → chọn trước khi sang trang của quán.
export default function SetupChecklistSheet({ setup, onClose, beforeGo }: { setup: Setup; onClose: () => void; beforeGo?: () => void }) {
    const navigate = useNavigate()
    const [saveOpen, setSaveOpen] = useState(false)
    const goTo = (path: string) => { onClose(); beforeGo?.(); navigate(path) }
    const rows = [
        { label: 'Tạo tài khoản', done: setup.account, count: `${setup.account ? 1 : 0}/1`, go: () => setSaveOpen(true) },
        { label: 'Kiểm kê', done: setup.audit, count: `${+setup.counter + +setup.warehouse}/2`, go: () => goTo(`/inventory/${setup.warehouse ? 'management' : 'warehouse'}`) },
        { label: 'Bán đơn đầu tiên', done: setup.order, count: `${+setup.order}/1`, go: () => goTo('/pos') },
        { label: 'Nhập thực thu', done: setup.cash, count: `${+setup.cash}/1`, go: () => goTo('/report/cashflow') },
    ]
    return (
        <NoticeSheet
            icon={<span className="shrink-0 text-[12px] font-black text-primary tabular-nums">{rows.length - setup.remaining}/{rows.length} đã xong</span>}
            title="Việc cần làm"
            onClose={onClose}
            hideAccountRow
        >
            {/* Cùng khuôn bảng "Bạn cần chuẩn bị" (PrepPinBar/ShiftPrepCard): mỗi việc một dải nhóm, x/y bên phải. Kiểm kê: x/2 = Tồn kho, Tồn quầy;
                bấm vào mở Tồn kho trước (khai tồn ban đầu), xác nhận xong Tồn kho mới sang Tồn quầy. */}
            {rows.map((r, i) => (
                <button key={r.label} type="button" disabled={r.done} onClick={r.go} className={`${SECTION_BAND} ${i === 0 ? '-mt-1' : 'mt-2'} bg-surface-light text-text-secondary`}>
                    <span className={`flex-1 ${r.done ? 'line-through' : ''}`}>{r.label}</span>
                    <span className="tabular-nums opacity-70">{r.count}</span>
                    {r.done ? <Check size={16} className="text-success" /> : <ChevronRight size={16} />}
                </button>
            ))}
            {saveOpen && <SaveAccountModal onClose={() => setSaveOpen(false)} />}
        </NoticeSheet>
    )
}
