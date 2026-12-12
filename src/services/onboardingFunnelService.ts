import { supabase } from '../lib/supabaseClient'
import { fireAndForget } from './rpcFireAndForget'

// Định danh ẩn danh do client tự sinh, CHỈ dùng cho phễu onboarding ở /admin/dashboard.
// Cố tình KHÔNG dùng lại:
//   - DEMO_ADDRESS_ID (localRepository.ts) — literal cố định dùng chung mọi trình duyệt khách,
//     đếm theo nó thì mọi khách gom về đúng 1 dòng.
//   - onboarding_v5_<addressId> (onboardingStorage.ts) — theo địa chỉ, không phải theo người.
const VISITOR_ID_KEY = 'guest_funnel_visitor_id'

function getOrCreateVisitorId() {
    try {
        let id = localStorage.getItem(VISITOR_ID_KEY)
        if (!id) {
            id = crypto.randomUUID()
            localStorage.setItem(VISITOR_ID_KEY, id)
        }
        return id
    } catch {
        return null // private mode / hết quota → bỏ qua tracking, không ảnh hưởng gì tới app
    }
}

// Chỉ ĐỌC, không mint: người đăng ký thẳng (chưa từng bấm "Dùng thử miễn phí") không có id,
// và cũng không được tạo id mới — nếu không sẽ đếm họ như một khách dùng thử đã chuyển đổi.
function readVisitorId() {
    try {
        return localStorage.getItem(VISITOR_ID_KEY)
    } catch {
        return null
    }
}

// Fire-and-forget: KHÔNG bao giờ throw, KHÔNG await, KHÔNG chặn luồng của khách. RPC có thể chưa
// tồn tại (migration 20260801_guest_onboarding_funnel.sql apply tay) → lỗi ở đây phải im lặng.
// Gọi lại cùng 1 stage là vô hại: RPC upsert bằng GREATEST nên không đếm trùng, không lùi số.
export function trackGuestOnboardingStage(stage: number) {
    const visitorId = getOrCreateVisitorId()
    if (!visitorId) return
    fireAndForget('track_guest_onboarding_stage', { p_visitor_id: visitorId, p_stage: stage }, 'funnel')
}

// Đầu phễu: 1 lượt ghé /login (login_page_visits, 20261024) — cùng visitor id với phễu để khớp
// với bước bấm "Dùng thử miễn phí". Cùng ngày gọi lại vô hại (PK trùng → bỏ qua).
export function trackLoginPageVisit() {
    const visitorId = getOrCreateVisitorId()
    if (!visitorId) return
    fireAndForget('track_login_page_visit', { p_visitor_id: visitorId }, 'funnel')
}

// Mốc "mở trang đăng ký" (signup_page_visits, 20261037): cho biết khách rơi ở form hay rơi trước đó.
// Chỉ ĐỌC id như markGuestFunnelSignup — người đăng ký thẳng không có id thì không đếm.
export function trackSignupPageVisit() {
    const visitorId = readVisitorId()
    if (!visitorId) return
    fireAndForget('track_signup_page_visit', { p_visitor_id: visitorId }, 'funnel')
}

// Đăng nhập thành công = nhân viên/quản lý đã có địa chỉ, không phải khách mới → loại trình duyệt
// này khỏi số "Vào trang chủ" (20261034). Chỉ ĐỌC id: máy chưa từng ghé /login thì không cần đánh dấu.
export function markLoginPageMember() {
    const visitorId = readVisitorId()
    if (!visitorId) return
    fireAndForget('mark_login_page_member', { p_visitor_id: visitorId }, 'funnel')
}

// Số trình duyệt ghé /login theo today/week/all. Ném lỗi để caller ẩn dòng khi chưa apply RPC.
export async function fetchLoginPageVisits() {
    const { data, error } = await supabase.rpc('login_page_visit_stats')
    if (error) throw error
    return data as Record<string, number>
}

// Mốc cuối của phễu: khách dùng thử đã đăng ký tài khoản thật. Gọi sau khi signUp thành công
// (AuthContext), TRƯỚC clearGuestData() cho chắc — hiện clearGuestData chỉ xoá KEYS của
// localRepository nên visitor id vẫn sống, nhưng không đáng phụ thuộc vào chi tiết đó.
// Không có visitor id = đăng ký thẳng, không đi qua dùng thử → không đếm.
export function markGuestFunnelSignup() {
    const visitorId = readVisitorId()
    if (!visitorId) return
    fireAndForget('mark_guest_funnel_signup', { p_visitor_id: visitorId }, 'funnel')
}

// Đọc (admin, OnboardingFunnelCard) — 1 lần gọi trả cả 3 khoảng thời gian
// (today/week/all), xem 20260816_guest_onboarding_funnel_v2.sql. Đổi tab
// thời gian ở client KHÔNG cần fetch lại.
export async function fetchGuestOnboardingFunnel() {
    const { data, error } = await supabase.rpc('guest_onboarding_funnel_stats')
    if (error) throw error
    return data
}

// Phễu quán mới (luồng "Tạo quán") — tính trên server từ dữ liệu sẵn có, xem 20261212_new_shop_funnel.sql.
// Các mốc độc lập, không theo thứ tự. Ném lỗi để caller ẩn thẻ khi chưa apply RPC.
export interface NewShopFunnel { total: number; steps: { key: string; label: string; count: number }[] }
export async function fetchNewShopFunnel() {
    const { data, error } = await supabase.rpc('new_shop_funnel_stats')
    if (error) throw error
    return data as Record<string, NewShopFunnel>
}
