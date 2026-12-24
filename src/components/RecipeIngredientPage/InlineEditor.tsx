import { useState, type ReactNode } from 'react'

// Self-contained click-to-edit editor. Parent passes value + onSave;
// internal state handles the edit toggle and draft string.
//
// `type`: 'number' | 'text'
// `parse`: converts string draft → saved value (defaults to parseInt for number, identity for text)
// `renderDisplay`: nội dung của span chỉ-đọc (mặc định hiện thẳng value)
interface InlineEditorProps {
    value: string | number | null | undefined
    canEdit?: boolean
    // any: caller quyết định kiểu giá trị lưu (string cho text, number cho number, hoặc parse tuỳ biến).
    onSave: (value: any) => void
    type?: 'number' | 'text'
    transform?: (raw: string) => string
    parse?: (draft: string) => any
    renderDisplay?: (value: any) => ReactNode
    inputClassName?: string
    displayClassName?: string
    inputWidthClassName?: string
}

export default function InlineEditor({
    value, canEdit, onSave,
    type = 'number',
    transform,
    parse,
    renderDisplay,
    inputClassName = '',
    displayClassName = '',
    inputWidthClassName = 'w-[72px]',
}: InlineEditorProps) {
    const [editing, setEditing] = useState(false)
    const [draft, setDraft] = useState('')

    const begin = () => {
        if (!canEdit) return
        const raw = value != null ? String(value) : ''
        setDraft(transform ? transform(raw) : raw)
        setEditing(true)
    }

    const commit = () => {
        const parsed = parse
            ? parse(draft)
            : type === 'number'
                ? (parseInt(draft) || 0)
                : draft
        setEditing(false)
        onSave(parsed)
    }

    const onKeyDown = (e: React.KeyboardEvent) => {
        if (e.key === 'Enter') commit()
        if (e.key === 'Escape') setEditing(false)
    }

    if (editing) {
        return (
            <span className="flex items-center gap-1" onClick={e => e.stopPropagation()}>
                <input
                    type={type === 'number' ? 'text' : type}
                    inputMode={type === 'number' ? 'decimal' : undefined}
                    autoFocus
                    value={draft}
                    onChange={e => setDraft(transform ? transform(e.target.value) : e.target.value)}
                    onKeyDown={onKeyDown}
                    onBlur={commit}
                    className={`${inputWidthClassName} bg-bg border border-primary/60 rounded-lg px-2 py-1 text-[13px] text-text text-right focus:outline-none focus:border-primary no-spin ${inputClassName}`}
                />
            </span>
        )
    }

    const display = renderDisplay ? renderDisplay(value) : value

    return (
        <span
            className={`${canEdit ? 'cursor-pointer hover:underline' : ''} ${displayClassName}`}
            onClick={begin}
        >
            {display}
        </span>
    )
}
