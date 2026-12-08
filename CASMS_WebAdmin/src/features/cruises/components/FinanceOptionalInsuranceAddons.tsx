import { useEffect, useLayoutEffect, useMemo, useRef, useState, type FormEvent } from 'react'
import { useSessionAccess } from '@/shared/auth'
import { Badge, Button, Empty, Field, Modal, Notice, Panel } from '@/shared/ui'
import {
  createOptionalInsuranceAddon,
  listOptionalInsuranceAddons,
  retireOptionalInsuranceAddon,
  updateOptionalInsuranceAddon,
  type OptionalInsuranceAddon,
} from '../api/insurance-api'
import {
  canEditOrRetireOptionalAddon,
  reconcileOptionalAddonIntent,
  validateOptionalAddonDraft,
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
  addons,
  suppliers,
  disabled,
  disabledReason,
  onReload,
  onMutationLockChange,
}: {
  cruiseId: string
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
  const [premiumPerPersonDayVnd, setPremiumPerPersonDayVnd] = useState('')
  const [sumInsuredVnd, setSumInsuredVnd] = useState('')
  const [validFromLocal, setValidFromLocal] = useState('')
  const [validToLocal, setValidToLocal] = useState('')
  const [policyReference, setPolicyReference] = useState('')
  const [coverageTerms, setCoverageTerms] = useState('')
  const [exclusions, setExclusions] = useState('')
  const [fieldErrors, setFieldErrors] = useState<OptionalAddonValidationErrors>({})
  const [saving, setSaving] = useState(false)
  const [reconciling, setReconciling] = useState(false)
  const [formError, setFormError] = useState('')
  const [pendingIntent, setPendingIntent] = useState<OptionalAddonMutationIntent | null>(null)
  const [pendingMessage, setPendingMessage] = useState('')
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
  const actionsLocked = disabled || saving || Boolean(pendingIntent)

  function openCreateModal() {
    if (actionsLocked || suppliers.length === 0) return
    setFormError('')
    setFieldErrors({})
    setFeedback('')
    setSupplierId(suppliers[0]?.supplierId ?? '')
    setPlanCode('')
    setPremiumPerPersonDayVnd('')
    setSumInsuredVnd('')
    setValidFromLocal('')
    setValidToLocal('')
    setPolicyReference('')
    setCoverageTerms('')
    setExclusions('')
    setModalMode({ kind: 'create' })
  }

  function openEditModal(addon: OptionalInsuranceAddon) {
    if (actionsLocked || !canEditOrRetireOptionalAddon(addon)) return
    setFormError('')
    setFieldErrors({})
    setFeedback('')
    setSupplierId(eligibleSupplierIds.has(addon.supplierId) ? addon.supplierId : (suppliers[0]?.supplierId ?? ''))
    setPlanCode(addon.planCode)
    setPremiumPerPersonDayVnd(addon.premiumPerPersonDayVnd)
    setSumInsuredVnd(addon.sumInsuredVnd)
    setValidFromLocal(isoOffsetDateTimeToVnLocal(addon.validFrom))
    setValidToLocal(isoOffsetDateTimeToVnLocal(addon.validTo))
    setPolicyReference(addon.policyReference)
    setCoverageTerms(addon.coverageTerms)
    setExclusions(addon.exclusions)
    setModalMode({ kind: 'edit', target: addon })
  }

  function openRetireModal(addon: OptionalInsuranceAddon) {
    if (actionsLocked || !canEditOrRetireOptionalAddon(addon)) return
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
    if (actionsLocked || (modalMode.kind !== 'create' && modalMode.kind !== 'edit')) return

    const draftInput: OptionalAddonDraftInput = {
      supplierId: supplierId.trim(),
      planCode: planCode.trim(),
      premiumPerPersonDayVnd: premiumPerPersonDayVnd.trim(),
      sumInsuredVnd: sumInsuredVnd.trim(),
      validFrom: localDateTimeToVnOffset(validFromLocal),
      validTo: localDateTimeToVnOffset(validToLocal),
      policyReference: policyReference.trim(),
      coverageTerms: coverageTerms.trim(),
      exclusions: exclusions.trim(),
    }

    const errors = validateOptionalAddonDraft(draftInput, eligibleSupplierIds)
    if (
      modalMode.kind === 'create'
      && !errors.planCode
      && activeAddons.some(a => a.planCode.toUpperCase() === draftInput.planCode.toUpperCase())
    ) {
      errors.planCode = `Mã gói ${draftInput.planCode} đang áp dụng trên chuyến này.`
    }
    setFieldErrors(errors)
    if (Object.keys(errors).length > 0) {
      focusFirstInvalidAddonField(errors)
      return
    }

    const supplierName = supplierNameById.get(draftInput.supplierId) ?? 'Nhà bảo hiểm'
    const intent: OptionalAddonMutationIntent = modalMode.kind === 'create'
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
    try {
      if (intent.kind === 'create') {
        await createOptionalInsuranceAddon(cruiseId, intent.input)
      } else {
        await updateOptionalInsuranceAddon(cruiseId, intent.targetSelectionId, intent.expectedRevision, intent.input)
      }
      const canonicalList = await listOptionalInsuranceAddons(cruiseId)
      if (activeScopeRef.current !== scopeAtStart) return

      const reconciled = reconcileOptionalAddonIntent(intent, canonicalList)
      if (reconciled.outcome !== 'APPLIED') {
        setModalMode({ kind: 'closed' })
        setPendingIntent(intent)
        setPendingMessage('Phản hồi lưu gói bảo hiểm tùy chọn chưa xác minh khớp đầy đủ với dữ liệu máy chủ. Hãy đối chiếu dữ liệu từ máy chủ trước khi thao tác tiếp.')
        onReload()
        return
      }

      setModalMode({ kind: 'closed' })
      setFeedback(
        intent.kind === 'create'
          ? `Đã tạo và đối chiếu gói bảo hiểm tùy chọn ${reconciled.matched?.planCode ?? intent.input.planCode}.`
          : `Đã cập nhật gói bảo hiểm tùy chọn ${reconciled.matched?.planCode ?? intent.input.planCode} (phiên bản cũ được lưu lịch sử).`,
      )
      onReload()
    } catch (cause) {
      if (activeScopeRef.current !== scopeAtStart) return
      const classified = classifyInsuranceError(cause, 'insurance')
      if (classified.kind === 'unknown_outcome') {
        setModalMode({ kind: 'closed' })
        setPendingIntent(intent)
        setPendingMessage('Yêu cầu trước có thể vẫn đang được xử lý. Hãy đối chiếu dữ liệu từ máy chủ trước khi thực hiện thay đổi tiếp theo.')
      } else {
        if (classified.kind === 'program_stale') onReload()
        setFormError(classified.message)
      }
    } finally {
      releaseCruiseInsuranceMutationLock(scopeAtStart)
      setSaving(false)
    }
  }

  async function handleConfirmRetire() {
    if (actionsLocked || modalMode.kind !== 'retire') return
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
    try {
      await retireOptionalInsuranceAddon(cruiseId, intent.targetSelectionId, intent.expectedRevision)
      const canonicalList = await listOptionalInsuranceAddons(cruiseId)
      if (activeScopeRef.current !== scopeAtStart) return

      const reconciled = reconcileOptionalAddonIntent(intent, canonicalList)
      if (reconciled.outcome !== 'APPLIED') {
        setModalMode({ kind: 'closed' })
        setPendingIntent(intent)
        setPendingMessage('Chưa xác minh được trạng thái ngừng bán trên máy chủ. Hãy đối chiếu dữ liệu từ máy chủ trước khi thao tác tiếp.')
        onReload()
        return
      }

      setModalMode({ kind: 'closed' })
      setFeedback(`Đã ngừng bán gói bảo hiểm tùy chọn ${intent.planCode}. Thông tin lịch sử vẫn được giữ nguyên để đối chiếu.`)
      onReload()
    } catch (cause) {
      if (activeScopeRef.current !== scopeAtStart) return
      const classified = classifyInsuranceError(cause, 'insurance')
      if (classified.kind === 'unknown_outcome') {
        setModalMode({ kind: 'closed' })
        setPendingIntent(intent)
        setPendingMessage('Yêu cầu ngừng bán gói bảo hiểm tùy chọn có thể vẫn đang được xử lý. Hãy đối chiếu dữ liệu từ máy chủ trước khi thao tác tiếp.')
      } else {
        if (classified.kind === 'program_stale') onReload()
        setFormError(classified.message)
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
        onReload()
      } else if (reconciled.outcome === 'STILL_ORIGINAL') {
        onReload()
        setPendingMessage('Dữ liệu máy chủ hiện vẫn giữ trạng thái cũ, nhưng chưa có bằng chứng yêu cầu trước đã kết thúc hoàn toàn. Hệ thống tiếp tục giữ khóa thao tác gói bảo hiểm tùy chọn để tránh trùng dữ liệu — hãy đối chiếu lại sau vài giây.')
      } else if (reconciled.outcome === 'CONFLICT') {
        onReload()
        setPendingMessage('Dữ liệu gói bảo hiểm tùy chọn trên máy chủ đã thay đổi khác với yêu cầu đã gửi. Hệ thống giữ khóa thao tác — hãy kiểm tra danh sách hiện hành và đối chiếu lại hoặc liên hệ hỗ trợ kỹ thuật.')
      } else {
        setPendingMessage('Chưa xác minh được danh sách gói bảo hiểm tùy chọn từ máy chủ. Hệ thống tiếp tục giữ khóa thao tác để tránh trùng dữ liệu.')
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
    const canMutate = !actionsLocked && !isHistorical && canEditOrRetireOptionalAddon(addon)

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
            Nhà bảo hiểm gắn với gói này hiện không còn trong danh mục đủ điều kiện. Nếu chỉnh sửa gói, cần chọn nhà bảo hiểm đủ điều kiện mới.
          </p>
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

        {!isHistorical && canEditOrRetireOptionalAddon(addon) && (
          <div className={styles.footerActions}>
            <Button size="compact" tone="secondary" autoWidth disabled={!canMutate} onClick={() => openEditModal(addon)}>
              Chỉnh sửa gói
            </Button>
            <Button size="compact" tone="danger" autoWidth disabled={!canMutate} onClick={() => openRetireModal(addon)}>
              Ngừng bán
            </Button>
          </div>
        )}
      </article>
    )
  }

  return (
    <Panel
      title="Gói bảo hiểm tùy chọn bổ sung"
      subtitle="Các gói bảo hiểm nâng cao để cấu hình cho chuyến. Trạng thái Đang áp dụng là trạng thái cấu hình và không tự động khẳng định chuyến đã mở bán cho hành khách."
    >
      <div className={styles.page}>
        <div className={styles.headerTop}>
          <span className={styles.subtitle}>
            Đang áp dụng: <strong>{activeAddons.length}</strong> · Lịch sử đã thay thế / ngừng bán: <strong>{historicalAddons.length}</strong>
          </span>
          <Button
            size="compact"
            autoWidth
            disabled={actionsLocked || suppliers.length === 0}
            onClick={openCreateModal}
          >
            Thêm gói bảo hiểm tùy chọn
          </Button>
        </div>

        {disabledReason && !pendingIntent && (
          <p className={styles.subtitle} role="status">{disabledReason}</p>
        )}

        {pendingIntent && (
          <Notice title="Chưa xác nhận được kết quả cập nhật gói bảo hiểm tùy chọn" tone="warning">
            <p>{pendingMessage}</p>
            <div className={styles.footerActions}>
              <Button size="compact" autoWidth onClick={() => void reconcileUncertain()} busy={reconciling} disabled={reconciling}>
                {reconciling ? 'Đang đối chiếu…' : 'Đối chiếu dữ liệu từ máy chủ'}
              </Button>
            </div>
          </Notice>
        )}

        {modalMode.kind === 'closed' && formError && !pendingIntent && (
          <Notice title="Chưa hoàn tất thao tác gói bảo hiểm tùy chọn" tone="error">{formError}</Notice>
        )}
        {feedback && <Notice title="Đã cập nhật gói bảo hiểm tùy chọn" tone="success">{feedback}</Notice>}

        {addons.length === 0 ? (
          <Empty title="Chưa có gói bảo hiểm tùy chọn">
            <p>Thêm gói bảo hiểm tùy chọn nếu chuyến cần cung cấp phương án bảo vệ nâng cao cho hành khách.</p>
          </Empty>
        ) : (
          <>
            {activeAddons.length > 0 && (
              <div className={styles.addonList}>
                {activeAddons.map(addon => renderAddonCard(addon, false))}
              </div>
            )}
            {historicalAddons.length > 0 && (
              <details className={styles.persistedDetails}>
                <summary>Lịch sử gói đã thay thế hoặc ngừng bán ({historicalAddons.length})</summary>
                <div className={styles.addonList}>
                  {historicalAddons.map(addon => renderAddonCard(addon, true))}
                </div>
              </details>
            )}
          </>
        )}
      </div>

      {(modalMode.kind === 'create' || modalMode.kind === 'edit') && (
        <Modal
          title={modalMode.kind === 'create' ? 'Thêm gói bảo hiểm tùy chọn' : `Chỉnh sửa gói ${modalMode.target.planCode}`}
          wide
          busy={saving}
          onClose={closeModal}
          footer={
            <>
              <Button tone="secondary" onClick={closeModal} disabled={saving}>
                Hủy
              </Button>
              <Button type="submit" form="optional-addon-form" busy={saving} disabled={saving}>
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
            {formError && <Notice title="Kiểm tra thông tin gói bảo hiểm" tone="error">{formError}</Notice>}
            {modalMode.kind === 'edit' && (
              <Notice title="Tạo phiên bản thay thế" tone="info">
                Khi lưu chỉnh sửa, máy chủ sẽ chuyển phiên bản hiện tại sang trạng thái đã thay thế để giữ nguyên lịch sử và áp dụng phiên bản mới.
              </Notice>
            )}

            <Field htmlFor="addon-supplier" label="Nhà cung cấp bảo hiểm *" error={fieldErrors.supplierId}>
              <select
                id="addon-supplier"
                required
                disabled={saving}
                aria-invalid={Boolean(fieldErrors.supplierId)}
                value={supplierId}
                onChange={e => { setSupplierId(e.target.value); setFieldErrors(prev => ({ ...prev, supplierId: undefined })) }}
              >
                <option value="">Chọn nhà cung cấp…</option>
                {suppliers.map(s => (
                  <option key={s.supplierId} value={s.supplierId}>{s.name}</option>
                ))}
              </select>
            </Field>

            <Field htmlFor="addon-plan-code" label="Mã gói tùy chọn *" error={fieldErrors.planCode}>
              <input
                id="addon-plan-code"
                required
                maxLength={100}
                disabled={saving}
                aria-invalid={Boolean(fieldErrors.planCode)}
                placeholder="VD: ADDON-MEDICAL-PLUS"
                value={planCode}
                onChange={e => { setPlanCode(e.target.value); setFieldErrors(prev => ({ ...prev, planCode: undefined })) }}
              />
            </Field>

            <div className={styles.twoCol}>
              <Field
                htmlFor="addon-premium"
                label="Phí mỗi khách/ngày (VND) *"
                hint="Phải lớn hơn 0 (tối đa 4 chữ số thập phân)."
                error={fieldErrors.premiumPerPersonDayVnd}
              >
                <input
                  id="addon-premium"
                  required
                  inputMode="decimal"
                  disabled={saving}
                  aria-invalid={Boolean(fieldErrors.premiumPerPersonDayVnd)}
                  placeholder="VD: 50000"
                  value={premiumPerPersonDayVnd}
                  onChange={e => { setPremiumPerPersonDayVnd(e.target.value); setFieldErrors(prev => ({ ...prev, premiumPerPersonDayVnd: undefined })) }}
                />
              </Field>

              <Field
                htmlFor="addon-sum"
                label="Số tiền bảo hiểm (VND) *"
                hint="Phải lớn hơn 0."
                error={fieldErrors.sumInsuredVnd}
              >
                <input
                  id="addon-sum"
                  required
                  inputMode="decimal"
                  disabled={saving}
                  aria-invalid={Boolean(fieldErrors.sumInsuredVnd)}
                  placeholder="VD: 500000000"
                  value={sumInsuredVnd}
                  onChange={e => { setSumInsuredVnd(e.target.value); setFieldErrors(prev => ({ ...prev, sumInsuredVnd: undefined })) }}
                />
              </Field>
            </div>

            <div className={styles.twoCol}>
              <VietnameseDateTimeField
                id="addon-valid-from"
                label="Bắt đầu hiệu lực *"
                required
                disabled={saving}
                value={validFromLocal}
                error={fieldErrors.validFrom}
                onChange={next => { setValidFromLocal(next); setFieldErrors(prev => ({ ...prev, validFrom: undefined })) }}
              />
              <VietnameseDateTimeField
                id="addon-valid-to"
                label="Kết thúc hiệu lực *"
                required
                disabled={saving}
                value={validToLocal}
                error={fieldErrors.validTo}
                onChange={next => { setValidToLocal(next); setFieldErrors(prev => ({ ...prev, validTo: undefined })) }}
              />
            </div>

            <Field htmlFor="addon-policy-ref" label="Số hợp đồng / chứng từ bảo hiểm *" error={fieldErrors.policyReference}>
              <input
                id="addon-policy-ref"
                required
                maxLength={2000}
                disabled={saving}
                aria-invalid={Boolean(fieldErrors.policyReference)}
                value={policyReference}
                onChange={e => { setPolicyReference(e.target.value); setFieldErrors(prev => ({ ...prev, policyReference: undefined })) }}
              />
            </Field>

            <Field htmlFor="addon-terms" label="Quyền lợi và điều khoản bảo hiểm *" error={fieldErrors.coverageTerms}>
              <textarea
                id="addon-terms"
                rows={3}
                required
                maxLength={20000}
                disabled={saving}
                aria-invalid={Boolean(fieldErrors.coverageTerms)}
                value={coverageTerms}
                onChange={e => { setCoverageTerms(e.target.value); setFieldErrors(prev => ({ ...prev, coverageTerms: undefined })) }}
              />
            </Field>

            <Field htmlFor="addon-exclusions" label="Điều khoản loại trừ" error={fieldErrors.exclusions}>
              <textarea
                id="addon-exclusions"
                rows={2}
                maxLength={20000}
                disabled={saving}
                aria-invalid={Boolean(fieldErrors.exclusions)}
                value={exclusions}
                onChange={e => { setExclusions(e.target.value); setFieldErrors(prev => ({ ...prev, exclusions: undefined })) }}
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
              <Button tone="danger" autoWidth busy={saving} disabled={saving} onClick={() => void handleConfirmRetire()}>
                {saving ? 'Đang xử lý…' : 'Xác nhận ngừng bán'}
              </Button>
            </>
          }
        >
          {formError && <Notice title="Chưa hoàn tất ngừng bán" tone="error">{formError}</Notice>}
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
            Sau khi ngừng bán, gói bảo hiểm này sẽ không còn hiển thị cho khách đặt mới nhưng vẫn được lưu trong lịch sử đối chiếu của chuyến.
          </Notice>
        </Modal>
      )}
    </Panel>
  )
}
