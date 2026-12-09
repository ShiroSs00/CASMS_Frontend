import { useEffect, useLayoutEffect, useMemo, useRef, useState, type FormEvent } from 'react'
import { ApiError } from '@/shared/api'
import { useSessionAccess } from '@/shared/auth'
import { Badge, Button, Empty, Field, Modal, Notice, Panel } from '@/shared/ui'
import {
  createOptionalInsuranceAddon,
  getEligibleInsuranceSuppliers,
  getInsurance,
  getInsurancePlanOptions,
  listOptionalInsuranceAddons,
  notifyFinanceInboxChanged,
  retireOptionalInsuranceAddon,
  updateOptionalInsuranceAddon,
  type OptionalInsuranceAddon,
} from '../api/insurance-api'
import { useInsurancePlanOptions } from '../hooks/useInsurancePlanOptions'
import { insurancePlanReviewKey } from '../model/insurance-plan-options'
import { clearInsurancePending, persistInsurancePending, readInsurancePending } from '../model/insurance-pending'
import {
  canEditOrRetireOptionalAddon,
  canRetireOptionalAddon,
  canUpdateOptionalAddon,
  formatInsuranceBlockerLabel,
  reconcileOptionalAddonIntent,
  resolveVerifiedCruiseWindow,
  validateCoveragePeriod,
  validateOptionalAddonDraft,
  type InsuranceView,
  type OptionalAddonDraftInput,
  type OptionalAddonMutationIntent,
  type OptionalAddonValidationErrors,
} from '../model/insurance-contract'
import {
  classifyInsuranceError,
  formatInsuranceDateTime24h,
  formatVndDecimalDisplay,
  isoOffsetDateTimeToVnLocal,
  localDateTimeToVnOffset,
  releaseCruiseInsuranceMutationLock,
  tryAcquireCruiseInsuranceMutationLock,
  type InsuranceSupplierOption,
} from '../model/finance-insurance-workflow'
import { InsurancePlanSelector } from './InsurancePlanSelector'
import { VietnameseDateTimeField } from './VietnameseDateTimeField'
import styles from './FinanceInsurance.module.css'

const ADDON_ERROR_FIELD_IDS: readonly [keyof OptionalAddonValidationErrors, string][] = [
  ['supplierId', 'addon-supplier'],
  ['planCode', 'addon-plan-code'],
  ['premiumPerPersonDayVnd', 'addon-premium'],
  ['sumInsuredVnd', 'addon-sum'],
  ['validFrom', 'addon-valid-from-date'],
  ['validTo', 'addon-valid-to-date'],
  ['policyReference', 'addon-policy-ref'],
  ['coverageTerms', 'addon-terms'],
  ['exclusions', 'addon-exclusions'],
]

function focusFirstInvalidAddonField(errors: OptionalAddonValidationErrors) {
  for (const [key, domId] of ADDON_ERROR_FIELD_IDS) {
    if (errors[key]) {
      const el = document.getElementById(domId)
      if (el) {
        el.scrollIntoView({ behavior: 'smooth', block: 'center' })
        el.focus()
      }
      return
    }
  }
}

const addonStatusLabels: Record<string, { label: string; tone: 'success' | 'neutral' | 'info' }> = {
  CONFIRMED: { label: 'Đang áp dụng', tone: 'success' },
  SUPERSEDED: { label: 'Đã thay thế / Ngừng bán', tone: 'neutral' },
  ACTIVE: { label: 'Đang áp dụng', tone: 'success' },
}

type ModalMode =
  | { readonly kind: 'closed' }
  | { readonly kind: 'create' }
  | { readonly kind: 'edit'; readonly target: OptionalInsuranceAddon }
  | { readonly kind: 'retire'; readonly target: OptionalInsuranceAddon }

export function FinanceOptionalInsuranceAddons({
  cruiseId,
  baseline,
  baselineFresh,
  contractAvailable,
  canCreateOptionalAddon,
  optionalAddonBlockers,
  cruiseWindow,
  supplierSourceFresh,
  addons,
  suppliers,
  disabled,
  disabledReason,
  onReload,
  onMutationLockChange,
}: {
  cruiseId: string
  baseline: InsuranceView | null
  baselineFresh: boolean
  contractAvailable: boolean
  canCreateOptionalAddon: boolean
  optionalAddonBlockers: readonly string[]
  cruiseWindow: { readonly departureAt: string; readonly returnAt: string } | null
  supplierSourceFresh: boolean
  addons: readonly OptionalInsuranceAddon[]
  suppliers: InsuranceSupplierOption[]
  disabled: boolean
  disabledReason?: string
  onReload: () => void
  onMutationLockChange?: (locked: boolean) => void
}) {
  const access = useSessionAccess()
  const [modalMode, setModalMode] = useState<ModalMode>({ kind: 'closed' })
  const [supplierId, setSupplierId] = useState('')
  const [planCode, setPlanCode] = useState('')
  const [validFromLocal, setValidFromLocal] = useState('')
  const [validToLocal, setValidToLocal] = useState('')
  const [policyReference, setPolicyReference] = useState('')
  const [fieldErrors, setFieldErrors] = useState<OptionalAddonValidationErrors>({})
  const [saving, setSaving] = useState(false)
  const [reconciling, setReconciling] = useState(false)
  const [formError, setFormError] = useState('')
  const [pendingIntent, setPendingIntent] = useState<OptionalAddonMutationIntent | null>(() => {
    const p = readInsurancePending(`${access.userId ?? ''}:${cruiseId}`)
    return p?.kind === 'optional' ? p.intent : null
  })
  const [pendingMessage, setPendingMessage] = useState(
    'Yêu cầu bảo hiểm trước chưa được đối chiếu. Hãy đọc lại dữ liệu máy chủ.',
  )
  const [feedback, setFeedback] = useState('')
  const activeScope = `${access.userId ?? ''}:${cruiseId}`
  const activeScopeRef = useRef(activeScope)
  useLayoutEffect(() => {
    activeScopeRef.current = activeScope
  }, [activeScope])

  useEffect(() => {
    onMutationLockChange?.(saving || Boolean(pendingIntent))
    return () => {
      onMutationLockChange?.(false)
    }
  }, [onMutationLockChange, pendingIntent, saving])

  const supplierNameById = useMemo(
    () => new Map(suppliers.map(s => [s.supplierId, s.name])),
    [suppliers],
  )
  const eligibleSupplierIds = useMemo(
    () => new Set(suppliers.map(s => s.supplierId)),
    [suppliers],
  )

  const activeAddons = useMemo(() => addons.filter(a => a.status === 'CONFIRMED'), [addons])
  const historicalAddons = useMemo(() => addons.filter(a => a.status !== 'CONFIRMED'), [addons])
  const isFinance = access.status === 'ready' && access.roles.includes('FINANCE_OFFICER')
  const actionsLocked = disabled || !isFinance || !baselineFresh || saving || Boolean(pendingIntent)
  const baselineReady = Boolean(
    baselineFresh
    && baseline?.current
    && baseline.detailComplete
    && baseline.status === 'CONFIRMED'
    && Boolean(baseline.riskLevel),
  )
  const canSelectPlan = Boolean(
    !actionsLocked
    && contractAvailable
    && baselineReady
    && cruiseWindow !== null
    && supplierSourceFresh
    && access.canDo('SUPPLIER_READ'),
  )
  const canCreate = Boolean(canSelectPlan && canCreateOptionalAddon && suppliers.length > 0)
  const baselineContext = `${baseline?.programFingerprint ?? ''}:${baseline?.selectionId ?? ''}:${baseline?.revision ?? ''}`
  const planQuery = useInsurancePlanOptions(
    cruiseId,
    supplierId,
    'OPTIONAL_ADDON',
    baseline?.riskLevel ?? '',
    baselineContext,
    Boolean(canSelectPlan && eligibleSupplierIds.has(supplierId)),
  )
  const [reviewedPlan, setReviewedPlan] = useState<{ key: string; context: string } | null>(null)
  const selectedPlan =
    planQuery.options.find(
      p =>
        p.planCode === planCode
        && insurancePlanReviewKey(p) === reviewedPlan?.key
        && reviewedPlan.context === planQuery.contextKey,
    ) ?? null

  function openCreateModal() {
    if (!canCreate || readInsurancePending(activeScope)) return
    setFormError('')
    setFieldErrors({})
    setFeedback('')
    setSupplierId('')
    setPlanCode('')
    setReviewedPlan(null)
    setValidFromLocal('')
    setValidToLocal('')
    setPolicyReference('')
    setModalMode({ kind: 'create' })
  }

  function openEditModal(addon: OptionalInsuranceAddon) {
    if (!canSelectPlan || !canUpdateOptionalAddon(addon) || readInsurancePending(activeScope)) return
    setFormError('')
    setFieldErrors({})
    setFeedback('')
    setSupplierId(eligibleSupplierIds.has(addon.supplierId) ? addon.supplierId : '')
    setPlanCode('')
    setReviewedPlan(null)
    setValidFromLocal(isoOffsetDateTimeToVnLocal(addon.validFrom))
    setValidToLocal(isoOffsetDateTimeToVnLocal(addon.validTo))
    setPolicyReference(addon.policyReference)
    setModalMode({ kind: 'edit', target: addon })
  }

  function openRetireModal(addon: OptionalInsuranceAddon) {
    // Retire is authorized strictly by addon.canRetire === true; never gated by canSelectPlan / baselineReady / SUPPLIER_READ.
    if (actionsLocked || !canRetireOptionalAddon(addon) || readInsurancePending(activeScope)) return
    setFormError('')
    setFeedback('')
    setModalMode({ kind: 'retire', target: addon })
  }

  function closeModal() {
    if (saving || reconciling) return
    setModalMode({ kind: 'closed' })
  }

  async function handleFormSubmit(event: FormEvent) {
    event.preventDefault()
    if (modalMode.kind !== 'create' && modalMode.kind !== 'edit') return
    if (!canSelectPlan || !selectedPlan || !cruiseWindow || readInsurancePending(activeScope)) return
    if (modalMode.kind === 'create' && !canCreate) return
    if (modalMode.kind === 'edit' && !canUpdateOptionalAddon(modalMode.target)) return

    const draftInput: OptionalAddonDraftInput = {
      supplierId: supplierId.trim(),
      planCode: selectedPlan.planCode,
      expectedPlanRevision: selectedPlan.revision,
      premiumPerPersonDayVnd: selectedPlan.premiumPerPersonDayVnd,
      sumInsuredVnd: selectedPlan.targetSumInsuredVnd,
      validFrom: localDateTimeToVnOffset(validFromLocal),
      validTo: localDateTimeToVnOffset(validToLocal),
      policyReference: policyReference.trim(),
      coverageTerms: selectedPlan.coverageNote,
      exclusions: selectedPlan.exclusions,
    }

    const errors = validateOptionalAddonDraft(draftInput, eligibleSupplierIds, cruiseWindow, {
      requireCruiseWindow: true,
    })
    if (
      !errors.planCode
      && activeAddons.some(
        a =>
          a.planCode.toUpperCase() === draftInput.planCode.toUpperCase()
          && (modalMode.kind !== 'edit' || a.selectionId !== modalMode.target.selectionId),
      )
    ) {
      errors.planCode = `Mã gói ${draftInput.planCode} đang áp dụng trên chuyến này.`
    }
    setFieldErrors(errors)
    if (Object.keys(errors).length > 0) {
      focusFirstInvalidAddonField(errors)
      return
    }

    const supplierName = supplierNameById.get(draftInput.supplierId) ?? 'Nhà bảo hiểm'
    let intent: Exclude<OptionalAddonMutationIntent, { kind: 'retire' }> =
      modalMode.kind === 'create'
        ? {
            kind: 'create',
            actorId: access.userId ?? '',
            cruiseId,
            beforeSelectionIds: addons.map(a => a.selectionId),
            input: draftInput,
            supplierName,
          }
        : {
            kind: 'update',
            beforeSelectionIds: addons.map(a => a.selectionId),
            actorId: access.userId ?? '',
            cruiseId,
            targetSelectionId: modalMode.target.selectionId,
            expectedRevision: modalMode.target.revision,
            input: draftInput,
            supplierName,
          }

    const scopeAtStart = activeScopeRef.current
    if (!tryAcquireCruiseInsuranceMutationLock(scopeAtStart)) return
    setSaving(true)
    setFormError('')
    setFeedback('')
    let sent = false
    let mutationConfirmed = false
    try {
      const guardIntent = intent
      const [latest, options, suppliersNow, rows] = await Promise.all([
        getInsurance(cruiseId),
        getInsurancePlanOptions(cruiseId, intent.input.supplierId, 'OPTIONAL_ADDON', baseline!.riskLevel!),
        getEligibleInsuranceSuppliers(),
        listOptionalInsuranceAddons(cruiseId),
      ])
      const plan = options.find(p => p.planCode === guardIntent.input.planCode)
      const latestWindow = latest.context?.cruiseId === cruiseId ? resolveVerifiedCruiseWindow(latest.context) : null
      const latestCoverageErrors = latestWindow
        ? validateCoveragePeriod(guardIntent.input.validFrom, guardIntent.input.validTo, latestWindow, {
            requireCruiseWindow: true,
          })
        : { validFrom: 'invalid' }
      const targetRow =
        guardIntent.kind === 'update'
          ? rows.find(
              a =>
                a.selectionId === guardIntent.targetSelectionId
                && a.status === 'CONFIRMED'
                && a.revision === guardIntent.expectedRevision
                && canUpdateOptionalAddon(a),
            )
          : null

      const capabilityPermitted =
        guardIntent.kind === 'create'
          ? Boolean(latest.capabilities?.canCreateOptionalAddon === true)
          : Boolean(targetRow)

      if (
        activeScopeRef.current !== scopeAtStart
        || !latest.context
        || latest.context.cruiseId !== cruiseId
        || !latest.capabilities
        || !capabilityPermitted
        || !latestWindow
        || Boolean(latestCoverageErrors.validFrom || latestCoverageErrors.validTo)
        || !latest.current
        || latest.selectionId !== baseline?.selectionId
        || latest.programFingerprint !== baseline?.programFingerprint
        || latest.revision !== baseline?.revision
        || latest.riskLevel !== baseline?.riskLevel
        || !plan
        || insurancePlanReviewKey(plan) !== reviewedPlan?.key
        || !suppliersNow.some(s => s.supplierId === guardIntent.input.supplierId)
      ) {
        throw new ApiError('INSURANCE_REVIEW_CHANGED', 409, 'INSURANCE_PROGRAM_STALE')
      }
      if (
        rows.some(
          a =>
            a.status === 'CONFIRMED'
            && a.planCode === guardIntent.input.planCode
            && (guardIntent.kind === 'create' || a.selectionId !== guardIntent.targetSelectionId),
        )
      ) {
        throw new ApiError('INSURANCE_REVIEW_CHANGED', 409, 'INSURANCE_PROGRAM_STALE')
      }
      // Capture all identities immediately before the request, including other new selections.
      intent = { ...intent, beforeSelectionIds: rows.map(a => a.selectionId) }
      persistInsurancePending(scopeAtStart, { kind: 'optional', intent })
      sent = true
      if (intent.kind === 'create') {
        await createOptionalInsuranceAddon(cruiseId, intent.input)
      } else {
        await updateOptionalInsuranceAddon(cruiseId, intent.targetSelectionId, intent.expectedRevision, intent.input)
      }
      mutationConfirmed = true
      const canonicalList = await listOptionalInsuranceAddons(cruiseId)
      if (activeScopeRef.current !== scopeAtStart) return

      const reconciled = reconcileOptionalAddonIntent(intent, canonicalList)
      if (reconciled.outcome !== 'APPLIED') {
        setModalMode({ kind: 'closed' })
        setPendingIntent(intent)
        setPendingMessage(
          'Phản hồi lưu gói bảo hiểm tùy chọn chưa xác minh khớp đầy đủ với dữ liệu máy chủ. Hãy đối chiếu dữ liệu từ máy chủ trước khi thao tác tiếp.',
        )
        onReload()
        return
      }

      clearInsurancePending(scopeAtStart)
      setModalMode({ kind: 'closed' })
      setFeedback(
        intent.kind === 'create'
          ? `Đã tạo và đối chiếu gói bảo hiểm tùy chọn ${reconciled.matched?.planCode ?? intent.input.planCode}.`
          : `Đã cập nhật gói bảo hiểm tùy chọn ${reconciled.matched?.planCode ?? intent.input.planCode} (phiên bản cũ được lưu lịch sử).`,
      )
      notifyFinanceInboxChanged()
      onReload()
    } catch (cause) {
      if (activeScopeRef.current !== scopeAtStart) return
      const classified = classifyInsuranceError(cause, 'insurance')
      if (!sent || (classified.kind !== 'unknown_outcome' && !mutationConfirmed)) {
        if (sent) clearInsurancePending(scopeAtStart)
        planQuery.retry()
      }
      if (sent && (classified.kind === 'unknown_outcome' || mutationConfirmed)) {
        setModalMode({ kind: 'closed' })
        setPendingIntent(intent)
        setPendingMessage(
          mutationConfirmed
            ? 'Máy chủ đã xác nhận thay đổi; chưa đọc lại được danh sách. Hãy đối chiếu trước khi thao tác tiếp.'
            : 'Yêu cầu trước có thể vẫn đang được xử lý. Hãy đối chiếu dữ liệu từ máy chủ trước khi thực hiện thay đổi tiếp theo.',
        )
      } else {
        if (classified.kind === 'program_stale') onReload()
        setFormError(
          cause instanceof Error && cause.message === 'INSURANCE_REVIEW_CHANGED'
            ? 'Bối cảnh chuyến, quyền thao tác hoặc điều khoản đã đổi. Tải lại và chọn gói để rà soát lại.'
            : classified.message,
        )
      }
    } finally {
      releaseCruiseInsuranceMutationLock(scopeAtStart)
      setSaving(false)
    }
  }

  async function handleConfirmRetire() {
    if (
      actionsLocked
      || readInsurancePending(activeScope)
      || modalMode.kind !== 'retire'
      || !addons.some(
        a =>
          a.selectionId === modalMode.target.selectionId
          && a.revision === modalMode.target.revision
          && a.status === 'CONFIRMED'
          && canRetireOptionalAddon(a),
      )
    ) {
      return
    }
    const target = modalMode.target
    const intent: OptionalAddonMutationIntent = {
      kind: 'retire',
      actorId: access.userId ?? '',
      cruiseId,
      targetSelectionId: target.selectionId,
      expectedRevision: target.revision,
      planCode: target.planCode,
      supplierName: supplierNameById.get(target.supplierId) ?? 'Nhà bảo hiểm trước đó',
    }

    const scopeAtStart = activeScopeRef.current
    if (!tryAcquireCruiseInsuranceMutationLock(scopeAtStart)) return
    setSaving(true)
    setFormError('')
    setFeedback('')
    let sent = false
    let mutationConfirmed = false
    try {
      const rows = await listOptionalInsuranceAddons(cruiseId)
      const targetNow = rows.find(
        a =>
          a.selectionId === target.selectionId
          && a.revision === target.revision
          && a.status === 'CONFIRMED'
          && canRetireOptionalAddon(a),
      )
      if (activeScopeRef.current !== scopeAtStart || !targetNow) {
        throw new ApiError('INSURANCE_REVIEW_CHANGED', 409, 'INSURANCE_PROGRAM_STALE')
      }
      persistInsurancePending(scopeAtStart, { kind: 'optional', intent })
      sent = true
      await retireOptionalInsuranceAddon(cruiseId, intent.targetSelectionId, intent.expectedRevision)
      mutationConfirmed = true
      const canonicalList = await listOptionalInsuranceAddons(cruiseId)
      if (activeScopeRef.current !== scopeAtStart) return

      const reconciled = reconcileOptionalAddonIntent(intent, canonicalList)
      if (reconciled.outcome !== 'APPLIED') {
        setModalMode({ kind: 'closed' })
        setPendingIntent(intent)
        setPendingMessage(
          'Chưa xác minh được trạng thái ngừng bán trên máy chủ. Hãy đối chiếu dữ liệu từ máy chủ trước khi thao tác tiếp.',
        )
        onReload()
        return
      }

      setModalMode({ kind: 'closed' })
      clearInsurancePending(scopeAtStart)
      setFeedback(
        `Đã ngừng bán gói bảo hiểm tùy chọn ${intent.planCode}. Thông tin lịch sử vẫn được giữ nguyên để đối chiếu.`,
      )
      notifyFinanceInboxChanged()
      onReload()
    } catch (cause) {
      if (activeScopeRef.current !== scopeAtStart) return
      const classified = classifyInsuranceError(cause, 'insurance')
      if (!sent || (classified.kind !== 'unknown_outcome' && !mutationConfirmed)) {
        if (sent) clearInsurancePending(scopeAtStart)
      }
      if (sent && (classified.kind === 'unknown_outcome' || mutationConfirmed)) {
        setModalMode({ kind: 'closed' })
        setPendingIntent(intent)
        setPendingMessage(
          'Yêu cầu ngừng bán gói bảo hiểm tùy chọn có thể vẫn đang được xử lý. Hãy đối chiếu dữ liệu từ máy chủ trước khi thao tác tiếp.',
        )
      } else {
        if (classified.kind === 'program_stale') onReload()
        setFormError(
          cause instanceof Error && cause.message === 'INSURANCE_REVIEW_CHANGED'
            ? 'Trạng thái hoặc phiên bản gói bảo hiểm tùy chọn đã đổi trên máy chủ. Vui lòng tải lại danh sách.'
            : classified.message,
        )
      }
    } finally {
      releaseCruiseInsuranceMutationLock(scopeAtStart)
      setSaving(false)
    }
  }

  async function reconcileUncertain() {
    if (!pendingIntent || saving || reconciling) return
    const scopeAtStart = activeScopeRef.current
    if (!tryAcquireCruiseInsuranceMutationLock(scopeAtStart)) return
    setReconciling(true)
    setFormError('')
    try {
      const canonicalList = await listOptionalInsuranceAddons(cruiseId)
      if (activeScopeRef.current !== scopeAtStart) return

      const reconciled = reconcileOptionalAddonIntent(pendingIntent, canonicalList)
      if (reconciled.outcome === 'APPLIED') {
        clearInsurancePending(scopeAtStart)
        const label = pendingIntent.kind === 'retire' ? pendingIntent.planCode : pendingIntent.input.planCode
        setPendingIntent(null)
        setPendingMessage('')
        setFeedback(
          pendingIntent.kind === 'retire'
            ? `Đã đối chiếu từ máy chủ: gói bảo hiểm tùy chọn ${label} đã ngừng bán.`
            : pendingIntent.kind === 'update'
              ? `Đã đối chiếu từ máy chủ: gói bảo hiểm tùy chọn ${label} đã được cập nhật.`
              : `Đã đối chiếu từ máy chủ: gói bảo hiểm tùy chọn ${label} đã được tạo thành công.`,
        )
        notifyFinanceInboxChanged()
        onReload()
      } else if (reconciled.outcome === 'STILL_ORIGINAL') {
        onReload()
        setPendingMessage(
          'Dữ liệu máy chủ hiện vẫn giữ trạng thái cũ, nhưng chưa có bằng chứng yêu cầu trước đã kết thúc hoàn toàn. Hệ thống tiếp tục giữ khóa thao tác gói bảo hiểm tùy chọn để tránh trùng dữ liệu — hãy đối chiếu lại sau vài giây.',
        )
      } else if (reconciled.outcome === 'CONFLICT') {
        onReload()
        setPendingMessage(
          'Dữ liệu gói bảo hiểm tùy chọn trên máy chủ đã thay đổi khác với yêu cầu đã gửi. Hệ thống giữ khóa thao tác — hãy kiểm tra danh sách hiện hành và đối chiếu lại hoặc liên hệ hỗ trợ kỹ thuật.',
        )
      } else {
        setPendingMessage(
          'Chưa xác minh được danh sách gói bảo hiểm tùy chọn từ máy chủ. Hệ thống tiếp tục giữ khóa thao tác để tránh trùng dữ liệu.',
        )
      }
    } catch {
      if (activeScopeRef.current !== scopeAtStart) return
      setPendingMessage('Chưa thể đối chiếu từ máy chủ lúc này. Không tự gửi lại — vui lòng thử đối chiếu lại.')
    } finally {
      releaseCruiseInsuranceMutationLock(scopeAtStart)
      setReconciling(false)
    }
  }

  function renderAddonCard(addon: OptionalInsuranceAddon, isHistorical: boolean) {
    const statusMeta = addonStatusLabels[addon.status] ?? { label: addon.status, tone: 'info' as const }
    const supplierName = supplierNameById.get(addon.supplierId)
    const supplierHistorical = !supplierName
    const allowUpdate = !actionsLocked && !isHistorical && canSelectPlan && canUpdateOptionalAddon(addon)
    const allowRetire = !actionsLocked && !isHistorical && canRetireOptionalAddon(addon)
    const addonBlockers = (addon.blockers ?? []).map(formatInsuranceBlockerLabel)

    return (
      <article
        key={addon.selectionId}
        className={`${styles.addonCard} ${isHistorical ? styles.addonCardHistorical : ''}`}
        aria-label={`Gói bảo hiểm tùy chọn ${addon.planCode}`}
      >
        <div className={styles.addonCardHeader}>
          <div className={styles.titleGroup}>
            <strong>{addon.planCode}</strong>
            <span className={styles.subtitle}>
              {supplierName ?? 'Nhà bảo hiểm trước đó (không còn trong danh mục đủ điều kiện)'}
            </span>
          </div>
          <Badge label={statusMeta.label} tone={statusMeta.tone} />
        </div>

        <dl className={styles.addonMetrics}>
          <div className={styles.persistedMetric}>
            <dt>Phí mỗi khách/ngày</dt>
            <dd>{formatVndDecimalDisplay(addon.premiumPerPersonDayVnd)}</dd>
          </div>
          <div className={styles.persistedMetric}>
            <dt>Mức bảo hiểm</dt>
            <dd>{formatVndDecimalDisplay(addon.sumInsuredVnd)}</dd>
          </div>
          <div className={styles.persistedMetric}>
            <dt>Số chứng từ</dt>
            <dd>{addon.policyReference || '—'}</dd>
          </div>
          <div className={styles.persistedMetric}>
            <dt>Thời hạn hiệu lực</dt>
            <dd>
              {formatInsuranceDateTime24h(addon.validFrom)} – {formatInsuranceDateTime24h(addon.validTo)}
            </dd>
          </div>
        </dl>

        {supplierHistorical && !isHistorical && (
          <p className={styles.supplierMeta}>
            Nhà bảo hiểm gắn với gói này hiện không còn trong danh mục đủ điều kiện. Nếu chỉnh sửa gói, cần chọn nhà bảo
            hiểm đủ điều kiện mới.
          </p>
        )}

        {!isHistorical && addonBlockers.length > 0 && (
          <ul className={styles.blockerList} aria-label={`Giới hạn thao tác gói ${addon.planCode}`}>
            {addonBlockers.map((text, idx) => (
              <li key={`${addon.selectionId}-blocker-${idx}`}>{text}</li>
            ))}
          </ul>
        )}

        <details className={styles.persistedDetails}>
          <summary>Điều khoản và trường hợp loại trừ</summary>
          <div className={styles.persistedDetailsBody}>
            <div>
              <strong>Quyền lợi và điều khoản bảo hiểm</strong>
              <p>{addon.coverageTerms || '—'}</p>
            </div>
            <div>
              <strong>Các trường hợp loại trừ</strong>
              <p>{addon.exclusions?.trim() ? addon.exclusions : 'Không có điều khoản loại trừ riêng.'}</p>
            </div>
          </div>
        </details>

        {!isHistorical && (canEditOrRetireOptionalAddon(addon) || canRetireOptionalAddon(addon)) && (
          <div className={styles.footerActions}>
            <Button
              size="compact"
              tone="secondary"
              autoWidth
              disabled={!allowUpdate}
              onClick={() => openEditModal(addon)}
            >
              Chỉnh sửa gói
            </Button>
            <Button
              size="compact"
              tone="danger"
              autoWidth
              disabled={!allowRetire}
              onClick={() => openRetireModal(addon)}
            >
              Ngừng bán
            </Button>
          </div>
        )}
      </article>
    )
  }

  const optionalBlockerMessages = optionalAddonBlockers.map(formatInsuranceBlockerLabel)

  return (
    <Panel
      title="Gói bảo hiểm tùy chọn bổ sung"
      subtitle="Các gói bảo hiểm nâng cao để cấu hình cho chuyến. Trạng thái Đang áp dụng là trạng thái cấu hình và không tự động khẳng định chuyến đã mở bán cho hành khách."
    >
      <div className={styles.page}>
        <div className={styles.headerTop}>
          <span className={styles.subtitle}>
            Đang áp dụng: <strong>{activeAddons.length}</strong> · Lịch sử đã thay thế / ngừng bán:{' '}
            <strong>{historicalAddons.length}</strong>
          </span>
          <Button size="compact" autoWidth disabled={!canCreate} onClick={openCreateModal}>
            Thêm gói bảo hiểm tùy chọn
          </Button>
        </div>

        {!contractAvailable ? (
          <Notice title="Chưa có quyền thao tác gói bảo hiểm bổ sung từ máy chủ" tone="warning">
            Phản hồi máy chủ thiếu thông tin quyền thao tác bảo hiểm bổ sung. Danh sách bên dưới hiển thị ở chế độ chỉ
            đọc.
          </Notice>
        ) : !canCreateOptionalAddon ? (
          <Notice title="Tạm thời chưa thể thêm gói bảo hiểm tùy chọn mới" tone="warning">
            {optionalBlockerMessages.length > 0
              ? optionalBlockerMessages.join(' ')
              : 'Cần xác nhận bảo hiểm cơ sở khớp chương trình hiện hành trước khi thêm hoặc thay thế gói bổ sung. Lịch sử và thao tác ngừng bán được máy chủ cho phép vẫn hoạt động độc lập.'}
          </Notice>
        ) : null}

        {disabledReason && !pendingIntent && (
          <p className={styles.subtitle} role="status">
            {disabledReason}
          </p>
        )}

        {pendingIntent && (
          <Notice title="Chưa xác nhận được kết quả cập nhật gói bảo hiểm tùy chọn" tone="warning">
            <p>{pendingMessage}</p>
            <div className={styles.footerActions}>
              <Button
                size="compact"
                autoWidth
                onClick={() => void reconcileUncertain()}
                busy={reconciling}
                disabled={reconciling}
              >
                {reconciling ? 'Đang đối chiếu…' : 'Đối chiếu dữ liệu từ máy chủ'}
              </Button>
            </div>
          </Notice>
        )}

        {modalMode.kind === 'closed' && formError && !pendingIntent && (
          <Notice title="Chưa hoàn tất thao tác gói bảo hiểm tùy chọn" tone="error">
            {formError}
          </Notice>
        )}
        {feedback && (
          <Notice title="Đã cập nhật gói bảo hiểm tùy chọn" tone="success">
            {feedback}
          </Notice>
        )}

        {addons.length === 0 ? (
          <Empty title="Chưa có gói bảo hiểm tùy chọn">
            <p>Thêm gói bảo hiểm tùy chọn nếu chuyến cần cung cấp phương án bảo vệ nâng cao cho hành khách.</p>
          </Empty>
        ) : (
          <>
            {activeAddons.length > 0 && (
              <div className={styles.addonList}>{activeAddons.map(addon => renderAddonCard(addon, false))}</div>
            )}
            {historicalAddons.length > 0 && (
              <details className={styles.persistedDetails}>
                <summary>Lịch sử gói đã thay thế hoặc ngừng bán ({historicalAddons.length})</summary>
                <div className={styles.addonList}>{historicalAddons.map(addon => renderAddonCard(addon, true))}</div>
              </details>
            )}
          </>
        )}
      </div>

      {(modalMode.kind === 'create' || modalMode.kind === 'edit') && (
        <Modal
          title={
            modalMode.kind === 'create' ? 'Thêm gói bảo hiểm tùy chọn' : `Chỉnh sửa gói ${modalMode.target.planCode}`
          }
          wide
          busy={saving}
          onClose={closeModal}
          footer={
            <>
              <Button tone="secondary" onClick={closeModal} disabled={saving}>
                Hủy
              </Button>
              <Button
                type="submit"
                form="optional-addon-form"
                busy={saving}
                disabled={saving || !canSelectPlan || !selectedPlan}
              >
                {saving
                  ? 'Đang lưu…'
                  : modalMode.kind === 'create'
                    ? 'Tạo gói tùy chọn'
                    : 'Lưu phiên bản mới'}
              </Button>
            </>
          }
        >
          <form id="optional-addon-form" noValidate onSubmit={e => void handleFormSubmit(e)} className={styles.page}>
            {formError && (
              <Notice title="Kiểm tra thông tin gói bảo hiểm" tone="error">
                {formError}
              </Notice>
            )}
            {modalMode.kind === 'edit' && (
              <Notice title="Tạo phiên bản thay thế" tone="info">
                Khi lưu chỉnh sửa, máy chủ sẽ chuyển phiên bản hiện tại sang trạng thái đã thay thế để giữ nguyên lịch
                sử và áp dụng phiên bản mới.
              </Notice>
            )}

            <Field htmlFor="addon-supplier" label="Nhà cung cấp bảo hiểm *" error={fieldErrors.supplierId}>
              <select
                id="addon-supplier"
                required
                disabled={saving}
                aria-invalid={Boolean(fieldErrors.supplierId)}
                value={supplierId}
                onChange={e => {
                  setSupplierId(e.target.value)
                  setPlanCode('')
                  setReviewedPlan(null)
                  setFieldErrors(prev => ({ ...prev, supplierId: undefined }))
                }}
              >
                <option value="">Chọn nhà cung cấp…</option>
                {suppliers.map(s => (
                  <option key={s.supplierId} value={s.supplierId}>
                    {s.name}
                  </option>
                ))}
              </select>
            </Field>

            <InsurancePlanSelector
              id="addon-plan-code"
              query={planQuery}
              value={selectedPlan?.planCode ?? ''}
              selected={selectedPlan}
              disabled={saving}
              onSelect={plan => {
                setPlanCode(plan?.planCode ?? '')
                setReviewedPlan(plan ? { key: insurancePlanReviewKey(plan), context: planQuery.contextKey } : null)
              }}
            />

            <div className={styles.twoCol}>
              <VietnameseDateTimeField
                id="addon-valid-from"
                label="Bắt đầu hiệu lực *"
                required
                disabled={saving}
                value={validFromLocal}
                error={fieldErrors.validFrom}
                onChange={next => {
                  setValidFromLocal(next)
                  setFieldErrors(prev => ({ ...prev, validFrom: undefined }))
                }}
              />
              <VietnameseDateTimeField
                id="addon-valid-to"
                label="Kết thúc hiệu lực *"
                required
                disabled={saving}
                value={validToLocal}
                error={fieldErrors.validTo}
                onChange={next => {
                  setValidToLocal(next)
                  setFieldErrors(prev => ({ ...prev, validTo: undefined }))
                }}
              />
            </div>

            <Field
              htmlFor="addon-policy-ref"
              label="Số hợp đồng / chứng từ bảo hiểm *"
              error={fieldErrors.policyReference}
            >
              <input
                id="addon-policy-ref"
                required
                maxLength={2000}
                disabled={saving}
                aria-invalid={Boolean(fieldErrors.policyReference)}
                value={policyReference}
                onChange={e => {
                  setPolicyReference(e.target.value)
                  setFieldErrors(prev => ({ ...prev, policyReference: undefined }))
                }}
              />
            </Field>
          </form>
        </Modal>
      )}

      {modalMode.kind === 'retire' && (
        <Modal
          title="Ngừng bán gói bảo hiểm tùy chọn?"
          busy={saving}
          onClose={closeModal}
          footer={
            <>
              <Button tone="secondary" autoWidth disabled={saving} onClick={closeModal}>
                Quay lại
              </Button>
              <Button
                tone="danger"
                autoWidth
                busy={saving}
                disabled={saving}
                onClick={() => void handleConfirmRetire()}
              >
                {saving ? 'Đang xử lý…' : 'Xác nhận ngừng bán'}
              </Button>
            </>
          }
        >
          {formError && (
            <Notice title="Chưa hoàn tất ngừng bán" tone="error">
              {formError}
            </Notice>
          )}
          <dl className={styles.summaryList}>
            <div className={styles.summaryRow}>
              <dt>Mã gói</dt>
              <dd>{modalMode.target.planCode}</dd>
            </div>
            <div className={styles.summaryRow}>
              <dt>Nhà bảo hiểm</dt>
              <dd>{supplierNameById.get(modalMode.target.supplierId) ?? 'Nhà bảo hiểm trước đó'}</dd>
            </div>
            <div className={styles.summaryRow}>
              <dt>Phí mỗi khách/ngày</dt>
              <dd>{formatVndDecimalDisplay(modalMode.target.premiumPerPersonDayVnd)}</dd>
            </div>
            <div className={styles.summaryRow}>
              <dt>Mức bảo hiểm</dt>
              <dd>{formatVndDecimalDisplay(modalMode.target.sumInsuredVnd)}</dd>
            </div>
          </dl>
          <Notice title="Lưu ý lịch sử" tone="warning">
            Sau khi ngừng bán, khách đặt mới không thể chọn gói này. Quyền lợi và thông tin bảo hiểm khách đã mua được
            giữ nguyên trong lịch sử.
          </Notice>
        </Modal>
      )}
    </Panel>
  )
}
