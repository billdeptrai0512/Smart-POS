import { useEffect, useState } from 'react'
import { useCart } from '../contexts/CartContext'
import { useHistory } from '../contexts/HistoryContext'
import { useProducts } from '../contexts/ProductContext'
import { useNavigate, useLocation } from 'react-router-dom'

import Header from '../components/POSPage/Header'
import TopNav from '../components/POSPage/TopNav'
import MenuGrid from '../components/POSPage/MenuGrid'
import CheckoutBar from '../components/POSPage/CheckoutBar'
import TableModal from '../components/POSPage/TableModal'
import Toast from '../components/POSPage/Toast'
import { usePageTour, q } from '../components/common/onboarding/usePageTour'

export default function POSPage() {
    const navigate = useNavigate()
    const location = useLocation()
    const { products, productExtras, productToppings, productDiscounts, loading: menuLoading } = useProducts()
    const {
        cart,
        handleAddItem, handleRemoveItem, handleToggleExtra, handleToggleTopping,
        toast, recentOrders, recentLoaded, enterKey,
        enabledStickyExtraIds,
        handleToggleStickyExtra,
        handleConfirm, tableName, editing, cancelEdit,
        hasOrder, discountAmount, finalTotal, setItemDiscount, setItemNote,
    } = useCart()
    const { handleLoadHistory } = useHistory()

    // Dòng vừa chạm (cuối giỏ) — thanh extras sửa dòng này.
    const activeItem = cart[cart.length - 1]

    // "BÀN 3" trong Nhật ký nhảy tới /pos kèm state.openTableDetail — mở thẳng lưới bàn (TableModal
    // tự đọc lại state này để seed "detail" cho đúng bàn đó). Đọc ở lần render đầu, trước effect dọn state bên dưới.
    const [showTables, setShowTables] = useState(!!location.state?.openTableDetail)

    // "BÀN X" trong Nhật ký nhảy vào đây kèm state.openTableDetail (đọc lại ở CheckoutBar/
    // TableModal) để mở thẳng chi tiết bàn đó. location.state sống mãi qua các lần
    // mount/unmount sau đó nếu không dọn — bấm nút chọn bàn khác trên CheckoutBar sẽ vẫn
    // ăn lại state cũ này và mở nhầm bàn. Xài đúng 1 lần rồi xoá.
    useEffect(() => {
        if (location.state?.openTableDetail) navigate('/pos', { replace: true, state: null })
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [])

    // Guide trang POS cho tài khoản thật (spotlight, chạm đâu cũng sang bước — usePageTour). Dải chữ mỗi bước nằm sát chỗ
    // đang sáng: dưới hàng món đầu (MenuGrid guideBar), ngay trên nút Tạo đơn, ngay dưới thẻ Nhật ký (vùng notice).
    // Đợi thực đơn tải xong (null = đang tải, chuông cũng đợi) và có món mới hiện — không thì lớp tối bật lên trước.
    const tour = usePageTour('pos', menuLoading ? null : !products.length ? [] : [
        { key: 'product', text: 'Chạm vào món để thêm vào đơn', targets: () => [q('[data-guide="pos-product"]')], inline: true, hint: 'onboarding-hint' },
        { key: 'checkout', text: 'Bấm Tạo đơn để ghi vào nhật ký', targets: () => [q('[data-guide="pos-checkout"]')], inline: true, hint: 'onboarding-hint-solid' },
        { key: 'journal', text: 'Bấm nhật ký để xem các đơn đã tạo', targets: () => [q('[data-guide="pos-journal"]')], inline: true, hint: 'onboarding-hint-solid' },
    ])

    // Prefetch the lazy History chunk on mount so "go next" doesn't flash the Suspense
    // fallback while it loads. Same module App.tsx lazy-imports → warms the same chunk.
    useEffect(() => { import('./HistoryPage') }, [])


    function handleOpenHistory() {
        navigate('/history/sales')
        handleLoadHistory()
    }

    // Tablet/foldable (biến thể dine-split, xem index.css): chia đôi
    // màn hình — bên trái vẫn là POS như trên điện thoại, bên phải là lưới chọn bàn
    // luôn hiện (TableModal inline) thay vì phải bấm mở modal, và "Tạo đơn" nằm
    // ngay dưới lưới đó thay vì dưới menu — đỡ một cú liếc chéo cột lúc chốt đơn.
    // .pos-dine-grid (index.css) xếp 3 vùng: left (menu, y hệt điện thoại) | table |
    // checkout — CheckoutBar CHỈ MOUNT MỘT LẦN, "nhảy" chỗ qua grid-area theo
    // breakpoint thay vì phải render 2 bản (2 bản = 2 state độc lập, gập/mở
    // Samsung Z Fold giữa lúc sửa giảm giá là mất thao tác dở dang).
    return (
        <div className="pos-dine-grid h-full">
            {tour.element}
            {/* Header phủ cả 2 cột ở dine-split (4 cột bên trong, xem Header.tsx). */}
            <div className="[grid-area:header] min-w-0 w-full max-w-lg mx-auto dine-split:max-w-none">
                <Header
                    onOpenHistory={handleOpenHistory}
                    nav={<TopNav />}
                    recentOrders={recentOrders}
                    loaded={recentLoaded}
                    enterKey={enterKey}
                    notice={<>
                        {/* Chip bàn ("Mang đi" khi chưa chọn bàn) đã chuyển xuống CheckoutBar, cạnh Tạo đơn. */}
                        <div className="flex gap-2 [&>button]:rounded-[14px] [&>button]:w-auto [&>button]:min-w-0 [&>button:first-child]:flex-1">
                            {/* Trong hàng này (không phải anh em của nó): hàng rỗng thì Header ẩn cả vùng notice. */}
                            {tour.step === 'journal' && <div className="flex-1 min-w-0 pt-3">{tour.inlineBar}</div>}
                        </div>
                    </>}
                />
            </div>

            <div className="[grid-area:left] flex flex-col h-full min-h-0 w-full max-w-lg mx-auto bg-bg dine-split:max-w-none dine-split:mx-0 dine-split:border-r dine-split:border-border/80">
                <MenuGrid
                    products={products}
                    cart={cart}
                    activeItem={activeItem}
                    onAddItem={handleAddItem}
                    onRemoveItem={handleRemoveItem}
                    productExtras={productExtras}
                    productToppings={productToppings}
                    productDiscounts={productDiscounts}
                    tableName={tableName}
                    onToggleExtra={handleToggleExtra}
                    onToggleTopping={handleToggleTopping}
                    enabledStickyExtraIds={enabledStickyExtraIds}
                    onToggleStickyExtra={handleToggleStickyExtra}
                    guideBar={tour.step === 'product' && tour.inlineBar}
                />

                <Toast toast={toast} />
            </div>

            <div className="pos-table-pane hidden dine-split:flex flex-col min-h-0 [grid-area:table] bg-bg">
                <TableModal inline />
            </div>

            {showTables && <TableModal onClose={() => setShowTables(false)} />}

            <div className="[grid-area:checkout] w-full max-w-lg mx-auto dine-split:max-w-none">
                {tour.step === 'checkout' && <div className="px-4 py-2 bg-bg">{tour.inlineBar}</div>}
                <CheckoutBar
                    discountAmount={discountAmount}
                    finalTotal={finalTotal}
                    cart={cart}
                    onItemDiscount={setItemDiscount}
                    tableName={tableName}
                    onConfirm={handleConfirm}
                    onItemNote={setItemNote}
                    disabled={!hasOrder && tour.step !== 'checkout'} // guide: nút sáng rõ như thật (lớp chạm của guide chặn bấm)
                    onPickTable={() => setShowTables(true)}
                    editing={editing}
                    onCancelEdit={cancelEdit}
                />
            </div>
        </div>
    )
}
