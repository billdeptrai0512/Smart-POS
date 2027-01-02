// Nút "Liên lạc": mở Zalo theo số của chủ quán (users.phone). Dùng chung cho các trang admin.
export default function ZaloButton({ phone }: { phone?: string | null }) {
    if (!phone) return <span className="shrink-0 text-[11px] font-normal text-text-dim">Chưa có số Zalo</span>
    return (
        // users.phone lưu dạng +84…, zalo.me nhận 84…
        <a href={`https://zalo.me/${phone.replace(/\D/g, '')}`} target="_blank" rel="noopener noreferrer"
            className="shrink-0 px-3 py-1.5 rounded-full bg-primary/10 text-primary text-[12px] font-bold active:scale-95 transition">Liên lạc</a>
    )
}
