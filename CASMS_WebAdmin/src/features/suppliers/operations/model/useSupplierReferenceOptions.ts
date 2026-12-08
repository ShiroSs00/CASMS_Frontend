import { useEffect, useState } from 'react'
import { supplierV3Api } from '../api/supplier-v3-api'
import { formatSupplierV3Error, type SupplierReferenceOptions } from './supplier-v3'
export function useSupplierReferenceOptions() {
  const [state, setState] = useState<{ data: SupplierReferenceOptions | null; error: string | null }>({ data: null, error: null })
  useEffect(() => {
    const controller = new AbortController()
    void supplierV3Api.referenceOptions(controller.signal).then(data => {
      if (!controller.signal.aborted) setState({ data, error: null })
    }).catch((error: unknown) => {
      if (!controller.signal.aborted) setState({ data: null, error: formatSupplierV3Error(error, 'Không tải được đơn vị và chức danh. Hãy tải lại trang.') })
    })
    return () => controller.abort()
  }, [])
  return state
}
