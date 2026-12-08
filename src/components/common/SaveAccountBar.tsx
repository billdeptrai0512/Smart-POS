import { Link } from 'react-router-dom'
import { useAuth } from '../../contexts/AuthContext'

// Quán tạo bằng Đăng ký → Tạo quán là tài khoản ẩn danh: đổi máy / xoá dữ liệu trình duyệt / đăng xuất là mất quán.
// Dải nhỏ trên mọi trang cho tới khi lưu tài khoản (/signup ở chế độ "Lưu tài khoản"). Cùng kiểu dải guide khách.
export default function SaveAccountBar() {
    const { isAnonymous } = useAuth()
    if (!isAnonymous) return null
    return (
        <Link
            to="/signup"
            className="shrink-0 flex items-center justify-center h-9 px-4 w-full max-w-lg mx-auto bg-primary/15 text-text text-center uppercase tracking-wider text-[12px] font-black active:opacity-80"
        >
            Lưu tài khoản để không mất quán
        </Link>
    )
}
