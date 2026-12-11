import { useMemo, useState, type FormEvent } from 'react'
import { Badge, Button, ButtonLink, Field, Loading, Notice, Tabs } from '@/shared/ui'
import { routes } from '@/shared/routing'
import {
  formatAsmHandoffStatusLabel,
  formatCruiseStatusLabel,
  formatInsuranceBlockerLabel,
  formatPlannedScopeLabel,
  formatWorkflowStatusLabel,
  INSURANCE_RISK_LABELS,
  resolveInsuranceReadState,
  type InsuranceRiskLevel,
  type InsuranceValidationErrors,
} from '../model/insurance-contract'
import {
  formatInsuranceDateTime24h,
  formatVndDecimalDisplay,
  resolveFinanceInsuranceBadge,
} from '../model/finance-insurance-workflow'
import { useFinanceInsurance } from '../hooks/useFinanceInsurance'
import { FinanceInsuranceConfirmDialog } from './FinanceInsuranceConfirmDialog'
import { FinanceOptionalInsuranceAddons } from './FinanceOptionalInsuranceAddons'
import { InsurancePlanSelector } from './InsurancePlanSelector'
import { VietnameseDateTimeField } from './VietnameseDateTimeField'
import styles from './FinanceInsurance.module.css'

const BASELINE_ERROR_FIELD_IDS: readonly [keyof InsuranceValidationErrors, string][] = [
  ['supplierId', 'insurance-supplier-id'],
  ['riskLevel', 'insurance-risk-level'],
  ['planCode', 'insurance-plan-code'],
  ['expectedPlanRevision', 'insurance-plan-code'],
  ['premiumPerPersonDayVnd', 'insurance-premium'],
  ['sumInsuredVnd', 'insurance-sum-insured'],
  ['validFrom', 'insurance-valid-from-date'],
  ['validTo', 'insurance-valid-to-date'],
  ['policyReference', 'insurance-policy-ref'],
  ['assessmentNote', 'insurance-assessment-note'],
  ['coverageTerms', 'insurance-coverage-terms'],
  ['exclusions', 'insurance-exclusions'],
]

function focusFirstInvalidBaselineField(errors: InsuranceValidationErrors) {
  for (const [key, domId] of BASELINE_ERROR_FIELD_IDS) {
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

type FinanceInsuranceTab = 'baseline' | 'optional'

export function FinanceInsuranceWorkspace({ cruiseId }: { cruiseId: string }) {
  const {
    planQuery,
    selectedPlan,
    selectPlan,
    cruiseContext,
    capabilities,
    contractAvailable,
    cruiseWindow,
    canConfirmBaselineCapability,
    canCreateOptionalAddonCapability,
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
    reloadAll,
  } = useFinanceInsurance(cruiseId)

  const [activeTab, setActiveTab] = useState<FinanceInsuranceTab>('baseline')
  const [supplierFilter, setSupplierFilter] = useState('')
  const [optionalMutationLocked, setOptionalMutationLocked] = useState(false)

  const view = insuranceQuery.data ?? null
  const displayView = submitState.kind === 'confirmed' ? submitState.view : view
  const displayContext = displayView?.context ?? cruiseContext
  const readState = displayView ? resolveInsuranceReadState(displayView) : null
  const activeErrorKind = readError?.kind ?? (submitState.kind === 'error' ? submitState.errorKind : null)
  const badge = resolveFinanceInsuranceBadge(displayView, activeErrorKind)

  const suppliers = useMemo(() => supplierQuery.data ?? [], [supplierQuery.data])
  const eligibleSupplierIds = useMemo(
    () => new Set(suppliers.map(s => s.supplierId)),
    [suppliers],
  )
  const filteredSuppliers = useMemo(() => {
    const q = supplierFilter.trim().toLocaleLowerCase('vi')
    if (!q) return suppliers
    return suppliers.filter(s => s.name.toLocaleLowerCase('vi').includes(q))
  }, [supplierFilter, suppliers])

  const selectedSupplier = useMemo(
    () => suppliers.find(s => s.supplierId === draft.supplierId) ?? null,
    [draft.supplierId, suppliers],
  )

  const historicalSupplierNoLongerEligible = Boolean(
    displayView?.selectionId
    && displayView.supplierId
    && supplierSourceFresh
    && !eligibleSupplierIds.has(displayView.supplierId),
  )

  const isSubmitting = submitState.kind === 'submitting'
  const isUnknownOutcome = submitState.kind === 'unknown'
  const isProgramNotReady = activeErrorKind === 'program_not_ready'
  const isForbidden = activeErrorKind === 'forbidden'
  const isFormLocked =
    isSubmitting
    || isUnknownOutcome
    || optionalMutationLocked
    || isProgramNotReady
    || isForbidden
    || !supplierSourceAvailable
    || !view
    || insuranceQuery.stale
    || !contractAvailable
    || !canConfirmBaselineCapability
    || !cruiseWindow
    || !selectedPlan

  function handleRequestConfirm(event: FormEvent) {
    event.preventDefault()
    if (isFormLocked) return
    const result = requestConfirmDialog()
    if (!result.ok) {
      focusFirstInvalidBaselineField(result.errors)
    }
  }

  async function handleConfirmSubmit() {
    await submitConfirmation()
  }

  if (insuranceQuery.loading && !view) {
    return <Loading label="Đang tải thông tin bảo hiểm chuyến đi…" />
  }

  if (readError?.kind === 'forbidden') {
    return (
      <div className={styles.page}>
        <Notice title="Không có quyền xử lý chuyến này" tone="error">
          <p>{readError.message}</p>
          <ButtonLink tone="secondary" autoWidth to={routes.finance.insurance.list()}>
            Quay lại danh sách bảo hiểm
          </ButtonLink>
        </Notice>
      </div>
    )
  }

  if (readError && !(submitState.kind === 'confirmed' && submitState.workflowReadbackPending)) {
    return (
      <div className={styles.page}>
        <Notice title="Chưa tải được thông tin bảo hiểm" tone="error">
          <p>{readError.message}</p>
          <div className={styles.footerActions}>
            <Button tone="secondary" autoWidth onClick={reloadAll}>
              Tải lại
            </Button>
            <ButtonLink tone="secondary" autoWidth to={routes.finance.insurance.list()}>
              Quay lại
            </ButtonLink>
          </div>
        </Notice>
      </div>
    )
  }

  const cruiseLabel = displayContext
    ? `${displayContext.cruiseName} (${displayContext.cruiseCode})`
    : 'Chuyến khởi hành được phân công'
  const cruisePeriodLabel = cruiseWindow
    ? `${formatInsuranceDateTime24h(cruiseWindow.departureAt)} – ${formatInsuranceDateTime24h(cruiseWindow.returnAt)}`
    : 'Chưa xác định thời gian khởi hành – kết thúc hợp lệ'
  const hasPersistedDetails = Boolean(displayView?.selectionId && displayView.detailComplete)
  const activeOptionalCount = (displayView?.optionalAddons ?? []).filter(a => a.status === 'CONFIRMED').length
  const baselineBlockerMessages = (capabilities?.baselineBlockers ?? []).map(formatInsuranceBlockerLabel)

  return (
    <div className={styles.page}>
      <section className={styles.headerCard} aria-label="Tổng quan chuyến">
        <div className={styles.headerTop}>
          <div className={styles.titleGroup}>
            <h2>{displayContext ? displayContext.cruiseName : 'Bảo hiểm chuyến đi'}</h2>
            <p className={styles.subtitle}>
              {displayContext
                ? `${displayContext.cruiseCode} · ${formatPlannedScopeLabel(displayContext.plannedScope)} · ${formatCruiseStatusLabel(displayContext.cruiseStatus)}`
                : `${cruiseLabel} · Rà soát phương án bảo hiểm cơ sở và cấu hình gói bảo hiểm bổ sung.`}
            </p>
          </div>
          <Badge label={badge.label} tone={badge.tone} />
        </div>

        <div className={styles.statusGrid}>
          <div className={styles.statusCell}>
            <span className={styles.statusLabel}>Trạng thái phương án bảo hiểm</span>
            <p className={styles.statusValue}>{readState?.label ?? 'Đang đối chiếu trạng thái bảo hiểm…'}</p>
          </div>
          <div className={styles.statusCell}>
            <span className={styles.statusLabel}>Thời gian chuyến (đối chiếu hiệu lực)</span>
            <p className={styles.statusValue}>{cruisePeriodLabel}</p>
          </div>
          <div className={styles.statusCell}>
            <span className={styles.statusLabel}>Trạng thái quy trình bàn giao</span>
            <p className={styles.statusValue}>
              {displayContext
                ? `${formatWorkflowStatusLabel(displayContext.workflowStatus)}${displayContext.workflowVersion ? ` (${displayContext.workflowVersion})` : ''}${displayContext.workflowRevision !== null ? ` · Phiên bản quy trình #${displayContext.workflowRevision}` : ''}`
                : 'Chưa có ngữ cảnh quy trình từ máy chủ.'}
            </p>
          </div>
          <div className={styles.statusCell}>
            <span className={styles.statusLabel}>Bàn giao Quản lý dịch vụ</span>
            <p className={styles.statusValue}>
              {displayContext
                ? formatAsmHandoffStatusLabel(displayContext.asmHandoffStatus)
                : 'Chưa có dữ liệu bàn giao từ Quản lý dịch vụ.'}
            </p>
          </div>
        </div>
      </section>

      {view && !contractAvailable && (
        <Notice title="Hợp đồng ngữ cảnh chuyến chưa khả dụng từ máy chủ" tone="warning">
          <p>
            Phản hồi máy chủ hiện thiếu thông tin ngữ cảnh chuyến hoặc quyền thao tác bảo hiểm (phiên bản máy chủ cũ
            hoặc chưa đầy đủ). Dữ liệu bảo hiểm đã lưu vẫn hiển thị ở chế độ chỉ đọc và các thao tác ghi tạm khóa để
            đảm bảo an toàn.
          </p>
          <div className={styles.footerActions}>
            <Button tone="secondary" size="compact" autoWidth onClick={reloadAll}>
              Tải lại dữ liệu
            </Button>
          </div>
        </Notice>
      )}

      {submitState.kind === 'confirmed' && (
        <Notice
          title={
            submitState.workflowReadbackPending
              ? 'Đã xác nhận bảo hiểm — đang chờ đối chiếu trạng thái bàn giao'
              : 'Đã xác nhận bảo hiểm thành công'
          }
          tone={submitState.workflowReadbackPending ? 'warning' : 'success'}
        >
          <p>{submitState.message}</p>
          {submitState.workflowReadbackPending && (
            <div className={styles.footerActions}>
              <Button
                tone="secondary"
                size="compact"
                autoWidth
                busy={reconciling}
                disabled={reconciling}
                onClick={() => void refreshWorkflowReadback()}
              >
                {reconciling ? 'Đang đối chiếu…' : 'Đọc lại trạng thái bàn giao'}
              </Button>
            </div>
          )}
        </Notice>
      )}

      {submitState.kind === 'unknown' && (
        <Notice title="Chưa xác nhận được kết quả lưu bảo hiểm" tone="warning">
          <p>{submitState.message}</p>
          <div className={styles.footerActions}>
            <Button autoWidth busy={reconciling} disabled={reconciling} onClick={() => void reconcileUnknownOutcome()}>
              {reconciling ? 'Đang đối chiếu…' : 'Đối chiếu dữ liệu từ máy chủ'}
            </Button>
          </div>
        </Notice>
      )}

      {submitState.kind === 'error' && (
        <Notice title="Chưa thể xác nhận bảo hiểm" tone="error">
          <p>{submitState.message}</p>
          {submitState.errorKind === 'program_stale' && (
            <div className={styles.footerActions}>
              <Button tone="secondary" autoWidth onClick={reloadAll}>
                Tải lại thông tin mới nhất
              </Button>
            </div>
          )}
        </Notice>
      )}

      <Tabs
        id="finance-insurance"
        label="Khu vực xử lý bảo hiểm"
        value={activeTab}
        onChange={setActiveTab}
        items={[
          { key: 'baseline', label: 'Bảo hiểm cơ sở' },
          { key: 'optional', label: `Bảo hiểm bổ sung (${activeOptionalCount})` },
        ]}
      />

      <div
        id="finance-insurance-panel-baseline"
        role="tabpanel"
        aria-labelledby="finance-insurance-tab-baseline"
        className={styles.tabPanel}
        hidden={activeTab !== 'baseline'}
      >
        {hasNewerServerBaseline && (
          <Notice title="Đã có phiên bản bảo hiểm mới hơn trên máy chủ" tone="warning">
            <p>
              Dữ liệu bạn đang chỉnh sửa vẫn được giữ nguyên. Hãy kiểm tra phương án bảo hiểm đã lưu mới nhất trước khi
              tiếp tục.
            </p>
            <div className={styles.footerActions}>
              <Button tone="secondary" size="compact" autoWidth onClick={reloadPersistedDraft}>
                Tải lại phương án đã lưu
              </Button>
            </div>
          </Notice>
        )}

        {contractAvailable && !canConfirmBaselineCapability && (
          <Notice title="Xác nhận bảo hiểm cơ sở hiện đang đóng" tone="info">
            <p>
              {baselineBlockerMessages.length > 0
                ? baselineBlockerMessages.join(' ')
                : 'Chuyến hiện không ở trạng thái cho phép xác nhận bảo hiểm cơ sở. Bạn vẫn có thể xem hồ sơ đã lưu và quản lý gói bảo hiểm bổ sung nếu được phép.'}
            </p>
          </Notice>
        )}

        {contractAvailable && canConfirmBaselineCapability && !cruiseWindow && (
          <Notice title="Thiếu khoảng thời gian chuyến hợp lệ" tone="warning">
            <p>
              Chuyến chưa có thời điểm khởi hành và kết thúc hợp lệ nên chưa thể xác minh thời hạn bao phủ của bảo hiểm
              cơ sở. Vui lòng kiểm tra lại lịch trình chuyến trước khi xác nhận.
            </p>
          </Notice>
        )}

        {readState?.status === 'NOT_CONFIRMED' ? (
          <div className={styles.compactEmptyCard} aria-label="Phương án bảo hiểm đã lưu">
            <span className={styles.subtitle}>
              <strong>Phương án bảo hiểm đã lưu:</strong> Chưa có phương án bảo hiểm cơ sở nào được lưu cho chuyến này.
              {canConfirmBaselineCapability ? ' Nhập thông tin bên dưới để xác nhận.' : ''}
            </span>
          </div>
        ) : (
          <section className={styles.sectionCard} aria-labelledby="insurance-persisted-heading">
            <div className={styles.sectionHeaderRow}>
              <h3 id="insurance-persisted-heading" className={styles.sectionHeading}>
                Phương án bảo hiểm đã lưu
              </h3>
              {hasPersistedDetails && isDirty && !isUnknownOutcome && (
                <Button tone="secondary" size="compact" autoWidth disabled={isSubmitting} onClick={reloadPersistedDraft}>
                  Tải lại phương án đã lưu
                </Button>
              )}
            </div>

            {readState?.status === 'DETAIL_UNVERIFIED' && (
              <Notice title="Chưa xác minh đủ chi tiết phương án bảo hiểm" tone="warning">
                <p>{readState.label}</p>
              </Notice>
            )}

            {hasPersistedDetails && displayView && (
              <>
                <dl className={styles.persistedCard}>
                  <div className={styles.persistedMetric}>
                    <dt>Gói bảo hiểm</dt>
                    <dd>
                      {displayView.planCode ??
                        'Phương án bảo hiểm đã xác nhận trước khi áp dụng danh mục gói hiện hành.'}
                    </dd>
                    <dt>Nhà bảo hiểm</dt>
                    <dd>{displayView.supplierName ?? 'Nhà bảo hiểm đã lưu'}</dd>
                  </div>
                  <div className={styles.twoCol}>
                    <div className={styles.persistedMetric}>
                      <dt>Phí mỗi khách/ngày</dt>
                      <dd>{formatVndDecimalDisplay(displayView.premiumPerPersonDayVnd)}</dd>
                    </div>
                    <div className={styles.persistedMetric}>
                      <dt>Mức bảo hiểm</dt>
                      <dd>{formatVndDecimalDisplay(displayView.sumInsuredVnd)}</dd>
                    </div>
                    <div className={styles.persistedMetric}>
                      <dt>Mức độ rủi ro</dt>
                      <dd>{displayView.riskLevel ? INSURANCE_RISK_LABELS[displayView.riskLevel] : '—'}</dd>
                    </div>
                    <div className={styles.persistedMetric}>
                      <dt>Số chứng từ</dt>
                      <dd>{displayView.policyReference ?? '—'}</dd>
                    </div>
                  </div>
                  <div className={styles.persistedMetric}>
                    <dt>Thời hạn hiệu lực</dt>
                    <dd>
                      {formatInsuranceDateTime24h(displayView.validFrom)} –{' '}
                      {formatInsuranceDateTime24h(displayView.validTo)}
                    </dd>
                  </div>
                  <details className={styles.persistedDetails}>
                    <summary>Phạm vi bảo hiểm và điều khoản</summary>
                    <div className={styles.persistedDetailsBody}>
                      <div>
                        <strong>Ghi chú đánh giá rủi ro</strong>
                        <p>{displayView.assessmentNote || '—'}</p>
                      </div>
                      <div>
                        <strong>Điều khoản bảo hiểm</strong>
                        <p>{displayView.coverageTerms || '—'}</p>
                      </div>
                      <div>
                        <strong>Các trường hợp loại trừ</strong>
                        <p>
                          {displayView.exclusions?.trim()
                            ? displayView.exclusions
                            : 'Không có điều khoản loại trừ riêng.'}
                        </p>
                      </div>
                    </div>
                  </details>
                </dl>

                {historicalSupplierNoLongerEligible && (
                  <Notice title="Nhà bảo hiểm trước đó không còn trong danh mục đủ điều kiện" tone="info">
                    <p>
                      Tên nhà bảo hiểm đã lưu ({displayView.supplierName ?? 'đối tác trước đó'}) vẫn được giữ để đối
                      chiếu lịch sử. Khi xác nhận phương án mới, vui lòng chọn nhà bảo hiểm đủ điều kiện trong danh mục
                      bên dưới.
                    </p>
                  </Notice>
                )}

                {readState?.status === 'CONFIRMED_STALE' && (
                  <Notice title="Chương trình chuyến đã thay đổi" tone="warning">
                    <p>
                      Cần kiểm tra lại phương án bảo hiểm đã lưu và xác nhận lại trước khi bàn giao cho Quản lý tàu.
                    </p>
                  </Notice>
                )}
              </>
            )}
          </section>
        )}

        <form className={styles.formStack} noValidate onSubmit={handleRequestConfirm}>
          <section className={styles.sectionCard} aria-labelledby="insurance-sec-1">
            <h3 id="insurance-sec-1" className={styles.sectionHeading}>
              1. Điều chỉnh nhà cung cấp bảo hiểm
            </h3>
            {supplierStateKind === 'permissions_loading' ? (
              <Loading label="Đang kiểm tra quyền đọc danh mục nhà bảo hiểm…" />
            ) : supplierStateKind === 'loading' ? (
              <Loading label="Đang tải danh mục nhà cung cấp bảo hiểm…" />
            ) : supplierBlockedReason ? (
              <Notice title="Chưa thể chọn nhà cung cấp bảo hiểm" tone="warning">
                <p>{supplierBlockedReason}</p>
                {supplierStateKind === 'failed' && (
                  <div className={styles.footerActions}>
                    <Button tone="secondary" size="compact" autoWidth onClick={() => supplierQuery.retry()}>
                      Tải lại danh mục nhà bảo hiểm
                    </Button>
                  </div>
                )}
              </Notice>
            ) : (
              <div className={styles.supplierSearchRow}>
                <Field htmlFor="insurance-supplier-search" label="Tìm nhanh nhà bảo hiểm">
                  <input
                    id="insurance-supplier-search"
                    type="search"
                    placeholder="Nhập tên nhà bảo hiểm để lọc…"
                    value={supplierFilter}
                    disabled={isSubmitting || isUnknownOutcome || !canConfirmBaselineCapability}
                    onChange={event => setSupplierFilter(event.target.value)}
                  />
                </Field>
                <Field htmlFor="insurance-supplier-id" label="Nhà bảo hiểm *" error={fieldErrors.supplierId}>
                  <select
                    id="insurance-supplier-id"
                    value={draft.supplierId}
                    required
                    disabled={isSubmitting || isUnknownOutcome || supplierQuery.loading || !canConfirmBaselineCapability}
                    aria-invalid={Boolean(fieldErrors.supplierId)}
                    onChange={event => updateField('supplierId', event.target.value)}
                  >
                    <option value="">Chọn nhà bảo hiểm phù hợp</option>
                    {filteredSuppliers.map(option => (
                      <option key={option.supplierId} value={option.supplierId}>
                        {option.name}
                      </option>
                    ))}
                  </select>
                </Field>
                {selectedSupplier && (
                  <p className={styles.supplierMeta}>
                    Trạng thái đối tác: Đang hoạt động · Đã xác minh năng lực bảo hiểm.
                  </p>
                )}
              </div>
            )}
          </section>

          <section className={styles.sectionCard} aria-labelledby="insurance-sec-2">
            <h3 id="insurance-sec-2" className={styles.sectionHeading}>
              2. Phương án bảo hiểm
            </h3>
            <Field htmlFor="insurance-risk-level" label="Mức độ rủi ro *" error={fieldErrors.riskLevel}>
              <select
                id="insurance-risk-level"
                value={draft.riskLevel}
                required
                disabled={isSubmitting || isUnknownOutcome || !canConfirmBaselineCapability}
                aria-invalid={Boolean(fieldErrors.riskLevel)}
                onChange={event => updateField('riskLevel', event.target.value as '' | InsuranceRiskLevel)}
              >
                <option value="">Chọn mức độ</option>
                {(Object.entries(INSURANCE_RISK_LABELS) as [InsuranceRiskLevel, string][]).map(([code, label]) => (
                  <option key={code} value={code}>
                    {label}
                  </option>
                ))}
              </select>
            </Field>
            <InsurancePlanSelector
              id="insurance-plan-code"
              query={planQuery}
              value={selectedPlan?.planCode ?? ''}
              selected={selectedPlan}
              disabled={isSubmitting || isUnknownOutcome || optionalMutationLocked || !canConfirmBaselineCapability}
              onSelect={selectPlan}
            />
          </section>

          <section className={styles.sectionCard} aria-labelledby="insurance-sec-3">
            <h3 id="insurance-sec-3" className={styles.sectionHeading}>
              3. Thời hạn và chứng từ
            </h3>
            <p className={styles.subtitle}>
              {cruiseWindow
                ? `Hiệu lực bảo hiểm phải bắt đầu trước hoặc đúng ${formatInsuranceDateTime24h(cruiseWindow.departureAt)} và kết thúc từ ${formatInsuranceDateTime24h(cruiseWindow.returnAt)} trở đi.`
                : 'Chưa xác minh được thời gian khởi hành – kết thúc chuyến từ máy chủ; không thể xác nhận hiệu lực bảo hiểm.'}
            </p>
            <div className={styles.twoCol}>
              <VietnameseDateTimeField
                id="insurance-valid-from"
                label="Bắt đầu hiệu lực *"
                required
                disabled={isSubmitting || isUnknownOutcome || !canConfirmBaselineCapability}
                value={draft.validFromLocal}
                error={fieldErrors.validFrom}
                onChange={next => updateField('validFromLocal', next)}
              />
              <VietnameseDateTimeField
                id="insurance-valid-to"
                label="Kết thúc hiệu lực *"
                required
                disabled={isSubmitting || isUnknownOutcome || !canConfirmBaselineCapability}
                value={draft.validToLocal}
                error={fieldErrors.validTo}
                onChange={next => updateField('validToLocal', next)}
              />
            </div>
            <Field
              htmlFor="insurance-policy-ref"
              label="Số hợp đồng / chứng từ bảo hiểm *"
              hint="Tối đa 2.000 ký tự."
              error={fieldErrors.policyReference}
            >
              <input
                id="insurance-policy-ref"
                type="text"
                maxLength={2000}
                placeholder="Nhập số chứng từ hoặc mã hợp đồng bảo hiểm"
                required
                disabled={isSubmitting || isUnknownOutcome || !canConfirmBaselineCapability}
                aria-invalid={Boolean(fieldErrors.policyReference)}
                value={draft.policyReference}
                onChange={event => updateField('policyReference', event.target.value)}
              />
            </Field>
          </section>

          <section className={styles.sectionCard} aria-labelledby="insurance-sec-4">
            <h3 id="insurance-sec-4" className={styles.sectionHeading}>
              4. Đánh giá và điều khoản
            </h3>
            <Field
              htmlFor="insurance-assessment-note"
              label="Ghi chú đánh giá rủi ro *"
              hint="Tối đa 2.000 ký tự."
              error={fieldErrors.assessmentNote}
            >
              <textarea
                id="insurance-assessment-note"
                rows={3}
                maxLength={2000}
                placeholder="Nhập nhận xét đánh giá rủi ro cho hải trình…"
                required
                disabled={isSubmitting || isUnknownOutcome || !canConfirmBaselineCapability}
                aria-invalid={Boolean(fieldErrors.assessmentNote)}
                value={draft.assessmentNote}
                onChange={event => updateField('assessmentNote', event.target.value)}
              />
            </Field>
          </section>

          <footer className={styles.footerBar}>
            <p className={styles.handoffHint}>
              Xác nhận sẽ lưu phương án bảo hiểm cơ sở theo phiên bản chương trình hiện hành và bàn giao sang Quản lý
              tàu khi chuyến ở bước chờ Tài chính.
            </p>
            <div className={styles.footerActions}>
              <ButtonLink tone="secondary" autoWidth to={routes.finance.insurance.list()}>
                Quay lại
              </ButtonLink>
              <Button type="submit" autoWidth busy={isSubmitting} disabled={isFormLocked}>
                {isSubmitting ? 'Đang xác nhận…' : 'Xác nhận và bàn giao quản lý tàu'}
              </Button>
            </div>
          </footer>
        </form>
      </div>

      <div
        id="finance-insurance-panel-optional"
        role="tabpanel"
        aria-labelledby="finance-insurance-tab-optional"
        className={styles.tabPanel}
        hidden={activeTab !== 'optional'}
      >
        <FinanceOptionalInsuranceAddons
          cruiseId={cruiseId}
          baseline={displayView}
          baselineFresh={!insuranceQuery.stale && !insuranceQuery.error}
          contractAvailable={contractAvailable}
          canCreateOptionalAddon={canCreateOptionalAddonCapability}
          optionalAddonBlockers={capabilities?.optionalAddonBlockers ?? []}
          cruiseWindow={cruiseWindow}
          supplierSourceFresh={supplierSourceFresh}
          addons={displayView?.optionalAddons ?? []}
          suppliers={suppliers}
          disabled={isForbidden || isUnknownOutcome || isSubmitting}
          disabledReason={
            isUnknownOutcome
              ? 'Tạm khóa chỉnh sửa gói bảo hiểm tùy chọn cho đến khi đối chiếu xong kết quả lưu bảo hiểm cơ sở.'
              : isSubmitting
                ? 'Đang xác nhận bảo hiểm cơ sở…'
                : undefined
          }
          onReload={reloadAll}
          onMutationLockChange={setOptionalMutationLocked}
        />
      </div>

      <FinanceInsuranceConfirmDialog
        intent={pendingConfirmIntent}
        cruiseLabel={cruiseLabel}
        cruisePeriodLabel={cruisePeriodLabel}
        staleReason={confirmIntentStaleReason}
        busy={isSubmitting}
        onCancel={cancelConfirmDialog}
        onConfirm={() => void handleConfirmSubmit()}
      />
    </div>
  )
}
