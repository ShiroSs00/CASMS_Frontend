import { useCallback, useLayoutEffect, useMemo, useRef, useState } from 'react'
import { useReadQuery } from '@/shared/api'
import { useSessionAccess } from '@/shared/auth'
import {
  confirmBaselineInsurance,
  getEligibleInsuranceSuppliers,
  getInsurance,
} from '../api/insurance-api'
import {
  isValidUuid,
  reconcileBaselineInsuranceIntent,
  type BaselineInsuranceIntent,
  type BaselineReconcileOutcome,
  type InsuranceValidationErrors,
  type InsuranceView,
} from '../model/insurance-contract'
import {
  buildBaselineInsuranceIntent,
  classifyInsuranceError,
  emptyFinanceInsuranceDraft,
  hydrateDraftFromInsuranceView,
  isCruiseInsuranceMutationLocked,
  releaseCruiseInsuranceMutationLock,
  tryAcquireCruiseInsuranceMutationLock,
  validateFinanceInsuranceForm,
  type FinanceInsuranceDraft,
  type FinanceInsuranceErrorKind,
  type InsuranceSupplierOption,
} from '../model/finance-insurance-workflow'

export type FinanceInsuranceSubmitState =
  | { readonly kind: 'idle' }
  | { readonly kind: 'submitting' }
  | { readonly kind: 'confirmed'; readonly view: InsuranceView; readonly message: string }
  | {
      readonly kind: 'unknown'
      readonly intent: BaselineInsuranceIntent
      readonly outcome: Exclude<BaselineReconcileOutcome, 'APPLIED'> | null
      readonly message: string
    }
  | { readonly kind: 'error'; readonly errorKind: FinanceInsuranceErrorKind; readonly message: string }

function baselineVersionKey(view: InsuranceView | null): string | null {
  if (!view) return null
  return `${view.selectionId ?? 'none'}:${view.revision}:${view.programFingerprint}`
}

export function useFinanceInsurance(cruiseId: string) {
  const access = useSessionAccess()
  const permissionsLoading = access.status !== 'ready'
  const isFinanceOfficer = access.status === 'ready' && access.roles.includes('FINANCE_OFFICER')
  const validCruiseId = isValidUuid(cruiseId)
  const canReadInsurance = isFinanceOfficer && validCruiseId
  const hasSupplierReadPermission = access.status === 'ready' && access.canDo('SUPPLIER_READ')
  const canReadSuppliers = isFinanceOfficer && hasSupplierReadPermission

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

  const [userDraft, setUserDraft] = useState<FinanceInsuranceDraft | null>(null)
  const [draftBaseKey, setDraftBaseKey] = useState<string | null>(null)
  const [fieldErrors, setFieldErrors] = useState<InsuranceValidationErrors>({})
  const [pendingConfirmIntent, setPendingConfirmIntent] = useState<BaselineInsuranceIntent | null>(null)
  const [submitState, setSubmitState] = useState<FinanceInsuranceSubmitState>({ kind: 'idle' })
  const [reconciling, setReconciling] = useState(false)
  const activeScope = `${access.userId ?? ''}:${cruiseId}`
  const activeScopeRef = useRef(activeScope)
  useLayoutEffect(() => {
    activeScopeRef.current = activeScope
  }, [activeScope])

  const currentView = insuranceQuery.data ?? null
  const currentServerKey = baselineVersionKey(currentView)
  const persistedDraft = useMemo(
    () => hydrateDraftFromInsuranceView(currentView),
    [currentView],
  )
  const draft = useMemo(
    () => userDraft ?? persistedDraft ?? emptyFinanceInsuranceDraft(),
    [persistedDraft, userDraft],
  )
  const isDirty = userDraft !== null
  const hasNewerServerBaseline = Boolean(
    isDirty && draftBaseKey !== null && currentServerKey !== null && currentServerKey !== draftBaseKey,
  )

  const readError = insuranceQuery.error ? classifyInsuranceError(insuranceQuery.error, 'insurance') : null
  const supplierError = supplierQuery.error ? classifyInsuranceError(supplierQuery.error, 'supplier') : null

  const supplierSourceFresh = Boolean(
    canReadSuppliers
    && !supplierQuery.loading
    && !supplierQuery.refreshing
    && !supplierQuery.stale
    && !supplierQuery.error
    && Array.isArray(supplierQuery.data),
  )
  const supplierSourceAvailable = Boolean(supplierSourceFresh && (supplierQuery.data?.length ?? 0) > 0)

  const eligibleSupplierIds = useMemo(
    () => (supplierSourceFresh && supplierQuery.data ? new Set(supplierQuery.data.map(s => s.supplierId)) : null),
    [supplierQuery.data, supplierSourceFresh],
  )

  const supplierStateKind:
    | 'permissions_loading'
    | 'missing_permission'
    | 'forbidden'
    | 'loading'
    | 'failed'
    | 'empty'
    | 'ready' = permissionsLoading
    ? 'permissions_loading'
    : !hasSupplierReadPermission
      ? 'missing_permission'
      : supplierQuery.loading && !supplierQuery.data
        ? 'loading'
        : supplierError
          ? supplierError.kind === 'supplier_forbidden' || supplierError.kind === 'forbidden'
            ? 'forbidden'
            : 'failed'
          : supplierSourceFresh && (supplierQuery.data?.length ?? 0) === 0
            ? 'empty'
            : 'ready'

  const supplierBlockedReason =
    supplierStateKind === 'missing_permission'
      ? 'Tài khoản hiện chưa có quyền đọc danh mục nhà bảo hiểm. Vui lòng đăng nhập lại hoặc liên hệ quản trị viên.'
      : supplierStateKind === 'forbidden'
        ? 'Máy chủ từ chối quyền đọc danh mục nhà bảo hiểm cho tài khoản hiện tại. Vui lòng đăng nhập lại hoặc liên hệ quản trị viên.'
        : supplierStateKind === 'failed'
          ? 'Chưa tải được danh sách nhà cung cấp bảo hiểm từ máy chủ. Vui lòng thử tải lại.'
          : supplierStateKind === 'empty'
            ? 'Hiện chưa có nhà cung cấp bảo hiểm nào đạt điều kiện hoạt động và đã xác minh trên hệ thống.'
            : ''

  const confirmIntentStaleReason = useMemo(() => {
    if (!pendingConfirmIntent) return null
    if (
      !currentView
      || currentView.programFingerprint !== pendingConfirmIntent.expectedFingerprint
      || currentView.revision !== pendingConfirmIntent.expectedRevision
      || currentView.selectionId !== pendingConfirmIntent.beforeSelectionId
    ) {
      return 'Chương trình hoặc phiên bản bảo hiểm đã thay đổi sau khi mở hộp thoại xác nhận. Vui lòng đóng hộp thoại và rà soát lại dữ liệu mới nhất.'
    }
    if (!supplierSourceFresh || !eligibleSupplierIds?.has(pendingConfirmIntent.supplierId)) {
      return 'Nhà cung cấp bảo hiểm đã chọn hiện không còn đủ điều kiện hoặc danh mục chưa được xác minh. Vui lòng rà soát lại.'
    }
    return null
  }, [currentView, eligibleSupplierIds, pendingConfirmIntent, supplierSourceFresh])

  const updateField = useCallback(<K extends keyof FinanceInsuranceDraft>(key: K, value: FinanceInsuranceDraft[K]) => {
    setDraftBaseKey(prev => prev ?? currentServerKey)
    setUserDraft(current => ({
      ...(current ?? persistedDraft ?? emptyFinanceInsuranceDraft()),
      [key]: value,
    }))
    setFieldErrors(current => {
      const next = { ...current }
      if (key === 'validFromLocal') delete next.validFrom
      else if (key === 'validToLocal') delete next.validTo
      else delete next[key as keyof InsuranceValidationErrors]
      return next
    })
  }, [currentServerKey, persistedDraft])

  const reloadPersistedDraft = useCallback(() => {
    setUserDraft(null)
    setDraftBaseKey(null)
    setFieldErrors({})
    setPendingConfirmIntent(null)
  }, [])

  const requestConfirmDialog = useCallback((): { ok: boolean; errors: InsuranceValidationErrors } => {
    if (
      isCruiseInsuranceMutationLocked(activeScope)
      || submitState.kind === 'unknown'
      || submitState.kind === 'submitting'
      || !canReadInsurance
      || !currentView
      || !supplierSourceAvailable
      || !eligibleSupplierIds
    ) {
      return { ok: false, errors: {} }
    }
    const errors = validateFinanceInsuranceForm(draft, currentView, eligibleSupplierIds)
    setFieldErrors(errors)
    if (Object.keys(errors).length > 0) return { ok: false, errors }

    const supplier = supplierQuery.data?.find(s => s.supplierId === draft.supplierId.trim())
    if (!supplier) {
      const nextErrors = { ...errors, supplierId: 'Nhà cung cấp đã chọn hiện không còn đủ điều kiện bảo hiểm hợp lệ.' }
      setFieldErrors(nextErrors)
      return { ok: false, errors: nextErrors }
    }
    const intent = buildBaselineInsuranceIntent({
      actorId: access.userId ?? '',
      cruiseId,
      view: currentView,
      draft,
      supplierName: supplier.name,
    })
    setPendingConfirmIntent(intent)
    return { ok: true, errors: {} }
  }, [
    access.userId,
    canReadInsurance,
    cruiseId,
    currentView,
    draft,
    eligibleSupplierIds,
    activeScope,
    submitState.kind,
    supplierQuery.data,
    supplierSourceAvailable,
  ])

  const cancelConfirmDialog = useCallback(() => {
    if (submitState.kind === 'submitting') return
    setPendingConfirmIntent(null)
  }, [submitState.kind])

  const submitConfirmation = useCallback(async (): Promise<boolean> => {
    const intent = pendingConfirmIntent
    if (
      !intent
      || submitState.kind === 'unknown'
      || !canReadInsurance
      || !currentView
      || !supplierSourceAvailable
    ) {
      return false
    }
    if (
      intent.actorId !== (access.userId ?? '')
      || intent.cruiseId !== cruiseId
      || confirmIntentStaleReason
    ) {
      setPendingConfirmIntent(null)
      setSubmitState({
        kind: 'error',
        errorKind: 'program_stale',
        message: confirmIntentStaleReason
          ?? 'Bối cảnh phiên làm việc hoặc chuyến khởi hành đã thay đổi. Vui lòng rà soát lại trước khi xác nhận.',
      })
      return false
    }

    const scopeAtStart = activeScopeRef.current
    if (!tryAcquireCruiseInsuranceMutationLock(scopeAtStart)) return false
    setSubmitState({ kind: 'submitting' })
    try {
      await confirmBaselineInsurance(cruiseId, intent, intent.beforeSelectionId)
      const canonical = await getInsurance(cruiseId)
      if (activeScopeRef.current !== scopeAtStart) return false

      const outcome = reconcileBaselineInsuranceIntent(intent, canonical)
      if (outcome !== 'APPLIED') {
        setPendingConfirmIntent(null)
        setSubmitState({
          kind: 'unknown',
          intent,
          outcome,
          message: 'Phản hồi lưu bảo hiểm chưa xác minh khớp đầy đủ với dữ liệu máy chủ. Hãy đối chiếu dữ liệu từ máy chủ trước khi thực hiện thay đổi tiếp theo.',
        })
        insuranceQuery.retry()
        return false
      }

      setPendingConfirmIntent(null)
      setUserDraft(null)
      setDraftBaseKey(null)
      setFieldErrors({})
      insuranceQuery.retry()
      setSubmitState({
        kind: 'confirmed',
        view: canonical,
        message: 'Đã xác nhận và đối chiếu đầy đủ phương án bảo hiểm cơ sở từ máy chủ.',
      })
      return true
    } catch (reason) {
      if (activeScopeRef.current !== scopeAtStart) return false
      const classified = classifyInsuranceError(reason, 'insurance')
      setPendingConfirmIntent(null)
      if (classified.kind === 'unknown_outcome') {
        setSubmitState({
          kind: 'unknown',
          intent,
          outcome: null,
          message: classified.message,
        })
      } else {
        if (classified.kind === 'program_stale') {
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
      releaseCruiseInsuranceMutationLock(scopeAtStart)
    }
  }, [
    access.userId,
    canReadInsurance,
    confirmIntentStaleReason,
    cruiseId,
    currentView,
    insuranceQuery,
    pendingConfirmIntent,
    submitState.kind,
    supplierSourceAvailable,
  ])

  const reconcileUnknownOutcome = useCallback(async () => {
    if (submitState.kind !== 'unknown' || reconciling) return
    const { intent } = submitState
    const scopeAtStart = activeScopeRef.current
    if (!tryAcquireCruiseInsuranceMutationLock(scopeAtStart)) return
    setReconciling(true)
    try {
      const latest = await getInsurance(cruiseId)
      if (activeScopeRef.current !== scopeAtStart) return

      const outcome = reconcileBaselineInsuranceIntent(intent, latest)
      if (outcome === 'APPLIED') {
        setUserDraft(null)
        setDraftBaseKey(null)
        setFieldErrors({})
        insuranceQuery.retry()
        setSubmitState({
          kind: 'confirmed',
          view: latest,
          message: 'Đã đối chiếu từ máy chủ: phương án bảo hiểm cơ sở đã được ghi nhận khớp đầy đủ thông tin đã gửi.',
        })
      } else if (outcome === 'STILL_ORIGINAL') {
        insuranceQuery.retry()
        setSubmitState({
          kind: 'unknown',
          intent,
          outcome: 'STILL_ORIGINAL',
          message: 'Dữ liệu máy chủ hiện vẫn giữ phương án trước đó, nhưng chưa có bằng chứng yêu cầu trước đã kết thúc hoàn toàn. Hệ thống tiếp tục giữ khóa thao tác lưu để tránh gửi trùng — hãy đối chiếu lại sau vài giây hoặc liên hệ hỗ trợ kỹ thuật nếu trạng thái không đổi.',
        })
      } else if (outcome === 'CONFLICT') {
        insuranceQuery.retry()
        setSubmitState({
          kind: 'unknown',
          intent,
          outcome: 'CONFLICT',
          message: 'Dữ liệu bảo hiểm hoặc chương trình trên máy chủ đã thay đổi khác với yêu cầu bạn đã gửi. Hệ thống giữ khóa thao tác lưu — hãy kiểm tra phương án hiện hành và đối chiếu lại hoặc liên hệ hỗ trợ kỹ thuật.',
        })
      } else {
        setSubmitState({
          kind: 'unknown',
          intent,
          outcome: 'UNVERIFIED',
          message: 'Chưa xác minh được đầy đủ chi tiết phương án bảo hiểm từ máy chủ. Hệ thống tiếp tục giữ khóa thao tác lưu — vui lòng đối chiếu lại sau.',
        })
      }
    } catch {
      if (activeScopeRef.current !== scopeAtStart) return
      setSubmitState(prev => prev.kind === 'unknown'
        ? {
            ...prev,
            outcome: 'UNVERIFIED',
            message: 'Chưa thể đối chiếu trạng thái từ máy chủ lúc này. Không tự gửi lại — vui lòng thử đối chiếu lại.',
          }
        : prev)
    } finally {
      releaseCruiseInsuranceMutationLock(scopeAtStart)
      setReconciling(false)
    }
  }, [cruiseId, insuranceQuery, reconciling, submitState])

  return {
    access,
    permissionsLoading,
    isFinanceOfficer,
    validCruiseId,
    insuranceQuery,
    supplierQuery,
    readError,
    supplierStateKind,
    supplierSourceFresh,
    supplierSourceAvailable,
    supplierBlockedReason,
    draft,
    isDirty,
    hasNewerServerBaseline,
    fieldErrors,
    pendingConfirmIntent,
    confirmIntentStaleReason,
    submitState,
    reconciling,
    updateField,
    reloadPersistedDraft,
    requestConfirmDialog,
    cancelConfirmDialog,
    submitConfirmation,
    reconcileUnknownOutcome,
    reloadAll: () => {
      insuranceQuery.retry()
      if (canReadSuppliers) supplierQuery.retry()
    },
  }
}
