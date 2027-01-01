import { supabase } from '../lib/supabaseClient'

// Gọi RPC, lỗi thì NÉM nguyên bản lỗi Supabase (caller tự hiển thị). Kết quả mặc định any: DB chưa sinh type.
// eslint-disable-next-line @typescript-eslint/no-explicit-any
export async function rpc<T = any>(fn: string, args?: Record<string, unknown>): Promise<T> {
    const { data, error } = await supabase.rpc(fn, args)
    if (error) throw error
    return data as T
}

// Chung 1 lối gọi cho các RPC không cần chờ kết quả: fire-and-forget, nuốt cả lỗi trả về lẫn
// lỗi reject (mất mạng). KHÔNG bao giờ throw, KHÔNG await, KHÔNG chặn luồng của caller.
export function fireAndForget(fn: string, args: Record<string, unknown>, logPrefix: string) {
    try {
        supabase.rpc(fn, args).then(
            ({ error }) => { if (error) console.warn(`[${logPrefix}] ${fn} failed:`, error.message) },
            (err) => console.warn(`[${logPrefix}] ${fn} rejected:`, err),
        )
    } catch (err) {
        console.warn(`[${logPrefix}] ${fn} threw:`, err)
    }
}
