import { useCallback, useEffect, useMemo, useRef, useState, type FormEvent } from 'react'
import { mutationOutcomeUnknown } from '@/shared/lib/mutation-outcome'
import { ActionOverflowMenu, Badge, Button, DataTable, Empty, Field, Loading, Modal, Notice, Panel } from '@/shared/ui'
import controls from '@/shared/ui/Controls.module.css'
import { insuranceReferencePlanApi } from '../api/insurance-reference-plan-api'
import {
  buildInsurancePlanPayload,
  formatVndReference,
  INSURANCE_COVERAGE_LABELS,
  INSURANCE_RISK_LABELS,
  INSURANCE_SCOPE_LABELS,
  INSURANCE_STATUS_LABELS,
  validateInsurancePlanDraft,
  type InsuranceCoverageKind,
  type InsurancePlanFieldErrors,
  type InsurancePlanFormDraft,
  type InsurancePlanScope,
  type InsurancePlanStatus,
  type InsuranceReferencePlan,
  type InsuranceRiskLevel,
} from '../model/insurance-reference-plan'
import { formatIsoDate, formatSupplierV3Error } from '../model/supplier-v3'
import styles from './SupplierOperations.module.css'

const EMPTY_DRAFT: InsurancePlanFormDraft = {
  planCode: '',
  nameVi: '',
  nameEn: '',
  scope: 'DOMESTIC',
  riskLevel: 'LOW',
  coverageKind: 'BASELINE',
  premiumPerPersonDayVnd: '',
  targetSumInsuredVnd: '',
  effectiveFrom: '',
  effectiveTo: '',
  sourceUrl: '',
  coverageNote: '',
  exclusions: '',
}

function planToDraft(plan: InsuranceReferencePlan): InsurancePlanFormDraft {
  return {
    planCode: plan.planCode,
    nameVi: plan.nameVi,
    nameEn: plan.nameEn,
    scope: plan.scope,
    riskLevel: plan.riskLevel,
    coverageKind: plan.coverageKind,
    premiumPerPersonDayVnd: String(plan.premiumPerPersonDayVnd),
    targetSumInsuredVnd: String(plan.targetSumInsuredVnd),
    effectiveFrom: plan.effectiveFrom,
    effectiveTo: plan.effectiveTo ?? '',
    sourceUrl: plan.sourceUrl ?? '',
    coverageNote: plan.coverageNote,
    exclusions: plan.exclusions,
  }
}

export function SupplierInsurancePlansPanel({
  supplierId,
  canUpdate,
  onChanged,
}: {
  supplierId: string
  canUpdate: boolean
  onChanged?: () => void
}) {
  const [tick, setTick] = useState(0)
  const [state, setState] = useState<{ key: number; plans: InsuranceReferencePlan[]; error: string | null }>({
    key: -1,
    plans: [],
    error: null,
  })
  const [scopeFilter, setScopeFilter] = useState<'ALL' | InsurancePlanScope>('ALL')
  const [coverageFilter, setCoverageFilter] = useState<'ALL' | InsuranceCoverageKind>('ALL')
  const [riskFilter, setRiskFilter] = useState<'ALL' | InsuranceRiskLevel>('ALL')
  const [statusFilter, setStatusFilter] = useState<'ALL' | InsurancePlanStatus>('ALL')
  const [search, setSearch] = useState('')

  const [editorMode, setEditorMode] = useState<{ kind: 'create' } | { kind: 'edit'; plan: InsuranceReferencePlan } | null>(null)
  const [draft, setDraft] = useState<InsurancePlanFormDraft>(EMPTY_DRAFT)
  const [fieldErrors, setFieldErrors] = useState<InsurancePlanFieldErrors>({})
  const [detailPlan, setDetailPlan] = useState<InsuranceReferencePlan | null>(null)
  const [retireTarget, setRetireTarget] = useState<InsuranceReferencePlan | null>(null)
  const [deleteTarget, setDeleteTarget] = useState<InsuranceReferencePlan | null>(null)

  const [busy, setBusy] = useState(false)
  const [unknownOutcome, setUnknownOutcome] = useState(false)
  const [mutationError, setMutationError] = useState<string | null>(null)
  const [success, setSuccess] = useState<string | null>(null)
  const lockRef = useRef(false)

  const refresh = useCallback((notifyParent = false) => {
    setTick((t) => t + 1)
    if (notifyParent) onChanged?.()
  }, [onChanged])

  useEffect(() => {
    const controller = new AbortController()
    void insuranceReferencePlanApi
      .list(supplierId, controller.signal)
      .then((plans) => {
        if (!controller.signal.aborted) setState({ key: tick, plans, error: null })
      })
      .catch((err: unknown) => {
        if (!controller.signal.aborted) {
          setState({
            key: tick,
            plans: [],
            error: formatSupplierV3Error(err, 'Không thể tải danh mục gói bảo hiểm tham chiếu.'),
          })
        }
      })
    return () => controller.abort()
  }, [supplierId, tick])

  const loading = state.key !== tick
  const plans = state.plans

  const filtered = useMemo(() => {
    const q = search.trim().toLocaleLowerCase('vi')
    return plans.filter((plan) => {
      if (scopeFilter !== 'ALL' && plan.scope !== scopeFilter) return false
      if (coverageFilter !== 'ALL' && plan.coverageKind !== coverageFilter) return false
      if (riskFilter !== 'ALL' && plan.riskLevel !== riskFilter) return false
      if (statusFilter !== 'ALL' && plan.status !== statusFilter) return false
      if (q && !`${plan.nameVi} ${plan.nameEn} ${plan.planCode}`.toLocaleLowerCase('vi').includes(q)) return false
      return true
    })
  }, [plans, scopeFilter, coverageFilter, riskFilter, statusFilter, search])

  const openCreate = () => {
    setDraft(EMPTY_DRAFT)
    setFieldErrors({})
    setMutationError(null)
    setUnknownOutcome(false)
    setSuccess(null)
    setEditorMode({ kind: 'create' })
  }

  const openEdit = (plan: InsuranceReferencePlan) => {
    setDraft(planToDraft(plan))
    setFieldErrors({})
    setMutationError(null)
    setUnknownOutcome(false)
    setSuccess(null)
    setEditorMode({ kind: 'edit', plan })
  }

  const openDetail = async (plan: InsuranceReferencePlan) => {
    setDetailPlan(plan)
    try {
      const fresh = await insuranceReferencePlanApi.detail(supplierId, plan.planCode)
      setDetailPlan(fresh)
    } catch {
      // Keep list snapshot if background detail read fails transiently.
    }
  }

  const handleSave = async (event: FormEvent) => {
    event.preventDefault()
    if (!canUpdate || !editorMode || lockRef.current || unknownOutcome) return

    const errors = validateInsurancePlanDraft(draft, editorMode.kind)
    if (Object.keys(errors).length > 0) {
      setFieldErrors(errors)
      return
    }
    setFieldErrors({})
    setMutationError(null)
    setSuccess(null)
    setBusy(true)
    lockRef.current = true
    try {
      if (editorMode.kind === 'create') {
        const created = await insuranceReferencePlanApi.create(supplierId, buildInsurancePlanPayload(draft))
        setEditorMode(null)
        setSuccess(`Đã thêm gói bảo hiểm tham chiếu ${created.nameVi} (${created.planCode}).`)
      } else {
        const updated = await insuranceReferencePlanApi.update(supplierId, editorMode.plan.planCode, {
          ...buildInsurancePlanPayload(draft, editorMode.plan.revision),
          planCode: editorMode.plan.planCode,
          expectedRevision: editorMode.plan.revision,
        })
        setEditorMode(null)
        setSuccess(`Đã cập nhật gói bảo hiểm ${updated.nameVi} (phiên bản ${updated.revision}).`)
      }
      refresh(true)
    } catch (err: unknown) {
      if (mutationOutcomeUnknown(err)) {
        setUnknownOutcome(true)
        setMutationError('Kết nối gián đoạn trước khi máy chủ xác nhận kết quả lưu. Hãy tải lại danh mục để đối chiếu trước khi gửi lại.')
      } else {
        const code = err && typeof err === 'object' && 'code' in err ? String(err.code) : ''
        if (code === 'INSURANCE_PLAN_REVISION_STALE' && editorMode.kind === 'edit') {
          try {
            const latest = await insuranceReferencePlanApi.detail(supplierId, editorMode.plan.planCode)
            setEditorMode({ kind: 'edit', plan: latest })
            setDraft(planToDraft(latest))
          } catch {
            // Fall through to error message
          }
          refresh(false)
        }
        setMutationError(formatSupplierV3Error(err, 'Không thể lưu gói bảo hiểm tham chiếu.'))
      }
    } finally {
      setBusy(false)
      lockRef.current = false
    }
  }

  const handleRetire = async () => {
    if (!canUpdate || !retireTarget || lockRef.current) return
    setBusy(true)
    setMutationError(null)
    setSuccess(null)
    lockRef.current = true
    try {
      const retired = await insuranceReferencePlanApi.retire(supplierId, retireTarget.planCode, retireTarget.revision)
      setRetireTarget(null)
      setSuccess(`Đã ngừng áp dụng gói bảo hiểm ${retired.nameVi} (${retired.planCode}). Các hồ sơ đã xác nhận vẫn được giữ nguyên.`)
      refresh(true)
    } catch (err: unknown) {
      setMutationError(formatSupplierV3Error(err, 'Không thể ngừng áp dụng gói bảo hiểm.'))
      refresh(false)
    } finally {
      setBusy(false)
      lockRef.current = false
    }
  }

  const handleDelete = async () => {
    if (!canUpdate || !deleteTarget || lockRef.current) return
    setBusy(true)
    setMutationError(null)
    setSuccess(null)
    lockRef.current = true
    try {
      await insuranceReferencePlanApi.deleteUnused(supplierId, deleteTarget.planCode, deleteTarget.revision)
      setDeleteTarget(null)
      setSuccess(`Đã xóa gói bảo hiểm chưa sử dụng ${deleteTarget.nameVi} (${deleteTarget.planCode}).`)
      refresh(true)
    } catch (err: unknown) {
      setMutationError(formatSupplierV3Error(err, 'Không thể xóa gói bảo hiểm tham chiếu.'))
      refresh(false)
    } finally {
      setBusy(false)
      lockRef.current = false
    }
  }

  return (
    <div className={styles.tabPanel}>
      <Panel
        title="Danh mục gói bảo hiểm"
        subtitle="Quản lý các gói tham chiếu cho chuyến khởi hành"
        actions={
          <div className={styles.actionRow}>
            {canUpdate && (
              <Button size="compact" autoWidth onClick={openCreate} disabled={busy}>
                + Thêm gói
              </Button>
            )}
            <Button tone="secondary" size="compact" autoWidth onClick={() => refresh(false)} disabled={loading || busy}>
              Làm mới
            </Button>
          </div>
        }
      >
        {!canUpdate && (
          <div style={{ marginBottom: 'var(--space-3)' }}>
            <Notice tone="info" title="Chế độ chỉ đọc">
              Tài khoản của bạn chưa có quyền cập nhật danh mục gói bảo hiểm tham chiếu (SUPPLIER_UPDATE).
            </Notice>
          </div>
        )}

        {success && (
          <div style={{ marginBottom: 'var(--space-3)' }}>
            <Notice tone="success" title="Đã cập nhật danh mục bảo hiểm">
              {success}
            </Notice>
          </div>
        )}

        {mutationError && !editorMode && !retireTarget && !deleteTarget && (
          <div style={{ marginBottom: 'var(--space-3)' }}>
            <Notice tone="error" title="Thao tác chưa hoàn tất">
              {mutationError}
            </Notice>
          </div>
        )}

        <div className={styles.insuranceToolbar}>
          <Field label="Phạm vi" htmlFor="ins-filter-scope">
            <select
              id="ins-filter-scope"
              className={controls.select}
              value={scopeFilter}
              onChange={(e) => setScopeFilter(e.target.value as 'ALL' | InsurancePlanScope)}
            >
              <option value="ALL">Tất cả</option>
              <option value="DOMESTIC">Nội địa</option>
              <option value="INTERNATIONAL">Quốc tế</option>
            </select>
          </Field>
          <Field label="Loại bảo hiểm" htmlFor="ins-filter-coverage">
            <select
              id="ins-filter-coverage"
              className={controls.select}
              value={coverageFilter}
              onChange={(e) => setCoverageFilter(e.target.value as 'ALL' | InsuranceCoverageKind)}
            >
              <option value="ALL">Tất cả</option>
              <option value="BASELINE">Cơ sở</option>
              <option value="OPTIONAL_ADDON">Bổ sung</option>
              <option value="BOTH">Cơ sở và bổ sung</option>
            </select>
          </Field>
          <Field label="Mức rủi ro" htmlFor="ins-filter-risk">
            <select
              id="ins-filter-risk"
              className={controls.select}
              value={riskFilter}
              onChange={(e) => setRiskFilter(e.target.value as 'ALL' | InsuranceRiskLevel)}
            >
              <option value="ALL">Tất cả</option>
              <option value="LOW">Rủi ro thấp</option>
              <option value="MEDIUM">Rủi ro trung bình</option>
              <option value="HIGH">Rủi ro cao</option>
            </select>
          </Field>
          <Field label="Tình trạng" htmlFor="ins-filter-status">
            <select
              id="ins-filter-status"
              className={controls.select}
              value={statusFilter}
              onChange={(e) => setStatusFilter(e.target.value as 'ALL' | InsurancePlanStatus)}
            >
              <option value="ALL">Tất cả</option>
              <option value="ESTIMATE">Gói tham chiếu</option>
              <option value="RETIRED">Ngừng áp dụng</option>
            </select>
          </Field>
          <Field label="Tìm tên hoặc mã gói" htmlFor="ins-filter-search">
            <input
              id="ins-filter-search"
              type="search"
              className={controls.input}
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Tên gói hoặc mã..."
            />
          </Field>
        </div>

        {loading ? (
          <Loading label="Đang tải danh mục gói bảo hiểm tham chiếu…" />
        ) : state.error ? (
          <Notice tone="error" title="Chưa tải được danh mục gói bảo hiểm">
            <p>{state.error}</p>
            <Button tone="secondary" size="compact" onClick={() => refresh(false)}>
              Thử lại
            </Button>
          </Notice>
        ) : filtered.length === 0 ? (
          <Empty title={plans.length === 0 ? 'Chưa có gói bảo hiểm tham chiếu' : 'Không tìm thấy gói bảo hiểm phù hợp'}>
            {plans.length === 0
              ? 'Thêm gói bảo hiểm tham chiếu để bộ phận Tài chính có thể chọn áp dụng cho các chuyến khởi hành.'
              : 'Thử thay đổi bộ lọc phạm vi, mức rủi ro hoặc từ khóa tìm kiếm.'}
          </Empty>
        ) : (
          <div className={styles.tableScroll}>
            <DataTable
              label="Danh mục gói bảo hiểm tham chiếu"
              headers={['Tên gói', 'Loại bảo hiểm', 'Phạm vi', 'Phí/người/ngày', 'Hiệu lực', 'Tình trạng', 'Thao tác']}
              numericColumns={[3]}
            >
              {filtered.map((plan) => (
                <tr key={plan.planCode}>
                  <th scope="row">
                    <button type="button" className={styles.catalogName} onClick={() => void openDetail(plan)}>
                      {plan.nameVi}
                    </button>
                    <div className={styles.subtext}>
                      {INSURANCE_RISK_LABELS[plan.riskLevel]} · {plan.planCode}
                    </div>
                  </th>
                  <td>{INSURANCE_COVERAGE_LABELS[plan.coverageKind]}</td>
                  <td>{INSURANCE_SCOPE_LABELS[plan.scope]}</td>
                  <td data-numeric="true">{formatVndReference(plan.premiumPerPersonDayVnd)}</td>
                  <td>
                    {formatIsoDate(plan.effectiveFrom)} – {plan.effectiveTo ? formatIsoDate(plan.effectiveTo) : 'Không giới hạn'}
                  </td>
                  <td>
                    <Badge
                      label={INSURANCE_STATUS_LABELS[plan.status]}
                      tone={plan.status === 'ESTIMATE' ? 'info' : 'neutral'}
                    />
                    {plan.effectiveTo && plan.effectiveTo < new Date().toISOString().slice(0, 10) && (
                      <div className={styles.subtext}>Đã quá hạn hiệu lực</div>
                    )}
                  </td>
                  <td>
                    <ActionOverflowMenu
                      label={`Thao tác gói ${plan.nameVi}`}
                      disabled={busy}
                      items={[
                        { id: 'detail', label: 'Xem chi tiết', onSelect: () => void openDetail(plan) },
                        ...(canUpdate && plan.status === 'ESTIMATE'
                          ? [
                              { id: 'edit', label: 'Chỉnh sửa', onSelect: () => openEdit(plan) },
                              {
                                id: 'retire',
                                label: 'Ngừng áp dụng',
                                onSelect: () => {
                                  setMutationError(null)
                                  setRetireTarget(plan)
                                },
                              },
                            ]
                          : []),
                        ...(canUpdate
                          ? [
                              {
                                id: 'delete',
                                label: 'Xóa gói chưa dùng',
                                danger: true,
                                onSelect: () => {
                                  setMutationError(null)
                                  setDeleteTarget(plan)
                                },
                              },
                            ]
                          : []),
                      ]}
                    />
                  </td>
                </tr>
              ))}
            </DataTable>
          </div>
        )}

        <p className={styles.subtext} style={{ marginTop: 'var(--space-3)' }}>
          Gói tham chiếu được Finance sử dụng để lựa chọn bảo hiểm phù hợp với từng chuyến.
        </p>
      </Panel>

      {editorMode && (
        <Modal
          large
          title={editorMode.kind === 'create' ? 'Thêm gói bảo hiểm tham chiếu' : `Chỉnh sửa gói ${editorMode.plan.planCode}`}
          busy={busy}
          onClose={() => setEditorMode(null)}
          footer={
            <>
              <Button tone="secondary" disabled={busy} onClick={() => setEditorMode(null)}>
                Hủy
              </Button>
              {unknownOutcome ? (
                <Button
                  tone="secondary"
                  onClick={() => {
                    setUnknownOutcome(false)
                    setEditorMode(null)
                    refresh(true)
                  }}
                >
                  Tải lại để đối chiếu
                </Button>
              ) : (
                <Button type="submit" form="insurance-plan-form" busy={busy}>
                  {editorMode.kind === 'create' ? 'Lưu gói bảo hiểm' : 'Lưu thay đổi'}
                </Button>
              )}
            </>
          }
        >
          <form id="insurance-plan-form" className={styles.stack} onSubmit={(e) => void handleSave(e)}>
            {mutationError && (
              <Notice tone="error" title="Không thể lưu gói bảo hiểm">
                {mutationError}
              </Notice>
            )}

            <section className={styles.stack}>
              <h3 style={{ margin: 0, fontSize: 'var(--text-base)' }}>Thông tin gói</h3>
              <div className={styles.formGrid}>
                <Field
                  htmlFor="ins-plan-code"
                  label="Mã gói bảo hiểm *"
                  error={fieldErrors.planCode}
                  hint={editorMode.kind === 'edit' ? 'Mã gói không thể thay đổi sau khi đã tạo.' : 'Ví dụ: BH-PVI-VN-L-B'}
                >
                  <input
                    id="ins-plan-code"
                    className={controls.input}
                    value={draft.planCode}
                    readOnly={editorMode.kind === 'edit'}
                    disabled={editorMode.kind === 'edit'}
                    onChange={(e) => setDraft((d) => ({ ...d, planCode: e.target.value }))}
                  />
                </Field>
                <Field htmlFor="ins-coverage-kind" label="Loại bảo hiểm *">
                  <select
                    id="ins-coverage-kind"
                    className={controls.select}
                    value={draft.coverageKind}
                    onChange={(e) => setDraft((d) => ({ ...d, coverageKind: e.target.value as InsuranceCoverageKind }))}
                  >
                    <option value="BASELINE">Cơ sở (bắt buộc theo chuyến)</option>
                    <option value="OPTIONAL_ADDON">Bổ sung (khách tùy chọn)</option>
                      <option value="BOTH">Cơ sở và bổ sung</option>
                  </select>
                </Field>
                <Field htmlFor="ins-name-vi" label="Tên tiếng Việt *" error={fieldErrors.nameVi}>
                  <input
                    id="ins-name-vi"
                    className={controls.input}
                    value={draft.nameVi}
                    onChange={(e) => setDraft((d) => ({ ...d, nameVi: e.target.value }))}
                  />
                </Field>
                <Field htmlFor="ins-name-en" label="Tên tiếng Anh *" error={fieldErrors.nameEn}>
                  <input
                    id="ins-name-en"
                    className={controls.input}
                    value={draft.nameEn}
                    onChange={(e) => setDraft((d) => ({ ...d, nameEn: e.target.value }))}
                  />
                </Field>
              </div>
            </section>

            <section className={styles.stack}>
              <h3 style={{ margin: 0, fontSize: 'var(--text-base)' }}>Phạm vi áp dụng</h3>
              <div className={styles.formGrid}>
                <Field htmlFor="ins-scope" label="Phạm vi *">
                  <select
                    id="ins-scope"
                    className={controls.select}
                    value={draft.scope}
                    onChange={(e) => setDraft((d) => ({ ...d, scope: e.target.value as InsurancePlanScope }))}
                  >
                    <option value="DOMESTIC">Nội địa</option>
                    <option value="INTERNATIONAL">Quốc tế</option>
                  </select>
                </Field>
                <Field htmlFor="ins-risk" label="Mức rủi ro *">
                  <select
                    id="ins-risk"
                    className={controls.select}
                    value={draft.riskLevel}
                    onChange={(e) => setDraft((d) => ({ ...d, riskLevel: e.target.value as InsuranceRiskLevel }))}
                  >
                    <option value="LOW">Rủi ro thấp</option>
                    <option value="MEDIUM">Rủi ro trung bình</option>
                    <option value="HIGH">Rủi ro cao</option>
                  </select>
                </Field>
                <Field htmlFor="ins-from" label="Hiệu lực từ *" error={fieldErrors.effectiveFrom}>
                  <input
                    id="ins-from"
                    type="date"
                    className={controls.input}
                    value={draft.effectiveFrom}
                    onChange={(e) => setDraft((d) => ({ ...d, effectiveFrom: e.target.value }))}
                  />
                </Field>
                <Field htmlFor="ins-to" label="Hiệu lực đến" error={fieldErrors.effectiveTo}>
                  <input
                    id="ins-to"
                    type="date"
                    className={controls.input}
                    value={draft.effectiveTo}
                    onChange={(e) => setDraft((d) => ({ ...d, effectiveTo: e.target.value }))}
                  />
                </Field>
              </div>
            </section>

            <section className={styles.stack}>
              <h3 style={{ margin: 0, fontSize: 'var(--text-base)' }}>Chi phí và quyền lợi</h3>
              <div className={styles.formGrid}>
                <Field
                  htmlFor="ins-premium"
                  label="Phí bảo hiểm / người / ngày (VND) *"
                  error={fieldErrors.premiumPerPersonDayVnd}
                >
                  <input
                    id="ins-premium"
                    inputMode="decimal"
                    className={controls.input}
                    value={draft.premiumPerPersonDayVnd}
                    onChange={(e) => setDraft((d) => ({ ...d, premiumPerPersonDayVnd: e.target.value }))}
                    placeholder="35000"
                  />
                </Field>
                <Field
                  htmlFor="ins-sum-insured"
                  label="Số tiền bảo hiểm tham chiếu (VND) *"
                  error={fieldErrors.targetSumInsuredVnd}
                >
                  <input
                    id="ins-sum-insured"
                    inputMode="decimal"
                    className={controls.input}
                    value={draft.targetSumInsuredVnd}
                    onChange={(e) => setDraft((d) => ({ ...d, targetSumInsuredVnd: e.target.value }))}
                    placeholder="200000000"
                  />
                </Field>
              </div>
              <Field htmlFor="ins-coverage-note" label="Phạm vi quyền lợi *" error={fieldErrors.coverageNote}>
                <textarea
                  id="ins-coverage-note"
                  rows={3}
                  className={controls.textarea}
                  value={draft.coverageNote}
                  onChange={(e) => setDraft((d) => ({ ...d, coverageNote: e.target.value }))}
                />
              </Field>
              <Field htmlFor="ins-exclusions" label="Điều khoản loại trừ *" error={fieldErrors.exclusions}>
                <textarea
                  id="ins-exclusions"
                  rows={3}
                  className={controls.textarea}
                  value={draft.exclusions}
                  onChange={(e) => setDraft((d) => ({ ...d, exclusions: e.target.value }))}
                />
              </Field>
            </section>

            <section className={styles.stack}>
              <h3 style={{ margin: 0, fontSize: 'var(--text-base)' }}>Nguồn tham chiếu</h3>
              <Field htmlFor="ins-source-url" label="Đường dẫn tài liệu điều khoản" error={fieldErrors.sourceUrl}>
                <input
                  id="ins-source-url"
                  type="url"
                  className={controls.input}
                  value={draft.sourceUrl}
                  onChange={(e) => setDraft((d) => ({ ...d, sourceUrl: e.target.value }))}
                  placeholder="https://..."
                />
              </Field>
            </section>
          </form>
        </Modal>
      )}

      {detailPlan && (
        <Modal title={detailPlan.nameVi} onClose={() => setDetailPlan(null)}>
          <dl className={styles.defList}>
            <div className={styles.defItem}>
              <dt>Mã gói</dt>
              <dd>{detailPlan.planCode}</dd>
            </div>
            <div className={styles.defItem}>
              <dt>Tên tiếng Anh</dt>
              <dd>{detailPlan.nameEn}</dd>
            </div>
            <div className={styles.defItem}>
              <dt>Loại bảo hiểm</dt>
              <dd>{INSURANCE_COVERAGE_LABELS[detailPlan.coverageKind]}</dd>
            </div>
            <div className={styles.defItem}>
              <dt>Phạm vi &amp; Mức rủi ro</dt>
              <dd>
                {INSURANCE_SCOPE_LABELS[detailPlan.scope]} · {INSURANCE_RISK_LABELS[detailPlan.riskLevel]}
              </dd>
            </div>
            <div className={styles.defItem}>
              <dt>Phí / người / ngày</dt>
              <dd>{formatVndReference(detailPlan.premiumPerPersonDayVnd)}</dd>
            </div>
            <div className={styles.defItem}>
              <dt>Số tiền bảo hiểm tham chiếu</dt>
              <dd>{formatVndReference(detailPlan.targetSumInsuredVnd)}</dd>
            </div>
            <div className={styles.defItem}>
              <dt>Thời gian hiệu lực</dt>
              <dd>
                {formatIsoDate(detailPlan.effectiveFrom)} –{' '}
                {detailPlan.effectiveTo ? formatIsoDate(detailPlan.effectiveTo) : 'Không giới hạn'}
              </dd>
            </div>
            <div className={styles.defItem}>
              <dt>Tình trạng</dt>
              <dd>
                <Badge
                  label={INSURANCE_STATUS_LABELS[detailPlan.status]}
                  tone={detailPlan.status === 'ESTIMATE' ? 'info' : 'neutral'}
                />
              </dd>
            </div>
            <div className={`${styles.defItem} ${styles.fullSpan}`}>
              <dt>Phạm vi quyền lợi</dt>
              <dd>{detailPlan.coverageNote}</dd>
            </div>
            <div className={`${styles.defItem} ${styles.fullSpan}`}>
              <dt>Điều khoản loại trừ</dt>
              <dd>{detailPlan.exclusions}</dd>
            </div>
            {detailPlan.sourceUrl && (
              <div className={`${styles.defItem} ${styles.fullSpan}`}>
                <dt>Tài liệu tham chiếu</dt>
                <dd>
                  <a href={detailPlan.sourceUrl} target="_blank" rel="noreferrer">
                    {detailPlan.sourceUrl}
                  </a>
                </dd>
              </div>
            )}
            <div className={`${styles.defItem} ${styles.fullSpan}`}>
              <dt>Thông tin kỹ thuật</dt>
              <dd className={styles.subtext}>Phiên bản: {detailPlan.revision}</dd>
            </div>
          </dl>
        </Modal>
      )}

      {retireTarget && (
        <Modal
          title={`Ngừng áp dụng gói ${retireTarget.nameVi}?`}
          busy={busy}
          onClose={() => setRetireTarget(null)}
          footer={
            <>
              <Button tone="secondary" disabled={busy} onClick={() => setRetireTarget(null)}>
                Hủy
              </Button>
              <Button busy={busy} onClick={() => void handleRetire()}>
                Xác nhận ngừng áp dụng
              </Button>
            </>
          }
        >
          <p>
            Ngừng áp dụng gói bảo hiểm này đối với các lựa chọn mới? Những hồ sơ và booking đã xác nhận trước đó vẫn giữ
            thông tin đã ghi nhận theo quy định của hệ thống.
          </p>
          {mutationError && (
            <Notice tone="error" title="Không thể ngừng áp dụng">
              {mutationError}
            </Notice>
          )}
        </Modal>
      )}

      {deleteTarget && (
        <Modal
          title={`Xóa gói bảo hiểm ${deleteTarget.nameVi}?`}
          busy={busy}
          onClose={() => setDeleteTarget(null)}
          footer={
            <>
              <Button tone="secondary" disabled={busy} onClick={() => setDeleteTarget(null)}>
                Hủy
              </Button>
              <Button tone="danger" busy={busy} onClick={() => void handleDelete()}>
                Xóa gói chưa dùng
              </Button>
            </>
          }
        >
          <p>
            Chỉ có thể xóa gói bảo hiểm khi chưa từng được sử dụng trong bất kỳ hồ sơ chuyến nào. Nếu gói đã phát sinh
            lịch sử, hệ thống sẽ từ chối xóa để bảo toàn dữ liệu đối chiếu.
          </p>
          {mutationError && (
            <Notice tone="error" title="Không thể xóa gói bảo hiểm">
              {mutationError}
            </Notice>
          )}
        </Modal>
      )}
    </div>
  )
}
