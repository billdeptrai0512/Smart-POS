import { useEffect, useSyncExternalStore } from 'react'
import { dateStringVN } from './dateVN'
import { supabase } from '../lib/supabaseClient'

// Checklist "Việc cần làm" của quán mới (tạo bằng "Tạo quán"). Việc 1 lần: Tạo tài khoản (hết ẩn danh), Tạo thực đơn mới, Tạo nguyên liệu
// mới (thêm 1 món bất kỳ + nhập kho 1 phiếu). Việc mỗi ngày, đủ 3 ngày dùng thử: Kiểm kê tồn kho (Xác nhận Tồn quầy; Tồn kho thì 1 lần là đủ), Bán đơn, Nhập thực thu (Tiền mặt,
// Chuyển khoản — đếm ngày riêng từng ô). Đủ hết → bấm Nhận quà (1 tháng, server tự kiểm lại — claim_setup_gift, 20261214).
// Còn việc / chưa nhận quà thì chuông chỉ hiện checklist này (TopNav).
// Tiến độ nằm ở localStorage của máy này (bảng cập nhật tức thì), mỗi lần mount còn gộp thêm tiến độ thật từ server
// (setup_gift_status) → việc làm ở máy khác / nhân viên khác cũng hiện, nút Nhận quà không bị khoá oan.
// Có bản ghi = quán mới (LoginPage ghi lúc tạo quán); quán ẩn danh tạo trước bản này không có bản ghi → coi như {}.
export const SETUP_DAYS = 3
type DailyStep = 'counter' | 'order' | 'cashIn' | 'transferIn'
type OnceStep = 'warehouse' | 'product' | 'ingredient' | 'restock' | 'gift'
// Việc mỗi ngày lưu các ngày (YYYY-MM-DD giờ VN) đã làm. Bản cũ lưu true → coi như chưa có ngày nào.
type SetupProgress = Partial<Record<DailyStep, string[]> & Record<OnceStep, boolean>>
const DAILY: DailyStep[] = ['counter', 'order', 'cashIn', 'transferIn']

const KEY = 'setup_checklist:'
const EVENT = 'setup-checklist-change'

// Hỏng → như không có.
const parse = (raw: string | null): SetupProgress | null => { try { return JSON.parse(raw ?? 'null') } catch { return null } }
const read = (addressId: string) => parse(localStorage.getItem(KEY + addressId))
const days = (v: unknown) => (Array.isArray(v) ? v.length : 0)

export function startSetupChecklist(addressId: string) {
    localStorage.setItem(KEY + addressId, '{}')
    window.dispatchEvent(new Event(EVENT))
}

// Gọi khi xong một bước (việc mỗi ngày: ghi ngày hôm nay); quán không có checklist thì bỏ qua.
export function markSetupStep(addressId: string | null | undefined, step: DailyStep | OnceStep) {
    const cur = addressId && read(addressId)
    if (!cur) return
    let value: string[] | boolean = true
    if ((DAILY as string[]).includes(step)) {
        const list = Array.isArray(cur[step]) ? cur[step] as string[] : []
        const today = dateStringVN()
        if (list.includes(today)) return
        value = [...list, today]
    } else if (cur[step]) return
    localStorage.setItem(KEY + addressId, JSON.stringify({ ...cur, [step]: value }))
    window.dispatchEvent(new Event(EVENT))
}

// Gộp tiến độ server vào bản của máy này (hợp các ngày, OR các việc 1 lần). Không đổi gì thì không ghi.
function syncFromServer(addressId: string, srv: { warehouse: boolean; product: boolean; ingredient: boolean; restock?: boolean; claimed: boolean; counter_dates: string[]; order_dates: string[]; cash_dates: string[] }) {
    const cur = read(addressId)
    if (!cur) return
    const merge = (a: unknown, b: string[]) => [...new Set([...(Array.isArray(a) ? a as string[] : []), ...b])].sort()
    const next: SetupProgress = {
        ...cur,
        warehouse: !!cur.warehouse || srv.warehouse, product: !!cur.product || srv.product, ingredient: !!cur.ingredient || srv.ingredient, restock: !!cur.restock || !!srv.restock,
        gift: !!cur.gift || srv.claimed,
        // Server chỉ biết ngày đã lưu thực thu (không phân biệt ô) → tính cho cả 2 ô.
        counter: merge(cur.counter, srv.counter_dates), order: merge(cur.order, srv.order_dates),
        cashIn: merge(cur.cashIn, srv.cash_dates), transferIn: merge(cur.transferIn, srv.cash_dates),
    }
    if (JSON.stringify(next) === JSON.stringify(cur)) return
    localStorage.setItem(KEY + addressId, JSON.stringify(next))
    window.dispatchEvent(new Event(EVENT))
}

const subscribe = (cb: () => void) => {
    window.addEventListener(EVENT, cb)
    window.addEventListener('storage', cb)
    return () => { window.removeEventListener(EVENT, cb); window.removeEventListener('storage', cb) }
}

// null = không có checklist (quán cũ, hoặc đã nhận quà). Còn lại: tiến độ từng việc + số việc còn lại (tính cả bước Nhận quà).
export function useSetupChecklist(addressId: string | null | undefined, isAnonymous: boolean) {
    const raw = useSyncExternalStore(subscribe, () => (addressId ? localStorage.getItem(KEY + addressId) : null))
    const progress = parse(raw)
    const tracking = !!addressId && !!progress && !progress.gift
    useEffect(() => {
        if (!tracking) return
        supabase.rpc('setup_gift_status', { p_address_id: addressId }).then(({ data, error }) => {
            if (!error && data) syncFromServer(addressId!, data)
        })
    }, [tracking, addressId])
    if (!progress && !isAnonymous) return null
    if (progress?.gift) return null
    const counterDays = days(progress?.counter), orderDays = days(progress?.order)
    const cashInDays = days(progress?.cashIn), transferInDays = days(progress?.transferIn)
    const warehouse = !!progress?.warehouse, product = !!progress?.product
    const ingredient = !!progress?.ingredient, restock = !!progress?.restock
    // Việc mỗi ngày đã làm hôm nay chưa → bảng tô ô ngày hiện tại.
    const today = dateStringVN()
    const doneToday = Object.fromEntries(DAILY.map(k => [k, days(progress?.[k]) > 0 && (progress![k] as string[]).includes(today)])) as Record<DailyStep, boolean>
    const audit = warehouse && counterDays >= SETUP_DAYS
    const order = orderDays >= SETUP_DAYS, cash = cashInDays >= SETUP_DAYS && transferInDays >= SETUP_DAYS
    const tasksLeft = +!audit + +isAnonymous + +!order + +!cash + +!product + +!(ingredient && restock)
    return {
        addressId: addressId!, account: !isAnonymous, product, ingredient, restock, warehouse, doneToday,
        counterDays, orderDays, cashInDays, transferInDays, audit, order, cash, tasksLeft, remaining: tasksLeft || 1,
    }
}
