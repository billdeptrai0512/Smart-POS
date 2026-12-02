import { useEffect } from 'react'
import { RESTOCK_EVENT } from '../services/restockService'

// Nhập kho từ nơi khác khi trang đang mở (sheet "Việc cần làm" trên TopNav mở được ở mọi trang không phải POS) → trang tải lại số của mình.
// Trang tự nhập kho thì cb chạy thêm 1 lần nữa — chấp nhận, đổi lại khỏi phải nhớ nối từng chỗ.
export function useOnRestock(cb: () => unknown) {
    useEffect(() => {
        window.addEventListener(RESTOCK_EVENT, cb)
        return () => window.removeEventListener(RESTOCK_EVENT, cb)
    }, [cb])
}
