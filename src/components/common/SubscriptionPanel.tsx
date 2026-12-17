import { useState, useEffect, useRef, useMemo, type ReactNode } from 'react'
import { Loader2, CheckCircle2, Check, ChevronDown, ClipboardCheck } from 'lucide-react'
import { useAuth } from '../../contexts/AuthContext'
import { useAddress } from '../../contexts/AddressContext'
import { useAddressStats } from '../../contexts/AddressStatsContext'
import { createPaymentIntent, grantSubscription, resetSubscription } from '../../services/adminService'
import { usePaymentPoll } from '../../hooks/usePaymentPoll'
import { formatVND } from '../../utils'
import { PLAN, BANK_INFO, ALL_TIER } from '../../constants/monetization'
import { computeSubscriptionStatus, expiryTone } from '../../utils/subscriptionStatus'
import { dateFullVN } from '../../utils/dateVN'
import { copyText } from '../../utils/clipboard'
import { errorMessage } from '../../utils/errorMessage'
import { supabase } from '../../lib/supabaseClient'
import type { UUID } from '../../types/domain'
import { Dialog, ModalActions } from './ModalShell'
import { SupportLinks } from './SupportModal'
import SaveAccountModal from './SaveAccountModal'

// Gradient vàng thương hiệu (đồng bộ badge "developed by").
const GOLD = 'linear-gradient(135deg, #f8c577, #f59e0b, #d4882f, #b8732a)'

// Thứ tự danh sách địa chỉ: hết dùng thử / chưa đăng ký (cần xử lý) → đang dùng thử → đã đăng ký.
const statusRank = ({ status }: ReturnType<typeof computeSubscriptionStatus>) =>
    status === 'trial' ? 1 : status === 'paid' ? 2 : 0
const PILL_TONE = { danger: 'bg-danger/10 text-danger', warning: 'bg-warning/10 text-warning', success: 'bg-success/10 text-success' }

/**
 * SubscriptionPanel — thân trang đăng ký gói (checkout).
 * 1 gói duy nhất: 88.888đ / tháng / 1 địa chỉ → full tính năng.
 * Multi-branch: chọn nhiều chi nhánh → tổng = giá × số chi nhánh.
 *
 * Props: preselectAddressId, onDone
 */
export default function SubscriptionPanel({ preselectAddressId, onDone, referral }: { preselectAddressId?: UUID; onDone?: () => void; referral?: ReactNode }) {
    // Tài khoản ẩn danh (Tạo quán) chưa được trả tiền: xoá trình duyệt / đổi máy là mất cả quán lẫn tháng đã trả.
    // Ẩn QR, bắt lưu tài khoản trước; lưu xong isAnonymous tắt → effect dưới tạo mã CK, QR hiện ra.
    const { isAdmin, isAnonymous } = useAuth()
    const [saveOpen, setSaveOpen] = useState(false)
    // Dev ?quatest: nhận quà thật bắt buộc đã có tài khoản → test cũng hiện như đã có; mã CK giả, không gọi server.
    const demo = import.meta.env.DEV && new URLSearchParams(window.location.search).has('quatest')
    const needAccount = isAnonymous && !demo
    const { addresses, addressId } = useAddress()
    const { subscriptionRowsMap, subscriptionLoading, refreshSubscriptionStatuses } = useAddressStats()

    // Rows gói chỉ tải lúc mở app / quay lại tab → vừa bấm Nhận quà xong vào đây sẽ chưa thấy số dư: tải lại khi mở trang.
    useEffect(() => { void refreshSubscriptionStatuses() }, [refreshSubscriptionStatuses])

    const [selectedAddressIds, setSelectedAddressIds] = useState<UUID[]>([])

    // Chọn sẵn chi nhánh đang xem (hoặc chi nhánh đầu) — chạy 1 lần khi addresses sẵn sàng.
    // Dùng effect (không phải useState init) vì addresses load bất đồng bộ sau mount.
    const didInit = useRef(false)
    const [pinnedId, setPinnedId] = useState<UUID | null>(null) // chi nhánh chọn sẵn → ghim đầu danh sách, khỏi bị đẩy khuất khỏi vùng cuộn
    useEffect(() => {
        if (didInit.current || !addresses.length) return
        const want = preselectAddressId || addressId
        const valid = want && addresses.some(a => a.id === want) ? want : addresses[0].id
        // eslint-disable-next-line react-hooks/set-state-in-effect -- init 1 lần khi addresses về (didInit chặn lặp)
        setPinnedId(valid)
        setSelectedAddressIds([valid])
        didInit.current = true
    }, [addresses, preselectAddressId, addressId])
    const [confirm, setConfirm] = useState<'trial' | 'reset' | null>(null) // 2-step confirm (không dùng window.confirm — bị chặn trong webview)
    const [busy, setBusy] = useState<'trial' | 'reset' | null>(null)
    const [adminError, setAdminError] = useState<string | null>(null)
    const [confirmed, setConfirmed] = useState(false)
    const [adminOpen, setAdminOpen] = useState(false)
    const [copied, setCopied] = useState<string | null>(null) // 'stk' | 'noidung' | null
    const [reference, setReference] = useState<string | null>(null) // mã CK (SP<reference>) từ payment_intent
    const [refError, setRefError] = useState(false)
    const [refRetry, setRefRetry] = useState(0) // tăng → chạy lại effect tạo intent
    const [reviewHold, setReviewHold] = useState(false) // CK sai số tiền → chờ admin duyệt tay
    const [confirmSaveQr, setConfirmSaveQr] = useState(false) // chạm QR → hỏi trước khi tải ảnh

    // Trạng thái gói + valid_to (hạn) hiện tại của TỪNG chi nhánh → vừa hiện trạng thái từng dòng,
    // vừa tính "hiệu lực đến" sau khi trả (gia hạn nối tiếp). null = chưa có sub active.
    // Derived từ subscriptionRowsMap (AddressStatsContext) — 1 query dùng chung cho
    // cả badge danh sách lẫn panel này, thay vì mỗi nơi tự RPC riêng cho từng chi nhánh.
    const subByAddr = useMemo(() => Object.fromEntries(
        addresses.map(a => [a.id, computeSubscriptionStatus(subscriptionRowsMap[a.id])])
    ), [addresses, subscriptionRowsMap])
    const accessLoaded = !subscriptionLoading

    // Xác nhận thanh toán: hiện panel thành công, user tự bấm "Xong" (không auto-redirect).
    // Làm tươi rows/status dùng chung (badge từng card + thứ tự sort + panel này) —
    // dùng cho cả mock trial và poll-while-pending (usePaymentPoll).
    const handleConfirmed = () => {
        refreshSubscriptionStatuses()
        setConfirmed(true)
    }

    // Poll-while-pending (§7.1) — xác nhận thanh toán: poll status của intent đang
    // chờ mỗi 4s, thấy 'paid' → confirm (guard chung `confirmed`). Thay cho realtime
    // (subpay-* channel) — stateless, không tốn quota kết nối realtime ở quy mô lớn,
    // độ trễ vài giây không đáng kể so với chuyển khoản ngân hàng (5-30s).
    // manual_review = đã nhận tiền nhưng sai số tiền → báo user chờ admin (KHÔNG lặng lẽ
    // đổi mã QR mới). Hết hạn/huỷ → tạo intent mới để QR luôn dùng mã còn hiệu lực.
    const { connected } = usePaymentPoll({
        reference,
        enabled: !confirmed && !reviewHold && !demo,
        onPaid: handleConfirmed,
        onExpired: (status) => {
            if (status === 'manual_review') setReviewHold(true)
            else setRefRetry(n => n + 1)
        },
    })

    const toggleAddress = (id: UUID) => setSelectedAddressIds(prev =>
        prev.includes(id) ? prev.filter(x => x !== id) : [...prev, id]
    )
    const allAddressesSelected = addresses.length > 0 && selectedAddressIds.length === addresses.length
    const toggleAllAddresses = () =>
        setSelectedAddressIds(allAddressesSelected ? [] : addresses.map(a => a.id))

    // Sort ổn định nên thứ tự cũ giữ trong mỗi nhóm.
    const sortedAddresses = [...addresses].sort((a, b) => Number(b.id === pinnedId) - Number(a.id === pinnedId) || statusRank(subByAddr[a.id]) - statusRank(subByAddr[b.id]))

    // ── Số dư quà 88.888đ (nhận quà chưa dùng = dòng gift đề ngày 1970, 20261222) ──
    const giftAddr = sortedAddresses.find(a => demo ? a.id === pinnedId : subscriptionRowsMap[a.id]?.some(r => r.note === 'gift' && r.valid_to === '1970-01-01'))
    const [redeemed, setRedeemed] = useState<string | null>(null) // hạn mới sau khi trả bằng số dư
    const [redeeming, setRedeeming] = useState(false)
    const [redeemError, setRedeemError] = useState('')
    const redeem = async (id: UUID) => {
        setRedeeming(true)
        setRedeemError('')
        const { data, error } = demo ? { data: new Date(Date.now() + 30 * 864e5).toISOString().slice(0, 10), error: null }
            : await supabase.rpc('use_setup_gift', { p_address_id: id })
        setRedeeming(false)
        if (error) return setRedeemError(errorMessage(error, 'Chưa thanh toán được, thử lại sau'))
        setSelectedAddressIds([id])
        setRedeemed(data as string)
        handleConfirmed()
    }

    // ── Tính tiền: giá cố định × số chi nhánh ────────────────────────────────────
    const addrCount = selectedAddressIds.length
    const total = PLAN.price * addrCount

    // ── Hiệu lực đến: tính theo quy tắc gia hạn nối tiếp (§4) ─────────────────────
    // Đang có sub active → cộng tiếp sau hạn cũ; chưa có → tính từ hôm nay.
    const newExpiryFor = (addrId: UUID) => {
        const today = new Date(); today.setHours(0, 0, 0, 0)
        let from = today
        const vt = subByAddr[addrId].validTo
        if (vt) {
            const next = new Date(vt + 'T00:00:00'); next.setDate(next.getDate() + 1)
            if (next > today) from = next
        }
        return addMonths(from, PLAN.months)
    }
    // ── Nội dung CK: 'SP' + reference của payment_intent (webhook SePay đối chiếu) ─
    // Tạo intent khi đổi tập chi nhánh / số tiền → reference cố định cho lần CK này.
    const selectedKey = [...selectedAddressIds].sort().join(',')
    useEffect(() => {
        // eslint-disable-next-line react-hooks/set-state-in-effect -- reset reference khi không còn gì để thanh toán
        if (needAccount || addrCount === 0 || total <= 0) { setReference(null); return }
        if (demo) { setReference('TEST'); return }
        let cancelled = false
        setRefError(false)
        createPaymentIntent(selectedAddressIds, PLAN.months, total).then(
            (data) => { if (!cancelled) { setReference(data); setRefError(false) } },
            () => { if (!cancelled) { setReference(null); setRefError(true) } },
        )
        return () => { cancelled = true }
    }, [selectedKey, total, refRetry, needAccount]) // eslint-disable-line react-hooks/exhaustive-deps

    const transferContent = reference ? `SP${reference}` : ''

    // ── QR chuyển khoản (SePay): tự điền số tiền + nội dung ───────────────────────
    const qrUrl = `https://qr.sepay.vn/img?bank=MBBank&acc=${BANK_INFO.accountNumber}&template=&amount=${total}&des=${encodeURIComponent(transferContent)}`

    const copy = async (text: string, key: string) => {
        if (await copyText(text)) {
            setCopied(key)
            setTimeout(() => setCopied(null), 1500)
        }
    }

    // Lưu ảnh QR để chọn từ thư viện trong app ngân hàng; Web Share (bảng chia sẻ hệ điều hành) nếu có, không thì mở ảnh tab mới để nhấn giữ lưu.
    const saveQr = async () => {
        try {
            const blob = await (await fetch(qrUrl)).blob()
            const file = new File([blob], `QR-${transferContent}.png`, { type: 'image/png' })
            if (navigator.canShare?.({ files: [file] })) return await navigator.share({ files: [file] })
        } catch (err) {
            if ((err as Error).name === 'AbortError') return
        }
        window.open(qrUrl, '_blank')
    }

    // Nút Admin: bấm lần 1 hỏi lại (tự huỷ sau 4s), lần 2 mới chạy.
    const runAdmin = async (kind: 'trial' | 'reset', fn: () => Promise<void>) => {
        if (!selectedAddressIds.length || busy) return
        if (confirm !== kind) {
            setConfirm(kind)
            setTimeout(() => setConfirm(c => c === kind ? null : c), 4000)
            return
        }
        setConfirm(null)
        setBusy(kind)
        setAdminError(null)
        try {
            await fn()
        } catch (err) {
            setAdminError('Lỗi: ' + errorMessage(err, 'không rõ nguyên nhân'))
        } finally {
            setBusy(null)
        }
    }

    // Cấp dùng thử 3 ngày (khách nhắn xin). Cấp xong bỏ chọn cho khỏi bấm trùng.
    const handleGrantTrial = () => runAdmin('trial', async () => {
        await grantSubscription(selectedAddressIds, [ALL_TIER], 1, 0, 'trial_3d')
        refreshSubscriptionStatuses()
        setSelectedAddressIds([])
    })

    // Reset (dev/test): xoá sub của các chi nhánh đã chọn → về lại trạng thái khoá.
    const handleReset = () => runAdmin('reset', async () => {
        await resetSubscription(selectedAddressIds)
        refreshSubscriptionStatuses()
        if (onDone) onDone()
        else window.location.reload()
    })

    // ── Panel xác nhận thanh toán thành công ─────────────────────────────────────
    // newExpiryFor tính từ subByAddr TRƯỚC khi trả (gia hạn nối tiếp §4) = đúng
    // hạn mới sau khi webhook insert sub. User tự bấm "Xong", không auto-redirect.
    if (confirmed) {
        return (
            <div className="flex flex-col gap-4 animate-fade-in pt-4">
                <div className="rounded-[18px] border border-success/30 bg-success-soft/40 px-4 py-7 flex flex-col items-center gap-3 text-center">
                    <CheckCircle2 size={52} strokeWidth={1.6} className="text-success animate-scale-up" />
                    <div>
                        <p className="text-[16px] font-black text-text">Thanh toán thành công</p>
                        <p className="text-[12px] text-text-secondary mt-1">Đã mở khoá {addrCount} chi nhánh · {redeemed ? 'trả bằng số dư quà' : formatVND(total)}</p>
                    </div>
                </div>

                {/* Mỗi chi nhánh 1 card xác nhận — khớp format panel Thông tin */}
                {selectedAddressIds.map(id => (
                    <div key={id} className="rounded-[18px] border border-border/60 bg-surface px-3.5 py-3 flex flex-col gap-2">
                        <CopyRow label="Địa chỉ" value={addresses.find(a => a.id === id)?.name || '—'} />
                        <CopyRow label="Thời hạn" value={PLAN.periodLabel} />
                        <CopyRow label="Sử dụng đến" value={dateFullVN(redeemed ? new Date(`${redeemed}T12:00:00+07:00`) : newExpiryFor(id))} />
                    </div>
                ))}

                <button
                    onClick={() => { onDone ? onDone() : window.location.reload() }}
                    className="w-full py-3 rounded-[12px] bg-primary text-bg text-[14px] font-black uppercase hover:bg-primary/90 active:scale-[0.98] transition-all"
                >
                    Xong
                </button>
            </div>
        )
    }

    return (
        <div className="flex-1 flex flex-col gap-5 animate-fade-in">
            {/* ── Địa chỉ: liệt kê SẴN mọi chi nhánh dạng checkbox — nhìn là biết chọn nhiều để trả chung 1 QR (không cần sheet). Dòng nào cũng hiện trạng thái gói HIỆN TẠI, kể cả khi đang chọn; hạn sau khi trả nằm dưới giá tiền. ── */}
            <section className="flex flex-col gap-2.5">
                <SectionHeader
                    title="Địa chỉ"
                    hint={addresses.length > 1 ? `${addrCount}/${addresses.length}` : undefined}
                    action={addresses.length > 1 && (
                        <button onClick={toggleAllAddresses} className="text-[11px] font-black text-primary uppercase tracking-wide whitespace-nowrap">
                            {allAddressesSelected ? 'Bỏ tất cả' : 'Tất cả'}
                        </button>
                    )}
                />
                <div className="max-h-[168px] flex flex-col gap-1.5 overflow-y-auto">
                    {addresses.length === 0 && <p className="text-[12px] text-text-secondary">Chưa có chi nhánh nào.</p>}
                    {sortedAddresses.map(addr => {
                        const active = selectedAddressIds.includes(addr.id)
                        const { status, daysLeft = 0, trialEnded } = subByAddr[addr.id]
                        const [pillText, pillCls] = status !== 'none'
                            ? [`${status === 'trial' ? 'Dùng thử · ' : ''}còn ${daysLeft} ngày`, PILL_TONE[expiryTone(daysLeft)]]
                            : [trialEnded ? 'Hết dùng thử' : 'Chưa đăng ký', 'bg-primary/10 text-primary']
                        return (
                            <button
                                key={addr.id}
                                type="button"
                                role="checkbox"
                                aria-checked={active}
                                onClick={() => toggleAddress(addr.id)}
                                className={`w-full flex items-center gap-2.5 text-left rounded-[12px] border px-3 py-2.5 transition-colors ${active ? 'border-primary bg-primary/[0.07]' : 'border-border/60 bg-surface'}`}
                            >
                                <span className={`w-4 h-4 shrink-0 rounded-[5px] border-2 flex items-center justify-center ${active ? 'bg-primary border-primary text-bg' : 'border-text-dim'}`}>
                                    {active && <Check size={11} strokeWidth={4} />}
                                </span>
                                <span className={`min-w-0 flex-1 text-[13px] font-bold truncate ${active ? 'text-text' : 'text-text-secondary'}`}>{addr.name}</span>
                                {accessLoaded && <span className={`shrink-0 text-[9px] font-bold uppercase tracking-wide px-1.5 py-0.5 rounded-full ${pillCls}`}>{pillText}</span>}
                            </button>
                        )
                    })}
                </div>
            </section>

            {confirmSaveQr && (
                <Dialog onClose={() => setConfirmSaveQr(false)} panelClassName="w-full max-w-xs mx-4 bg-surface border border-border/60 rounded-[20px] shadow-2xl p-5 flex flex-col gap-4">
                    <div className="flex flex-col gap-1">
                        <p className="text-[15px] font-black text-text">Lưu ảnh mã QR?</p>
                        <p className="text-[12.5px] text-text-secondary">Ảnh được lưu vào máy để mở trong app ngân hàng và quét chuyển khoản.</p>
                    </div>
                    <ModalActions confirmLabel="Lưu ảnh" onCancel={() => setConfirmSaveQr(false)} onConfirm={() => { setConfirmSaveQr(false); saveQr() }} />
                </Dialog>
            )}

            {/* ── Thanh toán — 1 card gắn kết: QR + tổng cộng + status ───────────── */}
            <section className="flex flex-col gap-2.5">
                <SectionHeader
                    title="Thanh toán"
                    action={!!reference && !reviewHold && (
                        // Phản ánh đúng trạng thái poll xác nhận (usePaymentPoll): xanh nhấp nháy = đang theo dõi, CK xong tự xác nhận;
                        // vàng đứng yên + chữ = lần poll gần nhất lỗi, chưa cập nhật được (chỉ ngoại lệ mới có chữ).
                        connected
                            ? (
                                // Có chữ như nhánh "Mất kết nối": khách hiểu trang đang nghe, chuyển xong không phải bấm/gửi gì thêm.
                                <span role="status" className="flex items-center gap-2 mr-1.5 text-[10px] font-bold text-text-secondary">
                                    {/* ponytail: màn < 340px không đủ chỗ cạnh tiêu đề → ẩn chữ, còn chấm xanh như trước. */}
                                    <span className="max-[339px]:hidden">Đang chờ chuyển khoản</span>
                                    <span className="relative flex w-2.5 h-2.5">
                                        <span className="absolute inset-0 rounded-full bg-success opacity-75 animate-ping" />
                                        <span className="relative w-2.5 h-2.5 rounded-full bg-success ring-4 ring-success/20" />
                                    </span>
                                </span>
                            )
                            : (
                                <span role="status" title="Chưa cập nhật được thanh toán, đang thử lại" className="flex items-center gap-1.5 text-[10px] font-bold text-warning">
                                    <span className="w-2.5 h-2.5 rounded-full bg-warning ring-4 ring-warning/20" />
                                    Mất kết nối
                                </span>
                            )
                    )}
                />
                <div className="rounded-[18px] border border-border/60 bg-surface px-3.5 py-3.5">
                    {/* QR — đứng giữa, một mình */}
                    {/* Chạm QR → hỏi xác nhận rồi lưu ảnh. Viền gạch đứt của khung = gợi ý bấm được, cùng ngôn ngữ với gạch chân chấm của CopyRow. */}
                    {needAccount ? (
                        <div className="flex flex-col items-center gap-3 py-2 text-center">
                            <p className="text-[12.5px] text-text-secondary">Tạo tài khoản trước khi thanh toán để không mất quán và gói đã trả khi đổi máy.</p>
                            <button onClick={() => setSaveOpen(true)} className="w-full py-3 rounded-[12px] bg-primary text-bg text-[14px] font-black uppercase active:scale-[0.98] transition-all">
                                Tạo tài khoản
                            </button>
                        </div>
                    ) : <div className="flex justify-center py-1">
                        <div className={`relative w-[min(62%,220px)] aspect-square shrink-0 rounded-[16px] flex items-center justify-center overflow-hidden bg-surface-light text-text-dim ${reference ? 'p-1 border-2 border-dashed border-text-dim' : 'border border-border/60'}`}>
                            <Corner className="top-2 left-2 border-t-2 border-l-2 rounded-tl-[6px]" />
                            <Corner className="top-2 right-2 border-t-2 border-r-2 rounded-tr-[6px]" />
                            <Corner className="bottom-2 left-2 border-b-2 border-l-2 rounded-bl-[6px]" />
                            <Corner className="bottom-2 right-2 border-b-2 border-r-2 rounded-br-[6px]" />
                            {reference
                                ? (
                                    <button onClick={() => setConfirmSaveQr(true)} aria-label="Lưu ảnh QR" className="w-full h-full p-2.5 bg-white rounded-[10px] active:opacity-60 transition-opacity">
                                        <img src={qrUrl} alt="QR chuyển khoản" className="w-full h-full object-contain" />
                                    </button>
                                )
                                : refError
                                    ? (
                                        <button onClick={() => setRefRetry(n => n + 1)} className="flex flex-col items-center gap-1 text-text-secondary">
                                            <span className="text-[10px] font-bold">Không tạo được mã</span>
                                            <span className="text-[10.5px] font-black text-primary">Thử lại</span>
                                        </button>
                                    )
                                    : <Loader2 size={28} strokeWidth={1.8} className="animate-spin text-text-dim" />}
                        </div>
                    </div>}
                    {saveOpen && <SaveAccountModal onClose={() => setSaveOpen(false)} />}

                    {/* Tổng tiền — ngay dưới QR, không nhãn */}
                    {addrCount > 0 && (
                        <div className="mt-2 flex flex-col items-center gap-0.5">
                            <span className="flex items-baseline gap-1">
                                <span className="text-[22px] font-semibold tracking-tight bg-clip-text text-transparent" style={{ backgroundImage: GOLD }}>{formatVND(total)}</span>
                                <span className="text-[12px] font-medium text-text-dim">/ tháng</span>
                            </span>
                            <span className="text-[11px] text-text-dim">
                                ≈ {formatVND(Math.round(total / 30))} / ngày
                            </span>
                            {/* Pill trắng mờ (không xanh: trùng chấm trạng thái; không cam: màu của nút bấm): hạn SAU khi trả (mỗi chi nhánh một hạn → chọn nhiều thì chỉ nói số tháng được thêm). */}
                            {accessLoaded && <span className="mt-2 px-2.5 py-1 rounded-full bg-text/10 text-[10px] font-bold uppercase tracking-wide text-text tabular-nums">
                                {addrCount === 1 ? `Sử dụng đến ${dateFullVN(newExpiryFor(selectedAddressIds[0]))}` : `Mỗi chi nhánh được thêm ${PLAN.periodLabel}`}
                            </span>}
                        </div>
                    )}

                    {/* Thông tin thanh toán — ngân hàng + STK + nội dung CK */}
                    {needAccount ? null : addrCount > 0 ? (
                        <div className="mt-3.5 pt-3.5 border-t border-border/40 flex flex-col gap-2.5">
                            <CopyRow label="Ngân hàng nhận" value={BANK_INFO.bank} />
                            <CopyRow label="Số tài khoản" value={BANK_INFO.accountNumber} onCopy={() => copy(BANK_INFO.accountNumber, 'stk')} copied={copied === 'stk'} />
                            <CopyRow label="Nội dung chuyển khoản" value={transferContent} onCopy={() => copy(transferContent, 'noidung')} copied={copied === 'noidung'} />
                        </div>
                    ) : (
                        <p className="mt-3.5 pt-3.5 border-t border-border/40 text-[12px] text-text-secondary font-medium">Chọn chi nhánh để tính tiền</p>
                    )}

                    {/* status — chỉ khi CK sai số tiền; cùng card, ngăn bằng hairline */}
                    {reviewHold && (
                        <div className="mt-3 pt-3 border-t border-border/40 flex gap-2 text-[10.5px] leading-[1.6] font-bold text-warning">
                            <span className="w-1.5 h-1.5 rounded-full bg-warning shrink-0 mt-[5px]" />
                            <span>Đã nhận chuyển khoản nhưng số tiền chưa khớp — admin sẽ kiểm tra và mở khoá thủ công.</span>
                        </div>
                    )}
                </div>
            </section>

            {referral && (
                <section className="flex flex-col gap-2.5">
                    <SectionHeader title="Giới thiệu bạn bè" />
                    {referral}
                </section>
            )}

            <section className="flex flex-col gap-2.5">
                <SectionHeader title="Liên hệ hỗ trợ" />
                <SupportLinks />
            </section>

            {/* ── Footer dính đáy: nút cấp dùng thử / Reset (Admin). User thường xác nhận qua webhook. ── */}
            {(giftAddr || isAdmin) && (
                <div className="sticky bottom-0 mt-auto -mx-4 px-4 pt-2 bg-bg/85 backdrop-blur-md border-t border-border/50 pb-[max(env(safe-area-inset-bottom),8px)] [@media(display-mode:standalone)]:pb-[max(env(safe-area-inset-bottom),28px)] flex flex-col gap-2">
                    {/* Còn quà: trả 1 tháng cho giftAddr, không cần chuyển khoản. */}
                    {giftAddr && (
                        <button type="button" disabled={redeeming} onClick={() => redeem(giftAddr.id)}
                            className="w-full py-3 rounded-[12px] bg-primary text-bg text-[14px] font-black uppercase active:scale-[0.98] transition-all disabled:opacity-60">
                            {redeeming ? 'Đang dùng…' : <>Dùng quà <span className="normal-case">{formatVND(PLAN.price)}</span></>}
                        </button>
                    )}
                    {giftAddr && addresses.length > 1 && <p className="text-[11px] text-text-dim text-center truncate">cho {giftAddr.name}</p>}
                    {redeemError && <p className="text-[12px] text-danger text-center">{redeemError}</p>}
                    {isAdmin && <><button
                        onClick={() => setAdminOpen(o => !o)}
                        className="self-center flex items-center gap-1 text-[11px] font-bold text-text-dim active:scale-95 transition"
                    >
                        Admin <ChevronDown size={13} className={`transition-transform ${adminOpen ? '' : 'rotate-180'}`} />
                    </button>
                    {adminOpen && (
                        <>
                            <button
                                onClick={handleGrantTrial}
                                disabled={!!busy || !selectedAddressIds.length}
                                className={`w-full py-2 rounded-[12px] text-[11px] font-bold active:scale-[0.98] transition-all flex items-center justify-center gap-2 disabled:opacity-50
                                    ${confirm === 'trial' ? 'bg-primary/15 text-primary' : 'bg-surface-light text-text-secondary hover:bg-border/40'}`}
                            >
                                {busy === 'trial'
                                    ? <Loader2 size={14} className="animate-spin" />
                                    : confirm === 'trial' ? `Bấm lần nữa để cấp cho ${addrCount} chi nhánh` : 'Cấp dùng thử 3 ngày (Admin)'}
                            </button>
                            <button
                                onClick={handleReset}
                                disabled={!!busy || !selectedAddressIds.length}
                                className={`w-full py-2 rounded-[12px] text-[11px] font-bold active:scale-[0.98] transition-all flex items-center justify-center gap-2 disabled:opacity-50
                                    ${confirm === 'reset' ? 'bg-danger/15 text-danger hover:bg-danger/25' : 'bg-surface-light text-text-secondary hover:bg-border/40'}`}
                            >
                                {busy === 'reset'
                                    ? <Loader2 size={14} className="animate-spin" />
                                    : confirm === 'reset' ? 'Bấm lần nữa để xoá gói đã chọn' : 'Reset gói (Admin · dev)'}
                            </button>
                        </>
                    )}
                    {adminError && <p className="text-[10.5px] text-danger text-center">{adminError}</p>}
                    </>}
                </div>
            )}
        </div>
    )
}

function SectionHeader({ title, hint, action }: { title: string; hint?: string; action?: ReactNode }) {
    return (
        <div className="flex items-center justify-between gap-2 px-0.5">
            <div className="flex items-center gap-2.5 min-w-0">
                <span className="w-1 h-3.5 rounded-full bg-primary/70 shrink-0" />
                <p className="text-[12px] font-black text-text uppercase tracking-wider whitespace-nowrap">{title}</p>
                {hint && <span className="text-[10px] text-text-dim normal-case font-medium tracking-normal truncate">{hint}</span>}
            </div>
            {action && <div className="shrink-0">{action}</div>}
        </div>
    )
}

function Corner({ className }: { className: string }) {
    return <span className={`absolute w-4 h-4 border-primary/40 ${className}`} />
}

// onCopy: giá trị là nút chạm-để-sao-chép — gạch chân chấm gợi ý bấm được, vùng chạm nới ra bằng py/-my, sao chép xong đổi xanh + dấu ✓.
function CopyRow({ label, value, onCopy, copied }: { label: string; value: string; onCopy?: () => void; copied?: boolean }) {
    return (
        <div className="flex items-center justify-between gap-2">
            <span className="text-[11px] text-text-secondary shrink-0">{label}</span>
            {onCopy ? (
                <button
                    onClick={onCopy}
                    className={`min-w-0 py-1.5 -my-1.5 flex items-center gap-1.5 text-[12px] font-bold text-right break-all underline decoration-dotted underline-offset-4 active:opacity-60 transition-colors ${copied ? 'text-success decoration-success' : 'text-text decoration-text-dim'}`}
                >
                    {copied && <ClipboardCheck size={13} strokeWidth={2.5} className="shrink-0" />}
                    {value}
                </button>
            ) : (
                <span className="text-[12px] font-bold text-text text-right min-w-0">{value}</span>
            )}
        </div>
    )
}

// Chuẩn hoá để search không phân biệt hoa/thường & dấu tiếng Việt.

// Cộng tháng, clamp về ngày cuối tháng nếu tràn — KHỚP Postgres `date + interval 'N months'`
// (vd 31/08 + 6 tháng → 28/02, không cuộn sang 03/03 như Date.setMonth mặc định).
function addMonths(date: Date, months: number) {
    const d = new Date(date)
    const day = d.getDate()
    d.setDate(1)
    d.setMonth(d.getMonth() + months)
    const lastDay = new Date(d.getFullYear(), d.getMonth() + 1, 0).getDate()
    d.setDate(Math.min(day, lastDay))
    return d
}
