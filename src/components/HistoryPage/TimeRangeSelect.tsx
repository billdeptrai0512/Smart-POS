import { useState, useRef } from 'react'
import { useClickOutside } from '../../hooks/useClickOutside'

interface Props {
    from: string // "HH:MM"
    to: string   // "HH:MM", tới "24:00"
    onChange: (from: string, to: string) => void
}

const pad = (n: number) => String(n).padStart(2, '0')
const HOURS_FROM = Array.from({ length: 24 }, (_, h) => pad(h))
const HOURS_TO = Array.from({ length: 25 }, (_, h) => pad(h)) // có 24 để chọn được hết ngày
const MINUTES = Array.from({ length: 12 }, (_, i) => pad(i * 5))

// Khung giờ từ–đến trong popover lịch. Bấm 1 ô → thả xuống 2 cột giờ (24h) | phút (bước 5) cạnh nhau.
// Chọn giờ giữ list mở để chọn tiếp phút; chọn phút (hoặc bấm ra ngoài) thì đóng.
// 00:00–24:00 = cả ngày = không lọc, nên không cần nút bỏ lọc riêng.
export default function TimeRangeSelect({ from, to, onChange }: Props) {
    const [open, setOpen] = useState<'from' | 'to' | null>(null)
    const ref = useRef<HTMLDivElement>(null)
    useClickOutside(ref, () => setOpen(null), { active: !!open, escape: true })

    const column = (options: string[], value: string, pick: (v: string) => void, disabled = false) => (
        <div className="flex-1 max-h-[200px] overflow-y-auto overscroll-contain hide-scrollbar">
            {options.map(o => (
                <button
                    key={o}
                    type="button"
                    disabled={disabled}
                    // Mở ra thì cuộn cột tới giá trị đang chọn (không dùng scrollIntoView: nó cuộn cả trang).
                    ref={o === value ? el => { if (el?.parentElement) el.parentElement.scrollTop = el.offsetTop - 80 } : undefined}
                    onClick={() => pick(o)}
                    className={`w-full py-1.5 text-center text-[12px] font-bold tabular-nums ${
                        o === value ? 'bg-primary/15 text-primary rounded-md'
                            : disabled ? 'text-text-dim/40'
                            : 'text-text hover:bg-surface-light rounded-md'
                    }`}
                >
                    {o}
                </button>
            ))}
        </div>
    )

    const field = (key: 'from' | 'to', value: string, hours: string[]) => {
        const [h, m] = value.split(':')
        const set = (v: string) => onChange(key === 'from' ? v : from, key === 'to' ? v : to)
        return (
            <div className="relative">
                <button
                    type="button"
                    onClick={() => setOpen(o => o === key ? null : key)}
                    className={`w-full h-8 grid grid-cols-[1fr_auto_1fr] items-center rounded-lg border bg-surface-light text-[12px] font-bold tabular-nums ${
                        open === key ? 'border-primary text-primary' : 'border-border/60 text-text'
                    }`}
                >
                    <span>{h}</span><span className="text-text-dim">:</span><span>{m}</span>
                </button>
                {open === key && (
                    <div className="absolute top-full mt-1 inset-x-0 z-10 flex gap-1 p-1 bg-surface border border-border/60 rounded-lg shadow-2xl">
                        {/* 24 giờ thì phút chỉ có thể là 00 */}
                        {column(hours, h, v => set(`${v}:${v === '24' ? '00' : m}`))}
                        {column(MINUTES, m, v => { set(`${h}:${v}`); setOpen(null) }, h === '24')}
                    </div>
                )}
            </div>
        )
    }

    return (
        <div ref={ref} className="grid grid-cols-[1fr_auto_1fr] items-center gap-1.5">
            {field('from', from, HOURS_FROM)}
            <span className="text-text-dim">–</span>
            {field('to', to, HOURS_TO)}
        </div>
    )
}
