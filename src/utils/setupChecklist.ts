import { useSyncExternalStore } from 'react'

// Checklist "Việc cần làm" của quán mới (tạo bằng "Tạo quán"), đúng thứ tự một ngày đầu: 1) Tạo tài khoản (hết ẩn danh); 2) Kiểm kê — đã bấm
// Xác nhận ở cả tab Tồn quầy lẫn Tồn kho; 3) Bán đơn đầu tiên; 4) Nhập thực thu (lưu cả Tiền mặt lẫn Chuyển khoản). Còn việc thì chuông chỉ hiện
// checklist này (TopNav).
// ponytail: tiến độ nằm ở localStorage của máy này — làm trên máy khác thì máy này vẫn báo chưa xong.
// Có bản ghi = quán mới (LoginPage ghi lúc tạo quán); quán ẩn danh tạo trước bản này không có bản ghi → coi như {}.
export interface SetupProgress { counter?: boolean; warehouse?: boolean; order?: boolean; cash?: boolean }

const KEY = 'setup_checklist:'
const EVENT = 'setup-checklist-change'

// Hỏng → như không có.
const parse = (raw: string | null): SetupProgress | null => { try { return JSON.parse(raw ?? 'null') } catch { return null } }
const read = (addressId: string) => parse(localStorage.getItem(KEY + addressId))

export function startSetupChecklist(addressId: string) {
    localStorage.setItem(KEY + addressId, '{}')
    window.dispatchEvent(new Event(EVENT))
}

// Gọi khi xong một bước; quán không có checklist thì bỏ qua.
export function markSetupStep(addressId: string | null | undefined, step: keyof SetupProgress) {
    const cur = addressId && read(addressId)
    if (!cur || cur[step]) return
    localStorage.setItem(KEY + addressId, JSON.stringify({ ...cur, [step]: true }))
    window.dispatchEvent(new Event(EVENT))
}

const subscribe = (cb: () => void) => {
    window.addEventListener(EVENT, cb)
    window.addEventListener('storage', cb)
    return () => { window.removeEventListener(EVENT, cb); window.removeEventListener('storage', cb) }
}

// null = không có checklist (quán cũ, hoặc đã xong cả 4 việc). Còn lại: việc nào đã xong + số việc còn lại.
export function useSetupChecklist(addressId: string | null | undefined, isAnonymous: boolean) {
    const raw = useSyncExternalStore(subscribe, () => (addressId ? localStorage.getItem(KEY + addressId) : null))
    const progress = parse(raw)
    if (!progress && !isAnonymous) return null
    const audit = !!(progress?.counter && progress?.warehouse)
    const order = !!progress?.order, cash = !!progress?.cash
    const remaining = +!audit + +isAnonymous + +!order + +!cash
    return remaining ? { counter: !!progress?.counter, warehouse: !!progress?.warehouse, audit, account: !isAnonymous, order, cash, remaining } : null
}
