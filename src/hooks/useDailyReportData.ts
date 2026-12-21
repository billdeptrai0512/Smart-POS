import { useState, useEffect, useMemo, useCallback } from 'react'
import { fetchDailyReportContext, fetchReportByDate, fetchReportByRange } from '../services/orderService'
import { useOnRestock } from './useOnRestock'
import { dateStringVN } from '../utils/dateVN'
import { calcRangeWithPrev } from '../utils/rangeCalc'
import { dedupeShiftClosingsByDay } from '../utils/reportStats'
import type { Row } from '../types/domain'

/**
 * useDailyReportData
 * ------------------
 * Owns all server-data state for /report and dispatches the right
 * fetcher per scope:
 *   - today              → fetchDailyReportContext
 *   - past single day    → fetchReportByDate
 *   - week/month/custom  → fetchReportByRange (with prev period for compare)
 *
 * Also owns `todayISO` (VN-local) so a tab left open across midnight detects
 * the rollover on focus and refetches with the new day.
 *
 * `setShiftClosing` is returned so save handlers (cashflow, inventory) can
 * patch the closing in place after a successful write, avoiding a round-trip
 * refetch just to update one field.
 */
export function useDailyReportData({ addressId, scope, offset, customRange, onError }: {
    addressId: string | null; scope: string; offset: number; customRange?: { startISO?: string | null; endISO?: string | null } | null
    onError?: (err: unknown, context: string) => void
}) {
    const [shiftClosing, setShiftClosing] = useState<Row | null>(null)
    const [yesterdayClosing, setYesterdayClosing] = useState<Row | null>(null)
    const [isAsyncReady, setIsAsyncReady] = useState(false)
    const [apiOrders, setApiOrders] = useState<Row[]>([])
    const [apiExpenses, setApiExpenses] = useState<Row[]>([])
    // apiPayments mirrors target_payments / today_payments — driver của refill cashflow
    // (theo paid_at). todayPayments tách riêng vì today scope không set apiExpenses.
    const [apiPayments, setApiPayments] = useState<Row[]>([])
    const [todayPayments, setTodayPayments] = useState<Row[]>([])
    const [apiShiftClosings, setApiShiftClosings] = useState<Row[]>([])
    const [prevShiftClosings, setPrevShiftClosings] = useState<Row[]>([])

    // `todayISO` is state (not per-render) so an overnight tab can detect the date
    // change on focus/visibility and trigger a refetch of shift_closing + clear stale
    // cash + inventory inputs.
    const [todayISO, setTodayISO] = useState(() => dateStringVN(new Date()))
    useEffect(() => {
        const check = () => {
            const now = dateStringVN(new Date())
            if (now !== todayISO) setTodayISO(now)
        }
        const onVis = () => { if (document.visibilityState === 'visible') check() }
        window.addEventListener('focus', check)
        document.addEventListener('visibilitychange', onVis)
        return () => {
            window.removeEventListener('focus', check)
            document.removeEventListener('visibilitychange', onVis)
        }
    }, [todayISO])

    const { start: rangeStart, end: rangeEnd, prevStart, prevEnd } = useMemo(
        () => calcRangeWithPrev(scope, offset, customRange), [scope, offset, customRange])

    const isTodayScope = scope === 'day' && offset === 0

    // `refetch` là hàm fetch THẬT (không phải bump 1 tick cho effect tự chạy lại) — trả về
    // promise chỉ resolve SAU KHI state đã cập nhật, để caller (vd handleSaveRestockEdit) await
    // xong mới báo toast/đóng modal, tránh báo "đã lưu" trước khi báo cáo thật sự làm mới.
    // silent: tải lại nền, không bật skeleton (vd nhập kho từ sheet phủ trên báo cáo).
    const refetch = useCallback((silent = false) => {
        if (!silent) setIsAsyncReady(false)
        let promise
        if (isTodayScope) {
            promise = fetchDailyReportContext(addressId)
                .then((data) => {
                    setShiftClosing(data?.shift_closing || null)
                    setYesterdayClosing(data?.yesterday_closing || null)
                    setTodayPayments(data?.target_payments || [])
                })
                .catch((error) => onError?.(error, 'Tải báo cáo hôm nay'))
        } else if (scope === 'day') {
            const targetDateStr = dateStringVN(rangeStart)
            promise = fetchReportByDate(addressId, targetDateStr)
                .then((data) => {
                    setShiftClosing(data?.shift_closing || null)
                    setYesterdayClosing(data?.yesterday_closing || null)
                    setApiOrders(data?.target_orders || [])
                    setApiExpenses(data?.target_expenses || [])
                    setApiPayments(data?.target_payments || [])
                })
                .catch((error) => onError?.(error, `Tải báo cáo ngày ${targetDateStr}`))
        } else {
            // Range scopes (week/month/custom)
            promise = fetchReportByRange(addressId, rangeStart.toISOString(), rangeEnd.toISOString(), prevStart.toISOString(), prevEnd.toISOString())
                .then((data) => {
                    // Khử trùng phiếu chốt về 1 phiếu mới nhất/ngày VN — khớp report Ngày,
                    // tránh double-count Thực thu/hao hụt ở Tuần/Tháng (xem dedupeShiftClosingsByDay).
                    const targetClosings = dedupeShiftClosingsByDay(data?.target_shift_closings || [])
                    setApiOrders(data?.target_orders || [])
                    setApiExpenses(data?.target_expenses || [])
                    setApiPayments(data?.target_payments || [])
                    setApiShiftClosings(targetClosings)
                    setPrevShiftClosings(dedupeShiftClosingsByDay(data?.prev_shift_closings || []))

                    setShiftClosing(targetClosings.at(-1) ?? null)
                })
                .catch((error) => onError?.(error, 'Tải báo cáo theo khoảng'))
        }
        return promise.finally(() => setIsAsyncReady(true))
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [addressId, scope, offset, rangeStart, rangeEnd, isTodayScope, prevStart, prevEnd])

    // todayISO in deps: a midnight rollover invalidates cached shift_closing.
    useEffect(() => {
        refetch()
    }, [refetch, todayISO])

    useOnRestock(() => refetch(true))

    return {
        todayISO,
        isTodayScope,
        refetch,
        rangeStart, rangeEnd, prevStart, prevEnd,
        shiftClosing, setShiftClosing,
        yesterdayClosing,
        apiOrders,
        // setApiExpenses: patch tại chỗ sau khi sửa/xoá 1 chi phí ở scope quá khứ
        // (list này đọc từ RPC báo cáo nên không tự cập nhật theo POSContext).
        apiExpenses, setApiExpenses,
        apiPayments,
        todayPayments,
        apiShiftClosings,
        prevShiftClosings,
        isAsyncReady,
    }
}
