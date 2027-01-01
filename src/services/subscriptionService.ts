import { supabase } from '../lib/supabaseClient'
import { rpc } from './rpc'
import type { Row, UUID } from '../types/domain'

// Gói, quà làm đủ nhiệm vụ và thưởng giới thiệu, phía chủ quán (phía admin: adminService). Mọi hàm ném lỗi Supabase nguyên bản.

// Quà làm đủ nhiệm vụ của quán mới (20261214, 20261219, 20261222).
export const fetchSetupGiftStatus = (addressId: UUID) => rpc('setup_gift_status', { p_address_id: addressId })
export const claimSetupGift = (addressId: UUID) => rpc('claim_setup_gift', { p_address_id: addressId })
export const reopenSetupGift = (addressId: UUID) => rpc('restart_setup_gift', { p_address_id: addressId })

// Trả 1 tháng bằng số dư quà / thưởng giới thiệu → hạn mới 'YYYY-MM-DD'.
export const redeemSetupGift = (addressId: UUID) => rpc<string>('use_setup_gift', { p_address_id: addressId })
export const redeemReferralReward = (addressId: UUID) => rpc<string>('use_referral_reward', { p_address_id: addressId })

// Các gói còn hạn của địa chỉ: [{ tier, valid_to }].
export async function fetchEntitlement(addressId: UUID): Promise<Row[]> {
    const data = await rpc('get_address_entitlement', { p_address_id: addressId })
    return Array.isArray(data) ? data : data ? [data] : []
}

// null = không đọc được intent này.
export async function fetchPaymentStatus(reference: string): Promise<string | null> {
    const { data, error } = await supabase.from('payment_intents').select('status').eq('reference', reference).maybeSingle()
    if (error) throw error
    return data?.status ?? null
}
