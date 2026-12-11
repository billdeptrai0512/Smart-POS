// Popover/dropdown đặt `absolute` theo nút mở: nút nằm sát mép (vd lịch align="end" ở giữa hàng)
// thì panel tràn khỏi màn hình. Dùng làm callback ref trên panel: ref={keepInViewport} — đo lúc
// mount rồi dịch ngang cho nằm trong màn hình (cách mép VIEWPORT_PAD).
// Dịch bằng margin trái/phải chứ không đụng transform/translate mà class canh giữa (-translate-x-1/2) đang dùng.
// ponytail: chỉ đo khi mở; panel đổi bề rộng sau khi mở hoặc xoay màn hình lúc đang mở thì không đo lại.

const VIEWPORT_PAD = 8

/** Số px cần dịch (dương = sang phải) để [left, right] nằm trong [pad, vw - pad]. Panel rộng hơn màn hình thì ưu tiên mép trái. */
export function viewportShift(left: number, right: number, vw: number) {
    const pad = VIEWPORT_PAD
    if (left < pad) return pad - left
    if (right > vw - pad) return Math.max(vw - pad - right, pad - left)
    return 0
}

export function keepInViewport(el: HTMLElement | null) {
    if (!el) return
    el.style.marginLeft = el.style.marginRight = ''
    const { left, right } = el.getBoundingClientRect()
    const dx = viewportShift(left, right, document.documentElement.clientWidth)
    if (dx) {
        // left-anchored/canh giữa ăn margin-left; right-anchored ăn margin-right (âm = dịch sang phải).
        el.style.marginLeft = `${dx}px`
        el.style.marginRight = `${-dx}px`
    }
}
