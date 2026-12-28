// Title-case each whitespace-separated word: uppercase the first letter,
// leave the rest as typed. Length-preserving (case-only) so the caret stays
// put on end-typing. ponytail: caret jumps to end on mid-string edits —
// acceptable for short name fields; track caret via selectionStart if it bites.
// Viết hoa chữ cái đầu của cả chuỗi ('đ' → 'Đ' được toUpperCase xử lý đúng).
export const capFirst = (s: string) => (s ? s.charAt(0).toUpperCase() + s.slice(1) : s)

// Tập mới với `v` được thêm (nếu chưa có) hoặc bỏ ra — cho setState của danh sách tick/thu gọn.
export function toggleIn(set: Set<string>, v: string) {
    const next = new Set(set)
    if (!next.delete(v)) next.add(v)
    return next
}

export function capitalizeWords(s: string) {
    return s.replace(/(^|\s)(\p{L})/gu, (_: string, sp: string, ch: string) => sp + ch.toUpperCase())
}
