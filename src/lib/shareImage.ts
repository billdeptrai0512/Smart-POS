// Chia sẻ 1 ảnh PNG (vd. ảnh báo cáo gửi Zalo) qua bảng chia sẻ của hệ điều hành.
// Web/PWA + WebView iOS: Web Share API (navigator.share với files). Không hỗ trợ → tải file PNG về
// để tự gửi. Huỷ bảng chia sẻ (AbortError) không phải lỗi.
// navigator.share cần "user activation" còn hiệu lực (Safari rất ngắn) → ảnh phải dựng SẴN
// trước khi bấm, gọi shareImage ngay trong handler click, không chụp DOM xen giữa.

import { Capacitor } from '@capacitor/core'

export type ShareResult = 'shared' | 'downloaded' | 'cancelled'

export const canvasToPngFile = (canvas: HTMLCanvasElement, fileName: string) => new Promise<File>((resolve, reject) =>
    canvas.toBlob(b => (b ? resolve(new File([b], fileName, { type: 'image/png' })) : reject(new Error('Không tạo được ảnh'))), 'image/png'))

// Tên file an toàn cho mọi hệ điều hành: bỏ dấu tiếng Việt + ký tự lạ.
export function safeFileName(name: string) {
    const base = name.normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/đ/g, 'd').replace(/Đ/g, 'D')
        .replace(/[^A-Za-z0-9]+/g, '-').replace(/^-+|-+$/g, '')
    return `${base || 'bao-cao'}.png`
}

export async function shareImage(file: File): Promise<ShareResult> {
    if (navigator.canShare?.({ files: [file] })) {
        try {
            // Chỉ gửi files (không kèm text/title): Zalo và vài app bỏ ảnh khi có cả text.
            await navigator.share({ files: [file] })
            return 'shared'
        } catch (err) {
            if ((err as Error).name === 'AbortError') return 'cancelled'
            // NotAllowedError... → rơi xuống tải về.
        }
    }
    const url = URL.createObjectURL(file)
    const a = document.createElement('a')
    a.href = url
    a.download = file.name
    document.body.appendChild(a)
    a.click()
    a.remove()
    setTimeout(() => URL.revokeObjectURL(url), 10_000)
    return 'downloaded'
}

// App native không có Web Share (WebView Android) thì tải về cũng không chạy (WebView bỏ qua
// <a download> blob) → ẩn nút. Web luôn có ít nhất đường tải về; WKWebView iOS có navigator.share.
export const canShareImage = () => !Capacitor.isNativePlatform() || typeof navigator.share === 'function'
