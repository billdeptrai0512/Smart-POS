import { useEffect, type RefObject } from 'react'

// Đóng dropdown/popover/menu khi bấm ra ngoài `ref`. active=false tắt hẳn listener
// (dùng khi panel đang đóng, đỡ gắn/gỡ listener lúc không cần theo dõi gì cả — truyền
// true nếu panel luôn theo dõi bất kể trạng thái mở). escape=true thêm phím Esc cũng đóng.
// ref là mảng = nhiều vùng tính là "bên trong" (vd. panel Dropdown portal ra body, ngoài cây DOM của nút).
export function useClickOutside(ref: RefObject<HTMLElement | null> | RefObject<HTMLElement | null>[], onOutside: () => void, { active = true, escape = false } = {}) {
    useEffect(() => {
        if (!active) return
        const refs = Array.isArray(ref) ? ref : [ref]
        const onDown = (e: PointerEvent) => { if (refs[0].current && !refs.some(r => r.current?.contains(e.target as Node))) onOutside() }
        document.addEventListener('pointerdown', onDown)
        const onKey = escape ? (e: KeyboardEvent) => { if (e.key === 'Escape') onOutside() } : null
        if (onKey) document.addEventListener('keydown', onKey)
        return () => {
            document.removeEventListener('pointerdown', onDown)
            if (onKey) document.removeEventListener('keydown', onKey)
        }
    }, [active, escape, ref, onOutside])
}
