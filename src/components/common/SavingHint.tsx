// Chữ "Đang lưu..." mờ ở góc dưới màn trong lúc ghi.
export default function SavingHint() {
    return (
        <div className="fixed bottom-4 right-4 z-50 pointer-events-none">
            <span className="text-text-secondary text-[11px] animate-pulse">Đang lưu...</span>
        </div>
    )
}
