import { useCallback, useLayoutEffect, useMemo, useRef, useState } from 'react'
import { ApiError, useReadQuery } from '@/shared/api'
import { useSessionAccess } from '@/shared/auth'
import {
  confirmBaselineInsurance,
  getEligibleInsuranceSuppliers,
  getInsurance,
  getInsurancePlanOptions,
  notifyFinanceInboxChanged,
} from '../api/insurance-api'
import { useInsurancePlanOptions } from './useInsurancePlanOptions'
import { insurancePlanReviewKey, type InsurancePlanOption } from '../model/insurance-plan-options'
import {
  clearInsurancePending,
  clearWorkflowReadbackPending,
  persistInsurancePending,
  persistWorkflowReadbackPending,
  readInsurancePending,
  readWorkflowReadbackPending,
} from '../model/insurance-pending'
import {
  isValidUuid,
  reconcileBaselineInsuranceIntent,
  resolveVerifiedCruiseWindow,
  validateCoveragePeriod,
  verifyBaselineWorkflowReadback,
  type BaselineInsuranceIntent,
  type BaselineReconcileOutcome,
  type InsuranceValidationErrors,
  type InsuranceView,
} from '../model/insurance-contract'
import {
  buildBaselineInsuranceIntent,
  classifyInsuranceError,
  contextCapabilityKey,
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
  | {
      readonly kind: 'confirmed'
      readonly view: InsuranceView
      readonly intent?: BaselineInsuranceIntent
      readonly message: string
      readonly workflowReadbackPending?: boolean
    }
  | {
      readonly kind: 'unknown'
      readonly intent: BaselineInsuranceIntent
      readonly outcome: Exclude<BaselineReconcileOutcome, 'APPLIED'> | null
      readonly message: string
    }
  | { readonly kind: 'error'; readonly errorKind: FinanceInsuranceErrorKind; readonly message: string }

function baselineVersionKey(view: InsuranceView | null): string | null {
  if (!view) return null
  return `${view.selectionId ?? 'none'}:${view.revision}:${view.programFingerprint}:${contextCapabilityKey(view)}`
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
  const [pendingContextKey, setPendingContextKey] = useState<string | null>(null)
  const [submitState, setSubmitState] = useState<FinanceInsuranceSubmitState>(() => {
    const scope = `${access.userId ?? ''}:${cruiseId}`
    const p = readInsurancePending(scope)
    if (p?.kind === 'baseline') {
      return {
        kind: 'unknown',
        intent: p.intent,
        outcome: null,
        message: 'Yêu cầu bảo hiểm trước chưa được đối chiếu. Hãy đọc lại dữ liệu máy chủ.',
      }
    }
    const rb = readWorkflowReadbackPending(scope)
    if (rb) {
      return {
        kind: 'confirmed',
        view: rb.confirmedView,
        intent: rb.intent,
        workflowReadbackPending: true,
        message: rb.message,
      }
    }
    return { kind: 'idle' }
  })
  const [reconciling, setReconciling] = useState(false)
  const activeScope = `${access.userId ?? ''}:${cruiseId}`
  const activeScopeRef = useRef(activeScope)
  useLayoutEffect(() => {
    activeScopeRef.current = activeScope
  }, [activeScope])

  const currentView = insuranceQuery.data ?? null
  const cruiseContext = currentView?.context ?? null
  const capabilities = currentView?.capabilities ?? null
  const contextCruiseMatches = Boolean(cruiseContext && cruiseContext.cruiseId === cruiseId)
  const contractAvailable = Boolean(cruiseContext && capabilities && contextCruiseMatches)
  const cruiseWindow = useMemo(
    () => (contextCruiseMatches ? resolveVerifiedCruiseWindow(cruiseContext) : null),
    [contextCruiseMatches, cruiseContext],
  )
  const canConfirmBaselineCapability = Boolean(
    contractAvailable && capabilities?.canConfirmBaseline === true,
  )
  const canCreateOptionalAddonCapability = Boolean(
    contractAvailable && capabilities?.canCreateOptionalAddon === true,
  )

  const currentServerKey = baselineVersionKey(currentView)
  const currentContextKey = contextCapabilityKey(currentView)
  const persistedDraft = useMemo(
    () => hydrateDraftFromInsuranceView(currentView),
    [currentView],
  )
  const draft = useMemo(
    () => userDraft ?? persistedDraft ?? emptyFinanceInsuranceDraft(),
    [persistedDraft, userDraft],
  )
  const planContext = `${currentView?.programFingerprint ?? ''}:${currentView?.selectionId ?? ''}:${currentView?.revision ?? ''}:${currentContextKey}`
  const planQuery = useInsurancePlanOptions(
    cruiseId,
    draft.supplierId,
    'BASELINE',
    draft.riskLevel,
    planContext,
    canReadSuppliers && !insuranceQuery.stale && !insuranceQuery.error && canConfirmBaselineCapability,
  )
  const selectedPlan =
    planQuery.options.find(
      p =>
        p.planCode === draft.planCode
        && p.revision === draft.expectedPlanRevision
        && insurancePlanReviewKey(p) === draft.reviewedPlanKey
        && draft.planContext === planQuery.contextKey,
    ) ?? null

  const selectPlan = useCallback(
    (plan: InsurancePlanOption | null) => {
      setUserDraft(current => ({
        ...(current ?? persistedDraft ?? emptyFinanceInsuranceDraft()),
        planCode: plan?.planCode ?? '',
        expectedPlanRevision: plan?.revision ?? 0,
        reviewedPlanKey: plan ? insurancePlanReviewKey(plan) : '',
        planName: plan?.nameVi ?? '',
        planContext: planQuery.contextKey,
        premiumPerPersonDayVnd: plan?.premiumPerPersonDayVnd ?? '',
        sumInsuredVnd: plan?.targetSumInsuredVnd ?? '',
        coverageTerms: plan?.coverageNote ?? '',
        exclusions: plan?.exclusions ?? '',
      }))
      setDraftBaseKey(prev => prev ?? currentServerKey)
    },
    [persistedDraft, planQuery.contextKey, currentServerKey],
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
      insuranceQuery.stale
      || insuranceQuery.error
      || !selectedPlan
      || insurancePlanReviewKey(selectedPlan) !== pendingConfirmIntent.reviewedPlanKey
    ) {
      return 'Gói bảo hiểm hoặc dữ liệu chuyến đã đổi/chưa được xác minh. Đóng hộp thoại, tải lại và rà soát điều khoản.'
    }
    if (
      !currentView
      || !contractAvailable
      || !canConfirmBaselineCapability
      || !cruiseWindow
      || currentContextKey !== pendingContextKey
    ) {
      return 'Ngữ cảnh chuyến, thời gian khởi hành – kết thúc, trạng thái quy trình hoặc quyền xác nhận đã thay đổi sau khi mở hộp thoại. Vui lòng đóng hộp thoại và rà soát lại.'
    }
    if (
      currentView.programFingerprint !== pendingConfirmIntent.expectedFingerprint
      || currentView.revision !== pendingConfirmIntent.expectedRevision
      || currentView.selectionId !== pendingConfirmIntent.beforeSelectionId
    ) {
      return 'Chương trình hoặc phiên bản bảo hiểm đã thay đổi sau khi mở hộp thoại xác nhận. Vui lòng đóng hộp thoại và rà soát lại dữ liệu mới nhất.'
    }
    const coverageErrors = validateCoveragePeriod(
      pendingConfirmIntent.validFrom,
      pendingConfirmIntent.validTo,
      cruiseWindow,
      { requireCruiseWindow: true },
    )
    if (coverageErrors.validFrom || coverageErrors.validTo) {
      return 'Thời gian chuyến đã thay đổi khiến thời hạn bảo hiểm không còn bao phủ toàn bộ chuyến. Vui lòng đóng hộp thoại và điều chỉnh lại.'
    }
    if (!supplierSourceFresh || !eligibleSupplierIds?.has(pendingConfirmIntent.supplierId)) {
      return 'Nhà cung cấp bảo hiểm đã chọn hiện không còn đủ điều kiện hoặc danh mục chưa được xác minh. Vui lòng rà soát lại.'
    }
    return null
  }, [
    canConfirmBaselineCapability,
    contractAvailable,
    cruiseWindow,
    currentContextKey,
    currentView,
    eligibleSupplierIds,
    insuranceQuery.error,
    insuranceQuery.stale,
    pendingConfirmIntent,
    pendingContextKey,
    selectedPlan,
    supplierSourceFresh,
  ])

  const updateField = useCallback(
    <K extends keyof FinanceInsuranceDraft>(key: K, value: FinanceInsuranceDraft[K]) => {
      setDraftBaseKey(prev => prev ?? currentServerKey)
      setUserDraft(current => ({
        ...(current ?? persistedDraft ?? emptyFinanceInsuranceDraft()),
        [key]: value,
        ...(['supplierId', 'riskLevel'].includes(key)
          ? {
              planCode: '',
              expectedPlanRevision: 0,
              reviewedPlanKey: '',
              planName: '',
              planContext: '',
              premiumPerPersonDayVnd: '',
              sumInsuredVnd: '',
              coverageTerms: '',
              exclusions: '',
            }
          : {}),
      }))
      setFieldErrors(current => {
        const next = { ...current }
        if (key === 'validFromLocal') delete next.validFrom
        else if (key === 'validToLocal') delete next.validTo
        else delete next[key as keyof InsuranceValidationErrors]
        return next
      })
    },
    [currentServerKey, persistedDraft],
  )

  const reloadPersistedDraft = useCallback(() => {
    setUserDraft(null)
    setDraftBaseKey(null)
    setFieldErrors({})
    setPendingConfirmIntent(null)
    setPendingContextKey(null)
  }, [])

  const requestConfirmDialog = useCallback((): { ok: boolean; errors: InsuranceValidationErrors } => {
    if (
      isCruiseInsuranceMutationLocked(activeScope)
      || submitState.kind === 'unknown'
      || submitState.kind === 'submitting'
      || !canReadInsurance
      || insuranceQuery.stale
      || Boolean(insuranceQuery.error)
      || !selectedPlan
      || !contractAvailable
      || !canConfirmBaselineCapability
      || !cruiseWindow
      || Boolean(readInsurancePending(activeScope))
      || !currentView
      || !supplierSourceAvailable
      || !eligibleSupplierIds
    ) {
      return { ok: false, errors: {} }
    }
    const errors = validateFinanceInsuranceForm(draft, currentView, eligibleSupplierIds, cruiseWindow, {
      requireCruiseWindow: true,
    })
    setFieldErrors(errors)
    if (Object.keys(errors).length > 0) return { ok: false, errors }

    const supplier = supplierQuery.data?.find(s => s.supplierId === draft.supplierId.trim())
    if (!supplier) {
      const nextErrors = {
        ...errors,
        supplierId: 'Nhà cung cấp đã chọn hiện không còn đủ điều kiện bảo hiểm hợp lệ.',
      }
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
    setPendingContextKey(currentContextKey)
    return { ok: true, errors: {} }
  }, [
    access.userId,
    activeScope,
    canConfirmBaselineCapability,
    canReadInsurance,
    contractAvailable,
    cruiseId,
    cruiseWindow,
    currentContextKey,
    currentView,
    draft,
    eligibleSupplierIds,
    insuranceQuery.error,
    insuranceQuery.stale,
    selectedPlan,
    submitState.kind,
    supplierQuery.data,
    supplierSourceAvailable,
  ])

  const cancelConfirmDialog = useCallback(() => {
    if (submitState.kind === 'submitting') return
    setPendingConfirmIntent(null)
    setPendingContextKey(null)
  }, [submitState.kind])

  const submitConfirmation = useCallback(async (): Promise<boolean> => {
    const intent = pendingConfirmIntent
    const expectedContextKey = pendingContextKey
    if (
      !intent
      || !expectedContextKey
      || submitState.kind === 'unknown'
      || !canReadInsurance
      || insuranceQuery.stale
      || Boolean(insuranceQuery.error)
      || !selectedPlan
      || !contractAvailable
      || !canConfirmBaselineCapability
      || !cruiseWindow
      || Boolean(readInsurancePending(activeScope))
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
      setPendingContextKey(null)
      setSubmitState({
        kind: 'error',
        errorKind: 'program_stale',
        message:
          confirmIntentStaleReason
          ?? 'Bối cảnh phiên làm việc hoặc chuyến khởi hành đã thay đổi. Vui lòng rà soát lại trước khi xác nhận.',
      })
      return false
    }

    const scopeAtStart = activeScopeRef.current
    if (!tryAcquireCruiseInsuranceMutationLock(scopeAtStart)) return false
    setSubmitState({ kind: 'submitting' })
    let sent = false
    let confirmedResponse: InsuranceView | null = null
    try {
      const [latest, options, suppliers] = await Promise.all([
        getInsurance(cruiseId),
        getInsurancePlanOptions(cruiseId, intent.supplierId, 'BASELINE', intent.riskLevel),
        getEligibleInsuranceSuppliers(),
      ])
      const plan = options.find(p => p.planCode === intent.planCode)
      const latestWindow = latest.context?.cruiseId === cruiseId ? resolveVerifiedCruiseWindow(latest.context) : null
      const latestCoverageErrors = latestWindow
        ? validateCoveragePeriod(intent.validFrom, intent.validTo, latestWindow, { requireCruiseWindow: true })
        : { validFrom: 'invalid' }
      const latestCanConfirm = Boolean(
        latest.context
        && latest.capabilities
        && latest.context.cruiseId === cruiseId
        && latest.capabilities.canConfirmBaseline === true,
      )
      if (
        activeScopeRef.current !== scopeAtStart
        || !latestCanConfirm
        || !latestWindow
        || Boolean(latestCoverageErrors.validFrom || latestCoverageErrors.validTo)
        || contextCapabilityKey(latest) !== expectedContextKey
        || !plan
        || insurancePlanReviewKey(plan) !== intent.reviewedPlanKey
        || latest.programFingerprint !== intent.expectedFingerprint
        || latest.revision !== intent.expectedRevision
        || latest.selectionId !== intent.beforeSelectionId
        || !suppliers.some(s => s.supplierId === intent.supplierId)
      ) {
        throw new ApiError('INSURANCE_REVIEW_CHANGED', 409, 'INSURANCE_PROGRAM_STALE')
      }

      persistInsurancePending(scopeAtStart, { kind: 'baseline', intent })
      sent = true
      confirmedResponse = await confirmBaselineInsurance(cruiseId, intent, intent.beforeSelectionId)

      // Independent GET readback to verify persisted insurance & canonical workflow transition.
      let canonical: InsuranceView | null = null
      try {
        canonical = await getInsurance(cruiseId)
      } catch {
        // PUT already succeeded and matched intent; do NOT resend PUT to fix a read failure.
        if (activeScopeRef.current !== scopeAtStart) return false
        const pendingMsg =
          'Máy chủ đã xác nhận lưu phương án bảo hiểm cơ sở, nhưng chưa đọc lại được trạng thái quy trình mới nhất. Không gửi lại yêu cầu xác nhận — vui lòng tải lại để đối chiếu trạng thái bàn giao.'
        clearInsurancePending(scopeAtStart)
        persistWorkflowReadbackPending(scopeAtStart, {
          intent,
          confirmedView: confirmedResponse,
          message: pendingMsg,
        })
        setPendingConfirmIntent(null)
        setPendingContextKey(null)
        setUserDraft(null)
        setDraftBaseKey(null)
        setFieldErrors({})
        notifyFinanceInboxChanged()
        setSubmitState({
          kind: 'confirmed',
          view: confirmedResponse,
          intent,
          workflowReadbackPending: true,
          message: pendingMsg,
        })
        return true
      }

      if (activeScopeRef.current !== scopeAtStart) return false

      const outcome = reconcileBaselineInsuranceIntent(intent, canonical)
      if (outcome !== 'APPLIED') {
        setPendingConfirmIntent(null)
        setPendingContextKey(null)
        setSubmitState({
          kind: 'unknown',
          intent,
          outcome,
          message:
            'Phản hồi lưu bảo hiểm chưa xác minh khớp đầy đủ với dữ liệu máy chủ. Hãy đối chiếu dữ liệu từ máy chủ trước khi thực hiện thay đổi tiếp theo.',
        })
        insuranceQuery.retry()
        return false
      }

      const workflowCheck = verifyBaselineWorkflowReadback(intent, canonical)
      clearInsurancePending(scopeAtStart)
      setPendingConfirmIntent(null)
      setPendingContextKey(null)
      setUserDraft(null)
      setDraftBaseKey(null)
      setFieldErrors({})
      notifyFinanceInboxChanged()
      insuranceQuery.retry()

      if (workflowCheck.kind === 'pending') {
        persistWorkflowReadbackPending(scopeAtStart, {
          intent,
          confirmedView: canonical,
          message: workflowCheck.message,
        })
        setSubmitState({
          kind: 'confirmed',
          view: canonical,
          intent,
          workflowReadbackPending: true,
          message: workflowCheck.message,
        })
        return true
      }

      clearWorkflowReadbackPending(scopeAtStart)
      setSubmitState({
        kind: 'confirmed',
        view: canonical,
        intent,
        workflowReadbackPending: false,
        message: workflowCheck.message,
      })
      return true
    } catch (reason) {
      if (activeScopeRef.current !== scopeAtStart) return false
      const classified = classifyInsuranceError(reason, 'insurance')
      const mutationConfirmed = confirmedResponse !== null
      if (!sent || (classified.kind !== 'unknown_outcome' && !mutationConfirmed)) {
        if (sent) clearInsurancePending(scopeAtStart)
        planQuery.retry()
      }
      setPendingConfirmIntent(null)
      setPendingContextKey(null)
      if (sent && (classified.kind === 'unknown_outcome' || mutationConfirmed)) {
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
          message:
            reason instanceof Error && reason.message === 'INSURANCE_REVIEW_CHANGED'
              ? 'Gói bảo hiểm, thời gian chuyến hoặc trạng thái quyền xác nhận đã đổi. Tải lại và rà soát lại trước khi xác nhận.'
              : classified.message,
        })
      }
      return false
    } finally {
      releaseCruiseInsuranceMutationLock(scopeAtStart)
    }
  }, [
    access.userId,
    activeScope,
    canConfirmBaselineCapability,
    canReadInsurance,
    confirmIntentStaleReason,
    contractAvailable,
    cruiseId,
    cruiseWindow,
    currentView,
    insuranceQuery,
    pendingConfirmIntent,
    pendingContextKey,
    planQuery,
    selectedPlan,
    submitState.kind,
    supplierSourceAvailable,
  ])

  const refreshWorkflowReadback = useCallback(async () => {
    if (submitState.kind !== 'confirmed' || !submitState.workflowReadbackPending || reconciling) return
    const scopeAtStart = activeScopeRef.current
    const intent = submitState.intent ?? readWorkflowReadbackPending(scopeAtStart)?.intent ?? null
    setReconciling(true)
    try {
      const latest = await getInsurance(cruiseId)
      if (activeScopeRef.current !== scopeAtStart) return
      notifyFinanceInboxChanged()
      insuranceQuery.retry()

      if (!intent) {
        const msg =
          'Không tìm thấy hồ sơ đối chiếu ban đầu để xác minh bàn giao tự động. Hãy kiểm tra trạng thái quy trình hiện hành trên màn hình.'
        setSubmitState({
          kind: 'confirmed',
          view: latest,
          workflowReadbackPending: true,
          message: msg,
        })
        return
      }

      const workflowCheck = verifyBaselineWorkflowReadback(intent, latest)
      if (workflowCheck.kind === 'pending') {
        persistWorkflowReadbackPending(scopeAtStart, {
          intent,
          confirmedView: latest,
          message: workflowCheck.message,
        })
        setSubmitState({
          kind: 'confirmed',
          view: latest,
          intent,
          workflowReadbackPending: true,
          message: workflowCheck.message,
        })
        return
      }

      clearWorkflowReadbackPending(scopeAtStart)
      setSubmitState({
        kind: 'confirmed',
        view: latest,
        intent,
        workflowReadbackPending: false,
        message: workflowCheck.message,
      })
    } catch {
      // Keep confirmed state with workflowReadbackPending=true; never resend PUT.
    } finally {
      setReconciling(false)
    }
  }, [cruiseId, insuranceQuery, reconciling, submitState])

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
        clearInsurancePending(scopeAtStart)
        setUserDraft(null)
        setDraftBaseKey(null)
        setFieldErrors({})
        notifyFinanceInboxChanged()
        insuranceQuery.retry()

        const workflowCheck = verifyBaselineWorkflowReadback(intent, latest)
        if (workflowCheck.kind === 'pending') {
          persistWorkflowReadbackPending(scopeAtStart, {
            intent,
            confirmedView: latest,
            message: workflowCheck.message,
          })
          setSubmitState({
            kind: 'confirmed',
            view: latest,
            intent,
            workflowReadbackPending: true,
            message: workflowCheck.message,
          })
          return
        }

        clearWorkflowReadbackPending(scopeAtStart)
        setSubmitState({
          kind: 'confirmed',
          view: latest,
          intent,
          workflowReadbackPending: false,
          message: workflowCheck.message,
        })
      } else if (outcome === 'STILL_ORIGINAL') {
        insuranceQuery.retry()
        setSubmitState({
          kind: 'unknown',
          intent,
          outcome: 'STILL_ORIGINAL',
          message:
            'Dữ liệu máy chủ hiện vẫn giữ phương án trước đó, nhưng chưa có bằng chứng yêu cầu trước đã kết thúc hoàn toàn. Hệ thống tiếp tục giữ khóa thao tác lưu để tránh gửi trùng — hãy đối chiếu lại sau vài giây hoặc liên hệ hỗ trợ kỹ thuật nếu trạng thái không đổi.',
        })
      } else if (outcome === 'CONFLICT') {
        insuranceQuery.retry()
        setSubmitState({
          kind: 'unknown',
          intent,
          outcome: 'CONFLICT',
          message:
            'Dữ liệu bảo hiểm hoặc chương trình trên máy chủ đã thay đổi khác với yêu cầu bạn đã gửi. Hệ thống giữ khóa thao tác lưu — hãy kiểm tra phương án hiện hành và đối chiếu lại hoặc liên hệ hỗ trợ kỹ thuật.',
        })
      } else {
        setSubmitState({
          kind: 'unknown',
          intent,
          outcome: 'UNVERIFIED',
          message:
            'Chưa xác minh được đầy đủ chi tiết phương án bảo hiểm từ máy chủ. Hệ thống tiếp tục giữ khóa thao tác lưu — vui lòng đối chiếu lại sau.',
        })
      }
    } catch {
      if (activeScopeRef.current !== scopeAtStart) return
      setSubmitState(prev =>
        prev.kind === 'unknown'
          ? {
              ...prev,
              outcome: 'UNVERIFIED',
              message:
                'Chưa thể đối chiếu trạng thái từ máy chủ lúc này. Không tự gửi lại — vui lòng thử đối chiếu lại.',
            }
          : prev,
      )
    } finally {
      releaseCruiseInsuranceMutationLock(scopeAtStart)
      setReconciling(false)
    }
  }, [cruiseId, insuranceQuery, reconciling, submitState])

  return {
    planQuery,
    selectedPlan,
    selectPlan,
    cruiseContext,
    capabilities,
    contractAvailable,
    cruiseWindow,
    canConfirmBaselineCapability,
    canCreateOptionalAddonCapability,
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
    refreshWorkflowReadback,
    reconcileUnknownOutcome,
    reloadAll: () => {
      insuranceQuery.retry()
      planQuery.retry()
      if (canReadSuppliers) supplierQuery.retry()
    },
  }
}
