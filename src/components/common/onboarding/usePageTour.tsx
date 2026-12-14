import { useEffect, useRef, useState } from 'react'
import FocusMask, { type MaskTarget } from '../FocusMask'
import PageGuideBar, { GUIDE_BAR_CLS } from './PageGuideBar'
import Typewriter from '../Typewriter'
import { usePageGuide } from '../../../hooks/usePageGuide'
import { startTour } from '../../../utils/tourState'

// Một bước guide: dải chữ + những chỗ được sáng (đọc DOM lúc đo — thường là querySelector theo data-guide; mảng = 1 lỗ ôm cả nhóm).
// inline: dải chữ của bước này không nằm ở chỗ dải cố định mà ở chỗ trang tự đặt `inlineBar` — cho chữ sát chỗ đang minh hoạ.
export interface TourStep { key: string; text: string; targets: () => MaskTarget[]; inline?: boolean; hint?: string; hintOn?: () => MaskTarget }

export const q = (sel: string) => document.querySelector(sel)

// Guide từng trang cho tài khoản thật, kiểu spotlight: màn hình tối, chỉ sáng dải chữ + chỗ của bước đang xem.
// Chạm BẤT KỲ đâu — kể cả chỗ đang sáng — chỉ sang bước, không chạy thao tác thật (đang xem hướng dẫn); chạm ở bước cuối = xong (usePageGuide.finish ghi đã xem).
// Trả `element` (dải + lớp tối) cho trang đặt ở chỗ dải nên nằm, và `step` (key bước đang xem) để trang tự thêm hiệu ứng.
// barClassName: khoảng cách đặt TRONG phần co lại (co về 0 cùng dải). Dải nằm trong khung flex gap-3 (header Thực đơn/
// Nguyên liệu) thì truyền collapseClassName '-mt-3' để bù gap — không thì dải đã thu (hay chưa từng hiện) vẫn chừa 12px.
// steps = null: trang còn đang tải — chưa hiện guide nhưng vẫn giữ chuông im (không thì chuông lắc trong lúc tải rồi guide mới bật).
export function usePageTour(page: string, pending: TourStep[] | null, barClassName = 'pt-3', collapseClassName?: string) {
    const guide = usePageGuide(page)
    const steps = pending ?? []
    const [i, setI] = useState(0)
    const barRef = useRef<HTMLDivElement>(null)
    const idx = Math.min(i, steps.length - 1)
    const step = guide.show && steps.length ? steps[idx] : undefined
    const next = () => (i + 1 >= steps.length ? guide.finish() : setI(i + 1))

    const touring = !!step || (guide.show && pending === null)
    useEffect(() => (touring ? startTour() : undefined), [touring])

    // Cuộn chỗ cần xem vào màn hình trước khi lớp tối đo lỗ (FocusMask đo sau `delay`).
    useEffect(() => {
        const first = [step?.targets()[0]].flat()[0]
        first?.scrollIntoView({ block: 'nearest', behavior: 'smooth' })
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [step?.key])

    // Bước `inline`: dải chữ do trang tự đặt (inlineBar) ngay sát chỗ đang minh hoạ, chen vào luồng trang (đẩy phần dưới
    // xuống, không đè lên). Dải cố định trên đầu vẫn giữ chỗ (invisible) để phần trên không xô lệch.
    // Theo bước cuối đã xem (steps[idx]), không theo `step` (undefined khi xong): xong ở bước inline thì dải trên đầu
    // vẫn ẩn trong lúc co lại — không thì nó hiện lại 300ms rồi mới biến mất.
    const inline = !!steps[idx]?.inline
    const inlineBar = step && inline && (
        <div data-tour-bar onClick={next} className={GUIDE_BAR_CLS}><Typewriter key={step.text} text={step.text} /></div>
    )
    // hint: class nhấp nháy gắn thẳng lên chỗ sáng đầu tiên (qua DOM) — cho bước mà chỗ sáng nằm ở component khác, trang
    // không tự truyền class được (guide ở layout: Nhật ký, Báo cáo, Kiểm kê). Thử lại lúc lớp tối đo (dữ liệu trang có thể
    // chưa tải xong lúc vào bước đầu). Gỡ khi sang bước / xong.
    useEffect(() => {
        if (!step?.hint) return
        const cls = step.hint.split(' ')
        // Chỗ sáng đầu là nhóm (mảng) → nhấp nháy cả nhóm (vd. 2 ô Tiền mặt + Chuyển khoản).
        let els: Element[] = []
        const apply = () => { if (!els.length) { els = [step.hintOn ? step.hintOn() : step.targets()[0]].flat().filter((e): e is Element => !!e); els.forEach(e => e.classList.add(...cls)) } }
        apply()
        const t = setTimeout(apply, 800)
        return () => { clearTimeout(t); els.forEach(e => e.classList.remove(...cls)) }
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [step?.key])

    // Mọi bước đều inline (vd. POS) → không có dải cố định nào để giữ chỗ.
    const allInline = steps.every(s => s.inline)
    const element = steps.length > 0 && (
        <>
            {!allInline && <PageGuideBar ref={barRef} show={guide.show} text={steps[idx].text} onTap={next} className={`${barClassName} ${inline ? 'invisible' : ''}`} collapseClassName={collapseClassName} />}
            {/* Dải inline nằm SAU lớp tối trong cây → ref của nó chưa gắn lúc lớp tối đo (React gắn ref theo thứ tự cây,
                cùng lượt layout effect) → tìm bằng DOM (nút đã có sẵn), không thì lỗ còn ở chỗ cũ 1 nhịp. */}
            {step && <FocusMask target={inline ? undefined : barRef} extra={inline ? () => [...step.targets(), q('[data-tour-bar]')] : step.targets} watch={step.key} onTap={next} />}
        </>
    )
    return { step: step?.key, element, inlineBar }
}
