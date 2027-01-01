import { useEffect, useState } from 'react'
import { useAuth } from '../contexts/AuthContext'
import { useNavigate, Link, Navigate } from 'react-router-dom'
import AccountForm, { type AccountValues } from '../components/common/AccountForm'
import { formatVND } from '../utils'
import { PLAN } from '../constants/monetization'
import { trackSignupPageVisit } from '../services/onboardingFunnelService'

export default function SignUpPage() {
    const { signUp, isAnonymous } = useAuth()
    const navigate = useNavigate()
    const [loading, setLoading] = useState(false)
    useEffect(trackSignupPageVisit, [])

    async function handleSubmit({ branch, username, password, email }: AccountValues) {
        // Không hỏi họ tên: users.name tạm = tên đăng nhập, đổi sau ở dialog Tài khoản (/addresses).
        const { address } = await signUp(username, password, username, email, branch)
        // Có chi nhánh → y như tạo địa chỉ ở /addresses (AddressSelectPage.handleCreate): địa chỉ mới chưa có gói nên qua
        // cổng gói trước rồi vào Danh mục — vào thẳng /category thì SubscriptionGuard đá ngược về /addresses.
        // Không tự quyết theo cờ thu phí ở đây: trang này đọc cờ lúc còn là khách (anon → RLS trả [] → "tắt" sai);
        // /subscription đọc lại sau khi đã đăng nhập, tắt thì tự cho qua. Không có chi nhánh → tự tạo ở /addresses.
        if (address) navigate('/subscription', { replace: true, state: { preselectAddressId: address.id, from: '/addresses', locked: true, skipTo: '/category/overall', skipState: { from: '/addresses' } } })
        else navigate('/addresses', { replace: true })
    }

    // Quán tạo bằng "Tạo quán" (tài khoản ẩn danh) lưu tài khoản qua modal ở bảng chuông (SaveAccountModal), không qua đây.
    if (isAnonymous) return <Navigate to="/addresses" replace />

    return (
        <div className="flex flex-col items-center justify-center min-h-screen bg-bg px-4">
            <div className="w-full max-w-sm">
                <div className="text-center mb-4">
                    <h1 className="text-2xl font-black text-text mt-3">Đăng ký</h1>
                    {/* Báo giá TRƯỚC khi điền form — khỏi bất ngờ ở trang gói ngay sau đăng ký.
                        ponytail: hiện cứng, không theo cờ thu phí (trang này đọc cờ bằng anon → luôn "tắt", xem handleSubmit). Tắt thu phí lâu dài thì gỡ dòng này. */}
                    <p className="mt-1 text-[12px] text-text-secondary"><span className="font-bold text-text">{formatVND(Math.ceil(PLAN.price / (PLAN.months * 30) / 1000) * 1000)}</span> / ngày / chi nhánh</p>
                </div>

                <div className="bg-surface border border-border/60 rounded-[20px] p-6 shadow-sm space-y-4">
                    <AccountForm withBranch submitLabel="Tạo tài khoản" failMessage="Đăng ký thất bại" loading={loading} setLoading={setLoading} onSubmit={handleSubmit} />
                    {!loading && (
                        <p className="text-center text-text-secondary text-xs">
                            <Link to="/login" className="text-primary font-bold hover:underline">Quay lại</Link> trang đăng nhập
                        </p>
                    )}
                </div>
            </div>
        </div>
    )
}
