import { useState } from 'react'
import { Dialog, ModalHeader } from '../common/ModalShell'
import { formatVND } from '../../utils'

const DENOMS = [500_000, 200_000, 100_000, 50_000, 20_000, 10_000, 5_000, 2_000, 1_000]

// Máy tính kiểm đếm tiền mặt: gõ số tờ mỗi mệnh giá → thành tiền, tổng tiền. Không lưu, đóng là mất.
// Báo cáo gộp (branch): đếm riêng từng chi nhánh, kèm số cần có để đối chiếu.
export default function CashCountModal({ onClose, branch }: { onClose: () => void; branch?: { name: string; expected: number } }) {
    const [qty, setQty] = useState<Record<number, number>>({})
    const total = DENOMS.reduce((s, d) => s + d * (qty[d] || 0), 0)
    return (
        <Dialog onClose={onClose} panelClassName="w-full max-w-sm mx-4 bg-surface border border-border/60 rounded-[24px] shadow-2xl overflow-hidden">
            <ModalHeader title={branch ? `Tiền mặt · ${branch.name}` : 'Tiền mặt'} onClose={onClose} />
            <div className="p-5 flex flex-col gap-1">
                <div className="grid grid-cols-[1fr_72px_1fr] gap-2 pb-2 mb-1 border-b border-border/60 text-[11px] font-black uppercase tracking-wide text-text-secondary">
                    <span>Mệnh giá</span><span className="text-center">SL</span><span className="text-right">Thành tiền</span>
                </div>
                {DENOMS.map(d => (
                    <div key={d} className="grid grid-cols-[1fr_72px_1fr] gap-2 items-center text-[13px] font-bold tabular-nums">
                        <span className="text-text-secondary">{d.toLocaleString('vi-VN')}</span>
                        <input
                            inputMode="numeric" placeholder="0" value={qty[d] || ''}
                            onChange={e => setQty(q => ({ ...q, [d]: Number(e.target.value.replace(/\D/g, '')) }))}
                            className="h-8 rounded-lg bg-bg border border-border/60 text-center text-text focus:outline-none focus:border-primary/60"
                        />
                        <span className="text-right text-text">{qty[d] ? formatVND(d * qty[d]) : '-'}</span>
                    </div>
                ))}
                <div className="flex justify-between border-t border-border/60 mt-2 pt-3 text-[14px] font-black text-text uppercase"><span>Tổng cộng</span><span className="tabular-nums text-success">{formatVND(total)}</span></div>
                {branch && <div className="flex justify-between text-[12px] font-bold text-text-secondary"><span>Cần có</span><span className="tabular-nums">{formatVND(branch.expected)}</span></div>}
            </div>
        </Dialog>
    )
}
