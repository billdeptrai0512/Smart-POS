import { Fragment, useState } from 'react'
import { Check, ChevronRight } from 'lucide-react'
import type { NewShop } from '../../services/onboardingFunnelService'
import ZaloButton from '../common/ZaloButton'
import { giftMissing, nextText, quietText, statusOf, stepsOf } from '../../utils/newShops'

const FIRST = 10 // quán kẹt xếp trước, quán ổn xếp sau; quán rớt cuối cùng

// Quán mới: mỗi quán một dòng, quán kẹt lên đầu. Quán ít nên xem từng quán có ích hơn phễu %.
export default function NewShopsCard({ shops }: { shops: NewShop[] }) {
    const now = new Date().getTime() // tính lại mỗi lần vẽ → bấm làm mới là giờ im lặng cập nhật
    const [open, setOpen] = useState<string | null>(null)
    const [all, setAll] = useState(false)
    // Quán đã xoá thì không còn ai để liên lạc → chỉ đếm, không liệt kê.
    const deleted = shops.filter((s) => s.deleted)
    const unsaved = deleted.filter((s) => !s.done.account).length
    const rows = shops
        .filter((s) => !s.deleted)
        .map((s) => { const quiet = (now - new Date(s.last_seen_at).getTime()) / 3_600_000; return { s, quiet, st: statusOf(s, quiet) } })
        .sort((a, b) => a.st.rank - b.st.rank || a.quiet - b.quiet)

    return (
        <div className="bg-surface border border-border/60 rounded-[20px] p-4">
            <h3 className="pb-3 border-b border-border/60 text-[12px] font-black uppercase tracking-wide text-text-secondary">Phễu quán mới</h3>
            {rows.length === 0 && <p className="pt-3 text-[12px] text-text-secondary">Không có quán mới nào</p>}
            {(all ? rows : rows.slice(0, FIRST)).map(({ s, quiet, st }) => {
                const steps = stepsOf(s)
                const isOpen = open === s.id
                return (
                    <div key={s.id} className="border-b border-border/40 last:border-0">
                        <button onClick={() => setOpen(isOpen ? null : s.id)} aria-expanded={isOpen} className="w-full py-3 text-left">
                            <div className="flex items-center gap-2">
                                <span className="flex-1 min-w-0 truncate text-[13px] font-bold text-text">{s.name}</span>
                                <span className={`shrink-0 text-[10px] font-black px-2 py-0.5 rounded-full ${st.cls}`}>{st.label}</span>
                                <ChevronRight size={14} className={`shrink-0 text-text-dim transition-transform ${isOpen ? 'rotate-90' : ''}`} />
                            </div>
                            <div className="flex gap-1 my-2">
                                {steps.map((x) => <i key={x.label} className={`flex-1 h-1.5 rounded-full ${x.done ? (s.done.day2 ? 'bg-success' : 'bg-primary') : 'bg-surface-light'}`} />)}
                            </div>
                            <div className="flex justify-between gap-2 text-[11px] text-text-secondary">
                                <span className="truncate">Chưa xong: <b className="text-text">{nextText(s)}</b></span>
                                <span className="shrink-0">{quietText(quiet)}</span>
                            </div>
                        </button>
                        {isOpen && (
                            <div className="pb-3 flex flex-col gap-1.5">
                                {steps.map((x, i) => (<Fragment key={x.key}>
                                    <div className={`flex items-center gap-2 text-[12px] ${x.done ? 'text-text-secondary' : 'font-bold text-text'}`}>
                                        {x.done ? <Check size={14} className="text-success" /> : <i className="w-3.5 h-3.5 rounded-full border-2 border-border" />}
                                        {x.label}
                                        {i === steps.length - 1 && <span className="ml-auto flex"><ZaloButton phone={s.phone} /></span>}
                                    </div>
                                    {x.key === 'gift' && giftMissing(s).map((m) => <p key={m} className="pl-[22px] text-[11px] text-text-secondary">{m}</p>)}
                                </Fragment>))}
                            </div>
                        )}
                    </div>
                )
            })}
            {!all && rows.length > FIRST && (
                <button onClick={() => setAll(true)} className="w-full pt-3 text-[12px] font-bold text-primary">Xem thêm {rows.length - FIRST} quán</button>
            )}
            {deleted.length > 0 && (
                <p className="pt-3 text-[12px] text-text-secondary">
                    <b className="text-text">{deleted.length} quán đã xoá</b> trong 30 ngày, {unsaved} quán không lưu tài khoản
                </p>
            )}
        </div>
    )
}
