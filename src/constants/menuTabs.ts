// Tab của 2 trang trong dashboard: Kiểm kê (/inventory/:tab) và Danh mục (/category/:tab). key = đoạn cuối URL. Tách khỏi
// MenuTabsBar.tsx vì file component chỉ được export component (react-refresh/only-export-components).
export const INGREDIENT_TABS = [
    { key: 'management', label: 'Tồn quầy' },
    { key: 'warehouse',  label: 'Tồn kho' },
]

// Trang Nguyên liệu: key = đoạn cuối URL (/inventory/stocking, /inventory/summary).
export const CATALOG_TABS = [
    { key: 'stocking', label: 'Danh sách' },
    { key: 'summary',  label: 'Công nợ' },
]

// Chương trình khuyến mãi (/category/discounts) — vào từ nút/lối tắt, không nằm trong MenuTabsBar.
export const DISCOUNT_TAB = { key: 'discounts', label: 'Chương trình khuyến mãi' }
