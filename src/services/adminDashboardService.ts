import { rpc } from './rpc'

// 1 RPC tổng hợp toàn bộ số liệu cho /admin/dashboard (revenue, subscription
// health, danh sách cần chú ý, hoạt động gần đây) — admin_dashboard_overview
// tự chặn non-admin (RAISE EXCEPTION), đây chỉ gọi thẳng không cache vì trang
// chỉ có 1 nơi dùng và luôn muốn số mới nhất khi mở/refresh.
//
// Phễu onboarding khách dùng thử là RPC RIÊNG (guest_onboarding_funnel_stats,
// xem onboardingFunnelService.ts) — OnboardingFunnelCard tự fetch lấy, KHÔNG
// gộp vào đây, vì hàm đó body 378 dòng và quy ước CREATE OR REPLACE nguyên
// body, sửa vào chỉ để thêm 1 số liệu không liên quan là rủi ro không đáng.
export async function fetchAdminDashboard() {
    return rpc('admin_dashboard_overview')
}

// group = tên nhóm kho chung (null = kho riêng); active = hôm nay có đơn / kết ca. Từ plan trở đi: 20270103, chưa chạy thì undefined.
export interface UsageShop {
    name: string; group: string | null; phone: string | null; active: boolean
    plan?: 'paid' | 'gift' | 'trial' | 'admin' | null; valid_to?: string | null
    last_order?: string | null; last_cash?: string | null; last_count?: string | null
}
export type UsageKey = 'full' | 'no_cash' | 'no_count' | 'sell_only' | 'stopped'
// Cách dùng 7 ngày qua của quán đã qua "Quán mới" (admin_shop_usage, 20270102). RPC RIÊNG vì cùng lý do như trên;
// ném lỗi để caller tự ẩn thẻ khi chưa apply. Nhóm trống thì không có key. onboarding = quán mới còn hạn dùng.
export interface ShopUsage {
    groups: Partial<Record<UsageKey, UsageShop[]>>
    onboarding: number; active_today: number; active_yesterday: number
    paid: number; new_paid: number; not_renewed: number // chỉ tính tiền thật; 2 số sau trong 30 ngày qua
}
export const fetchShopUsage = () => rpc<ShopUsage>('admin_shop_usage')
