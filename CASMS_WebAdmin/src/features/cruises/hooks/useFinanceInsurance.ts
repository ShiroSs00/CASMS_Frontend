import { useCallback, useRef, useState } from 'react'
import { useReadQuery } from '@/shared/api'
import { useSessionAccess } from '@/shared/auth'
import {
  confirmBaselineInsurance,
  getEligibleInsuranceSuppliers,
  getInsurance,
} from '../api/insurance-api'
import {
  isValidUuid,
  reconcileInsuranceConfirmation,
  type InsuranceConfirmInput,
  type InsuranceValidationErrors,
  type InsuranceView,
} from '../model/insurance-contract'
import {
  buildInsuranceConfirmInput,
  classifyInsuranceError,
  emptyFinanceInsuranceDraft,
  validateFinanceInsuranceForm,
  type FinanceInsuranceDraft,
  type FinanceInsuranceErrorKind,
  type InsuranceSupplierOption,
} from '../model/finance-insurance-workflow'

export type FinanceInsuranceSubmitState =
  | { readonly kind: 'idle' }
  | { readonly kind: 'submitting' }
  | { readonly kind: 'confirmed'; readonly view: InsuranceView; readonly message: string }
  | { readonly kind: 'unknown'; readonly before: InsuranceView; readonly message: string }
  | { readonly kind: 'reconciled_unchanged'; readonly message: string }
  | { readonly kind: 'error'; readonly errorKind: FinanceInsuranceErrorKind; readonly message: string }

export function useFinanceInsurance(cruiseId: string) {
  const access = useSessionAccess()
  const isFinanceOfficer = access.status === 'ready' && access.roles.includes('FINANCE_OFFICER')
  const validCruiseId = isValidUuid(cruiseId)
  const canReadInsurance = isFinanceOfficer && validCruiseId
  const canReadSuppliers = isFinanceOfficer && access.canDo('SUPPLIER_READ')

  const insuranceQuery = useReadQuery<InsuranceView | null>(
    `finance-insurance:${access.userId ?? ''}:${cruiseId}:${canReadInsurance}`,
    useCallback(
      signal => (canReadInsurance ? getInsurance(cruiseId, signal) : Promise.resolve(null)),
      [canReadInsurance, cruiseId],
    ),
  )

  const supplierQuery = useReadQuery<InsuranceSupplierOption[] | null>(
    `finance-insurance-suppliers:${access.userId ?? ''}:${canReadSuppliers}`,
    useCallback(
      signal => (canReadSuppliers ? getEligibleInsuranceSuppliers(signal) : Promise.resolve(null)),
      [canReadSuppliers],
    ),
  )

  const [draft, setDraft] = useState<FinanceInsuranceDraft>(() => emptyFinanceInsuranceDraft())
  const [fieldErrors, setFieldErrors] = useState<InsuranceValidationErrors>({})
  const [submitState, setSubmitState] = useState<FinanceInsuranceSubmitState>({ kind: 'idle' })
  const [reconciling, setReconciling] = useState(false)
  const lockRef = useRef(false)

  const readError = insuranceQuery.error ? classifyInsuranceError(insuranceQuery.error) : null
  const supplierError = supplierQuery.error ? classifyInsuranceError(supplierQuery.error) : null

  const supplierSourceAvailable = Boolean(
    canReadSuppliers
    && !supplierQuery.loading
    && !supplierQuery.error
    && supplierQuery.data
    && supplierQuery.data.length > 0,
  )

  const supplierBlockedReason = !canReadSuppliers
    ? 'Tài khoản Tài chính hiện chưa được cấp quyền truy cập danh mục nhà cung cấp bảo hiểm từ máy chủ (FE03-BE-02). Chức năng chọn nhà bảo hiểm và xác nhận tạm khóa cho đến khi Backend mở nguồn dữ liệu hợp quyền.'
    : supplierError
      ? supplierError.kind === 'forbidden'
        ? 'Máy chủ từ chối quyền đọc danh mục nhà cung cấp bảo hiểm cho tài khoản hiện tại (FE03-BE-02).'
        : 'Chưa tải được danh sách nhà cung cấp bảo hiểm từ máy chủ. Vui lòng thử tải lại.'
      : !supplierQuery.loading && supplierQuery.data && supplierQuery.data.length === 0
        ? 'Hiện chưa có nhà cung cấp bảo hiểm nào đạt điều kiện hoạt động và đã xác minh trên hệ thống.'
        : ''

  const updateField = useCallback(<K extends keyof FinanceInsuranceDraft>(key: K, value: FinanceInsuranceDraft[K]) => {
    setDraft(current => ({ ...current, [key]: value }))
    setFieldErrors(current => {
      const next = { ...current }
      if (key === 'validFromLocal') delete next.validFrom
      else if (key === 'validToLocal') delete next.validTo
      else delete next[key as keyof InsuranceValidationErrors]
      return next
    })
  }, [])

  const validateBeforeConfirm = useCallback((): boolean => {
    const eligibleIds = supplierQuery.data ? new Set(supplierQuery.data.map(s => s.supplierId)) : undefined
    const errors = validateFinanceInsuranceForm(draft, insuranceQuery.data ?? null, eligibleIds)
    setFieldErrors(errors)
    return Object.keys(errors).length === 0
  }, [draft, insuranceQuery.data, supplierQuery.data])

  const submitConfirmation = useCallback(async (): Promise<boolean> => {
    const currentView = insuranceQuery.data
    if (lockRef.current || !canReadInsurance || !currentView || !supplierSourceAvailable) return false
    const eligibleIds = supplierQuery.data ? new Set(supplierQuery.data.map(s => s.supplierId)) : undefined
    const errors = validateFinanceInsuranceForm(draft, currentView, eligibleIds)
    setFieldErrors(errors)
    if (Object.keys(errors).length > 0) return false

    const payload = buildInsuranceConfirmInput(draft, currentView) as InsuranceConfirmInput
    lockRef.current = true
    setSubmitState({ kind: 'submitting' })
    try {
      const confirmed = await confirmBaselineInsurance(cruiseId, payload)
      insuranceQuery.retry()
      setSubmitState({
        kind: 'confirmed',
        view: confirmed,
        message: 'Đã ghi nhận xác nhận bảo hiểm chuyến đi từ máy chủ. Nếu chuyến đang ở bước chờ Tài chính, hệ thống chuyển hồ sơ sang Quản lý tàu.',
      })
      return true
    } catch (reason) {
      const classified = classifyInsuranceError(reason)
      if (classified.kind === 'unknown_outcome') {
        setSubmitState({
          kind: 'unknown',
          before: currentView,
          message: classified.message,
        })
      } else {
        if (classified.kind === 'program_stale') {
          // Preserve draft inputs and refresh latest server fingerprint/revision.
          insuranceQuery.retry()
        }
        setSubmitState({
          kind: 'error',
          errorKind: classified.kind,
          message: classified.message,
        })
      }
      return false
    } finally {
      lockRef.current = false
    }
  }, [canReadInsurance, cruiseId, draft, insuranceQuery, supplierQuery.data, supplierSourceAvailable])

  const reconcileUnknownOutcome = useCallback(async () => {
    if (submitState.kind !== 'unknown' || reconciling) return
    setReconciling(true)
    try {
      const latest = await getInsurance(cruiseId)
      const outcome = reconcileInsuranceConfirmation(submitState.before, latest)
      insuranceQuery.retry()
      if (outcome.kind === 'confirmed_metadata_only') {
        setSubmitState({
          kind: 'confirmed',
          view: outcome.view,
          message: 'Đã đối chiếu từ máy chủ: hệ thống đã ghi nhận phiên bản xác nhận bảo hiểm mới khớp với chương trình hiện hành.',
        })
      } else if (outcome.kind === 'unchanged') {
        setSubmitState({
          kind: 'reconciled_unchanged',
          message: 'Máy chủ chưa ghi nhận xác nhận mới cho phiên bản này. Vui lòng kiểm tra lại thông tin trước khi xác nhận lại.',
        })
      } else {
        setSubmitState({
          kind: 'error',
          errorKind: 'program_stale',
          message: 'Chương trình hoặc phiên bản bảo hiểm đã thay đổi trên máy chủ. Vui lòng rà soát lại trước khi tiếp tục.',
        })
      }
    } catch {
      setSubmitState(prev => prev.kind === 'unknown'
        ? { ...prev, message: 'Chưa thể đối chiếu trạng thái từ máy chủ lúc này. Không tự gửi lại; vui lòng thử đối chiếu lại.' }
        : prev)
    } finally {
      setReconciling(false)
    }
  }, [cruiseId, insuranceQuery, reconciling, submitState])

  return {
    access,
    isFinanceOfficer,
    validCruiseId,
    insuranceQuery,
    supplierQuery,
    readError,
    supplierSourceAvailable,
    supplierBlockedReason,
    draft,
    fieldErrors,
    submitState,
    reconciling,
    updateField,
    validateBeforeConfirm,
    submitConfirmation,
    reconcileUnknownOutcome,
    reloadAll: () => {
      insuranceQuery.retry()
      if (canReadSuppliers) supplierQuery.retry()
    },
  }
}
