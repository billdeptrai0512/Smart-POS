import { useState, type FormEvent } from 'react'
import { createPortal } from 'react-dom'
import { useAuth } from '../../contexts/AuthContext'
import { errorMessage } from '../../utils/errorMessage'
import { isStrongPassword } from '../../utils/password'
import { Dialog, SheetHeader, FORM_DIALOG_PANEL } from './ModalShell'
import ErrorBanner from './ErrorBanner'
import FloatingLabelInput from './FloatingLabelInput'
import PasswordInput from './PasswordInput'
import PasswordChecklist from './PasswordChecklist'
import EmailField from './EmailField'

// Quán tạo bằng "Tạo quán" (tài khoản ẩn danh): gắn tài khoản + mật khẩu + email vào đúng quán đang dùng
// (AuthContext.saveAccount). Đóng = để sau; bỏ quán thì dùng nút đăng xuất ở /addresses.
// Portal + z-[200]: mở từ bảng chuông (AnchoredPanel z-[100]) nên phải nằm trên nó.
export default function SaveAccountModal({ onClose }: { onClose: () => void }) {
    const { saveAccount } = useAuth()
    const [username, setUsername] = useState('')
    const [password, setPassword] = useState('')
    const [email, setEmail] = useState('')
    const [error, setError] = useState<{ msg: string; field?: string } | null>(null)
    const [loading, setLoading] = useState(false)

    async function handleSubmit(e: FormEvent) {
        e.preventDefault()
        if (!username.trim()) return setError({ msg: 'Vui lòng nhập tài khoản', field: 'username' })
        if (username.length < 3) return setError({ msg: 'Tài khoản ít nhất 3 ký tự', field: 'username' })
        if (!isStrongPassword(password)) return setError({ msg: 'Mật khẩu mạnh yêu cầu ít nhất 8 ký tự, bao gồm cả chữ và số', field: 'password' })
        if (!email.trim()) return setError({ msg: 'Vui lòng nhập email', field: 'email' })
        setError(null)
        setLoading(true)
        try {
            await saveAccount(username.trim(), password, email.trim())
            onClose()
        } catch (err) {
            const msg = errorMessage(err, 'Chưa lưu được tài khoản')
            if (/already (been )?registered|already exists/i.test(msg)) setError({ msg: 'Tên tài khoản này đã có người dùng', field: 'username' })
            else setError({ msg })
            setLoading(false)
        }
    }

    return createPortal(
        <Dialog onClose={() => !loading && onClose()} zIndexClass="z-[200]" panelClassName={FORM_DIALOG_PANEL}>
            {/* Cùng khung popup "Tạo món" (RecipeMenuPage): SheetHeader in hoa + gạch ngang, form ngay trong panel. */}
            <SheetHeader title="Tạo tài khoản" onClose={onClose} closeDisabled={loading} className="uppercase" />
            <hr className="-mx-5 border-border/60" />
            <form onSubmit={handleSubmit} onChange={() => error?.field && setError({ msg: error.msg })} className="space-y-4">
                <ErrorBanner message={error?.msg} />
                <FloatingLabelInput
                    id="save-username"
                    aria-invalid={error?.field === 'username'}
                    label="Tài khoản đăng nhập"
                    value={username}
                    onChange={e => setUsername(e.target.value)}
                    required
                    autoComplete="username"
                />
                <div>
                    <PasswordInput
                        id="save-password"
                        aria-invalid={error?.field === 'password'}
                        label="Mật khẩu"
                        value={password}
                        onChange={e => setPassword(e.target.value)}
                        required
                    />
                    <PasswordChecklist password={password} />
                </div>
                <EmailField id="save-email" value={email} onChange={setEmail} invalid={error?.field === 'email'} />
                <button
                    type="submit"
                    disabled={loading}
                    className="w-full py-3 rounded-[14px] bg-primary text-black/80 uppercase font-bold text-sm hover:bg-primary/90 active:bg-primary/80 transition-colors disabled:opacity-50 disabled:cursor-not-allowed"
                >
                    {loading ? 'Đang tạo...' : 'Tạo'}
                </button>
            </form>
        </Dialog>,
        document.body,
    )
}
