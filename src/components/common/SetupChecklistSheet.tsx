import { useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { Check, ChevronRight } from 'lucide-react'
import NoticeSheet, { SECTION_BAND } from './NoticeSheet'
import SaveAccountModal from './SaveAccountModal'
import type { useSetupChecklist } from '../../utils/setupChecklist'

type Setup = NonNullable<ReturnType<typeof useSetupChecklist>>

// Bảng chuông của quán mới: chỉ 2 việc theo thứ tự — Kiểm kê (Tồn quầy + Tồn kho) rồi Tạo tài khoản. Việc xong thì gạch.
export default function SetupChecklistSheet({ setup, onClose }: { setup: Setup; onClose: () => void }) {
    const navigate = useNavigate()
    const [saveOpen, setSaveOpen] = useState(false)
    const auditSub = setup.counter ? 'Còn Tồn kho' : setup.warehouse ? 'Còn Tồn quầy' : 'Tồn quầy và tồn kho'
    const rows = [
        { label: 'Kiểm kê', sub: setup.audit ? null : auditSub, done: setup.audit, go: () => { onClose(); navigate(`/inventory/${setup.counter ? 'warehouse' : 'management'}`) } },
        { label: 'Tạo tài khoản', sub: setup.account ? null : 'Để không mất quán', done: setup.account, go: () => setSaveOpen(true) },
    ]
    return (
        <NoticeSheet icon={null} title="Việc cần làm" count={`${2 - setup.remaining}/2 đã xong`} onClose={onClose} hideAccountRow>
            {/* -mb-3 bù pb-3 của thân NoticeSheet, dòng cuối bỏ gạch dưới: khỏi khoảng trống thừa dưới đáy. Số thứ tự nằm trong chữ để
                chữ các dòng thẳng cột với tiêu đề "Việc cần làm". */}
            <div className="-mb-3">
                {rows.map((r, i) => (
                    <button key={r.label} type="button" disabled={r.done} onClick={r.go} className={`${SECTION_BAND} border-b border-border/60 last:border-b-0 ${r.done ? '' : 'active:bg-primary/20'}`}>
                        <span className="flex-1 min-w-0">
                            <span className={`block ${r.done ? 'text-text-secondary line-through' : 'text-text'}`}>{i + 1}. {r.label}</span>
                            {r.sub && <span className="block mt-0.5 text-[11px] font-bold normal-case tracking-normal text-text-secondary">{r.sub}</span>}
                        </span>
                        {r.done ? <Check size={16} strokeWidth={3} className="shrink-0 text-success" /> : <ChevronRight size={16} className="shrink-0 text-primary" />}
                    </button>
                ))}
            </div>
            {saveOpen && <SaveAccountModal onClose={() => setSaveOpen(false)} />}
        </NoticeSheet>
    )
}
