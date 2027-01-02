import { useState, type FormEvent } from 'react'
import { CircleAlert } from 'lucide-react'
import { errorMessage } from '../../utils/errorMessage'
import { isStrongPassword } from '../../utils/password'
import ErrorBanner from './ErrorBanner'
import FloatingLabelInput from './FloatingLabelInput'
import PasswordInput from './PasswordInput'
import PasswordChecklist from './PasswordChecklist'
import EmailField from './EmailField'

export interface AccountValues { branch: string; username: string; password: string; email: string; phone: string }

interface Props {
    /** Hỏi thêm tên quán (trang Đăng ký). */
    withBranch?: boolean
    /** Hỏi thêm số Zalo, không bắt buộc (Lưu tài khoản) — để bên mình nhắn hỗ trợ từ thẻ "Quán mới" của admin. */
    withPhone?: boolean
    submitLabel: string
    /** Câu báo khi lỗi không có nội dung đọc được. */
    failMessage: string
    loading: boolean
    setLoading: (loading: boolean) => void
    /** Giá trị đã trim; ném lỗi = form tự báo. */
    onSubmit: (values: AccountValues) => Promise<void>
}

// Form tài khoản + mật khẩu + email dùng chung cho Đăng ký (SignUpPage) và Lưu tài khoản (SaveAccountModal).
// ponytail: ô trống và định dạng email để `required` + type="email" của trình duyệt (và regex trong signUp) lo.
export default function AccountForm({ withBranch, withPhone, submitLabel, failMessage, loading, setLoading, onSubmit }: Props) {
    const [branch, setBranch] = useState('')
    const [username, setUsername] = useState('')
    const [password, setPassword] = useState('')
    const [email, setEmail] = useState('')
    const [phone, setPhone] = useState('')
    // field: ô gây lỗi → viền đỏ (aria-invalid); gõ bất kỳ ô nào thì bỏ viền, giữ câu báo (onChange của form).
    const [error, setError] = useState<{ msg: string; field?: string } | null>(null)

    async function handleSubmit(e: FormEvent) {
        e.preventDefault()
        if (withBranch && !branch.trim()) return setError({ msg: 'Vui lòng nhập tên quán', field: 'branch' })
        if (username.trim().length < 3) return setError({ msg: 'Tài khoản ít nhất 3 ký tự', field: 'username' })
        if (!isStrongPassword(password)) return setError({ msg: 'Mật khẩu mạnh yêu cầu ít nhất 8 ký tự, bao gồm cả chữ và số', field: 'password' })
        setError(null)
        setLoading(true)
        try {
            await onSubmit({ branch, username: username.trim(), password, email: email.trim(), phone: phone.trim() })
        } catch (err) {
            const msg = errorMessage(err, failMessage)
            // Supabase trả nguyên câu tiếng Anh khi trùng tên tài khoản (tài khoản = email nội bộ, formatUsernameToEmail).
            setError(/already (been )?registered|already exists/i.test(msg)
                ? { msg: 'Tên tài khoản này đã có người dùng', field: 'username' }
                : { msg })
        } finally {
            setLoading(false)
        }
    }

    return (
        <form onSubmit={handleSubmit} onChange={() => error?.field && setError({ msg: error.msg })} className="space-y-4">
            <ErrorBanner message={error?.msg} />
            {withBranch && (
                <FloatingLabelInput
                    id="account-branch"
                    aria-invalid={error?.field === 'branch'}
                    label="Tên quán / chi nhánh"
                    autoCapitalize="words"
                    value={branch}
                    onChange={e => setBranch(e.target.value)}
                    required
                    autoComplete="organization"
                />
            )}
            <FloatingLabelInput
                id="account-username"
                aria-invalid={error?.field === 'username'}
                label="Tài khoản đăng nhập"
                value={username}
                onChange={e => setUsername(e.target.value)}
                required
                autoComplete="username"
            />
            <div>
                <PasswordInput
                    id="account-password"
                    aria-invalid={error?.field === 'password'}
                    label="Mật khẩu"
                    value={password}
                    onChange={e => setPassword(e.target.value)}
                    required
                />
                <PasswordChecklist password={password} />
            </div>
            {/* Email sau mật khẩu: chỉ phục vụ khôi phục mật khẩu. */}
            <EmailField id="account-email" value={email} onChange={setEmail} />
            {withPhone && (
                <div>
                    <FloatingLabelInput
                        id="account-phone"
                        label="Số Zalo (không bắt buộc)"
                        type="tel"
                        value={phone}
                        onChange={e => setPhone(e.target.value)}
                        autoComplete="tel"
                    />
                    <p className="mt-1.5 flex items-center gap-1 text-[11px] text-text-secondary">
                        <CircleAlert size={12} className="shrink-0" />
                        Để chúng tôi nhắn hỗ trợ khi quán cần
                    </p>
                </div>
            )}
            <button
                type="submit"
                disabled={loading}
                className="w-full py-3 rounded-[14px] bg-primary text-black/80 uppercase font-bold text-sm hover:bg-primary/90 active:bg-primary/80 transition-colors disabled:opacity-50 disabled:cursor-not-allowed"
            >
                {loading ? 'Đang tạo...' : submitLabel}
            </button>
        </form>
    )
}
