import { useState, useRef } from 'react'
import { ClipboardCopy, Check, ChevronRight, Loader } from 'lucide-react'
import { cloneAddressConfig } from '../../services/backupService'
import { useAddress } from '../../contexts/AddressContext'
import { Dialog, ModalHeader, ACTION_PANEL } from '../common/ModalShell'
import type { Address } from '../../types/domain'
import { errorMessage } from '../../utils/errorMessage'

interface Progress { phase: string; count: number }

// Thứ tự khớp với applySnapshot trong backupService.
const PHASES = [
    { key: 'menu', label: 'Menu' },
    { key: 'recipes', label: 'Công thức' },
    { key: 'extras', label: 'Tùy chọn thêm' },
    { key: 'ingredients', label: 'Nguyên liệu & nhóm' },
    { key: 'toppings', label: 'Topping' },
    { key: 'discounts', label: 'Chương trình giảm giá' },
    { key: 'expenseCategories', label: 'Danh mục chi phí' },
]

// Checklist trực quan từng bước clone (thay cho progress nhồi trong nút).
function PhaseChecklist({ progress }: { progress: Progress | null }) {
    const currentIdx = progress ? PHASES.findIndex(p => p.key === progress.phase) : -1
    return (
        <div className="py-2 space-y-3">
            {PHASES.map((p, i) => {
                const status = i < currentIdx ? 'done' : i === currentIdx ? 'active' : 'pending'
                return (
                    <div key={p.key} className="flex items-center gap-3">
                        <span className="w-5 h-5 flex items-center justify-center shrink-0">
                            {status === 'done' ? <Check size={16} className="text-success" />
                                : status === 'active' ? <Loader size={15} className="animate-spin text-primary" />
                                : <span className="w-2 h-2 rounded-full bg-border" />}
                        </span>
                        <span className={`text-sm font-bold ${status === 'pending' ? 'text-text-secondary/50' : 'text-text'}`}>
                            {p.label}
                        </span>
                        {status === 'active' && progress?.count != null && (
                            <span className="text-text-secondary text-xs tabular-nums">({progress.count})</span>
                        )}
                    </div>
                )
            })}
        </div>
    )
}

export default function BackupModal({ sourceAddress, onClose, onBack }: { sourceAddress: Address; onClose: () => void; onBack?: () => void }) {
    const { createNewAddress, removeAddress } = useAddress()

    const [newName, setNewName] = useState('')
    const [loading, setLoading] = useState(false)
    const [error, setError] = useState('')
    const [done, setDone] = useState(false)
    const [progress, setProgress] = useState<Progress | null>(null)
    const submitGuardRef = useRef(false)

    async function handleSubmit() {
        setError('')

        const cleanName = newName.trim()
        if (!cleanName) {
            setError('Nhập tên địa chỉ mới')
            return
        }

        if (submitGuardRef.current) return
        submitGuardRef.current = true
        setLoading(true)
        setProgress(null)

        let createdAddressId: string | null = null
        try {
            const newAddr = await createNewAddress(cleanName)
            createdAddressId = newAddr.id
            await cloneAddressConfig(sourceAddress.id, createdAddressId, setProgress)
            setDone(true)
        } catch (err) {
            // Best-effort cleanup: if clone failed midway, the new address is half-populated and useless.
            if (createdAddressId) {
                try { await removeAddress(createdAddressId) } catch { /* keep original error */ }
            }
            setError(errorMessage(err, 'Sao lưu thất bại'))
        } finally {
            setLoading(false)
            setProgress(null)
            submitGuardRef.current = false
        }
    }

    return (
        <Dialog
            onClose={!loading ? onClose : undefined}
            panelClassName={ACTION_PANEL}
        >
                <ModalHeader
                    icon={ClipboardCopy}
                    title="Nhân bản cấu hình"
                    subtitle={<>Nguồn: <span className="text-primary font-bold">{sourceAddress.name}</span></>}
                    onBack={done ? undefined : onBack}
                    onClose={onClose}
                    hideClose={loading}
                />

                {done ? (
                    /* ── Done state ── */
                    <div className="px-5 py-8 flex flex-col items-center gap-3">
                        <div className="w-14 h-14 rounded-full bg-success/10 flex items-center justify-center">
                            <Check size={28} className="text-success" />
                        </div>
                        <p className="text-text font-black text-base">Nhân bản thành công!</p>
                        <p className="text-text-secondary text-sm text-center">
                            Đã sao chép toàn bộ cấu hình từ <span className="text-text font-bold">{sourceAddress.name}</span> sang địa chỉ mới.
                        </p>
                        <button
                            onClick={onClose}
                            className="mt-2 w-full py-3 rounded-[14px] bg-primary text-black font-black text-sm hover:bg-primary/90 transition-colors"
                        >
                            Xong
                        </button>
                    </div>
                ) : (
                    <div className="px-5 py-4 space-y-4 overflow-y-auto">
                        {loading ? (
                            <div className="space-y-2">
                                <p className="text-xs font-black text-text-secondary uppercase tracking-wider">Đang nhân bản...</p>
                                <PhaseChecklist progress={progress} />
                            </div>
                        ) : (
                            <>
                                <div className="relative">
                                    <input
                                        id="backup-new-name"
                                        type="text"
                                        value={newName}
                                        onChange={e => setNewName(e.target.value)}
                                        onKeyDown={e => { if (e.key === 'Enter') handleSubmit() }}
                                        placeholder=" "
                                        autoFocus
                                        className="peer w-full px-4 py-3 rounded-[12px] bg-bg border border-border/60 text-text text-sm font-medium focus:outline-none focus:ring-2 focus:ring-primary/40 focus:border-primary transition-all"
                                    />
                                    <label
                                        htmlFor="backup-new-name"
                                        className="absolute left-4 top-1/2 -translate-y-1/2 text-text-secondary text-xs font-bold uppercase tracking-wider transition-all duration-150 pointer-events-none
                                            peer-focus:top-0 peer-focus:text-[10px] peer-focus:px-1 peer-focus:bg-surface peer-focus:text-primary
                                            peer-[:not(:placeholder-shown)]:top-0 peer-[:not(:placeholder-shown)]:text-[10px] peer-[:not(:placeholder-shown)]:px-1 peer-[:not(:placeholder-shown)]:bg-surface"
                                    >
                                        Tên địa chỉ mới
                                    </label>
                                </div>

                                {error && <p className="text-danger text-xs font-medium px-1">{error}</p>}

                                <div className="flex gap-2 pb-1">
                                    <button
                                        onClick={onBack ?? onClose}
                                        className="flex-1 py-3 rounded-[14px] bg-bg border border-border/60 text-text-secondary font-bold text-sm hover:bg-surface-light transition-colors"
                                    >
                                        Hủy
                                    </button>
                                    <button
                                        onClick={handleSubmit}
                                        disabled={!newName.trim()}
                                        className="flex-1 py-3 rounded-[14px] bg-primary text-black font-black text-sm hover:bg-primary/90 transition-colors disabled:opacity-50 flex items-center justify-center gap-2"
                                    >
                                        Nhân bản <ChevronRight size={15} />
                                    </button>
                                </div>
                            </>
                        )}
                    </div>
                )}
        </Dialog>
    )
}
