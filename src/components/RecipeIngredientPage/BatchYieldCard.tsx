interface Props {
    batchYield: number
    unit: string
    canEdit?: boolean
    onSaveYield: (batchYield: number) => void
    onSaveUnit: (unit: string) => void
}

const BOX = 'bg-bg border border-border/60 rounded-lg px-2 py-1.5 text-[13px] focus:outline-none focus:border-primary disabled:opacity-60'

// Sản lượng 1 mẻ + đơn vị: 1 dòng thẳng cột với dòng nguyên liệu (FillRow).
export default function BatchYieldCard({ batchYield, unit, canEdit, onSaveYield, onSaveUnit }: Props) {
    // Ô không kiểm soát: key theo giá trị đã lưu; nhập sai (số ≤ 0, chữ, đơn vị trống) thì trả về giá trị cũ.
    const commitYield = (input: HTMLInputElement) => {
        const n = Number(input.value.replace(',', '.'))
        if (n > 0 && n !== batchYield) onSaveYield(n)
        else input.value = String(batchYield || '')
    }
    const commitUnit = (input: HTMLInputElement) => {
        const next = input.value.trim()
        if (next && next !== unit) onSaveUnit(next)
        else input.value = unit
    }
    const blurOnEnter = (e: React.KeyboardEvent<HTMLInputElement>) => { if (e.key === 'Enter') e.currentTarget.blur() }

    return (
        <section className="flex items-center gap-2 max-[329px]:gap-1.5 rounded-[12px] bg-surface-light px-3 max-[329px]:px-2 py-2">
            <span className="flex-1 min-w-0 text-[13px] font-black text-text truncate">1 mẻ ra</span>
            <input
                type="text"
                inputMode="decimal"
                key={`yield:${batchYield}`}
                defaultValue={batchYield || ''}
                placeholder="—"
                disabled={!canEdit}
                onBlur={e => commitYield(e.currentTarget)}
                onKeyDown={blurOnEnter}
                aria-label="Sản lượng 1 mẻ"
                className={`${BOX} w-[60px] max-[329px]:w-11 font-bold text-success text-right`}
            />
            {/* Bề rộng = cột đơn vị + cột giá của FillRow; ô trống cuối = cột ✕. */}
            <div className="w-[84px] shrink-0">
                <input
                    type="text"
                    autoCapitalize="none"
                    key={`unit:${unit}`}
                    defaultValue={unit}
                    disabled={!canEdit}
                    onFocus={e => e.currentTarget.select()}
                    onBlur={e => commitUnit(e.currentTarget)}
                    onKeyDown={blurOnEnter}
                    aria-label="Đơn vị"
                    className={`${BOX} w-[60px] text-text`}
                />
            </div>
            <span className="w-5 shrink-0" />
        </section>
    )
}
