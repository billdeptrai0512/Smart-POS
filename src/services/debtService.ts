import { supabase } from '../lib/supabaseClient'
import * as localRepo from './localRepository'
import { fetchAllPages } from './fetchAllPages'
import type { Row, UUID } from '../types/domain'

export interface UnpaidInvoice { id: string; address_id: UUID; ingredient: string; amount: number; owing: number; created_at: string; entry: Row /* dòng expense gốc, cho modal sửa phiếu */ }

// Các đợt nhập còn nợ, cũ nhất trước. Bỏ phiếu huỷ và phiếu hiệu chỉnh tồn.
export function unpaidInvoices(expenses: Row[]): UnpaidInvoice[] {
    return expenses
        .filter(e => e.metadata?.ingredient && !e.metadata.cancelled && !e.metadata.adjustment)
        .map(e => ({
            id: e.id, address_id: e.address_id, ingredient: e.metadata.ingredient, created_at: e.created_at, amount: e.amount || 0, entry: e,
            owing: (e.amount || 0) - (e.payments || []).reduce((s: number, p: Row) => s + (p.amount || 0), 0),
        }))
        .filter(i => i.owing > 0)
        .sort((a, b) => a.created_at.localeCompare(b.created_at))
}

// Mọi thời gian, mọi địa chỉ trong nhóm kho tổng chung.
export async function fetchUnpaidInvoices(addressIds: UUID[]): Promise<UnpaidInvoice[]> {
    if (localRepo.isGuest()) {
        const id = addressIds[0] // guest không có nhóm kho tổng
        const payments = localRepo.fetchAllLocalExpensePayments(id)
        return unpaidInvoices(localRepo.fetchAllLocalExpenses(id).filter((e: Row) => e.is_refill)
            .map((e: Row) => ({ ...e, payments: payments.filter((p: Row) => p.expense_id === e.id) })))
    }
    if (!addressIds.length) return []
    try {
        // DB lọc sẵn phiếu còn nợ (migration 20261203), trả tổng đã trả ở cột `paid`.
        const rows = await fetchAllPages((from, to) => supabase.rpc('get_unpaid_restocks', { p_address_ids: addressIds }).range(from, to))
        return unpaidInvoices(rows.map(r => ({ ...r, amount: Number(r.amount), payments: [{ amount: Number(r.paid) }] })))
    } catch (err) {
        // 42883 / PGRST202 = hàm chưa có (migration chưa apply) → tải mọi phiếu rồi lọc ở JS. Lỗi khác thì báo thật.
        const code = (err as { code?: string }).code
        if (code !== '42883' && code !== 'PGRST202') throw err
    }
    // Modal sửa phiếu cần đủ giảm giá / chi phí / hình thức — thiếu thì lưu sẽ ghi đè thành 0.
    const expenses = await fetchAllPages((from, to) => supabase
        .from('expenses')
        .select<string, Row>('id, address_id, amount, created_at, metadata, discount_amount, extra_cost, payment_method, expense_payments(amount)')
        .in('address_id', addressIds).eq('is_refill', true)
        .order('created_at').order('id').range(from, to))
    return unpaidInvoices(expenses.map(e => ({ ...e, payments: e.expense_payments })))
}
