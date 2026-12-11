import { CircleAlert } from 'lucide-react'
import FloatingLabelInput from './FloatingLabelInput'

// ponytail: bảng typo cứng thay vì thư viện (mailcheck) — email chỉ dùng để reset
// mật khẩu, gõ nhầm domain là mất luôn đường đó. Thêm dòng khi gặp ca mới.
const DOMAIN_TYPOS: Record<string, string> = {
    'gmial.com': 'gmail.com', 'gmai.com': 'gmail.com', 'gnail.com': 'gmail.com',
    'gmail.con': 'gmail.com', 'gmail.co': 'gmail.com', 'gmail.cm': 'gmail.com',
    'hotmial.com': 'hotmail.com', 'yaho.com': 'yahoo.com', 'yahoo.con': 'yahoo.com',
}
const suggestEmailFix = (value: string) => {
    const [user, domain] = value.trim().split('@')
    const fixed = DOMAIN_TYPOS[domain?.toLowerCase() ?? '']
    return fixed && user ? `${user}@${fixed}` : ''
}

// Ô Email của Đăng ký / Lưu tài khoản: gợi ý sửa domain gõ nhầm, không thì nhắc email dùng để khôi phục mật khẩu.
export default function EmailField({ id, value, onChange, invalid }: { id: string; value: string; onChange: (v: string) => void; invalid: boolean }) {
    const fix = suggestEmailFix(value)
    return (
        <div>
            <FloatingLabelInput
                id={id}
                aria-invalid={invalid}
                label="Email"
                type="email"
                value={value}
                onChange={e => onChange(e.target.value)}
                required
                autoComplete="email"
            />
            {fix ? (
                <button type="button" onClick={() => onChange(fix)} className="mt-1.5 text-[11px] text-warning hover:underline">
                    Có phải <span className="font-bold">{fix}</span>? Bấm để sửa
                </button>
            ) : (
                <p className="mt-1.5 flex items-center gap-1 text-[11px] text-text-secondary">
                    <CircleAlert size={12} className="shrink-0" />
                    Dùng để khôi phục mật khẩu
                </p>
            )}
        </div>
    )
}
