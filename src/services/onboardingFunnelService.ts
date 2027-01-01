import { rpc, fireAndForget } from './rpc'

// Định danh ẩn danh do client tự sinh, CHỈ dùng cho phễu onboarding ở /admin/dashboard.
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

const track = (fn: string, visitorId: string | null) => { if (visitorId) fireAndForget(fn, { p_visitor_id: visitorId }, 'funnel') }

// Đầu phễu: 1 lượt ghé /login (login_page_visits, 20261024) — cùng visitor id với phễu để khớp
// với bước bấm "Dùng thử miễn phí". Cùng ngày gọi lại vô hại (PK trùng → bỏ qua).
export const trackLoginPageVisit = () => track('track_login_page_visit', getOrCreateVisitorId())

// Mốc "mở trang đăng ký" (signup_page_visits, 20261037): cho biết khách rơi ở form hay rơi trước đó.
export const trackSignupPageVisit = () => track('track_signup_page_visit', readVisitorId())

// Đăng nhập thành công = nhân viên/quản lý đã có địa chỉ, không phải khách mới → loại trình duyệt
// này khỏi số "Vào trang chủ" (20261034).
export const markLoginPageMember = () => track('mark_login_page_member', readVisitorId())

// Mốc cuối của phễu: khách dùng thử đã đăng ký tài khoản thật. Gọi sau khi signUp thành công (AuthContext).
export const markGuestFunnelSignup = () => track('mark_guest_funnel_signup', readVisitorId())

// Phễu quán mới (luồng "Tạo quán") — tính trên server từ dữ liệu sẵn có, xem 20261212_new_shop_funnel.sql.
// Các mốc độc lập, không theo thứ tự. Ném lỗi để caller ẩn thẻ khi chưa apply RPC.
export interface NewShopFunnel { total: number; steps: { key: string; label: string; count: number }[] }
export async function fetchNewShopFunnel() {
    return rpc<Record<string, NewShopFunnel>>('new_shop_funnel_stats')
}
