import { useNavigate, Navigate } from 'react-router-dom'
import { ChevronRight, Loader2 } from 'lucide-react'
import { useAuth } from '../contexts/AuthContext'
import { fetchAdminDashboard, fetchShopUsage, type ShopUsage } from '../services/adminDashboardService'
import { fetchNewShops, type NewShop } from '../services/onboardingFunnelService'
import { timeStringVN } from '../utils/dateVN'
import NewShopsCard from '../components/AdminDashboardPage/NewShopsCard'
import ShopUsageCard from '../components/AdminDashboardPage/ShopUsageCard'
import MonetizationToggle from '../components/AdminDashboardPage/MonetizationToggle'
import { errorMessage } from '../utils/errorMessage'
import AdminPageHeader from '../components/common/AdminPageHeader'
import { useAsync } from '../hooks/useAsync'

// Hình dạng JSON của RPC admin_dashboard_overview
// (supabase.rpc không có type) — chỉ khai các trường trang này đọc.
interface ActivityItem { type: string; address_name: string; detail: string; at: string }
interface DashboardData {
    generated_at: string
    attention: { reason: string }[]
    activity: ActivityItem[]
    attention_total_count?: number
    payment_issues?: { reason: string }[]
}

const CARD = 'bg-surface border border-border/60 rounded-[20px] p-4'
const CARD_TITLE = 'text-[12px] font-black uppercase tracking-wide text-text-secondary'

// v3: chỉ còn 3 loại activity actionable (payment/review/rating) — xem
// 20260815_admin_dashboard_overview_v3.sql, đã bỏ new_branch/referral/new_account/new_staff.
// v7: +deletion — "Xóa địa chỉ" giờ soft-delete, không còn biến mất im lặng
// (xem 20260824_admin_dashboard_overview_v7.sql).
const ACTIVITY_ICON: Record<string, { bg: string; color: string; symbol: string }> = {
    payment: { bg: 'bg-success-soft', color: 'text-success', symbol: '₫' },
    review: { bg: 'bg-danger-soft', color: 'text-danger', symbol: '!' },
    rating: { bg: 'bg-warning-soft', color: 'text-warning', symbol: '★' },
    deletion: { bg: 'bg-danger-soft', color: 'text-danger', symbol: '🗑' },
}

function activityAgo(iso: string) {
    const minutes = Math.floor((Date.now() - new Date(iso).getTime()) / 60_000)
    if (minutes < 1) return 'Vừa xong'
    if (minutes < 60) return `${minutes} phút trước`
    if (minutes < 1440) return `${Math.floor(minutes / 60)} giờ trước`
    const days = Math.floor(minutes / 1440)
    return days === 1 ? 'Hôm qua' : `${days} ngày trước`
}

/**
 * AdminDashboardPage — route /admin/dashboard. Tổng quan billing + customer
 * health toàn hệ thống cho admin (chỉ admin, RPC admin_dashboard_overview tự
 * chặn non-admin, đây chỉ là gate UX như AdminReconciliationPage).
 *
 * 1 fetch duy nhất khi mount/refresh — không cache vì chỉ 1 nơi dùng và luôn
 * muốn số mới nhất.
 */
export default function AdminDashboardPage() {
    const navigate = useNavigate()
    const { isAdmin, loading: authLoading } = useAuth()
    // Quán mới và cách dùng của quán fetch song song với overview.
    // Hai RPC này lỗi/chưa apply → data null → ẩn hẳn thẻ, không hỏng phần còn lại của dashboard.
    const dash = useAsync(fetchAdminDashboard, isAdmin)
    const usage = useAsync(fetchShopUsage, isAdmin)
    const newShops = useAsync(fetchNewShops, isAdmin)
    const data = dash.data
    const error = dash.status === 'error' ? errorMessage(dash.error, '') : null
    const reload = () => { dash.reload(); usage.reload(); newShops.reload() }

    if (authLoading) return null
    if (!isAdmin) return <Navigate to="/addresses" />

    return (
        <div className="flex flex-col h-full bg-bg">
            <AdminPageHeader
                title="Admin Dashboard"
                subtitle={data ? `Cập nhật ${timeStringVN(new Date(data.generated_at))}` : undefined}
                onBack={() => navigate('/addresses')}
                onRefresh={reload}
            />

            <div className="flex-1 overflow-y-auto">
                <div className="max-w-[1400px] mx-auto px-4 pt-5 pb-24 xl:px-8">
                    {error && (
                        <p className="text-[12px] font-bold text-danger bg-danger-soft rounded-[12px] px-3 py-2 mb-4">Lỗi: {error}</p>
                    )}
                    {!data ? (
                        <div className="flex justify-center py-16">
                            <Loader2 size={24} className="animate-spin text-text-dim" />
                        </div>
                    ) : (
                        <DashboardBody data={data} usage={usage.data} newShops={newShops.data} />
                    )}
                </div>
            </div>
            <MonetizationToggle />
        </div>
    )
}

function DashboardBody({ data, usage, newShops }: { newShops: NewShop[] | null; data: DashboardData; usage: ShopUsage | null }) {
    const { attention, activity, attention_total_count } = data
    // total_count = đếm không giới hạn (đã dedupe theo chi nhánh) từ RPC; attention (mảng) chỉ là top-20
    // hiển thị nên KHÔNG dùng .length làm KPI — sẽ undercount khi > 20 chi nhánh cần chú ý.
    const attentionCount = attention_total_count ?? attention.length
    // Giao dịch lệch tiền không nằm trong số trên; 'payment_stale' bỏ qua như trang Cần chú ý.
    const reviewCount = (data.payment_issues ?? []).filter((i) => i.reason === 'payment_review').length
    // Mobile: 1 cột. Desktop (lg): hàng 1 ba số chính (mobile: Cần chú ý xuống hàng riêng); hàng 2 quán mới | cách dùng + hoạt động.
    return (
        <div className="flex flex-col gap-4">
            <div className="grid grid-cols-2 lg:grid-cols-3 gap-3 lg:gap-4">
                <ActiveTodayCard usage={usage} />
                <PaidCard usage={usage} />
                <AttentionCard count={attentionCount} reviewCount={reviewCount} />
            </div>
            <div className="grid gap-4 lg:grid-cols-2 lg:items-start">
                {newShops && <NewShopsCard shops={newShops} />}
                <div className="flex flex-col gap-4">
                    {usage && <ShopUsageCard groups={usage.groups} />}
                    <ActivityCard items={activity} />
                </div>
            </div>
        </div>
    )
}

const KPI_LABEL = 'text-[10.5px] font-black uppercase tracking-wide'
const KPI_VALUE = 'text-[28px] lg:text-[32px] font-black tabular-nums leading-tight text-text'

// OMTM: số quán có đơn/ca HÔM NAY trên tổng quán đang dùng (gồm quán mới; không gồm quán hết dùng thử chưa trả phí).
function ActiveTodayCard({ usage }: { usage: ShopUsage | null }) {
    const total = usage && Object.values(usage.groups).reduce((n, shops) => n + shops.length, usage.onboarding)
    return (
        <div className="bg-success-soft border border-success/30 rounded-[20px] px-4 py-3">
            <p className={`${KPI_LABEL} text-success`}>Hôm nay hoạt động</p>
            <p className={KPI_VALUE}>
                {usage ? usage.active_today : '—'}
                {usage && <span className="text-[15px] font-bold text-text-secondary">/{total} địa chỉ</span>}
            </p>
            {usage && <p className="text-[11px] font-bold text-text-secondary">Hôm qua {usage.active_yesterday}</p>}
        </div>
    )
}

// Chỉ tính quán trả tiền thật; quà, dùng thử và gói admin cấp tay không thu tiền thì không tính.
function PaidCard({ usage }: { usage: ShopUsage | null }) {
    return (
        <div className="bg-surface border border-border/60 rounded-[20px] px-4 py-3">
            <p className={`${KPI_LABEL} text-text-secondary`}>Đang trả phí</p>
            <p className={KPI_VALUE}>{usage ? usage.paid : '—'}<span className="text-[15px] font-bold text-text-secondary"> quán</span></p>
            {usage && (
                <p className="text-[11px] font-bold text-text-secondary">
                    30 ngày: <span className={usage.new_paid > 0 ? 'text-success' : ''}>{usage.new_paid} mới</span> · <span className={usage.not_renewed > 0 ? 'text-danger' : ''}>{usage.not_renewed} nghỉ</span>
                </p>
            )}
        </div>
    )
}

// Có việc thì viền/số vàng để nổi lên, không có thì chìm xuống.
function AttentionCard({ count, reviewCount }: { count: number; reviewCount: number }) {
    const navigate = useNavigate()
    const hot = count + reviewCount > 0
    return (
        <button
            onClick={() => navigate('/admin/reconciliation')}
            className={`col-span-2 lg:col-span-1 flex items-center justify-between gap-2 text-left rounded-[20px] border px-4 py-3 active:scale-[0.99] transition-all ${hot ? 'bg-warning-soft border-warning/30' : 'bg-surface border-border/60 hover:bg-border/10'}`}
        >
            <div className="min-w-0">
                <p className={`${KPI_LABEL} ${hot ? 'text-warning' : 'text-text-secondary'}`}>Cần chú ý</p>
                <p className={KPI_VALUE}>{count}<span className="text-[15px] font-bold text-text-secondary"> địa chỉ</span></p>
                <p className={`text-[11px] font-bold ${reviewCount > 0 ? 'text-danger' : 'text-text-secondary'}`}>
                    {reviewCount > 0 ? `${reviewCount} giao dịch lệch tiền` : hot ? 'Bấm để xem' : 'Không có việc'}
                </p>
            </div>
            <ChevronRight size={18} className="shrink-0 text-text-dim" />
        </button>
    )
}

function ActivityCard({ items }: { items: ActivityItem[] }) {
    return (
        <div className={CARD}>
            <h3 className={`${CARD_TITLE} mb-3 pb-3 border-b border-border/60`}>Hoạt động gần đây</h3>
            {items.length === 0 ? (
                <p className="text-[12px] text-text-secondary py-2">Chưa có hoạt động nào.</p>
            ) : (
                <div className="flex flex-col gap-3">
                    {items.map((item, i) => {
                        const icon = ACTIVITY_ICON[item.type] || ACTIVITY_ICON.payment
                        return (
                            <div key={i} className="flex items-start gap-2.5">
                                <span className={`w-6 h-6 rounded-[7px] flex items-center justify-center text-[11px] shrink-0 ${icon.bg} ${icon.color}`}>
                                    {icon.symbol}
                                </span>
                                <div className="min-w-0">
                                    <p className="text-[12px] text-text-secondary leading-snug">
                                        <b className="text-text font-black">{item.address_name}</b> · {item.detail}
                                    </p>
                                    <p className="text-[10.5px] text-text-dim mt-0.5">{activityAgo(item.at)}</p>
                                </div>
                            </div>
                        )
                    })}
                </div>
            )}
        </div>
    )
}
