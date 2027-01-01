import type { InputHTMLAttributes } from 'react'
import FloatingLabel from './FloatingLabel'

interface Props extends Omit<InputHTMLAttributes<HTMLInputElement>, 'id'> {
    id: string
    label: string
}

export default function FloatingLabelInput({
    id,
    label,
    type = 'text',
    value,
    onChange,
    required = false,
    autoComplete,
    className = '',
    ...rest
}: Props) {
    return (
        <div className="relative">
            <input
                id={id}
                type={type}
                value={value}
                onChange={onChange}
                required={required}
                autoComplete={autoComplete}
                placeholder=" "
                className={`peer w-full px-4 py-3 rounded-[14px] bg-bg border border-border/60 text-text text-sm font-medium focus:outline-none focus:ring-2 focus:ring-primary/40 focus:border-primary transition-all aria-[invalid=true]:border-danger aria-[invalid=true]:ring-2 aria-[invalid=true]:ring-danger/30 ${className}`}
                {...rest}
            />
            <FloatingLabel htmlFor={id}>{label}</FloatingLabel>
        </div>
    )
}
