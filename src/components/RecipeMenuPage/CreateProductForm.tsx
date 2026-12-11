import { useState } from 'react'
import { SUBMIT_BTN } from '../common/ModalShell'
import { Settings2 } from 'lucide-react'
import MoneyInput from '../common/MoneyInput'
import Dropdown from '../common/Dropdown'
import FormField, { FIELD_INPUT } from './FormField'
import FastIngredientFill, { type CustomIngredient } from '../RecipeIngredientPage/FastIngredientFill'
import { parseVNDInput, capitalizeWords } from '../../utils'

export interface DraftRecipe { ingredient: string; amount: number; unit: string; custom?: CustomIngredient } // custom: nguyên liệu mới tạo trong modal
type FillProps = Pick<Parameters<typeof FastIngredientFill>[0], 'dbIngredients' | 'getUnit' | 'categoryOf' | 'groups' | 'groupIdOf' | 'ingredientCosts'>

interface Props {
    saving?: boolean
    /** Danh mục menu (divider) để xếp món vào — rỗng → ẩn ô chọn. */
    categories?: { id: string; label: string }[]
    /** Id danh mục chọn sẵn ('' = chưa phân). */
    defaultCategory?: string
    onManageCategories: () => void
    /** Bộ chọn nguyên liệu: công thức nhập luôn trong modal, chỉ ghi DB khi bấm Tạo. */
    ingredientProps: FillProps
    onSubmit: (name: string, price: string, categoryId: string, recipe: DraftRecipe[]) => void
}

const FIELD_TRIGGER = 'w-full h-11 px-3 rounded-[12px] bg-bg border border-border/60 text-text text-[14px]'

// Tự giữ name/price: modal gỡ mount sau khi tạo xong nên state tự reset; lỗi thì form còn nguyên giá trị.
export default function CreateProductForm({ saving, categories = [], defaultCategory = '', onManageCategories, ingredientProps, onSubmit }: Props) {
    const [name, setName] = useState('')
    const [price, setPrice] = useState('')
    const [category, setCategory] = useState(defaultCategory)
    // ponytail: công thức nháp giữ local, huỷ modal là mất — không tạo món nháp trên DB (tránh món rác lọt vào POS).
    const [recipe, setRecipe] = useState<DraftRecipe[]>([])
    const canSubmit = name.trim() && parseVNDInput(price) >= 0 && !saving
    const submit = () => { if (canSubmit) onSubmit(name.trim(), price, category, recipe) }
    const setAmount = (ingredient: string, amount: number, unit: string) =>
        setRecipe(prev => prev.some(r => r.ingredient === ingredient) ? prev.map(r => r.ingredient === ingredient ? { ...r, amount } : r) : [...prev, { ingredient, amount, unit }])
    const addCustom = (c: CustomIngredient) =>
        setRecipe(prev => prev.some(r => r.ingredient === c.key) ? prev : [...prev, { ingredient: c.key, amount: 0, unit: c.unit, custom: c }])

    return (
        <div className="flex flex-col gap-3">
            <div className="flex gap-2">
                <FormField label="Tên món" className="flex-1 min-w-0">
                    <input
                        type="text"
                        autoFocus
                        autoCapitalize="words"
                        placeholder="Cà phê sữa"
                        value={name}
                        onChange={e => setName(capitalizeWords(e.target.value))}
                        className={`w-full ${FIELD_INPUT}`}
                    />
                </FormField>
                <FormField label="Giá bán" className="shrink-0 w-[30%] min-w-[120px] text-right">
                    <MoneyInput
                        value={price}
                        onChange={setPrice}
                        onKeyDown={e => { if (e.key === 'Enter') submit() }}
                        placeholder="0"
                        className="!bg-bg"
                    />
                </FormField>
            </div>

            <div className="flex flex-col gap-1.5">
                <div className="flex items-center justify-between">
                    <span className="text-[11px] font-black uppercase tracking-widest text-text-secondary">Danh mục</span>
                    <button type="button" onClick={onManageCategories} className="flex items-center gap-1 text-[12px] font-bold text-primary active:opacity-70">
                        <Settings2 size={14} /> Quản lý
                    </button>
                </div>
                <Dropdown
                    ariaLabel="Danh mục của món"
                    value={category}
                    triggerLabel={categories.find(c => c.id === category)?.label ?? 'Không thuộc danh mục'}
                    align="left"
                    up
                    className="w-full"
                    triggerClassName={FIELD_TRIGGER}
                    items={[{ value: '', label: 'Không thuộc danh mục' }, ...categories.map(c => ({ value: c.id, label: c.label }))]}
                    onChange={setCategory}
                />
            </div>

            <div className="flex flex-col gap-1.5">
                <span className="text-[11px] font-black uppercase tracking-widest text-text-secondary">Nguyên liệu</span>
                <FastIngredientFill
                    {...ingredientProps}
                    entries={recipe}
                    canEdit
                    showCost
                    addFirst
                    compact
                    onSetAmount={setAmount}
                    onRemove={k => setRecipe(prev => prev.filter(r => r.ingredient !== k))}
                    onAddCustom={addCustom}
                />
            </div>

            <button
                onClick={submit}
                disabled={!canSubmit}
                className={SUBMIT_BTN}
            >
                {saving ? 'Đang...' : 'Tạo'}
            </button>
        </div>
    )
}
