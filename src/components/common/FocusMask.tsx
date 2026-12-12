import { useLayoutEffect, useRef, useState, type RefObject, type MouseEvent } from 'react'
import { createPortal } from 'react-dom'

// Lớp tối của guide từng trang (usePageTour): làm tối cả trang trừ `target` + các lỗ `extra` (clip-path cắt lỗ trên lớp phủ).
// Chờ `delay` ms (cho kịp nhìn màn hình) rồi tối dần trong delay/5. Lỗ bo theo góc bo thật của phần tử (không bo thì `radius`).
// Lỗ đo lúc hiện, rồi đo lại khi cuộn/xoay màn hình; đổi chỗ mà target không đổi kích thước (dải trên co, dải dưới giãn) thì báo bằng `watch`.
// extra: thêm lỗ (vd. dải guide cạnh nút) — hàm đọc DOM lúc đo, không cần ref ổn định. Phần tử là mảng → 1 lỗ ôm trọn
// cả nhóm (vd. 2 thẻ đổi chỗ cho nhau: khe giữa không bị tối đè lên thẻ đang bay qua). onTap: lớp chạm trong suốt phủ CẢ màn
// (kể cả lỗ) — mọi chạm đều về đây, target không nhận chạm (guide trang Công thức: chạm đâu cũng sang bước).
export type MaskTarget = Element | null | undefined | (Element | null | undefined)[]

export default function FocusMask({ target, extra, radius = 14, delay = 2500, again = 700, watch, onTap }: {
    target?: RefObject<HTMLElement | null>; extra?: () => MaskTarget[]; radius?: number; delay?: number; watch?: unknown
    again?: number // watch đổi → chờ bấy nhiêu ms rồi đo lại (đợi animation layout); 0 = đo ngay (bước guide: layout đổi tức thì)
    onTap?: (e: MouseEvent) => void
}) {
    const [clip, setClip] = useState('')
    const first = useRef(true)
    const extraRef = useRef(extra)
    useLayoutEffect(() => { extraRef.current = extra })
    // watch đổi (layout đổi dưới lớp phủ) → đo lại sau khi animation layout xong; lớp phủ giữ nguyên, chỉ lỗ dời.
    // Layout effect: again=0 thì đo ngay trước khi trình duyệt vẽ — không có khung hình nào lỗ còn nằm ở chỗ cũ.
    useLayoutEffect(() => {
        const measure = () => {
            // Không có target (chỉ có extra) → không có lỗ chính, chỉ các lỗ phụ.
            const el = target?.current
            if (target && !el) return
            const r = el?.getBoundingClientRect() ?? { left: 0, top: 0, right: 0, bottom: 0 }
            // Bo góc lỗ = bo góc thật của phần tử (+ đệm) — lỗ ôm khít thẻ; phần tử không bo (khung bọc) thì dùng `radius`.
            const radiusOf = (e: Element | null | undefined) => parseFloat(e ? getComputedStyle(e).borderTopLeftRadius : '') || radius
            const [L, T, R, B, k] = [r.left - 3, r.top - 3, r.right + 3, r.bottom + 3, radiusOf(el) + 3] // đệm 3px
            const corner = `A${k} ${k} 0 0 1 `
            // Lỗ phụ: ô bo tròn thường (bo theo phần tử đầu nhóm), đệm 3px.
            const holes = (extraRef.current?.() ?? []).map(e => [e].flat().filter((x): x is Element => !!x)).filter(g => g.length).map(g => {
                const qs = g.map(x => x.getBoundingClientRect())
                const pad = g.length > 1 ? 8 : 3 // nhóm: chừa chỗ cho thẻ phóng to/nghiêng lúc đổi chỗ
                const k = radiusOf(g[0]) + pad
                const corner = `A${k} ${k} 0 0 1 `
                const [l, t, r, b] = [Math.min(...qs.map(q => q.left)) - pad, Math.min(...qs.map(q => q.top)) - pad, Math.max(...qs.map(q => q.right)) + pad, Math.max(...qs.map(q => q.bottom)) + pad]
                return ` M${l + k} ${t}H${r - k}${corner}${r} ${t + k}V${b - k}${corner}${r - k} ${b}H${l + k}${corner}${l} ${b - k}V${t + k}${corner}${l + k} ${t}Z`
            }).join('')
            const main = el ? ` M${L + k} ${T}H${R - k}${corner}${R} ${T + k}V${B - k}${corner}${R - k} ${B}H${L + k}${corner}${L} ${B - k}V${T + k}${corner}${L + k} ${T}Z` : ''
            setClip(`path(evenodd, 'M0 0H${innerWidth}V${innerHeight}H0Z${main}${holes}')`)
        }
        let raf = 0
        let ro: ResizeObserver | undefined
        const follow = () => { cancelAnimationFrame(raf); raf = requestAnimationFrame(measure) } // cuộn / xoay màn hình → lỗ bám theo target
        const start = () => {
            first.current = false
            measure()
            addEventListener('scroll', follow, true) // capture: container cuộn không phải window
            addEventListener('resize', follow)
            ro = new ResizeObserver(follow) // target co/giãn (vd. thu gọn thẻ Tổng cộng)
            if (target?.current) ro.observe(target.current)
        }
        const now = !first.current && again === 0
        const t = now ? 0 : setTimeout(start, first.current ? delay : again)
        if (now) start()
        return () => {
            clearTimeout(t); cancelAnimationFrame(raf); ro?.disconnect()
            removeEventListener('scroll', follow, true); removeEventListener('resize', follow)
        }
    }, [target, radius, delay, again, watch])
    return clip ? createPortal(<>
        <div className="fixed inset-0 z-[60] bg-black/60" style={{ clipPath: clip, animation: `fade-in ${delay / 5}ms ease-out` }} />
        {onTap && <div onClick={onTap} className="fixed inset-0 z-[61]" />}
    </>, document.body) : null
}
