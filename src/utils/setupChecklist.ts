import { useEffect, useSyncExternalStore } from 'react'
import { dateStringVN } from './dateVN'
import { supabase } from '../lib/supabaseClient'

// Checklist "Việc cần làm" của quán mới (tạo bằng "Tạo quán"). Việc 1 lần: Tạo tài khoản (hết ẩn danh), Tạo thực đơn mới, Tạo nguyên liệu
// mới (thêm 1 món bất kỳ + nhập kho 1 phiếu). Việc mỗi ngày, đủ 3 ngày dùng thử: Kiểm kê tồn kho (Xác nhận Tồn quầy; Tồn kho thì 1 lần là đủ), Nhập thực thu
// Bán đơn: tổng 50 đơn trong 3 ngày.
// (1 ô Lưu thực thu — lưu là tính, khớp server). Đủ hết → bấm Nhận quà (1 tháng, server tự kiểm lại — claim_setup_gift, 20261214).
// Còn việc / chưa nhận quà thì chuông chỉ hiện checklist này (TopNav).
// Tiến độ nằm ở localStorage của máy này (bảng cập nhật tức thì), mỗi lần mount còn gộp thêm tiến độ thật từ server — kể cả máy chưa có bản ghi
// (setup_gift_status) → việc làm ở máy khác / nhân viên khác cũng hiện, nút Nhận quà không bị khoá oan.
// Bản ghi do LoginPage lập lúc tạo quán, hoặc lập từ server lần đầu đồng bộ; quán ẩn danh chưa có bản ghi → coi như {} tới khi đồng bộ.
// Lỡ (không còn đủ ngày cho việc mỗi ngày) → nút Chơi lại, tối đa 3 lần (restart_setup_gift, 20261219): vòng mới 3 ngày,
// việc mỗi ngày chỉ đếm từ ngày chơi lại. Hết dùng thử mà hết lượt / quán không thuộc diện quà → bảng biến mất.
export const SETUP_DAYS = 3
export const SETUP_ORDERS = 50
type DailyStep = 'counter' | 'cashIn'
type OnceStep = 'warehouse' | 'product' | 'ingredient' | 'restock' | 'gift'
// Việc mỗi ngày lưu các ngày (YYYY-MM-DD giờ VN) đã làm. Bản cũ lưu true → coi như chưa có ngày nào.
// Phần server (ghi đè mỗi lần đồng bộ): from = ngày 0 của vòng hiện tại, trialTo = hết dùng thử, off = quán không thuộc diện quà.
type SetupProgress = Partial<Record<DailyStep, string[]> & Record<OnceStep, boolean>
    & { orders: number; from: string; trialTo: string; missed: boolean; canRetry: boolean; off: boolean }>
const DAILY: DailyStep[] = ['counter', 'cashIn']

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
export function markSetupStep(addressId: string | null | undefined, step: DailyStep | OnceStep | 'order') {
    const cur = addressId && read(addressId)
    if (!cur) return
    let key: string = step
    let value: string[] | boolean | number = true
    if (step === 'order') {
        if (cur.trialTo && dateStringVN() > cur.trialTo) return
        key = 'orders'
        value = (cur.orders ?? 0) + 1
    } else if ((DAILY as string[]).includes(step)) {
        const list = Array.isArray(cur[step]) ? cur[step] as string[] : []
        const today = dateStringVN()
        if (list.includes(today)) return
        value = [...list, today]
    } else if (cur[step]) return
    localStorage.setItem(KEY + addressId, JSON.stringify({ ...cur, [key]: value }))
    window.dispatchEvent(new Event(EVENT))
}

type ServerStatus = {
    eligible: boolean; trial_to: string | null; window_from?: string; missed?: boolean; can_retry?: boolean
    warehouse: boolean; product: boolean; ingredient: boolean; restock?: boolean; claimed: boolean
    counter_dates: string[]; order_count: number; cash_dates: string[]
}
// Gộp tiến độ server vào bản của máy này (hợp các ngày từ mốc vòng hiện tại, OR các việc 1 lần). Không đổi gì thì không ghi.
// Máy chưa có bản ghi (máy khác / cài lại / quán cũ) → lập từ server; quán không thuộc diện quà thì nhớ off, khỏi hỏi lại.
function syncFromServer(addressId: string, srv: ServerStatus) {
    const cur = read(addressId) ?? {}
    const from = srv.window_from ?? ''
    const merge = (a: unknown, b: string[]) => [...new Set([...(Array.isArray(a) ? a as string[] : []), ...b])].filter(d => d >= from).sort()
    const next: SetupProgress = {
        ...cur,
        warehouse: !!cur.warehouse || srv.warehouse, product: !!cur.product || srv.product, ingredient: !!cur.ingredient || srv.ingredient, restock: !!cur.restock || !!srv.restock,
        gift: !!cur.gift || srv.claimed,
        from, trialTo: srv.trial_to ?? '', missed: !!srv.missed, canRetry: !!srv.can_retry, off: srv.eligible === false,
        counter: merge(cur.counter, srv.counter_dates),
        // Lấy số lớn hơn: đơn offline máy này đã đếm mà server chưa có. Sang vòng mới (from đổi) thì đếm lại.
        // ponytail: xoá đơn không trừ ở máy này — claim_setup_gift đếm lại và báo thiếu.
        orders: Math.max(cur.from && cur.from !== from ? 0 : cur.orders ?? 0, srv.order_count ?? 0),
        cashIn: merge(cur.cashIn, srv.cash_dates),
    }
    if (JSON.stringify(next) === JSON.stringify(cur)) return
    localStorage.setItem(KEY + addressId, JSON.stringify(next))
    window.dispatchEvent(new Event(EVENT))
}

const refresh = (addressId: string) => supabase.rpc('setup_gift_status', { p_address_id: addressId }).then(({ data, error }) => {
    if (!error && data) syncFromServer(addressId, data)
})

// Chơi lại khi đã lỡ: server tự kiểm còn lượt, mở vòng 3 ngày mới (thêm dùng thử). Trả lời lỗi hoặc null.
export async function restartSetupGift(addressId: string): Promise<string | null> {
    const { error } = await supabase.rpc('restart_setup_gift', { p_address_id: addressId })
    if (error) return error.message
    await refresh(addressId)
    return null
}

// Dev ?quatest: nhận quà xong → bảng biến mất như quán thật đã nhận (chỉ trong bộ nhớ, tải lại trang là thử lại được).
// ?quatest=lo: bảng đang lỡ quà (nút Chơi lại); bấm → vòng mới (việc mỗi ngày về 0).
let demoStage: '' | 'retried' | 'done' = ''
export function setSetupDemo(stage: typeof demoStage) { demoStage = stage; window.dispatchEvent(new Event(EVENT)) }

const subscribe = (cb: () => void) => {
    window.addEventListener(EVENT, cb)
    window.addEventListener('storage', cb)
    return () => { window.removeEventListener(EVENT, cb); window.removeEventListener('storage', cb) }
}

// null = không có checklist (quán cũ, hoặc đã nhận quà). Còn lại: tiến độ từng việc + số việc còn lại (tính cả bước Nhận quà).
export function useSetupChecklist(addressId: string | null | undefined, isAnonymous: boolean) {
    const raw = useSyncExternalStore(subscribe, () => (addressId ? localStorage.getItem(KEY + addressId) : null))
    const progress = parse(raw)
    const stage = useSyncExternalStore(subscribe, () => demoStage)
    const tracking = !!addressId && !progress?.gift && !progress?.off
    useEffect(() => {
        if (!tracking) return
        void refresh(addressId!)
    }, [tracking, addressId])
    // Dev ?quatest: quán nào cũng có bảng đã đủ việc → xem hiệu ứng Nhận quà (SetupChecklistSheet không gọi server ở chế độ này).
    const demo = import.meta.env.DEV && addressId && stage !== 'done' ? new URLSearchParams(window.location.search).get('quatest') : null
    if (demo !== null) {
        // 'lo': lỡ (mới làm 1 ngày) → Chơi lại → vòng mới từ 0; còn lại: đủ hết việc.
        const full = demo !== 'lo', n = full ? 3 : stage === 'retried' ? 0 : 1, lo = !full && stage !== 'retried'
        return {
            addressId: addressId!, account: true, product: true, ingredient: true, restock: true, warehouse: true,
            doneToday: { counter: full, cashIn: full },
            counterDays: n, orders: full ? SETUP_ORDERS : 0, cashInDays: n, audit: full, order: full, cash: full,
            tasksLeft: full ? 0 : 3, remaining: full ? 1 : 3, missed: lo, canRetry: lo,
        }
    }
    if (!progress && !isAnonymous) return null
    if (progress?.gift || progress?.off) return null
    const today = dateStringVN()
    // Hết dùng thử, đã lỡ mà hết lượt chơi lại → thôi checklist. Đủ việc mỗi ngày (không lỡ) thì vẫn hiện để bấm nhận.
    if (progress?.trialTo && today > progress.trialTo && progress.missed && !progress.canRetry) return null
    const counterDays = days(progress?.counter), orders = progress?.orders ?? 0
    const cashInDays = days(progress?.cashIn)
    const warehouse = !!progress?.warehouse, product = !!progress?.product
    const ingredient = !!progress?.ingredient, restock = !!progress?.restock
    // Việc mỗi ngày đã làm hôm nay chưa → bảng tô ô ngày hiện tại.
    const doneToday = Object.fromEntries(DAILY.map(k => [k, days(progress?.[k]) > 0 && (progress![k] as string[]).includes(today)])) as Record<DailyStep, boolean>
    const audit = warehouse && counterDays >= SETUP_DAYS
    const order = orders >= SETUP_ORDERS, cash = cashInDays >= SETUP_DAYS
    const tasksLeft = +!audit + +isAnonymous + +!order + +!cash + +!product + +!(ingredient && restock)
    return {
        addressId: addressId!, account: !isAnonymous, product, ingredient, restock, warehouse, doneToday,
        counterDays, orders, cashInDays, audit, order, cash, tasksLeft, remaining: tasksLeft || 1,
        missed: !!progress?.missed, canRetry: !!progress?.canRetry,
    }
}
