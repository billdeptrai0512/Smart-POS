import { useState } from 'react'
import { createPortal } from 'react-dom'
import { useAuth } from '../../contexts/AuthContext'
import { Dialog, SheetHeader, FORM_DIALOG_PANEL } from './ModalShell'
import AccountForm from './AccountForm'

// Quán tạo bằng "Tạo quán" (tài khoản ẩn danh): gắn tài khoản + mật khẩu + email (+ số Zalo) vào đúng quán đang dùng
// (AuthContext.saveAccount). Đóng = để sau; bỏ quán thì dùng nút đăng xuất ở /addresses.
// Portal + z-[200]: mở từ bảng chuông (AnchoredPanel z-[100]) nên phải nằm trên nó.
export default function SaveAccountModal({ onClose }: { onClose: () => void }) {
    const { saveAccount } = useAuth()
    const [loading, setLoading] = useState(false)

    return createPortal(
        <Dialog onClose={() => !loading && onClose()} zIndexClass="z-[200]" panelClassName={FORM_DIALOG_PANEL}>
            {/* Cùng khung popup "Tạo món" (RecipeMenuPage): SheetHeader in hoa + gạch ngang, form ngay trong panel. */}
            <SheetHeader title="Tạo tài khoản" onClose={onClose} closeDisabled={loading} className="uppercase" />
            <hr className="-mx-5 border-border/60" />
            <AccountForm
                withPhone
                submitLabel="Tạo"
                failMessage="Chưa lưu được tài khoản"
                loading={loading}
                setLoading={setLoading}
                onSubmit={async ({ username, password, email, phone }) => { await saveAccount(username, password, email, phone); onClose() }}
            />
        </Dialog>,
        document.body,
    )
}
