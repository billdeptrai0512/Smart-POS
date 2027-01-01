import { rpc } from './rpc'

// Cấp gói thủ công (đã đối soát sao kê) hoặc bỏ qua (đóng, không cấp).
export async function resolvePaymentIntent(intentId: string, grant: boolean) {
    return rpc('admin_resolve_payment_intent', {
        p_intent_id: intentId,
        p_grant: grant,
    })
}

// Ẩn 1 dòng "Cần chú ý" (vd 'trial_missing') — chỉ ẩn khỏi danh sách, không đụng gói/trial của chi nhánh.
export async function dismissAttention(addressId: string, reason: string) {
    await rpc('admin_dismiss_attention', { p_address_id: addressId, p_reason: reason })
}
