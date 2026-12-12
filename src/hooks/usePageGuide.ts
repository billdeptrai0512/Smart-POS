import { useCallback, useState } from 'react'
import { supabase } from '../lib/supabaseClient'
import { useAuth } from '../contexts/AuthContext'

// Guide từng trang cho tài khoản thật (chế độ dùng thử demo không có guide).
// Mỗi tài khoản (chủ, quản lý, nhân viên PIN) xem guide của mỗi trang tới khi tự bấm dải cho xong (finish) —
// thoát/tải lại giữa chừng thì lần sau vẫn hiện. Xong thì ghi vào user_metadata.guides_seen nên đổi máy/xoá cache không hiện lại.
// Tài khoản tạo trước GUIDE_RELEASE coi như đã quen app — không hiện.
export const GUIDE_RELEASE = '2026-12-12'

export function usePageGuide(page: string) {
    const { user } = useAuth()
    const [show, setShow] = useState(() => !!user && user.created_at >= GUIDE_RELEASE
        && !((user.user_metadata?.guides_seen as string[] | undefined) ?? []).includes(page))

    const finish = useCallback(() => {
        setShow(false)
        // Đọc metadata mới nhất từ session (không phải `user` lúc mount) — 2 trang ghi liền nhau không đè nhau.
        supabase.auth.getSession().then(({ data }) => {
            const seen: string[] = data.session?.user.user_metadata?.guides_seen ?? []
            if (!seen.includes(page)) supabase.auth.updateUser({ data: { guides_seen: [...seen, page] } })
        })
    }, [page])

    return { show, finish }
}
