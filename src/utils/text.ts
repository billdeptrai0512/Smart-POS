// Viết hoa chữ cái đầu của cả chuỗi ('đ' → 'Đ' được toUpperCase xử lý đúng).
export const capFirst = (s: string) => (s ? s.charAt(0).toUpperCase() + s.slice(1) : s)

// Tập mới với `v` được thêm (nếu chưa có) hoặc bỏ ra — cho setState của danh sách tick/thu gọn.
export function toggleIn(set: Set<string>, v: string) {
    const next = new Set(set)
    if (!next.delete(v)) next.add(v)
    return next
}

// Viết hoa chữ đầu mỗi từ, giữ nguyên phần còn lại (độ dài không đổi nên con trỏ đứng yên khi gõ ở cuối).
// ponytail: sửa giữa chuỗi thì con trỏ nhảy về cuối — chấp nhận với ô tên ngắn.
export function capitalizeWords(s: string) {
    return s.replace(/(^|\s)(\p{L})/gu, (_: string, sp: string, ch: string) => sp + ch.toUpperCase())
}
