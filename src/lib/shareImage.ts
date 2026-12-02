// Chia sẻ 1 ảnh PNG (vd. ảnh báo cáo gửi Zalo) qua bảng chia sẻ của hệ điều hành.
// App native (Capacitor): ghi ảnh vào thư mục cache (@capacitor/filesystem) rồi mở bảng chia sẻ
// (@capacitor/share) — WebView Android không có Web Share, cũng không tải được blob.
// Web/PWA: Web Share API (navigator.share với files). Không hỗ trợ → tải file PNG về để tự gửi.
// Huỷ bảng chia sẻ không phải lỗi.
// navigator.share cần "user activation" còn hiệu lực (Safari rất ngắn) → ảnh phải dựng SẴN
// trước khi bấm, gọi shareImage ngay trong handler click, không chụp DOM xen giữa.

import { useEffect, useState, type RefObject } from 'react'
import { Capacitor } from '@capacitor/core'
import { captureOffscreen } from './escposBitmap'

type ShareResult = 'shared' | 'downloaded' | 'cancelled'

const canvasToPngFile = (canvas: HTMLCanvasElement, fileName: string) => new Promise<File>((resolve, reject) =>
    canvas.toBlob(b => (b ? resolve(new File([b], fileName, { type: 'image/png' })) : reject(new Error('Không tạo được ảnh'))), 'image/png'))

// Tên file an toàn cho mọi hệ điều hành: bỏ dấu tiếng Việt + ký tự lạ.
export function safeFileName(name: string) {
    const base = name.normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/đ/g, 'd').replace(/Đ/g, 'D')
        .replace(/[^A-Za-z0-9]+/g, '-').replace(/^-+|-+$/g, '')
    return `${base || 'bao-cao'}.png`
}

const fileToBase64 = (file: File) => new Promise<string>((resolve, reject) => {
    const reader = new FileReader()
    reader.onload = () => resolve(String(reader.result).split(',')[1] ?? '')
    reader.onerror = () => reject(reader.error ?? new Error('Không đọc được ảnh'))
    reader.readAsDataURL(file)
})

async function shareNative(file: File): Promise<ShareResult> {
    // Import động: 2 plugin chỉ dùng trong app native, không kéo vào bundle web lúc tải trang.
    const [{ Filesystem, Directory }, { Share }] = await Promise.all([import('@capacitor/filesystem'), import('@capacitor/share')])
    const { uri } = await Filesystem.writeFile({ path: file.name, data: await fileToBase64(file), directory: Directory.Cache })
    try {
        await Share.share({ files: [uri] })
        return 'shared'
    } catch (err) {
        // Android/iOS báo "Share canceled" khi người dùng đóng bảng chia sẻ.
        if (/cancel/i.test((err as Error)?.message || '')) return 'cancelled'
        throw err
    }
}

export async function shareImage(file: File): Promise<ShareResult> {
    if (Capacitor.isNativePlatform()) return shareNative(file)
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
    a.click()
    setTimeout(() => URL.revokeObjectURL(url), 10_000)
    return 'downloaded'
}

// Modal chia sẻ: chụp ref thành PNG 1 lần lúc mở (ảnh = số liệu tại lúc bấm), share() gửi file
// đã dựng sẵn. name rỗng → tắt. Huỷ bảng chia sẻ → giữ modal; chia sẻ/tải xong → onClose.
export function useShareImage(ref: RefObject<HTMLElement | null>, name: string | undefined, onClose: () => void, onError?: (err: unknown) => void) {
    const [file, setFile] = useState<File | null>(null)
    const [sharing, setSharing] = useState(false)
    useEffect(() => {
        if (!name) return
        let cancelled = false
        ;(async () => {
            await document.fonts?.ready
            const el = ref.current
            if (!el || cancelled) return
            const f = await canvasToPngFile(await captureOffscreen(el, 3), safeFileName(name))
            if (!cancelled) setFile(f)
        })().catch(err => { if (!cancelled) onError?.(err) })
        return () => { cancelled = true }
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [])
    const share = async () => {
        if (!file || sharing) return
        setSharing(true)
        try {
            if (await shareImage(file) !== 'cancelled') onClose()
        } catch (err) {
            onError?.(err)
        } finally {
            setSharing(false)
        }
    }
    return { file, sharing, share }
}
