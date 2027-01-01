import { useMemo } from 'react'
import { useAddress } from '../contexts/AddressContext'

// Kho tổng chung = 1 kho: địa chỉ đang chọn + các chi nhánh cùng nhóm (groupIds có 1 phần tử khi độc lập, rỗng khi chưa chọn địa chỉ).
export function useWarehouseGroup() {
    const { addressId, selectedAddress, siblingsByAddress } = useAddress()
    const siblings = addressId ? siblingsByAddress[addressId] : null
    // Khoá theo id: siblings đổi tham chiếu mỗi lần addresses tải lại → nơi dùng groupIds trong effect sẽ tải lại, spinner nháy.
    const siblingKey = (siblings || []).map(a => a.id).join(',')
    const groupIds = useMemo(() => addressId ? [addressId, ...(siblingKey ? siblingKey.split(',') : [])] : [], [addressId, siblingKey])
    const nameById = useMemo(() => {
        const m: Record<string, string> = {}
        if (addressId && selectedAddress) m[addressId] = selectedAddress.name
        for (const a of siblings || []) m[a.id] = a.name
        return m
    }, [addressId, selectedAddress, siblings])
    return { siblings, groupIds, nameById }
}
