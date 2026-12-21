import { createContext } from 'react'

/** Báo cáo gộp: tên + giá trị từng dòng (theo khoá) của mỗi chi nhánh — để dòng gộp xổ ra số từng quán. */
export const BranchSplit = createContext<{ names: string[]; values: Record<string, number>[] } | null>(null)

export const makeSplit = <T,>(branches: { name: string; data: T }[] | undefined, lineValues: (d: T) => Record<string, number>) =>
    branches ? { names: branches.map(b => b.name), values: branches.map(b => lineValues(b.data)) } : null
