import { useEffect, useState, type FormEvent } from 'react'
import { SUBMIT_BTN } from '../components/common/ModalShell'
import { useAuth } from '../contexts/AuthContext'
import { useNavigate, useSearchParams, Link, Navigate } from 'react-router-dom'
import { attributeReferral } from '../services/backupService'
import ErrorBanner from '../components/common/ErrorBanner'
import PasswordInput from '../components/common/PasswordInput'
import FloatingLabelInput from '../components/common/FloatingLabelInput'
import { errorMessage } from '../utils/errorMessage'
import { capitalizeWords } from '../utils'
import { trackLoginPageVisit } from '../services/onboardingFunnelService'
import { startSetupChecklist } from '../utils/setupChecklist'

// Supabase auth trả message tiếng Anh — dịch những lỗi login thường gặp
const AUTH_ERROR_VI: Record<string, string> = {
    'Invalid login credentials': 'Sai tài khoản hoặc mật khẩu',
    'Email not confirmed': 'Tài khoản chưa xác nhận email',
    'Too many requests': 'Thử lại quá nhiều lần, vui lòng chờ một chút',
}

const GUEST_BTN =
    'w-full py-3.5 rounded-[14px] bg-primary/5 uppercase border border-primary/40 text-primary font-black text-sm hover:bg-primary/10 hover:border-primary/60 focus-visible:outline-2 focus-visible:outline-primary/50 active:scale-[0.98] transition-all disabled:opacity-50 disabled:cursor-not-allowed'

export default function LoginPage() {
    const { signIn, startShop, signOut, user } = useAuth()
    const navigate = useNavigate()
    const [username, setUsername] = useState('')
    const [password, setPassword] = useState('')
    const [error, setError] = useState('')
    const [loading, setLoading] = useState(false)
    const [guestLoading, setGuestLoading] = useState(false)
    // Link giới thiệu /login?ref=MÃ → mở sẵn ô tên quán, mã nằm dưới và khóa cứng (chỉ đọc, lấy từ link).
    const [params] = useSearchParams()
    const refCode = (params.get('ref') || '').trim().toUpperCase()
    const [shopFormOpen, setShopFormOpen] = useState(!!refCode)
    const [shopName, setShopName] = useState('')

    useEffect(() => { trackLoginPageVisit() }, [])
    // Đã đăng nhập thì không cho vào đây.
    // guestLoading: đang tạo quán — có session ẩn danh trước khi chi nhánh xong, đừng đá sang /addresses giữa chừng.
    const signedIn = !!user && !guestLoading

    // "Tạo quán": tài khoản ẩn danh + chi nhánh thật ngay (AuthContext.startShop), dữ liệu giữ nguyên khi lưu tài khoản sau.
    // Vào thẳng trang Thực đơn: việc đầu tiên chủ quán làm khi setup.
    async function handleGuest(e: FormEvent) {
        e.preventDefault()
        setError('')
        setGuestLoading(true)
        try {
            const { address } = await startShop(shopName)
            if (address) startSetupChecklist(address.id)
            if (address && refCode) await attributeReferral(refCode, address.id)
            // Địa chỉ đầu tiên tự có dùng thử 3 ngày (trigger 20261209) → vào thẳng Thực đơn, không qua cổng gói.
            navigate(address ? '/category/recipes' : '/addresses', { replace: true, state: address ? { from: '/addresses' } : undefined })
        } catch (err) {
            setError(errorMessage(err, 'Không tạo được quán, thử lại sau'))
            await signOut().catch(() => {}) // tài khoản ẩn danh tạo dở (chưa có profile) thì bỏ, khỏi kẹt phiên lửng
            setGuestLoading(false)
        }
    }

    async function handleSubmit(e: FormEvent) {
        e.preventDefault()
        if (!username.trim()) { setError('Vui lòng nhập tài khoản'); return }
        setError('')
        setLoading(true)

        try {
            await signIn(username, password)
            navigate('/addresses', { replace: true })
        } catch (err) {
            const msg = errorMessage(err, '')
            setError(AUTH_ERROR_VI[msg] || msg || 'Đăng nhập thất bại')
        } finally {
            setLoading(false)
        }
    }

    if (signedIn) return <Navigate to="/addresses" replace />

    return (
        <div className="flex flex-col items-center justify-start min-h-screen bg-bg px-4 py-8">
            <div className="w-full max-w-sm space-y-6">
                <div className="text-center">
                    {/* Logo KOPOS — nền trong suốt nên hoà thẳng vào bg-bg của trang login */}
                    <img
                        src="/kopos-logo.png"
                        alt="KOPOS — Vận hành quán nhỏ dễ dàng hơn!"
                        className="mx-auto w-60 h-auto select-none"
                        draggable="false"
                    />
                </div>

                <div className="bg-surface border border-border/60 rounded-[24px] p-6 shadow-[0_8px_30px_rgba(0,0,0,0.35)] space-y-5">
                    <ErrorBanner message={error} />

                    <form onSubmit={handleSubmit} className="space-y-4">
                        <FloatingLabelInput
                            id="login-username"
                            label="Tài khoản"
                            value={username}
                            onChange={e => setUsername(e.target.value)}
                            required
                            autoComplete="username"
                        />

                        <div>
                            <PasswordInput
                                id="login-password"
                                label="Mật khẩu"
                                value={password}
                                onChange={e => setPassword(e.target.value)}
                                required
                                autoComplete="current-password"
                            />
                            {/* Chỉ hiện khi nhập sai; pl-2 → thẳng hàng với chữ trong ô */}
                            {error === AUTH_ERROR_VI['Invalid login credentials'] && (
                                <Link to="/forgot-password" className="block mt-3 pl-2 text-text-secondary text-xs hover:text-primary hover:underline">
                                    Quên mật khẩu?
                                </Link>
                            )}
                        </div>

                        <button
                            type="submit"
                            disabled={loading}
                            className={SUBMIT_BTN}
                        >
                            {loading ? 'Đang đăng nhập...' : 'Đăng nhập'}
                        </button>
                    </form>

                    <div className="flex items-center gap-2 ml-2 mr-2">
                        <div className="flex-1 h-px bg-border-light" />
                        <span className="text-text-secondary text-[11px] uppercase tracking-wide">hoặc</span>
                        <div className="flex-1 h-px bg-border-light" />
                    </div>

                    {/* Tạo quán: bấm → hỏi tên quán → vào quán thật (tài khoản ẩn danh), lưu tài khoản sau */}
                    {shopFormOpen ? (
                        <form onSubmit={handleGuest} className="space-y-4">
                            <FloatingLabelInput
                                id="guest-shop-name"
                                label="Tên quán của bạn"
                                value={shopName}
                                autoCapitalize="words"
                                onChange={e => setShopName(capitalizeWords(e.target.value))}
                                autoFocus
                            />
                            {refCode && (
                                <FloatingLabelInput
                                    id="guest-ref-code"
                                    label="Mã giới thiệu"
                                    value={refCode}
                                    readOnly
                                    className="opacity-70 cursor-not-allowed"
                                />
                            )}
                            <button
                                id="guest-mode-btn"
                                type="submit"
                                disabled={guestLoading || !shopName.trim()}
                                className={GUEST_BTN}
                            >
                                {guestLoading ? 'Đang tạo quán...' : 'Tạo quán'}
                            </button>
                        </form>
                    ) : (
                        <button
                            id="guest-mode-btn"
                            type="button"
                            onClick={() => setShopFormOpen(true)}
                            className={GUEST_BTN}
                        >
                            Đăng ký
                        </button>
                    )}
                </div>
            </div>
        </div>
    )
}
