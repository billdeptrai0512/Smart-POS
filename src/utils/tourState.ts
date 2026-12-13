// Đang có guide trang (usePageTour) hay không — chuông trên header đợi guide xong mới báo, khỏi giành chú ý với chỗ đang sáng.
let active = 0
const listeners = new Set<() => void>()
const emit = () => listeners.forEach(l => l())

export const startTour = () => {
    active++
    emit()
    return () => { active--; emit() }
}
export const isTourActive = () => active > 0
export const subscribeTour = (l: () => void) => {
    listeners.add(l)
    return () => { listeners.delete(l) }
}
