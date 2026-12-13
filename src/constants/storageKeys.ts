// Centralized localStorage keys.
// Static keys are constants; dynamic keys are factory functions.

export const STORAGE_KEYS = {
    // Address / auth
    SELECTED_ADDRESS: 'pos_selected_address',
    SELECTED_ADDRESS_OBJ: 'pos_selected_address_obj', // full object → hydrate POS instantly, no network gate
    ACTIVE_USER_ID: 'pos_active_user_id',
    // Cached auth user/profile → render through the loading gate on cold start
    // without waiting for (or being logged out by) a flaky launch-time refresh.
    AUTH_USER: 'pos_auth_user',
    AUTH_PROFILE: 'pos_auth_profile',

    // POS session state
    CART: 'pos_cart',
    TABLE: 'pos_table', // bàn đang chọn — sống qua reload như CART
    EDITING: 'pos_editing', // đơn đang sửa tại chỗ (EditingOrder) — sống qua reload như CART
    CART_ADDRESS: 'pos_cart_address', // chi nhánh mà CART/TABLE đang thuộc về, xem POSContext
    CURRENT_DATE: 'pos_current_date',

    // Offline sync
    PENDING_ORDERS: 'coffee_pending_orders',
    PENDING_TABLE_CLOSES: 'coffee_pending_table_closes', // lệnh tính tiền bàn lúc mất mạng

    // UI: thẻ tổng kết Nhật ký đang thu nhỏ ('1') hay mở — nhớ theo máy
    SALES_CARD_COLLAPSED: 'sales_card_collapsed',

    // PWA
    PWA_PROMPT_DISMISSED: 'pwa_prompt_dismissed',
    PWA_INSTALLED_TRACKED: 'pwa_installed_tracked', // đã báo installed_at 1 lần, khỏi gọi lại mỗi lần mở app
}

// Per-address cache keys used by ProductContext / AddressSelectPage.
// `name` is one of: products, recipes, costs, units, configs, extras, extra_ingredients.
export const cacheKey = (addressId: string, name: string) => `cache_${name}_${addressId}`

// Shift finalization flag, scoped to (addressId, dateYYYYMMDD).
export const shiftFinalizedKey = (addressId: string, dateStr: string) =>
    `shift_finalized_${addressId}_${dateStr}`

// Lượt kiểm kho đang đếm / đã xác nhận trong ngày (WarehouseAuditTab).
export const warehouseCountKey = (addressId: string | null) => `warehouse_count_${addressId}`

// Cash closing flag, scoped to (addressId, dateYYYYMMDD).
export const cashClosedKey = (addressId: string | null, dateStr: string) =>
    `cash_closed_${addressId}_${dateStr}`

// Ingredient key-sync warning dismissal, per address.
export const keySyncDismissedKey = (addressId: string | null) => `key_sync_dismissed_${addressId}`

// Per-address list of orphan ingredient keys the user has chosen to ignore
// permanently. Filtered out of `orphan*Keys` in detectKeyMismatches.
export const orphanIgnoredKey = (addressId: string | null) => `orphan_ignored_${addressId}`
