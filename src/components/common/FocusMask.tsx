import { useLayoutEffect, useRef, useState, type RefObject, type MouseEvent } from 'react'
import { createPortal } from 'react-dom'

// Lớp tối của guide từng trang (usePageTour): làm tối cả trang trừ `target` + các lỗ `extra` (clip-path cắt lỗ trên lớp phủ).
// Chờ `delay` ms (cho kịp nhìn màn hình) rồi tối dần trong delay/5. Lỗ bo theo góc bo thật của phần tử (không bo thì `radius`).
// Lỗ đo lại MỖI khung hình trong lúc hiện: nội dung tải muộn xô layout, toolbar Safari co/giãn, cuộn, animation… đều không
// bắn sự kiện đáng tin (vd. iOS đổi toolbar không có resize) — đo liên tục thì lỗ luôn bám đúng chỗ. Toạ độ tính theo chính
// lớp phủ (không giả định nó trùng innerWidth/innerHeight — Safari có toolbar nổi thì lệch). `watch` đổi → đo ngay trước khi vẽ.
// extra: thêm lỗ (vd. dải guide cạnh nút) — hàm đọc DOM lúc đo, không cần ref ổn định. Phần tử là mảng → 1 lỗ ôm trọn
// cả nhóm (vd. 2 thẻ đổi chỗ cho nhau: khe giữa không bị tối đè lên thẻ đang bay qua). onTap: lớp chạm trong suốt phủ CẢ màn
// (kể cả lỗ) — mọi chạm đều về đây, target không nhận chạm (guide trang Công thức: chạm đâu cũng sang bước).
export type MaskTarget = Element | null | undefined | (Element | null | undefined)[]

export default function FocusMask({ target, extra, radius = 16, delay = 800, watch, onTap }: {
    target?: RefObject<HTMLElement | null>; extra?: () => MaskTarget[]; radius?: number; delay?: number; watch?: unknown
    onTap?: (e: MouseEvent) => void
}) {
    const [clip, setClip] = useState('')
    const first = useRef(true)
    const extraRef = useRef(extra)
    const maskRef = useRef<HTMLDivElement>(null)
    useLayoutEffect(() => { extraRef.current = extra })
    // Layout effect: watch đổi thì đo ngay trước khi trình duyệt vẽ — không có khung hình nào lỗ còn nằm ở chỗ cũ.
    useLayoutEffect(() => {
        const measure = () => {
            // Gốc toạ độ = góc lớp phủ (chưa có lớp phủ thì theo viewport).
            const o = maskRef.current?.getBoundingClientRect() ?? { left: 0, top: 0, width: innerWidth, height: innerHeight }
            const rel = (q: { left: number; top: number; right: number; bottom: number }) =>
                ({ left: q.left - o.left, top: q.top - o.top, right: q.right - o.left, bottom: q.bottom - o.top })
            // Không có target (chỉ có extra) → không có lỗ chính, chỉ các lỗ phụ.
            const el = target?.current
            if (target && !el) return
            // 1 lỗ bo tròn ôm cả nhóm, đệm 3px (nhóm nhiều thẻ: 8px — chừa chỗ cho thẻ phóng to/nghiêng lúc đổi chỗ).
            // Bo góc = bo góc thật của phần tử đầu (+ đệm) — lỗ ôm khít thẻ; phần tử không bo (khung bọc) thì dùng `radius`.
            const hole = (g: Element[]) => {
                const qs = g.map(x => rel(x.getBoundingClientRect()))
                const pad = g.length > 1 ? 8 : 3
                const k = (parseFloat(getComputedStyle(g[0]).borderTopLeftRadius) || radius) + pad
                const corner = `A${k} ${k} 0 0 1 `
                const [l, t, r, b] = [Math.min(...qs.map(q => q.left)) - pad, Math.min(...qs.map(q => q.top)) - pad, Math.max(...qs.map(q => q.right)) + pad, Math.max(...qs.map(q => q.bottom)) + pad]
                return ` M${l + k} ${t}H${r - k}${corner}${r} ${t + k}V${b - k}${corner}${r - k} ${b}H${l + k}${corner}${l} ${b - k}V${t + k}${corner}${l + k} ${t}Z`
            }
            const holes = (extraRef.current?.() ?? []).map(e => [e].flat().filter((x): x is Element => !!x)).filter(g => g.length).map(hole).join('')
            const main = el ? hole([el]) : ''
            setClip(`path(evenodd, 'M0 0H${o.width}V${o.height}H0Z${main}${holes}')`)
        }
        let raf = 0
        const loop = () => { measure(); raf = requestAnimationFrame(loop) } // ponytail: đo mỗi khung hình — vài getBoundingClientRect, rẻ hơn đi bắt đủ loại sự kiện
        const now = !first.current
        const t = now ? 0 : setTimeout(() => { first.current = false; loop() }, delay)
        if (now) loop()
        return () => { clearTimeout(t); cancelAnimationFrame(raf) }
    }, [target, radius, delay, watch])
    return clip ? createPortal(<>
        <div ref={maskRef} className="fixed inset-0 z-[60] bg-black/60" style={{ clipPath: clip, animation: `fade-in ${delay / 5}ms ease-out` }} />
        {onTap && <div onClick={onTap} className="fixed inset-0 z-[61]" />}
    </>, document.body) : null
}
