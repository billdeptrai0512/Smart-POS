import { useState } from 'react'
import { Pencil } from 'lucide-react'

export interface NewIngredientInput { key: string; unit: string; displayName: string; unitCost: number }

interface Props {
    existingIngredients?: string[]
    label?: string
    onConfirm: (ingredient: NewIngredientInput) => void
    onCancel: () => void
}

const UNIT_PRESETS = ['g', 'ml', 'gói']

// Form tạo nguyên liệu mới (tên + đơn vị + giá vốn). State cục bộ — cha chỉ nhận kết quả cuối qua onConfirm.
//
// `existingIngredients`: key đã có (tên trùng thì không hỏi đơn vị — dùng lại đơn vị đã có)
// `label`: tiêu đề khối
export default function IngredientPicker({ existingIngredients = [], label = 'Thêm nguyên liệu', onConfirm, onCancel }: Props) {
    const [name, setName] = useState('')
    const [unit, setUnit] = useState('')
    const [cost, setCost] = useState('')

    const trimmed = name.trim()
    const showUnit = trimmed && !existingIngredients.includes(trimmed)

    const submit = () => {
        if (!trimmed) return
        onConfirm({ key: trimmed.toLowerCase().replace(/\s+/g, '_'), unit: unit || 'đv', displayName: trimmed.replace(/\s+/g, ' '), unitCost: Number(cost) || 0 })
    }

    const fieldLabel = 'text-[11px] font-medium text-text-secondary'

    return (
        <form onSubmit={e => { e.preventDefault(); submit() }} className="flex flex-col gap-3 bg-bg/50 p-3 rounded-xl border border-border/60 mt-2">
            <span className="text-[11px] text-text-dim font-bold uppercase">{label}</span>

            <label className="flex flex-col gap-1.5">
                <span className={fieldLabel}>Tên nguyên liệu</span>
                <input
                    type="text"
                    autoFocus
                    placeholder="VD: Khô gà"
                    className="h-10 w-full bg-bg border border-border/60 rounded-lg px-3 text-[14px] text-text focus:outline-none focus:border-primary"
                    value={name}
                    onChange={e => setName(e.target.value)}
                />
            </label>

            {showUnit && (
                <>
                    <div className="flex flex-col gap-1.5">
                        <span className={fieldLabel}>Đơn vị</span>
                        <div className="grid grid-cols-5 gap-1.5">
                            {UNIT_PRESETS.map(u => (
                                <button key={u} type="button" onClick={() => setUnit(u)} className={`h-8 min-w-0 px-1 rounded-lg border text-[12px] font-medium transition-colors ${unit === u
                                    ? 'bg-primary text-bg border-primary'
                                    : 'bg-bg text-text-secondary border-border/60 hover:border-primary/40'}`}>{u}</button>
                            ))}
                            <label className={`col-span-2 h-8 flex items-center gap-1.5 px-2 rounded-lg border bg-bg focus-within:border-primary ${unit && !UNIT_PRESETS.includes(unit) ? 'border-primary' : 'border-border/60'}`}>
                                <Pencil size={12} className="text-text-dim shrink-0" />
                                <input
                                    type="text"
                                    placeholder="Khác…"
                                    aria-label="Đơn vị khác"
                                    className="flex-1 w-0 bg-transparent text-[12px] text-text placeholder:text-text-dim focus:outline-none"
                                    value={!UNIT_PRESETS.includes(unit) ? unit : ''}
                                    onChange={e => setUnit(e.target.value)}
                                />
                            </label>
                        </div>
                    </div>

                    <label className="flex flex-col gap-1.5">
                        <span className={fieldLabel}>Giá vốn <span className="text-text-dim">(không bắt buộc)</span></span>
                        <div className="h-10 flex items-center bg-bg border border-border/60 rounded-lg px-3 focus-within:border-primary">
                            <input
                                type="text"
                                inputMode="numeric"
                                placeholder="0"
                                className="flex-1 w-0 bg-transparent text-[14px] text-text text-right tabular-nums focus:outline-none"
                                value={cost ? Number(cost).toLocaleString('vi-VN') : ''}
                                onChange={e => setCost(e.target.value.replace(/\D/g, ''))}
                                        />
                            <span className="ml-1.5 text-[12px] text-text-secondary shrink-0">đ / {unit || 'đv'}</span>
                        </div>
                    </label>
                </>
            )}

            <div className="flex gap-2">
                <button
                    type="submit"
                    disabled={!trimmed}
                    className="flex-1 h-10 bg-primary text-bg rounded-lg text-[13px] font-bold disabled:opacity-50 transition-opacity"
                >
                    Thêm
                </button>
                <button
                    type="button"
                    onClick={onCancel}
                    className="shrink-0 h-10 px-4 bg-surface-light border border-border/60 text-text rounded-lg text-[13px] font-bold"
                >
                    Hủy
                </button>
            </div>
        </form>
    )
}
