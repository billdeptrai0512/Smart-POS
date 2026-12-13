import type { KeyboardEvent } from 'react'
// Thẻ có thể chạm để mở CardMenu (Enter/Space cho bàn phím). Tắt khi đơn đã xoá / đợt offline chưa có id.
export const tapProps = (enabled: boolean, open: () => void) => enabled ? {
    onClick: open,
    role: 'button',
    tabIndex: 0,
    onKeyDown: (e: KeyboardEvent) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); open() } },
} : {}
