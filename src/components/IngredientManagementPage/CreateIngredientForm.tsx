import { useState } from 'react'
import { SUBMIT_BTN } from '../common/ModalShell'
import { Settings2 } from 'lucide-react'
import Dropdown from '../common/Dropdown'
import MoneyInput from '../common/MoneyInput'
import FormField, { FIELD_INPUT } from '../RecipeMenuPage/FormField'
import { parseVNDInput } from '../../utils'
import { ingredientLabel } from '../../utils/ingredients'
import type { IngredientGroup } from '../../types/domain'

interface Props {
    groups: Pick<IngredientGroup, 'id' | 'name'>[] | null
    saving?: boolean
    /** Có → nút 'Quản lý' cạnh nhãn Phân loại (mở sheet quản lý nhóm). */
    onManageGroups?: () => void
    onSubmit: (name: string, unit: string, groupId: string, unitCost: number) => void
    /** Tên đang gõ trùng nguyên liệu đã có → trả key của nó (báo ngay dưới ô tên, khoá nút Tạo). */
    findExisting?: (name: string) => string | null
    /** Bấm "Xem nguyên liệu" ở dòng báo trùng → mở nguyên liệu đã có. */
    onOpenExisting?: (key: string) => void
}

// groups = null (Mẫu mặc định, chưa có bảng nhóm) → ẩn ô chọn nhóm.
// Tự giữ name/unit/groupId: modal gỡ mount sau khi tạo xong nên state tự reset; lỗi thì form còn nguyên giá trị.
export default function CreateIngredientForm({ groups, saving, onManageGroups, onSubmit, findExisting, onOpenExisting }: Props) {
    const [name, setName] = useState('')
    const [unit, setUnit] = useState('')
    const [groupId, setGroupId] = useState('')
    const [cost, setCost] = useState('')
    const existing = name.trim() ? findExisting?.(name) ?? null : null
    const canSubmit = name.trim() && !existing && !saving
    const submit = () => { if (canSubmit) onSubmit(name.trim(), unit, groupId, parseVNDInput(cost)) }

    return (
        <div className="flex flex-col gap-3">
            <div className="flex gap-2">
                <FormField label="Tên nguyên liệu" className="flex-1 min-w-0">
                    <input
                        type="text"
                        placeholder="Cà phê hạt"
                        value={name}
                        onChange={e => setName(e.target.value)}
                        aria-invalid={!!existing}
                        className={`w-full ${FIELD_INPUT} ${existing ? '!border-danger/60' : ''}`}
                    />
                </FormField>
                <FormField label="Đơn vị" className="shrink-0 w-[100px] text-right">
                    <input
                        type="text"
                        placeholder="g"
                        value={unit}
                        onChange={e => setUnit(e.target.value)}
                        onKeyDown={e => { if (e.key === 'Enter') submit() }}
                        className={`w-full text-right ${FIELD_INPUT}`}
                    />
                </FormField>
            </div>
            {existing && (
                <p className="-mt-1 text-[12px] text-danger">
                    Kho đã có "{ingredientLabel(existing)}".{' '}
                    {onOpenExisting && (
                        <button type="button" onClick={() => onOpenExisting(existing)} className="font-bold text-primary underline underline-offset-2 active:opacity-70">
                            Xem nguyên liệu
                        </button>
                    )}
                </p>
            )}
            <FormField label={`Giá vốn / ${unit.trim() || 'đơn vị'}`}>
                <MoneyInput
                    value={cost}
                    onChange={setCost}
                    onKeyDown={e => { if (e.key === 'Enter') submit() }}
                    placeholder="0"
                    className="!bg-bg"
                />
            </FormField>
            {groups && (groups.length > 0 || onManageGroups) && (
                <div className="flex flex-col gap-1.5">
                    <div className="flex items-center justify-between">
                        <span className="text-[11px] font-black uppercase tracking-widest text-text-secondary">Phân loại</span>
                        {onManageGroups && (
                            <button type="button" onClick={onManageGroups} className="flex items-center gap-1 text-[12px] font-bold text-primary active:opacity-70">
                                <Settings2 size={14} /> Quản lý
                            </button>
                        )}
                    </div>
                    <Dropdown
                        ariaLabel="Phân loại nguyên liệu"
                        value={groupId}
                        triggerLabel={groups.find(g => g.id === groupId)?.name || 'Chưa phân nhóm'}
                        onChange={setGroupId}
                        align="left"
                        className="w-full"
                        items={[{ value: '', label: 'Chưa phân nhóm' }, ...groups.map(g => ({ value: g.id, label: g.name }))]}
                        triggerClassName="w-full h-11 px-3 rounded-[12px] bg-bg border border-border/60 text-[14px]"
                    />
                </div>
            )}

            <button
                onClick={submit}
                disabled={!canSubmit}
                className={SUBMIT_BTN}
            >
                {saving ? 'Đang tạo...' : 'Tạo'}
            </button>
        </div>
    )
}
