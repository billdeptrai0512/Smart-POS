import { useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { Check, ChevronRight } from 'lucide-react'
import NoticeSheet from './NoticeSheet'
import SaveAccountModal from './SaveAccountModal'
import type { useSetupChecklist } from '../../utils/setupChecklist'

type Setup = NonNullable<ReturnType<typeof useSetupChecklist>>

// Bảng chuông của quán mới: chỉ 2 việc theo thứ tự — Tạo tài khoản (nhanh, giữ được thực đơn đã nhập) rồi Kiểm kê (Tồn quầy + Tồn kho). Việc xong thì gạch.
export default function SetupChecklistSheet({ setup, onClose }: { setup: Setup; onClose: () => void }) {
    const navigate = useNavigate()
    const [saveOpen, setSaveOpen] = useState(false)
    const rows = [
        { label: 'Tạo tài khoản', done: setup.account, go: () => setSaveOpen(true) },
        { label: 'Kiểm kê', done: setup.audit, go: () => { onClose(); navigate(`/inventory/${setup.counter ? 'warehouse' : 'management'}`) } },
    ]
    return (
        <NoticeSheet icon={null} title="Việc cần làm" count={`${2 - setup.remaining}/2 đã xong`} onClose={onClose} hideAccountRow>
            {/* -mb-3 bù pb-3 của thân NoticeSheet, dòng cuối bỏ gạch dưới: khỏi khoảng trống thừa dưới đáy. Chữ các dòng thẳng cột với
                tiêu đề "Việc cần làm"; việc viết thường cỡ 14 (như tên món/nguyên liệu) để tách khỏi nhãn tiêu đề in hoa nhỏ. */}
            <div className="-mb-3">
                {rows.map(r => (
                    <button key={r.label} type="button" disabled={r.done} onClick={r.go} className={`-mx-5 w-[calc(100%+2.5rem)] px-5 py-3.5 flex items-center gap-2 text-left text-[14px] font-bold border-b border-border/60 last:border-b-0 ${r.done ? '' : 'active:bg-primary/20'}`}>
                        <span className={`flex-1 min-w-0 ${r.done ? 'text-text-secondary line-through' : 'text-text'}`}>{r.label}</span>
                        {r.done ? <Check size={16} strokeWidth={3} className="shrink-0 text-success" /> : <ChevronRight size={16} className="shrink-0 text-primary" />}
                    </button>
                ))}
            </div>
            {saveOpen && <SaveAccountModal onClose={() => setSaveOpen(false)} />}
        </NoticeSheet>
    )
}
