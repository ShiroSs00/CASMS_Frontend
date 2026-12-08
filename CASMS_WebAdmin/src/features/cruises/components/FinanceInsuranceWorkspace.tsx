import { useMemo, useState, type FormEvent } from 'react'
import { Badge, Button, ButtonLink, Field, Loading, Notice, Tabs } from '@/shared/ui'
import { routes } from '@/shared/routing'
import {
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
import { VietnameseDateTimeField } from './VietnameseDateTimeField'
import styles from './FinanceInsurance.module.css'

const BASELINE_ERROR_FIELD_IDS: readonly [keyof InsuranceValidationErrors, string][] = [
  ['supplierId', 'insurance-supplier-id'],
  ['riskLevel', 'insurance-risk-level'],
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
    reloadAll,
  } = useFinanceInsurance(cruiseId)

  const [activeTab, setActiveTab] = useState<FinanceInsuranceTab>('baseline')
  const [supplierFilter, setSupplierFilter] = useState('')
  const [optionalMutationLocked, setOptionalMutationLocked] = useState(false)

  const view = insuranceQuery.data ?? null
  const readState = view ? resolveInsuranceReadState(view) : null
  const activeErrorKind = readError?.kind ?? (submitState.kind === 'error' ? submitState.errorKind : null)
  const badge = resolveFinanceInsuranceBadge(view, activeErrorKind)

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
    view?.selectionId
    && view.supplierId
    && supplierSourceFresh
    && !eligibleSupplierIds.has(view.supplierId),
  )

  const isSubmitting = submitState.kind === 'submitting'
  const isUnknownOutcome = submitState.kind === 'unknown'
  const isProgramNotReady = activeErrorKind === 'program_not_ready'
  const isForbidden = activeErrorKind === 'forbidden'
  const isFormLocked = isSubmitting || isUnknownOutcome || optionalMutationLocked || isProgramNotReady || isForbidden || !supplierSourceAvailable || !view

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

  if (readError) {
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

  const cruiseLabel = 'Chuyến khởi hành được phân công'
  const hasPersistedDetails = Boolean(view?.selectionId && view.detailComplete)
  const activeOptionalCount = (view?.optionalAddons ?? []).filter(a => a.status === 'CONFIRMED').length

  return (
    <div className={styles.page}>
      <section className={styles.headerCard} aria-label="Tổng quan chuyến">
        <div className={styles.headerTop}>
          <div className={styles.titleGroup}>
            <h2>Bảo hiểm chuyến đi</h2>
            <p className={styles.subtitle}>
              {cruiseLabel} · Rà soát phương án bảo hiểm cơ sở và cấu hình gói bảo hiểm bổ sung.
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
            <span className={styles.statusLabel}>Tiến trình bàn giao Quản lý tàu</span>
            <p className={styles.statusValue}>
              Hệ thống bàn giao hồ sơ sang Quản lý tàu tự động khi xác nhận hợp lệ ở bước chờ Tài chính. Trạng thái xử lý bước tiếp theo chưa hiển thị độc lập trên màn hình này.
            </p>
          </div>
        </div>
      </section>

      {submitState.kind === 'confirmed' && (
        <Notice title="Đã xác nhận bảo hiểm thành công" tone="success">
          <p>{submitState.message}</p>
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
            Dữ liệu bạn đang chỉnh sửa vẫn được giữ nguyên. Hãy kiểm tra phương án bảo hiểm đã lưu mới nhất trước khi tiếp tục.
          </p>
          <div className={styles.footerActions}>
            <Button tone="secondary" size="compact" autoWidth onClick={reloadPersistedDraft}>
              Tải lại phương án đã lưu
            </Button>
          </div>
        </Notice>
      )}

      {readState?.status === 'NOT_CONFIRMED' ? (
        <div className={styles.compactEmptyCard} aria-label="Phương án bảo hiểm đã lưu">
          <span className={styles.subtitle}>
            <strong>Phương án bảo hiểm đã lưu:</strong> Chưa có phương án bảo hiểm cơ sở nào được lưu cho chuyến này. Nhập thông tin bên dưới để xác nhận.
          </span>
        </div>
      ) : (
      <section className={styles.sectionCard} aria-labelledby="insurance-persisted-heading">
        <div className={styles.sectionHeaderRow}>
          <h3 id="insurance-persisted-heading" className={styles.sectionHeading}>Phương án bảo hiểm đã lưu</h3>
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

        {hasPersistedDetails && view && (
          <>
            <dl className={styles.persistedCard}>
              <div className={styles.persistedMetric}>
                <dt>Nhà bảo hiểm</dt>
                <dd>{view.supplierName ?? 'Nhà bảo hiểm đã lưu'}</dd>
              </div>
              <div className={styles.twoCol}>
                <div className={styles.persistedMetric}>
                  <dt>Phí mỗi khách/ngày</dt>
                  <dd>{formatVndDecimalDisplay(view.premiumPerPersonDayVnd)}</dd>
                </div>
                <div className={styles.persistedMetric}>
                  <dt>Mức bảo hiểm</dt>
                  <dd>{formatVndDecimalDisplay(view.sumInsuredVnd)}</dd>
                </div>
                <div className={styles.persistedMetric}>
                  <dt>Mức độ rủi ro</dt>
                  <dd>{view.riskLevel ? INSURANCE_RISK_LABELS[view.riskLevel] : '—'}</dd>
                </div>
                <div className={styles.persistedMetric}>
                  <dt>Số chứng từ</dt>
                  <dd>{view.policyReference ?? '—'}</dd>
                </div>
              </div>
              <div className={styles.persistedMetric}>
                <dt>Thời hạn hiệu lực</dt>
                <dd>
                  {formatInsuranceDateTime24h(view.validFrom)} – {formatInsuranceDateTime24h(view.validTo)}
                </dd>
              </div>
              <details className={styles.persistedDetails}>
                <summary>Phạm vi bảo hiểm và điều khoản</summary>
                <div className={styles.persistedDetailsBody}>
                  <div>
                    <strong>Ghi chú đánh giá rủi ro</strong>
                    <p>{view.assessmentNote || '—'}</p>
                  </div>
                  <div>
                    <strong>Điều khoản bảo hiểm</strong>
                    <p>{view.coverageTerms || '—'}</p>
                  </div>
                  <div>
                    <strong>Các trường hợp loại trừ</strong>
                    <p>{view.exclusions?.trim() ? view.exclusions : 'Không có điều khoản loại trừ riêng.'}</p>
                  </div>
                </div>
              </details>
            </dl>

            {historicalSupplierNoLongerEligible && (
              <Notice title="Nhà bảo hiểm trước đó không còn trong danh mục đủ điều kiện" tone="info">
                <p>
                  Tên nhà bảo hiểm đã lưu ({view.supplierName ?? 'đối tác trước đó'}) vẫn được giữ để đối chiếu lịch sử. Khi xác nhận phương án mới, vui lòng chọn nhà bảo hiểm đủ điều kiện trong danh mục bên dưới.
                </p>
              </Notice>
            )}

            {readState?.status === 'CONFIRMED_STALE' && (
              <Notice title="Chương trình chuyến đã thay đổi" tone="warning">
                <p>Cần kiểm tra lại phương án bảo hiểm đã lưu và xác nhận lại trước khi bàn giao cho Quản lý tàu.</p>
              </Notice>
            )}
          </>
        )}
      </section>
      )}

      <form className={styles.formStack} noValidate onSubmit={handleRequestConfirm}>
        <section className={styles.sectionCard} aria-labelledby="insurance-sec-1">
          <h3 id="insurance-sec-1" className={styles.sectionHeading}>1. Điều chỉnh nhà cung cấp bảo hiểm</h3>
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
                  disabled={isSubmitting || isUnknownOutcome}
                  onChange={event => setSupplierFilter(event.target.value)}
                />
              </Field>
              <Field htmlFor="insurance-supplier-id" label="Nhà bảo hiểm *" error={fieldErrors.supplierId}>
                <select
                  id="insurance-supplier-id"
                  value={draft.supplierId}
                  required
                  disabled={isSubmitting || isUnknownOutcome || supplierQuery.loading}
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
          <h3 id="insurance-sec-2" className={styles.sectionHeading}>2. Phương án bảo hiểm</h3>
          <Field htmlFor="insurance-risk-level" label="Mức độ rủi ro *" error={fieldErrors.riskLevel}>
            <select
              id="insurance-risk-level"
              value={draft.riskLevel}
              required
              disabled={isSubmitting || isUnknownOutcome}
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
          <div className={styles.twoCol}>
            <Field
              htmlFor="insurance-premium"
              label="Phí mỗi khách/ngày (VND) *"
              hint="Số tiền VND không âm (cho phép 0, tối đa 4 chữ số thập phân)."
              error={fieldErrors.premiumPerPersonDayVnd}
            >
              <input
                id="insurance-premium"
                type="text"
                inputMode="decimal"
                placeholder="0"
                required
                disabled={isSubmitting || isUnknownOutcome}
                aria-invalid={Boolean(fieldErrors.premiumPerPersonDayVnd)}
                value={draft.premiumPerPersonDayVnd}
                onChange={event => updateField('premiumPerPersonDayVnd', event.target.value)}
              />
            </Field>
            <Field
              htmlFor="insurance-sum-insured"
              label="Mức bảo hiểm (VND) *"
              hint="Số tiền bảo hiểm lớn hơn 0 (ví dụ: 500000000)."
              error={fieldErrors.sumInsuredVnd}
            >
              <input
                id="insurance-sum-insured"
                type="text"
                inputMode="decimal"
                placeholder="0"
                required
                disabled={isSubmitting || isUnknownOutcome}
                aria-invalid={Boolean(fieldErrors.sumInsuredVnd)}
                value={draft.sumInsuredVnd}
                onChange={event => updateField('sumInsuredVnd', event.target.value)}
              />
            </Field>
          </div>
        </section>

        <section className={styles.sectionCard} aria-labelledby="insurance-sec-3">
          <h3 id="insurance-sec-3" className={styles.sectionHeading}>3. Thời hạn và chứng từ</h3>
          <p className={styles.subtitle}>
            Thời hạn hiệu lực cần bao phủ toàn bộ thời gian khởi hành – kết thúc của chuyến (được máy chủ kiểm tra khi xác nhận).
          </p>
          <div className={styles.twoCol}>
            <VietnameseDateTimeField
              id="insurance-valid-from"
              label="Bắt đầu hiệu lực *"
              required
              disabled={isSubmitting || isUnknownOutcome}
              value={draft.validFromLocal}
              error={fieldErrors.validFrom}
              onChange={next => updateField('validFromLocal', next)}
            />
            <VietnameseDateTimeField
              id="insurance-valid-to"
              label="Kết thúc hiệu lực *"
              required
              disabled={isSubmitting || isUnknownOutcome}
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
              disabled={isSubmitting || isUnknownOutcome}
              aria-invalid={Boolean(fieldErrors.policyReference)}
              value={draft.policyReference}
              onChange={event => updateField('policyReference', event.target.value)}
            />
          </Field>
        </section>

        <section className={styles.sectionCard} aria-labelledby="insurance-sec-4">
          <h3 id="insurance-sec-4" className={styles.sectionHeading}>4. Đánh giá và điều khoản</h3>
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
              disabled={isSubmitting || isUnknownOutcome}
              aria-invalid={Boolean(fieldErrors.assessmentNote)}
              value={draft.assessmentNote}
              onChange={event => updateField('assessmentNote', event.target.value)}
            />
          </Field>
          <Field
            htmlFor="insurance-coverage-terms"
            label="Điều khoản bảo hiểm *"
            hint="Tối đa 20.000 ký tự."
            error={fieldErrors.coverageTerms}
          >
            <textarea
              id="insurance-coverage-terms"
              rows={4}
              maxLength={20000}
              placeholder="Nhập phạm vi và quyền lợi bảo hiểm áp dụng…"
              required
              disabled={isSubmitting || isUnknownOutcome}
              aria-invalid={Boolean(fieldErrors.coverageTerms)}
              value={draft.coverageTerms}
              onChange={event => updateField('coverageTerms', event.target.value)}
            />
          </Field>
          <Field
            htmlFor="insurance-exclusions"
            label="Các trường hợp loại trừ"
            hint="Tùy chọn, tối đa 20.000 ký tự."
            error={fieldErrors.exclusions}
          >
            <textarea
              id="insurance-exclusions"
              rows={3}
              maxLength={20000}
              placeholder="Nhập các điều khoản loại trừ bảo hiểm (nếu có)…"
              disabled={isSubmitting || isUnknownOutcome}
              aria-invalid={Boolean(fieldErrors.exclusions)}
              value={draft.exclusions}
              onChange={event => updateField('exclusions', event.target.value)}
            />
          </Field>
        </section>

        <footer className={styles.footerBar}>
          <p className={styles.handoffHint}>
            Xác nhận sẽ lưu phương án bảo hiểm cơ sở theo phiên bản chương trình hiện hành và bàn giao sang Quản lý tàu khi chuyến ở bước chờ Tài chính.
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
          addons={view?.optionalAddons ?? []}
          suppliers={suppliers}
          disabled={isForbidden || isUnknownOutcome || isSubmitting || !supplierSourceAvailable}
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
        staleReason={confirmIntentStaleReason}
        busy={isSubmitting}
        onCancel={cancelConfirmDialog}
        onConfirm={() => void handleConfirmSubmit()}
      />
    </div>
  )
}
