import { useState, type ReactNode } from 'react'
import { useNavigate, Navigate } from 'react-router-dom'
import { Loader2 } from 'lucide-react'
import { useAuth } from '../contexts/AuthContext'
import { fetchAdminDashboard, fetchAdminBranchStages, fetchOpsHealth, type BranchStages, type OpsHealth } from '../services/adminDashboardService'
import { fetchNewShopFunnel, type NewShopFunnel } from '../services/onboardingFunnelService'
import { timeStringVN } from '../utils/dateVN'
import MonetizationToggle from '../components/AdminDashboardPage/MonetizationToggle'
import { errorMessage } from '../utils/errorMessage'
import AdminPageHeader from '../components/common/AdminPageHeader'
import Skeleton from '../components/common/Skeleton'
import { useAsync, type AsyncState } from '../hooks/useAsync'

// Hình dạng JSON của RPC admin_dashboard_overview
// (supabase.rpc không có type) — chỉ khai các trường trang này đọc.
interface ActivityItem { type: string; address_name: string; detail: string; at: string }
interface DashboardData {
    generated_at: string
    attention: { reason: string }[]
    activity: ActivityItem[]
    attention_total_count?: number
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
    // Phễu guest (byRange: 1 lần gọi trả cả today/week/all) và giai đoạn chi nhánh fetch song song với overview.
    // Hai RPC này lỗi/chưa apply → data null → ẩn hẳn thẻ, không hỏng phần còn lại của dashboard.
    const dash = useAsync(fetchAdminDashboard, isAdmin)
    const branchStages = useAsync(fetchAdminBranchStages, isAdmin)
    const newShops = useAsync(fetchNewShopFunnel, isAdmin)
    const ops = useAsync(fetchOpsHealth, isAdmin)
    const data = dash.data
    const error = dash.status === 'error' ? errorMessage(dash.error, '') : null
    const reload = () => { dash.reload(); branchStages.reload(); ops.reload(); newShops.reload() }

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
                <div className="max-w-[1400px] mx-auto px-4 py-5 xl:px-8">
                    {error && (
                        <p className="text-[12px] font-bold text-danger bg-danger-soft rounded-[12px] px-3 py-2 mb-4">Lỗi: {error}</p>
                    )}
                    {!data ? (
                        <div className="flex justify-center py-16">
                            <Loader2 size={24} className="animate-spin text-text-dim" />
                        </div>
                    ) : (
                        <DashboardBody data={data} stages={branchStages.data} ops={ops} newShops={newShops.data} />
                    )}
                </div>
            </div>
        </div>
    )
}

function DashboardBody({ data, stages, ops, newShops }: { newShops: Record<string, NewShopFunnel> | null; ops: AsyncState<OpsHealth>; data: DashboardData; stages: BranchStages | null }) {
    const { attention, activity, attention_total_count } = data
    // total_count = đếm không giới hạn (đã dedupe theo chi nhánh) từ RPC; attention (mảng) chỉ là top-20
    // hiển thị nên KHÔNG dùng .length làm KPI — sẽ undercount khi > 20 chi nhánh cần chú ý.
    const attentionCount = attention_total_count ?? attention.length
    // Mobile: 1 cột theo thứ tự DOM. Desktop (lg): 2 cột đặt vị trí tường minh — hàng 1 KPI | hero;
    // hàng 2-3 phễu khách (cao 2 hàng) | giai đoạn chi nhánh + công tắc; hàng 4 hoạt động full ngang.
    return (
        <div className="grid gap-4 lg:grid-cols-2 lg:items-start">
            <div className="lg:col-start-1 lg:row-start-2 lg:row-span-2 flex flex-col gap-4">
                {newShops && <NewShopFunnelCard byRange={newShops} />}
            </div>
            <div className="lg:col-start-2 lg:row-start-1 lg:self-stretch"><ActiveTodayHeroCard stages={stages} /></div>
            <div className="lg:col-start-1 lg:row-start-1 lg:self-stretch"><KpiRow stages={stages} attentionCount={attentionCount} /></div>
            {/* Tổng 16 chi nhánh chia theo giai đoạn — đứng ngay dưới con số tổng. */}
            {stages && (
                <div className="lg:col-start-2 lg:row-start-2">
                    <BranchStageCard stages={stages} />
                </div>
            )}
            <div className="lg:col-span-2 lg:row-start-4">
                <ActivityCard items={activity} />
            </div>
            {/* Công tắc cấu hình, không phải số liệu — xuống cuối ở mobile; desktop đứng dưới thẻ giai đoạn
                cho cột phải cao ngang phễu khách. */}
            <div className="lg:col-start-2 lg:row-start-3">
                <MonetizationToggle />
            </div>
            {/* RPC chưa apply / lỗi → ẩn thẻ, không hỏng phần còn lại. */}
            {ops.status !== 'error' && (
                <div className="lg:col-span-2 lg:row-start-5"><OpsHealthCard health={ops.data} /></div>
            )}
        </div>
    )
}

// OMTM: số chi nhánh có đơn/ca HÔM NAY (admin_branch_stages.active_today) — mức dùng thật, đủ mẫu và
// phản hồi trong ngày; chuyển đổi trả phí/kích hoạt chỉ là bối cảnh ở các thẻ bên dưới.
function ActiveTodayHeroCard({ stages }: { stages: Record<string, number> | null }) {
    return (
        <div className="relative bg-success-soft border border-success/30 rounded-[20px] px-5 py-4 h-full overflow-hidden">
            <p className="text-[10.5px] font-black uppercase tracking-wide text-success">Hôm nay hoạt động</p>
            <p className="text-[34px] font-black tabular-nums leading-tight mt-0.5 text-text">
                {stages ? stages.active_today : '—'}
                {stages && <span className="text-[14px] font-bold text-text-secondary ml-1.5">địa chỉ</span>}
                {stages?.active_yesterday != null && <span className="text-[12px] font-bold text-text-dim ml-3">hôm qua {stages.active_yesterday}</span>}
            </p>
        </div>
    )
}

function KpiCard({ label, value, onClick }: { label: string; value: string; onClick?: () => void }) {
    const Tag = onClick ? 'button' : 'div'
    return (
        <Tag
            onClick={onClick}
            className={`relative flex flex-col justify-center bg-surface border border-border/60 rounded-[16px] px-4 py-3.5 overflow-hidden text-left ${onClick ? 'hover:bg-border/10 active:scale-[0.99] transition-all' : ''}`}
        >
            <p className="text-[10px] font-black uppercase tracking-wide text-text-dim mb-1">{label}</p>
            <p className="text-[19px] xl:text-[22px] font-black text-text tabular-nums leading-tight truncate">{value}</p>
        </Tag>
    )
}

function KpiRow({ stages, attentionCount }: { stages: Record<string, number> | null; attentionCount: number }) {
    const navigate = useNavigate()
    const total = stages ? BRANCH_STAGES.reduce((n, s) => n + (stages[s.key] ?? 0), 0) : null

    return (
        <div className="grid grid-cols-2 gap-3 h-full">
            <KpiCard label="Tổng cộng có" value={total != null ? `${total} địa chỉ` : '—'} />
            <KpiCard
                label="Cần chú ý"
                value={`${attentionCount} địa chỉ`}
                onClick={() => navigate('/admin/reconciliation')}
            />
        </div>
    )
}

function StatRow({ dotClass, label, value, onClick }: { dotClass?: string; label: string; value: ReactNode; onClick?: () => void }) {
    const Tag = onClick ? 'button' : 'div'
    return (
        <Tag
            onClick={onClick}
            className={`flex items-center justify-between text-[12.5px] w-full ${onClick ? 'text-left hover:opacity-80 active:scale-[0.99] transition-all' : ''}`}
        >
            <span className={`flex items-center gap-2 ${onClick ? 'text-warning font-bold' : 'text-text-secondary'}`}>
                {dotClass && <i className={`w-[7px] h-[7px] rounded-full inline-block ${dotClass}`} />}
                {label}
            </span>
            <span className={`font-black tabular-nums ${onClick ? 'text-warning' : 'text-text'}`}>{value}</span>
        </Tag>
    )
}

const RANGE_TABS = [
    { key: 'today', label: 'Hôm nay' },
    { key: 'week', label: 'Tuần này' },
    { key: 'all', label: 'Tất cả' },
]

// Nút chọn khoảng thời gian (Hôm nay / Tuần này / Tất cả) ở header thẻ phễu.
function RangeTabs({ range, onChange }: { range: string; onChange: (key: string) => void }) {
    return (
        <div className="flex gap-0.5 shrink-0 p-0.5 rounded-[10px] bg-surface-light">
            {RANGE_TABS.map((t) => (
                <button
                    key={t.key}
                    onClick={() => onChange(t.key)}
                    className={`text-[10px] font-bold px-2.5 py-1 rounded-[8px] transition-colors ${range === t.key ? 'bg-primary text-white' : 'text-text-dim hover:text-text-secondary'}`}
                >
                    {t.label}
                </button>
            ))}
        </div>
    )
}

// Phễu quán mới (luồng "Tạo quán", 20261212_new_shop_funnel.sql): mỗi mốc là % số quán mới đã đạt, đếm ĐỘC LẬP —
// Tạo tài khoản và Kiểm kê làm trước sau tuỳ người nên thanh dưới có thể dài hơn thanh trên. Chưa apply RPC → ẩn thẻ.
function NewShopFunnelCard({ byRange }: { byRange: Record<string, NewShopFunnel> }) {
    const [range, setRange] = useState('week')
    const f = byRange[range]
    const pct = (n: number) => (f?.total ? Math.round((n / f.total) * 100) : 0)
    return (
        <div className={CARD}>
            <div className="flex items-center justify-between gap-2 mb-3 pb-3 border-b border-border/60">
                <h3 className={CARD_TITLE}>Phễu quán mới</h3>
                <RangeTabs range={range} onChange={setRange} />
            </div>
            {f?.total ? (
                <div className="flex flex-col gap-3">
                    <FunnelStageRow dotClass="bg-primary" label="Tạo quán" count={f.total} pct={100} />
                    {f.steps.map(s => <FunnelStageRow key={s.key} dotClass="bg-primary" label={s.label} count={s.count} pct={pct(s.count)} />)}
                </div>
            ) : (
                <p className="text-[11px] text-text-dim">Chưa có quán mới nào trong khoảng này</p>
            )}
        </div>
    )
}

// Thanh % thay cho chỉ đọc số — nhìn 1 phát ra chỗ thắt cổ chai (thanh nào
// ngắn hẳn so với thanh ngay trên nó) thay vì phải so từng dòng "N (X%)"
// trong đầu. Cùng pattern thanh progress ở ChangeCategorySheet.tsx.
// activePct (tuỳ chọn) = phần của thanh được tô đậm; phần còn lại của thanh nhạt đi.
function FunnelStageRow({ dotClass, label, count, pct, activePct }: { dotClass: string; label: string; count: number; pct: number; activePct?: number }) {
    return (
        <div className="flex flex-col gap-1.5">
            <div className="flex items-baseline justify-between gap-2">
                <span className="min-w-0 truncate text-[13px] font-bold text-text">{label}</span>
                <span className="shrink-0 tabular-nums flex items-baseline gap-1.5">
                    <span className="text-[15px] font-black text-text">{count}</span>
                    <span className="text-[11px] text-text-dim font-bold inline-block w-8 text-right">{pct}%</span>
                </span>
            </div>
            {/* Chỗ rớt tự đọc được từ độ ngắn đi của thanh so với thanh ngay trên — không ghi thêm số. */}
            <div className="relative h-2 rounded-full bg-surface-light overflow-hidden">
                <div className={`h-full rounded-full ${dotClass} transition-all ${activePct != null ? 'opacity-30' : ''}`} style={{ width: `${pct}%` }} />
                {activePct != null && <div className={`absolute inset-y-0 left-0 rounded-full ${dotClass} transition-all`} style={{ width: `${activePct}%` }} />}
            </div>
        </div>
    )
}

// Phễu chi nhánh theo giai đoạn (admin_branch_stages, migration 20261025): mỗi địa chỉ CÒN SỐNG nằm
// đúng 1 nhóm nên các nhóm cộng lại = tổng địa chỉ; thanh = tỷ lệ trên tổng. RPC riêng như các thẻ
// khác; lỗi/chưa apply → stages = null → ẩn thẻ.
const BRANCH_STAGES = [
    { key: 'never', label: 'Chưa hoạt động', cls: 'bg-text-dim' },
    { key: 'ordered', label: 'Đã có đơn, chưa nhập thực thu', cls: 'bg-warning' },
    { key: 'trial_counted', label: 'Dùng thử, có kiểm kê', cls: 'bg-primary' },
    { key: 'trial_uncounted', label: 'Dùng thử, chưa kiểm kê', cls: 'bg-danger' },
    { key: 'expired_pre', label: 'Hết hạn dùng thử, chưa trả phí', cls: 'bg-text-dim' },
    { key: 'paid_counted', label: 'Trả phí, có kiểm kê', cls: 'bg-success' },
    { key: 'paid_uncounted', label: 'Trả phí, chưa kiểm kê', cls: 'bg-danger' },
    { key: 'expired_post', label: 'Trả phí, không gia hạn', cls: 'bg-text-dim' },
] as const

function BranchStageCard({ stages }: { stages: BranchStages }) {
    const total = BRANCH_STAGES.reduce((n, s) => n + (stages[s.key] ?? 0), 0)
    const [open, setOpen] = useState<Record<string, boolean>>({})

    return (
        <div className={CARD}>
            <div className="flex items-baseline justify-between gap-2 mb-3 pb-3 border-b border-border/60">
                <h3 className={CARD_TITLE}>Trong đó</h3>
                {Object.values(stages.lists ?? {}).some((l) => l[0]?.active !== undefined) && (
                    <span className="text-[10.5px] text-text-dim font-medium">Phần đậm: hôm nay có đơn/kết ca</span>
                )}
            </div>
            <div className="flex flex-col gap-3">
                {BRANCH_STAGES.map((s) => {
                    const count = stages[s.key] ?? 0
                    const names = stages.lists?.[s.key] ?? []
                    const hasActive = names.length > 0 && names[0].active !== undefined
                    const activeCount = names.filter((n) => n.active).length
                    const row = (
                        <FunnelStageRow
                            dotClass={s.cls}
                            label={s.label}
                            count={count}
                            pct={total > 0 ? Math.round((count / total) * 100) : 0}
                            activePct={hasActive && total > 0 ? Math.round((activeCount / total) * 100) : undefined}
                        />
                    )
                    return (
                        <div key={s.key}>
                            <button disabled={names.length === 0} onClick={() => setOpen((o) => ({ ...o, [s.key]: !o[s.key] }))} className="w-full text-left hover:opacity-80 transition-opacity">{row}</button>
                            {open[s.key] && names.length > 0 && (
                                <ul className="mt-2 pl-3 border-l-2 border-border/60 flex flex-col gap-1">
                                    {names.map((n, i) => (
                                        <li key={i} className="text-[12px] text-text-secondary flex items-baseline justify-between gap-2">
                                            <span className="min-w-0 truncate flex items-center gap-1.5">
                                                {n.active && <i className="w-[6px] h-[6px] rounded-full bg-success shrink-0" title="Hôm nay có đơn/kết ca" />}
                                                {n.name}
                                            </span>
                                            {n.group && <span className="shrink-0 text-[10px] font-bold text-primary">Kho chung: {n.group}</span>}
                                        </li>
                                    ))}
                                </ul>
                            )}
                        </div>
                    )
                })}
            </div>
        </div>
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

// Sức khoẻ vận hành đo từ DB production: xu hướng đơn 7 ngày + các dấu hiệu bất thường (số 0 = ổn). null = đang tải.
function OpsHealthCard({ health }: { health: OpsHealth | null }) {
    const title = <h3 className={`${CARD_TITLE} mb-3 pb-3 border-b border-border/60`}>Sức khoẻ vận hành</h3>
    if (!health) return <div className={CARD}>{title}<Skeleton className="h-32 w-full" /></div>
    const max = Math.max(1, ...health.orders_by_day.map((x) => x.n))
    // "Nhịp tim": im lặng >3 giờ trong giờ mở cửa (8h–22h VN) là bất thường; ngoài giờ đó im lặng là bình thường.
    const now = new Date() // thẻ chỉ vẽ lại khi tải/làm tươi dữ liệu; "X phút trước" tính theo lúc đó
    const mins = health.last_order_at ? Math.floor((now.getTime() - new Date(health.last_order_at).getTime()) / 60_000) : null
    const hour = Number(timeStringVN(now).slice(0, 2))
    const openHours = hour >= 8 && hour < 22
    const payIssues = health.intents_stuck + health.intents_review
    const rows = [
        { label: 'Đơn mới nhất', value: mins == null ? 'không có trong 7 ngày' : mins < 60 ? `${mins} phút trước` : `${Math.floor(mins / 60)} giờ trước`, bad: mins == null || (openHours && mins > 180) },
        { label: 'Thanh toán cần chú ý (kẹt hoặc chờ xử lý tay)', value: String(payIssues), bad: payIssues > 0 },
        { label: 'Chi nhánh có đơn hôm qua nhưng chưa kết ca', value: String(health.unclosed_yesterday), bad: health.unclosed_yesterday > 0 },
    ]
    return (
        <div className={CARD}>
            {title}
            <div className="flex items-end gap-1.5 h-16 mb-1" aria-label="Đơn 7 ngày gần nhất">
                {health.orders_by_day.map((x, i) => (
                    <div key={x.d} className="flex-1 flex flex-col items-center justify-end h-full gap-1">
                        <span className="text-[10px] font-bold text-text-secondary tabular-nums">{x.n}</span>
                        {/* Cột cuối là hôm nay, ngày chưa hết → nhạt hơn để khỏi đọc nhầm thành doanh số tụt. */}
                        <div className={`w-full rounded-t ${i === health.orders_by_day.length - 1 ? 'bg-primary/30' : 'bg-primary/70'}`} style={{ height: `${Math.max(4, (x.n / max) * 70)}%` }} />
                    </div>
                ))}
            </div>
            <div className="flex gap-1.5 mb-3">
                {health.orders_by_day.map((x, i) => <span key={x.d} className="flex-1 text-center text-[9px] text-text-dim">{i === health.orders_by_day.length - 1 ? 'nay' : x.d.slice(8)}</span>)}
            </div>
            <div className="flex flex-col gap-1.5">
                {rows.map((r) => (
                    <div key={r.label} className="flex items-center justify-between gap-3 text-[12px]">
                        <span className="text-text-secondary">{r.label}</span>
                        <span className={`font-black tabular-nums ${r.bad ? 'text-danger' : 'text-text'}`}>{r.value}</span>
                    </div>
                ))}
            </div>
        </div>
    )
}
