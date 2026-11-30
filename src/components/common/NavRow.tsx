import type { ReactNode } from 'react'

// Hàng đầu mọi trang (ô địa chỉ · chuông · menu): MỘT lề cho POS, /addresses và posShell → nút và bảng xổ thẳng nhau giữa các trang.
export default function NavRow({ className = '', children }: { className?: string; children: ReactNode }) {
    return (
        <div className={`px-4 lg:px-8 ${className}`}>
            <div className="lg:max-w-[1280px] lg:mx-auto flex items-center gap-2">{children}</div>
        </div>
    )
}
