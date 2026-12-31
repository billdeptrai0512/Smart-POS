import { useEffect, useState } from 'react'
import { Check, ChevronRight, Gift, Share2, X } from 'lucide-react'
import { createAddressShareCode } from '../../services/backupService'
import { copyText } from '../../utils/clipboard'
import type { Address } from '../../types/domain'
import { ACTION_PANEL, Dialog } from './ModalShell'

// Mời bạn — nút hộp quà cạnh ô tìm ở /addresses (compact) và thẻ ở trang gói. Bấm → popup mời.
export default function ReferralCard({ address, compact }: { address: Address; compact?: boolean }) {
    const [open, setOpen] = useState(false)
    return (
        <>
            {compact ? (
                <button type="button" aria-label="Giới thiệu bạn bè" title="Giới thiệu bạn bè" onClick={() => setOpen(true)}
                    className="shrink-0 w-11 h-11 flex items-center justify-center rounded-[12px] bg-info/10 border border-info/30 text-info active:scale-95 transition-all">
                    <Gift size={18} />
                </button>
            ) : (
                <button type="button" onClick={() => setOpen(true)}
                    className="w-full p-4 rounded-[16px] bg-surface border border-border/50 flex items-center gap-3 text-left active:scale-[0.99] transition">
                    <Gift size={20} className="shrink-0 text-info" />
                    <span className="flex-1 min-w-0">
                        <span className="block text-[13px] font-bold text-text">Giới thiệu bạn bè</span>
                        <span className="block text-[12px] text-text-dim">Họ trả tiền lần đầu, bạn được +1 tháng</span>
                    </span>
                    <ChevronRight size={16} className="shrink-0 text-text-dim" />
                </button>
            )}
            {open && <InviteDialog address={address} onClose={() => setOpen(false)} />}
        </>
    )
}

// Link /login?ref=MÃ: chỉ tính giới thiệu, không chép cấu hình.
function InviteDialog({ address, onClose }: { address: Address; onClose: () => void }) {
    const [status, setStatus] = useState<'idle' | 'copied'>('idle')
    // Link tạo SẴN trước khi bấm Gửi: navigator.share (Safari) đòi chạy ngay trong cú chạm, await RPC trước đó là mất quyền.
    const [link, setLink] = useState<{ url: string | null } | null>(null) // null = đang tạo; url null = lỗi
    const [attempt, setAttempt] = useState(0)
    useEffect(() => {
        let stale = false
        createAddressShareCode(address.id).then(
            code => { if (!stale) setLink({ url: `${window.location.origin}/login?ref=${code}` }) },
            () => { if (!stale) setLink({ url: null }) },
        )
        return () => { stale = true }
    }, [address.id, attempt])

    const send = async () => {
        if (!link) return
        if (!link.url) { setLink(null); setAttempt(n => n + 1); return } // tạo lỗi → bấm để thử lại
        if (navigator.share) {
            try { await navigator.share({ text: 'Mình đang dùng KOPOS để quản lý quán, bạn thử xem nhé', url: link.url }); return }
            catch (e) { if ((e as Error).name === 'AbortError') return } // user hủy; lỗi khác → chép link
        }
        if (await copyText(link.url)) { setStatus('copied'); setTimeout(() => setStatus('idle'), 2000) }
        else window.prompt('Chép link này gửi bạn bè', link.url) // ponytail: webview chặn clipboard → hộp thoại có sẵn link để chọn-chép
    }

    return (
        <Dialog onClose={onClose} panelClassName={ACTION_PANEL}>
            <button type="button" aria-label="Đóng" onClick={onClose} className="absolute top-3 right-3 w-9 h-9 grid place-items-center rounded-full text-text-dim hover:text-text active:bg-border/20 transition-colors">
                <X size={18} />
            </button>
            <div className="px-6 pt-8 pb-6 flex flex-col items-center text-center">
                <span className="w-16 h-16 rounded-full bg-info/10 text-info grid place-items-center">
                    <Gift size={30} strokeWidth={1.75} />
                </span>
                <p className="mt-4 text-[20px] leading-tight font-black text-text">Mời bạn, nhận 1 tháng</p>
                <p className="mt-1.5 text-[13px] text-text-secondary">Khi quán của bạn bè trả tiền lần đầu</p>
                <button type="button" disabled={!link} onClick={send}
                    className="mt-6 w-full h-12 rounded-[14px] bg-primary text-bg text-[15px] font-black flex items-center justify-center gap-2 active:scale-[0.98] transition disabled:opacity-50">
                    {!link ? 'Đang tạo link...' : !link.url ? 'Chưa tạo được link, thử lại'
                        : status === 'copied' ? <><Check size={18} /> Đã chép link</> : <><Share2 size={17} /> Gửi link mời</>}
                </button>
            </div>
        </Dialog>
    )
}
