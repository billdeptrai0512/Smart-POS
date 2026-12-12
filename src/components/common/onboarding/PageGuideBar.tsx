import type { Ref } from 'react'
import Typewriter from '../Typewriter'
import Collapse from './Collapse'

// Khuôn dải chữ guide (dùng chung với dải nổi của usePageTour): nền cam nhạt, chữ hoa đậm căn giữa. Không nhấp nháy —
// lớp tối quanh nó đã đủ kéo mắt.
export const GUIDE_BAR_CLS = 'flex items-center justify-center min-h-10 py-1.5 px-4 rounded-[14px] bg-primary/15 text-text text-center uppercase tracking-wider text-[12px] font-black cursor-pointer active:scale-[0.98] transition-transform'

// Dải guide cố định của usePageTour: nền cam nhạt, chữ gõ dần, co giãn mượt.
export default function PageGuideBar({ show, text, onTap, className = '', collapseClassName, ref }: { show: boolean; text: string; onTap: () => void; className?: string; collapseClassName?: string; ref?: Ref<HTMLDivElement> }) {
    return (
        <Collapse show={show} className={collapseClassName}>
            <div className={className}>
                <div ref={ref} onClick={onTap} className={`${GUIDE_BAR_CLS} w-full max-w-lg mx-auto`}>
                    <Typewriter key={text} text={text} />
                </div>
            </div>
        </Collapse>
    )
}
