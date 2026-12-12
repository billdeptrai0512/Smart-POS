import { useSyncExternalStore } from 'react'

// Checklist "Việc cần làm" của quán mới (tạo bằng "Tạo quán"): 1) Kiểm kê — đã bấm Xác nhận ở cả tab Tồn quầy
// lẫn Tồn kho; 2) Tạo tài khoản (hết ẩn danh). Còn việc thì chuông chỉ hiện checklist này (TopNav).
// ponytail: tiến độ nằm ở localStorage của máy này — kiểm kê trên máy khác thì máy này vẫn báo chưa xong.
// Có bản ghi = quán mới (LoginPage ghi lúc tạo quán); quán ẩn danh tạo trước bản này không có bản ghi → coi như {}.
export interface SetupProgress { counter?: boolean; warehouse?: boolean }

const KEY = 'setup_checklist:'
const EVENT = 'setup-checklist-change'

function read(addressId: string): SetupProgress | null {
    try { return JSON.parse(localStorage.getItem(KEY + addressId) ?? 'null') } catch { return null }
}

export function startSetupChecklist(addressId: string) {
    localStorage.setItem(KEY + addressId, '{}')
    window.dispatchEvent(new Event(EVENT))
}

// Gọi sau khi Xác nhận thành công; quán không có checklist thì bỏ qua.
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

// null = không có checklist (quán cũ, hoặc đã xong cả 2 việc). Còn lại: việc nào đã xong + số việc còn lại.
export function useSetupChecklist(addressId: string | null | undefined, isAnonymous: boolean) {
    const raw = useSyncExternalStore(subscribe, () => (addressId ? localStorage.getItem(KEY + addressId) : null))
    let progress: SetupProgress | null = null
    if (raw) { try { progress = JSON.parse(raw) } catch { /* hỏng → như không có */ } }
    if (!progress && !isAnonymous) return null
    const audit = !!(progress?.counter && progress?.warehouse)
    const remaining = (audit ? 0 : 1) + (isAnonymous ? 1 : 0)
    return remaining ? { counter: !!progress?.counter, warehouse: !!progress?.warehouse, audit, account: !isAnonymous, remaining } : null
}
