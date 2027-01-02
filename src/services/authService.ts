import { rpc } from './rpc'
import { supabase } from '../lib/supabaseClient'
import type { UUID, Row } from '../types/domain'

// Canonical login username: lowercase, only [a-z0-9_.-]. This is what the user
// actually types to log in, so it's also what we persist to users.username.
const sanitizeUsername = (username: string) => username.trim().toLowerCase().replace(/[^a-z0-9_.-]/g, '')

// Formats username to a dummy email for Supabase Auth
const formatUsernameToEmail = (username: string) => `${sanitizeUsername(username)}@coffee.local`

// Sign in with username and password via Supabase Auth
export async function signIn(username: string, password: string) {
    const email = formatUsernameToEmail(username)
    const { data, error } = await supabase.auth.signInWithPassword({ email, password })
    if (error) throw error
    return data
}

// Sign up: creates manager Auth user + profile row.
// Đăng nhập dùng username (→ email giả); email thật chỉ để khôi phục mật khẩu.
export async function signUp(username: string, password: string, name: string, email: string) {
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) throw new Error('Email không hợp lệ')

    const authEmail = formatUsernameToEmail(username)

    // 1. Create Supabase Auth user
    const { data: authData, error: authError } = await supabase.auth.signUp({ email: authEmail, password })
    if (authError) throw authError

    let authUser = authData.user
    if (!authUser) throw new Error('Đăng ký thất bại')

    // Lỗi vi phạm RLS (Row Level Security) khi insert user profile thường là do
    // Supabase chưa trả về Session (chưa thực sự logged in) ngay lúc gọi hàm signUp.
    if (!authData.session) {
        const { data: signData, error: signError } = await supabase.auth.signInWithPassword({ email: authEmail, password })
        if (signError) throw new Error('Tài khoản đã tạo nhưng không thể tự động đăng nhập: ' + signError.message)
        authUser = signData.user
    }

    // 2. Create profile row linked to auth user
    const { data: profile, error: profileError } = await supabase
        .from('users')
        .insert({ auth_id: authUser.id, name, role: 'manager', manager_id: null, email, username: sanitizeUsername(username) })
        .select()
        .single()

    if (profileError) throw profileError
    return { user: authUser, profile }
}

// "Tạo quán" ở màn đăng nhập: chủ quán vào ngay bằng tài khoản ẩn danh của Supabase (cần bật
// Allow anonymous sign-ins), dữ liệu ghi thẳng DB như quán thật. Lưu tài khoản (tài khoản + mật khẩu)
// sau bằng linkAnonymousAccount — vẫn là auth user đó nên giữ nguyên quán.
// users.name tạm = tên quán, username để trống tới khi lưu tài khoản.
export async function signUpAnonymous(shopName: string) {
    const { data: authData, error: authError } = await supabase.auth.signInAnonymously()
    if (authError) throw authError
    const authUser = authData.user
    if (!authUser) throw new Error('Không tạo được quán')
    const { data: profile, error: profileError } = await supabase
        .from('users')
        .insert({ auth_id: authUser.id, name: shopName.trim(), role: 'manager', manager_id: null })
        .select()
        .single()
    if (profileError) throw profileError
    return { user: authUser, profile }
}

// "Lưu tài khoản" cho quán tạo bằng tài khoản ẩn danh (signUpAnonymous): gắn tài khoản + mật khẩu vào
// CHÍNH auth user đó → giữ nguyên quán. Cần tắt "Confirm email" (email giả @coffee.local không xác nhận được):
// còn bật thì updateUser chỉ để email ở trạng thái chờ — báo lỗi thay vì báo lưu xong mà không đăng nhập được.
// SĐT Zalo (không bắt buộc) lưu TRƯỚC khi gắn tài khoản: số sai/trùng thì form còn mở để sửa, gắn xong rồi là form đóng.
export async function linkAnonymousAccount(username: string, password: string, email: string, phone: string) {
    if (phone) {
        const { error: phoneError } = await supabase.rpc('set_my_phone', { p_phone: phone })
        if (phoneError) throw phoneError
    }
    const authEmail = formatUsernameToEmail(username)
    const { data, error } = await supabase.auth.updateUser({ email: authEmail, password })
    if (error) throw error
    if (!data.user || data.user.is_anonymous || data.user.email !== authEmail) {
        throw new Error('Chưa lưu được tài khoản, vui lòng thử lại sau')
    }
    const { error: nameError } = await supabase.rpc('set_my_username')
    if (nameError) throw nameError
    const { error: emailError } = await supabase.rpc('set_my_email', { p_email: email.trim() })
    if (emailError) throw emailError
    return data.user
}

// FunctionsHttpError wraps a non-2xx response; dig out our JSON message.
async function functionError(error: { message: string; context?: Response }) {
    const ctx = await error.context?.json().catch(() => null)
    return new Error(ctx?.error || error.message)
}

// Create a team member directly via Edge Function
export async function createTeamMember(name: string, username: string, password: string, role: string) {
    const { data, error } = await supabase.functions.invoke('create-team-member', {
        body: { name, username, password, role },
    })
    if (error) throw await functionError(error)
    // Edge Function trả { error: "..." } với status 4xx/5xx nhưng supabase-js
    // vẫn có thể đặt vào data thay vì error tuỳ phiên bản SDK.
    if (data?.error) {
        throw new Error(data.error)
    }
    return data
}

// Fetch staff and co-managers belonging to a manager
export async function fetchStaffByManager(managerId: UUID) {
    const { data, error } = await supabase
        .from('users')
        .select('id, name, role, username')
        .in('role', ['staff', 'manager'])
        .eq('manager_id', managerId)
        .order('name')
    if (error) {
        console.error('fetchStaffByManager error:', error.code, error.message)
        return []
    }
    return data
}

// Lần hoạt động gần nhất của từng thành viên — GREATEST(auth.users.last_sign_in_at,
// active_sessions.last_seen) qua RPC vì client không query thẳng schema auth được.
// Trả về Map<userId, ISOString|null>.
export async function fetchStaffLastLogins(userIds: UUID[]) {
    if (!userIds.length) return new Map()
    const { data, error } = await supabase.rpc('get_staff_last_logins', { p_user_ids: userIds })
    if (error) {
        console.error('fetchStaffLastLogins error:', error)
        return new Map()
    }
    return new Map<string, string>((data || []).map((r: Row) => [r.user_id, r.last_sign_in_at]))
}

// Promote (staff → manager) or demote (manager → staff) a team member.
// Authorization is enforced server-side by the set_team_member_role RPC.
export async function setTeamMemberRole(userId: UUID, role: string) {
    await rpc('set_team_member_role', { p_user_id: userId, p_role: role })
}

// Hard-delete a team member's profile. Authorization is enforced server-side
// by the remove_team_member RPC.
export async function removeTeamMember(userId: UUID) {
    await rpc('remove_team_member', { p_user_id: userId })
}

// Rename a team member. Authorization enforced server-side by set_team_member_name RPC.
export async function setTeamMemberName(userId: UUID, name: string) {
    await rpc('set_team_member_name', { p_user_id: userId, p_name: name })
}

// Branch visibility uses a REVOKE model (default = see all).
// Prefetch the whole team's revoked rows in one query so opening a member panel is
// instant (no per-open round trip). RLS scopes the result to the caller's team.
// Returns rows [{ user_id, address_id }].
export async function fetchTeamRevokedAddresses() {
    const { data, error } = await supabase
        .from('user_address_revoked')
        .select('user_id, address_id')
    if (error) {
        console.error('fetchTeamRevokedAddresses error:', error)
        return []
    }
    return data
}

// Toggle one branch's visibility for one staff member (p_allowed: true = can see).
export async function setStaffAddressAccess(userId: UUID, addressId: UUID, allowed: boolean) {
    await rpc('set_staff_address_access', {
        p_user_id: userId, p_address_id: addressId, p_allowed: allowed,
    })
}

// Reset a team member's login password — manager-only, via Edge Function (needs
// service_role; the browser SDK can only change the current user's own password).
export async function setStaffPassword(userId: UUID, password: string) {
    const { data, error } = await supabase.functions.invoke('set-staff-password', {
        body: { user_id: userId, password },
    })
    if (error) throw await functionError(error)
    return data
}


// Gửi mã xác nhận đặt lại mật khẩu về email thật (users.email) — qua Edge Function vì
// email trong auth.users là email giả `<username>@coffee.local`, resetPasswordForEmail
// của Supabase gửi vào đó thì không ai nhận được.
// Luôn trả ok kể cả khi không tìm thấy tài khoản (không để dò username).
export async function requestPasswordReset(username: string) {
    const { data, error } = await supabase.functions.invoke('request-password-reset', {
        body: { username: sanitizeUsername(username) },
    })
    if (error) {
        // Không gọi tới được function (mạng rớt / chưa deploy) → SDK trả message
        // tiếng Anh, đừng dội thẳng vào mặt chủ quán.
        if (error.name === 'FunctionsFetchError') throw new Error('Mất kết nối, thử lại')
        throw await functionError(error)
    }
    if (data?.error) throw new Error(data.error)
    return data
}

// Đổi mã trong mail lấy session recovery (đủ quyền đổi mật khẩu của chính
// mình). Email truyền vào verifyOtp là email GIẢ của tài khoản — cùng công thức
// lúc đăng nhập, KHÔNG phải email thật đã nhận mã.
export async function verifyPasswordResetCode(username: string, code: string) {
    const { error } = await supabase.auth.verifyOtp({
        email: formatUsernameToEmail(username),
        token: code.trim(),
        type: 'recovery',
    })
    if (!error) return
    // Mọi lý do khác ngoài rớt mạng (sai mã, hết hạn, đã dùng) đều cùng 1 câu —
    // Supabase trả tiếng Anh, và user cũng chỉ làm được đúng 1 việc: xin mã mới.
    if (error.name === 'AuthRetryableFetchError') throw new Error('Mất kết nối, thử lại')
    throw new Error('Mã không đúng hoặc đã hết hạn')
}

// Đổi mật khẩu của chính user đang có session (dùng ngay sau verifyPasswordResetCode).
export async function updateOwnPassword(password: string) {
    const { error } = await supabase.auth.updateUser({ password })
    if (!error) return
    if (error.code === 'same_password') throw new Error('Mật khẩu mới phải khác mật khẩu cũ')
    console.error('updateOwnPassword error:', error)  // giữ nguyên văn cho dev, user thấy câu gọn
    throw new Error('Không đổi được mật khẩu, thử lại')
}

// Sign out
export async function signOut() {
    const { error } = await supabase.auth.signOut()
    if (error) throw error
}

// Lưu email cho tài khoản đang đăng nhập — đường duy nhất để đặt lại mật khẩu.
export async function setMyName(name: string) {
    return rpc<string>('set_my_name', { p_name: name })
}

export async function setMyEmail(email: string) {
    return rpc('set_my_email', { p_email: email })
}

// Fetch user profile by Supabase Auth user ID
export async function fetchProfileByAuthId(authId: UUID) {
    const { data, error } = await supabase
        .from('users')
        .select('*')
        .eq('auth_id', authId)
        .maybeSingle()
    if (error) {
        console.error('fetchProfileByAuthId error:', error)
        return null
    }
    return data
}

// Fetch addresses for a manager
// Returns { data, error } — caller decides how to surface failures.
export async function fetchAddresses(managerId: UUID) {

    let query = supabase.from('addresses').select('*').is('deleted_at', null).order('created_at')

    if (managerId !== 'ALL') {
        query = query.eq('manager_id', managerId)
    }

    const { data, error } = await query
    if (error) {
        console.error('fetchAddresses error:', error.code, error.message)
        return { data: [], error }
    }
    return { data, error: null }
}

// Rows gói thô (address_subscriptions) cho từng address — 1 query
// duy nhất dùng chung cho sort BranchGrid, SubscriptionBadge (badge từng card) và
// SubscriptionPanel (pill trạng thái từng dòng trong sheet chọn địa chỉ) — trước đây 3 nơi tự fetch riêng (N+1).
export async function fetchSubscriptionStatuses(addressIds: UUID[]): Promise<Record<string, Row[]> | null> {
    if (!addressIds.length) return {}
    const { data, error } = await supabase
        .from('address_subscriptions')
        .select('address_id, valid_from, valid_to, note, amount_paid')
        .in('address_id', addressIds)
    if (error) {
        console.error('fetchSubscriptionStatuses error:', error)
        // null (không phải map rỗng) → caller giữ nguyên map cũ thay vì đè badge tốt
        // thành sai (giống loadStats giữ số cũ khi rớt mạng, xem AddressStatsContext.tsx).
        return null
    }
    // Điền [] cho mọi địa chỉ: [] = chưa đăng ký, undefined = chưa tải (computeAccessGate phân biệt 2 ca này).
    const rowsMap: Record<string, Row[]> = Object.fromEntries(addressIds.map(id => [id, []]))
    ;(data || []).forEach(r => { rowsMap[r.address_id].push(r) })
    return rowsMap
}

// Translate Postgres unique-violation (23505) into a user-facing message.
function rethrowAddressError(error: { code?: string } | null, name: string): never {
    if (error?.code === '23505') {
        const e: Error & { code?: string } = new Error(`Địa chỉ "${name}" đã tồn tại`)
        e.code = '23505'
        throw e
    }
    throw error
}

// Create a new address for a manager
export async function createAddress(managerId: UUID, name: string) {
    const { data, error } = await supabase
        .from('addresses')
        .insert({ manager_id: managerId, name })
        .select()
        .single()
    if (error) rethrowAddressError(error, name)
    await restoreMenuDividers(data.id)
    return data
}

// Seed menu mặc định (clone_default_menu — hàm tạo tay trên dashboard, không có source
// trong repo) copy tên/giá nhưng BỎ cờ is_divider, nên 4 dòng mục của menu mẫu (Trà,
// Cà phê, Cacao, Matcha) rơi xuống địa chỉ mới thành món 0đ bấm được. Trả cờ lại ngay
// sau khi INSERT trả về, tức chắc chắn sau khi seed chạy xong.
// Chỉ đụng dòng trùng tên một divider của menu mẫu VÀ giá 0đ — hẹp nhất có thể, vì
// không phân biệt được divider hỏng với một món 0đ trùng tên y hệt.
// Đường clone theo mã chia sẻ không cần đoạn này: applySnapshot xoá sạch menu seed rồi
// insert lại kèm is_divider (xem backupService).
// CỐ Ý không vá dữ liệu cũ — địa chỉ đã tạo sai thì sửa tay, chỉ chặn từ đây về sau.
// Best-effort: hỏng ở đây không được làm hỏng việc tạo địa chỉ.
async function restoreMenuDividers(addressId: UUID) {
    try {
        const { data: tpl } = await supabase
            .from('products').select('name').is('owner_address_id', null).eq('is_divider', true)
        const names = (tpl || []).map(t => t.name)
        if (names.length === 0) return
        await supabase
            .from('products').update({ is_divider: true })
            .eq('owner_address_id', addressId).eq('is_divider', false).eq('price', 0).in('name', names)
    } catch { /* menu vẫn dùng được, chỉ là mục hiện như món */ }
}

// Update an address for a manager
export async function updateAddress(addressId: UUID, name: string) {
    const { data, error } = await supabase
        .from('addresses')
        .update({ name })
        .eq('id', addressId)
        .select()
        .single()
    if (error) rethrowAddressError(error, name)
    return data
}

async function patchAddress(addressId: UUID, patch: Record<string, unknown>) {
    const { data, error } = await supabase.from('addresses').update(patch).eq('id', addressId).select().single()
    if (error) throw error
    return data
}

// Danh sách bàn cố định của địa chỉ (mảng tên, giữ nguyên thứ tự). Tách khỏi
// updateAddress vì hàm đó map lỗi unique-name theo `name`.
export const setAddressTables = (addressId: UUID, tables: string[]) => patchAddress(addressId, { tables })

// IP máy in ESC/POS (quầy + bếp) — app native (Capacitor) in bitmap thẳng qua mạng
// bằng IP này thay vì window.print(). NULL = chưa cấu hình, fallback về window.print().
export const setAddressPrinters = (addressId: UUID, { counterPrinterIp, kitchenPrinterIp }: { counterPrinterIp?: string | null; kitchenPrinterIp?: string | null }) =>
    patchAddress(addressId, { counter_printer_ip: counterPrinterIp || null, kitchen_printer_ip: kitchenPrinterIp || null })

// Poll nhẹ cho IP máy in (xem AddressContext) — đổi trên máy A phải thấy trên máy B
// trong lúc app đang mở, không đợi khởi động lại. Chỉ chọn 3 cột, rẻ hơn hẳn
// fetchAddresses (select *, cả danh sách) cho một nhịp poll chạy đều đặn.
export async function fetchAddressPrinters(addressId: UUID) {
    if (!addressId) return null
    const { data, error } = await supabase
        .from('addresses')
        .select('id, counter_printer_ip, kitchen_printer_ip')
        .eq('id', addressId)
        .maybeSingle()
    if (error) return null
    return data
}

// Soft-delete an address: set deleted_at instead of DELETE. 8 tables
// (orders, shift_closings, address_subscriptions, expenses, supplier_debt...)
// REFERENCES addresses(id) ON DELETE CASCADE — a hard delete here would have
// permanently wiped that address's entire financial history with no undo
// short of a full project point-in-time restore. See
// 20260824_addresses_soft_delete.sql.
export async function deleteAddress(id: UUID) {
    const { error } = await supabase.from('addresses').update({ deleted_at: new Date().toISOString() }).eq('id', id)
    if (error) throw error
}

// "Bỏ quán" của quán chưa lưu tài khoản (SignUpPage): xoá mềm mọi chi nhánh của chủ trước khi đăng xuất —
// đăng xuất rồi thì không ai vào lại được, để sống thì admin đếm nhầm là đang dùng thử. Admin vẫn khôi phục được.
export async function softDeleteOwnAddresses(managerId: UUID) {
    const { error } = await supabase.from('addresses').update({ deleted_at: new Date().toISOString() })
        .eq('manager_id', managerId).is('deleted_at', null)
    if (error) throw error
}

// Kho tổng dùng chung nhiều địa chỉ — nhóm thuộc về 1 manager (RLS lọc theo manager_id/user_address_access).
export async function fetchWarehouseGroups(managerId: UUID | 'ALL') {
    let query = supabase.from('warehouse_groups').select('*').order('created_at')
    if (managerId !== 'ALL') query = query.eq('manager_id', managerId)
    const { data, error } = await query
    if (error) {
        console.error('fetchWarehouseGroups error:', error)
        return { data: [], error }
    }
    return { data: data || [], error: null }
}

// Đổi tên nhóm (tạo nhóm mới đi qua createWarehouseGroupAndJoin). Trả về group id.
export async function upsertWarehouseGroup(groupId: UUID | null, name: string) {
    return rpc('upsert_warehouse_group', { p_group_id: groupId, p_name: name })
}

// Tạo nhóm + gộp địa chỉ vào đó, 1 transaction; chủ nhóm = chủ của địa chỉ. Trả về group id.
export async function createWarehouseGroupAndJoin(addressId: UUID, name: string) {
    return rpc('create_warehouse_group_and_join', { p_address_id: addressId, p_name: name })
}

export async function deleteWarehouseGroup(groupId: UUID) {
    await rpc('delete_warehouse_group', { p_group_id: groupId })
}

// Đặt địa chỉ giữ hàng thật của nhóm (kho tổng); addressId null → bỏ đặt.
export async function setWarehouseGroupHub(groupId: UUID, addressId: UUID | null) {
    await rpc('set_warehouse_group_hub', { p_group_id: groupId, p_address_id: addressId })
}

// p_group_id null → rời nhóm (kho tổng độc lập trở lại).
export async function setAddressWarehouseGroup(addressId: UUID, groupId: UUID | null) {
    await rpc('set_address_warehouse_group', { p_address_id: addressId, p_group_id: groupId })
}

// Fetch the default-template ingredient sort order (publicly readable). Returns [] when missing.
export async function fetchDefaultIngredientSort() {
    const { data, error } = await supabase
        .from('app_settings')
        .select('value')
        .eq('key', 'default_ingredient_sort_order')
        .maybeSingle()
    if (error) console.warn('fetchDefaultIngredientSort:', error)
    return Array.isArray(data?.value) ? data.value : []
}

// =============================================
// Active Sessions (staff presence tracking)
// =============================================

// Upsert active session when user enters POS
// acted = từ lần ghi trước có người chạm / gõ phím; false thì giữ nguyên last_action_at cũ (upsert chỉ đụng cột được gửi).
export async function upsertSession(userId: UUID, addressId: UUID, acted: boolean) {
    const now = new Date().toISOString()
    const save = (extra: { last_action_at?: string }) => supabase
        .from('active_sessions')
        .upsert({ user_id: userId, address_id: addressId, last_seen: now, ...extra }, { onConflict: 'user_id' })
    let { error } = await save(acted ? { last_action_at: now } : {})
    // DB chưa chạy 20270102 (chưa có cột last_action_at) → vẫn phải ghi được last_seen, không thì mất đồng bộ nhiều máy.
    if (error?.code === 'PGRST204') ({ error } = await save({}))
    if (error) console.error('upsertSession error:', error)
}

// Remove session on signout
export async function removeSession(userId: UUID) {
    const { error } = await supabase
        .from('active_sessions')
        .delete()
        .eq('user_id', userId)
    if (error) console.error('removeSession error:', error)
}

interface BranchesTodayStats {
    cupsMap: Record<string, number>; revenueMap: Record<string, number>; prevRevenueMap: Record<string, number>
    prevCupsMap: Record<string, number>; sessionsMap: Record<string, { name: string; role: string }[]>
}

// Fetch today's cup count + revenue + active sessions (kèm tên/role) for multiple
// addresses in ONE RPC round-trip (was 3 sequential queries at login).
export async function fetchBranchesTodayStats(addressIds: UUID[] | null | undefined) {
    const empty: BranchesTodayStats = { cupsMap: {}, revenueMap: {}, prevRevenueMap: {}, prevCupsMap: {}, sessionsMap: {} }
    if (!addressIds?.length) return empty

    const data = await rpc('get_branches_today_stats', { p_address_ids: addressIds })
    if (!Array.isArray(data)) return empty

    const cupsMap: Record<string, number> = {}, revenueMap: Record<string, number> = {}, prevRevenueMap: Record<string, number> = {}, prevCupsMap: Record<string, number> = {}
    const sessionsMap: Record<string, { name: string; role: string }[]> = {}
    for (const row of data) {
        cupsMap[row.address_id] = Number(row.cups || 0)
        revenueMap[row.address_id] = Number(row.revenue || 0)
        prevRevenueMap[row.address_id] = Number(row.prev_revenue || 0)
        prevCupsMap[row.address_id] = Number(row.prev_cups || 0)
        sessionsMap[row.address_id] = (row.sessions || []).map((s: Row) => ({ name: s.name || 'Unknown', role: s.role }))
    }
    return { cupsMap, revenueMap, prevRevenueMap, prevCupsMap, sessionsMap }
}
