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

// Thẻ "Quán mới" ở /admin/dashboard, xem 20270102_admin_new_shops.sql. Ném lỗi để caller ẩn thẻ khi chưa apply RPC.
// Phần dùng của setup_gift_status (20261231) — cùng số khách thấy ở "Việc cần làm".
interface GiftStatus {
    eligible: boolean; missed: boolean; can_retry: boolean; order_count: number; order_goal: number
    product: boolean; ingredient: boolean; restock: boolean; warehouse: boolean
    counter_dates: string[]; cash_dates: string[]; transfer_dates: string[]
}
export interface NewShop {
    id: string; name: string; deleted: boolean; phone: string | null; created_at: string; last_seen_at: string
    claimed: boolean // đã nhận quà; đổi thành 1 tháng rồi thì done.gift = true
    gift: GiftStatus | null // còn thiếu gì để nhận quà; null = đã nhận
    done: { menu: boolean; recipe: boolean; stock: boolean; order: boolean; account: boolean; gift: boolean; day2: boolean }
}
export const fetchNewShops = () => rpc<NewShop[]>('admin_new_shops')
