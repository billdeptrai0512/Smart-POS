import { useEffect, useSyncExternalStore } from 'react'
import { dateStringVN } from './dateVN'
import { fetchSetupGiftStatus, reopenSetupGift } from '../services/subscriptionService'
import { errorMessage } from './errorMessage'

// Checklist "Việc cần làm" của quán mới (tạo bằng "Tạo quán"). Việc 1 lần: Tạo tài khoản (hết ẩn danh), Tạo thực đơn mới, Tạo nguyên liệu
// mới (thêm 1 món bất kỳ + nhập kho 1 phiếu), Kiểm kê tồn kho (Tồn kho + Tồn quầy), Nhập thực thu (có cả tiền mặt và chuyển khoản, số > 0).
// Bán đơn: tổng 20 hoặc 27 đơn tuỳ quán trong 3 ngày dùng thử. Đủ hết → bấm Nhận quà (1 tháng, server tự kiểm lại — claim_setup_gift, 20261214).
// Còn việc / chưa nhận quà thì chuông chỉ hiện checklist này (TopNav).
// Tiến độ nằm ở localStorage của máy này (bảng cập nhật tức thì), mỗi lần mount còn gộp thêm tiến độ thật từ server — kể cả máy chưa có bản ghi
// (setup_gift_status) → việc làm ở máy khác / nhân viên khác cũng hiện, nút Nhận quà không bị khoá oan.
// Bản ghi do LoginPage lập lúc tạo quán, hoặc lập từ server lần đầu đồng bộ; quán ẩn danh chưa có bản ghi → coi như {} tới khi đồng bộ.
// Lỡ (hết dùng thử mà chưa đủ việc) → nút Chơi lại, tối đa 3 lần (restart_setup_gift, 20261219): vòng mới 3 ngày,
// tồn quầy / đơn / thực thu chỉ đếm từ ngày chơi lại. Hết dùng thử mà hết lượt / quán không thuộc diện quà → bảng biến mất.
// Số đơn cần bán: 20 hoặc 27, "ngẫu nhiên" nhưng cố định theo id quán. PHẢI khớp v_goal trong setup_gift_status (20261231).
const setupOrderGoal = (addressId: string) => '01234567'.includes(addressId.slice(-1)) ? 20 : 27
type DailyStep = 'counter' | 'cash' | 'transfer'
type OnceStep = 'warehouse' | 'product' | 'ingredient' | 'restock' | 'gift'
// DailyStep lưu các ngày (YYYY-MM-DD giờ VN) đã làm — cần 1 ngày là đủ, giữ ngày để vòng chơi lại chỉ đếm từ mốc mới.
// Phần server (ghi đè mỗi lần đồng bộ): from = ngày 0 của vòng hiện tại, trialTo = hết dùng thử, off = quán không thuộc diện quà.
type SetupProgress = Partial<Record<DailyStep, string[]> & Record<OnceStep, boolean>
    & { orders: number; from: string; trialTo: string; missed: boolean; canRetry: boolean; off: boolean }>
const DAILY: DailyStep[] = ['counter', 'cash', 'transfer']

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

// Gọi khi xong một bước (DailyStep: ghi ngày hôm nay); quán không có checklist thì bỏ qua.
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
    counter_dates: string[]; order_count: number; cash_dates: string[]; transfer_dates?: string[]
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
        cash: merge(cur.cash, srv.cash_dates), transfer: merge(cur.transfer, srv.transfer_dates ?? []),
    }
    if (JSON.stringify(next) === JSON.stringify(cur)) return
    localStorage.setItem(KEY + addressId, JSON.stringify(next))
    window.dispatchEvent(new Event(EVENT))
}

const refresh = (addressId: string) => fetchSetupGiftStatus(addressId).then(
    data => { if (data) syncFromServer(addressId, data) },
    () => { /* lỗi mạng: giữ tiến độ máy này, lần mount sau đồng bộ lại */ },
)

// Chơi lại khi đã lỡ: server tự kiểm còn lượt, mở vòng 3 ngày mới (thêm dùng thử). Trả lời lỗi hoặc null.
export async function restartSetupGift(addressId: string): Promise<string | null> {
    try {
        await reopenSetupGift(addressId)
    } catch (err) {
        return errorMessage(err, '')
    }
    await refresh(addressId)
    return null
}

// Dev ?quatest: nhận quà xong → bảng biến mất như quán thật đã nhận (chỉ trong bộ nhớ, tải lại trang là thử lại được).
// ?quatest=lo: bảng đang lỡ quà (nút Chơi lại); bấm → vòng mới (tồn quầy / đơn / thực thu về 0).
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
        // 'lo': lỡ → Chơi lại → vòng mới từ 0; còn lại: đủ hết việc.
        const full = demo !== 'lo', lo = !full && stage !== 'retried', orderGoal = setupOrderGoal(addressId!)
        return {
            addressId: addressId!, account: true, product: true, ingredient: true, restock: true, warehouse: true,
            counter: full, orders: full ? orderGoal : 0, orderGoal, cash: full, transfer: full,
            tasksLeft: full ? 0 : 3, remaining: full ? 1 : 3, missed: lo, canRetry: lo,
        }
    }
    if (!progress && !isAnonymous) return null
    if (progress?.gift || progress?.off) return null
    const today = dateStringVN()
    // Hết dùng thử, đã lỡ mà hết lượt chơi lại → thôi checklist. Đủ việc (không lỡ) thì vẫn hiện để bấm nhận.
    if (progress?.trialTo && today > progress.trialTo && progress.missed && !progress.canRetry) return null
    const counter = days(progress?.counter) > 0, orders = progress?.orders ?? 0, orderGoal = setupOrderGoal(addressId ?? '')
    const cash = days(progress?.cash) > 0, transfer = days(progress?.transfer) > 0
    const warehouse = !!progress?.warehouse, product = !!progress?.product
    const ingredient = !!progress?.ingredient, restock = !!progress?.restock
    const tasksLeft = +!(warehouse && counter) + +isAnonymous + +(orders < orderGoal) + +!(cash && transfer) + +!product + +!(ingredient && restock)
    return {
        addressId: addressId!, account: !isAnonymous, product, ingredient, restock, warehouse,
        counter, orders, orderGoal, cash, transfer, tasksLeft, remaining: tasksLeft || 1,
        missed: !!progress?.missed, canRetry: !!progress?.canRetry,
    }
}
