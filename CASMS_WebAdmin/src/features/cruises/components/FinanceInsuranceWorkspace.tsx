import { useMemo, useState, type FormEvent } from 'react'
import { Badge, Button, ButtonLink, Field, Loading, Notice } from '@/shared/ui'
import { routes } from '@/shared/routing'
import {
  INSURANCE_RISK_LABELS,
  resolveInsuranceReadState,
  type InsuranceRiskLevel,
} from '../model/insurance-contract'
import { resolveFinanceInsuranceBadge } from '../model/finance-insurance-workflow'
import { useFinanceInsurance } from '../hooks/useFinanceInsurance'
import { FinanceInsuranceConfirmDialog } from './FinanceInsuranceConfirmDialog'
import { FinanceOptionalInsuranceSection } from './FinanceOptionalInsuranceSection'
import styles from './FinanceInsurance.module.css'

export function FinanceInsuranceWorkspace({ cruiseId }: { cruiseId: string }) {
  const {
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
    reloadAll,
  } = useFinanceInsurance(cruiseId)

  const [supplierFilter, setSupplierFilter] = useState('')
  const [confirmOpen, setConfirmOpen] = useState(false)

  const view = insuranceQuery.data ?? null
  const readState = view ? resolveInsuranceReadState(view) : null
  const activeErrorKind = readError?.kind ?? (submitState.kind === 'error' ? submitState.errorKind : null)
  const badge = resolveFinanceInsuranceBadge(view, activeErrorKind)

  const suppliers = useMemo(() => supplierQuery.data ?? [], [supplierQuery.data])
  const filteredSuppliers = useMemo(() => {
    const q = supplierFilter.trim().toLocaleLowerCase('vi')
    if (!q) return suppliers
    return suppliers.filter(s => s.name.toLocaleLowerCase('vi').includes(q))
  }, [supplierFilter, suppliers])

  const selectedSupplier = useMemo(
    () => suppliers.find(s => s.supplierId === draft.supplierId) ?? null,
    [draft.supplierId, suppliers],
  )

  const isSubmitting = submitState.kind === 'submitting'
  const isUnknownOutcome = submitState.kind === 'unknown'
  const isProgramNotReady = activeErrorKind === 'program_not_ready'
  const isForbidden = activeErrorKind === 'forbidden'
  const isFormLocked = isSubmitting || isUnknownOutcome || isProgramNotReady || isForbidden || !supplierSourceAvailable || !view

  function handleRequestConfirm(event: FormEvent) {
    event.preventDefault()
    if (isFormLocked) return
    if (validateBeforeConfirm()) {
      setConfirmOpen(true)
    }
  }

  async function handleConfirmSubmit() {
    const ok = await submitConfirmation()
    if (ok) {
      setConfirmOpen(false)
    } else {
      setConfirmOpen(false)
    }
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
  const isConfirmedCurrent = Boolean(view?.selectionId && view.current)

  return (
    <div className={styles.page}>
      <section className={styles.headerCard} aria-label="Tổng quan xác nhận bảo hiểm">
        <div className={styles.headerTop}>
          <div className={styles.titleGroup}>
            <h2>{cruiseLabel}</h2>
            <p className={styles.subtitle}>
              Kiểm tra và xác nhận phương án bảo hiểm cơ sở cho toàn bộ hành trình trước khi bàn giao sang Quản lý tàu.
            </p>
          </div>
          <Badge label={badge.label} tone={badge.tone} />
        </div>

        <ol className={styles.stepper} aria-label="Tiến trình chuẩn bị chuyến">
          <li className={`${styles.stepItem} ${styles.stepDone}`}>
            <span aria-hidden="true">✓</span>
            <span>Chương trình</span>
          </li>
          <li className={styles.stepSeparator} aria-hidden="true">›</li>
          <li className={`${styles.stepItem} ${isConfirmedCurrent ? styles.stepDone : styles.stepActive}`} aria-current={isConfirmedCurrent ? undefined : 'step'}>
            <span aria-hidden="true">{isConfirmedCurrent ? '✓' : '●'}</span>
            <span>Bảo hiểm</span>
          </li>
          <li className={styles.stepSeparator} aria-hidden="true">›</li>
          <li className={`${styles.stepItem} ${isConfirmedCurrent ? styles.stepActive : ''}`} aria-current={isConfirmedCurrent ? 'step' : undefined}>
            <span aria-hidden="true">○</span>
            <span>Kiểm tra tàu</span>
          </li>
        </ol>
      </section>

      {readState && readState.status === 'CONFIRMED_METADATA_CURRENT' && (
        <Notice title="Đã có xác nhận bảo hiểm khớp chương trình hiện hành" tone="success">
          <p>
            Hệ thống đã ghi nhận xác nhận bảo hiểm hiệu lực cho phiên bản chương trình hiện tại. Máy chủ hiện chỉ trả về
            trạng thái xác nhận mà chưa trả lại chi tiết biểu mẫu đã lưu trước đó; nếu cần cập nhật phương án mới khi
            chuyến quay lại bước Tài chính, hãy nhập đầy đủ thông tin bên dưới.
          </p>
        </Notice>
      )}

      {readState && readState.status === 'CONFIRMED_METADATA_STALE' && (
        <Notice title="Cần xác nhận lại bảo hiểm" tone="warning">
          <p>{readState.label}</p>
        </Notice>
      )}

      {submitState.kind === 'confirmed' && (
        <Notice title="Đã xác nhận bảo hiểm thành công" tone="success">
          <p>{submitState.message}</p>
        </Notice>
      )}

      {submitState.kind === 'reconciled_unchanged' && (
        <Notice title="Đã đối chiếu trạng thái từ máy chủ" tone="info">
          <p>{submitState.message}</p>
        </Notice>
      )}

      {submitState.kind === 'unknown' && (
        <Notice title="Chưa xác định được kết quả xác nhận" tone="warning">
          <p>{submitState.message}</p>
          <div className={styles.footerActions}>
            <Button tone="secondary" autoWidth busy={reconciling} disabled={reconciling} onClick={() => void reconcileUnknownOutcome()}>
              {reconciling ? 'Đang đối chiếu…' : 'Đối chiếu trạng thái từ máy chủ'}
            </Button>
          </div>
        </Notice>
      )}

      {submitState.kind === 'error' && (
        <Notice title="Chưa thể xác nhận bảo hiểm" tone="error">
          <p>{submitState.message}</p>
          {submitState.errorKind === 'program_stale' && (
            <Button tone="secondary" autoWidth onClick={reloadAll}>
              Tải lại thông tin mới nhất
            </Button>
          )}
        </Notice>
      )}

      <form className={styles.formStack} noValidate onSubmit={handleRequestConfirm}>
        <section className={styles.sectionCard} aria-labelledby="insurance-sec-1">
          <h3 id="insurance-sec-1" className={styles.sectionHeading}>1. Nhà cung cấp bảo hiểm</h3>
          {supplierBlockedReason ? (
            <Notice title="Chưa có danh sách nhà bảo hiểm hợp quyền" tone="warning">
              <p>{supplierBlockedReason}</p>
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
              hint="Số tiền VND không âm (ví dụ: 150000)."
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
          <div className={styles.twoCol}>
            <Field
              htmlFor="insurance-valid-from"
              label="Bắt đầu hiệu lực (giờ VN, 24h) *"
              error={fieldErrors.validFrom}
            >
              <input
                id="insurance-valid-from"
                type="datetime-local"
                required
                disabled={isSubmitting || isUnknownOutcome}
                aria-invalid={Boolean(fieldErrors.validFrom)}
                value={draft.validFromLocal}
                onChange={event => updateField('validFromLocal', event.target.value)}
              />
            </Field>
            <Field
              htmlFor="insurance-valid-to"
              label="Kết thúc hiệu lực (giờ VN, 24h) *"
              error={fieldErrors.validTo}
            >
              <input
                id="insurance-valid-to"
                type="datetime-local"
                required
                disabled={isSubmitting || isUnknownOutcome}
                aria-invalid={Boolean(fieldErrors.validTo)}
                value={draft.validToLocal}
                onChange={event => updateField('validToLocal', event.target.value)}
              />
            </Field>
          </div>
          <Field
            htmlFor="insurance-policy-ref"
            label="Số hợp đồng bảo hiểm *"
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
            Sau khi xác nhận, hồ sơ sẽ được bàn giao cho Quản lý tàu tiếp tục kiểm tra phương án vận hành.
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

      <FinanceOptionalInsuranceSection
        cruiseId={cruiseId}
        canCreate={Boolean(view && !isForbidden && !isProgramNotReady)}
        suppliers={suppliers}
        supplierSourceAvailable={supplierSourceAvailable}
        supplierBlockedReason={supplierBlockedReason}
      />

      <FinanceInsuranceConfirmDialog
        open={confirmOpen}
        cruiseLabel={cruiseLabel}
        supplier={selectedSupplier}
        draft={draft}
        busy={isSubmitting}
        onCancel={() => setConfirmOpen(false)}
        onConfirm={() => void handleConfirmSubmit()}
      />
    </div>
  )
}
