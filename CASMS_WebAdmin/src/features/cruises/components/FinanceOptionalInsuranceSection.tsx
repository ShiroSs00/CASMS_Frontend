import { useCallback, useId, useMemo, useRef, useState } from 'react'
import { ApiError, useReadQuery } from '@/shared/api'
import { useSessionAccess } from '@/shared/auth'
import { journeyTime } from '@/shared/lib/journey-time'
import { mutationOutcomeUnknown } from '@/shared/lib/mutation-outcome'
import { Badge, Button, DataTable, Empty, Field, Loading, Modal, Notice, Panel } from '@/shared/ui'
import {
  createOptionalInsuranceAddon,
  listOptionalInsuranceAddons,
  type OptionalAddonInput,
  type OptionalAddonView,
} from '../api/insurance-api'
import { formatMoney } from '../model/crm-v3-economics'
import type { InsuranceSupplierOption } from '../model/finance-insurance-workflow'
import {
  buildOptionalAddonInput,
  emptyOptionalAddonDraft,
  optionalAddonMatchesInput,
  optionalInsuranceErrorText,
  validateOptionalAddonDraft,
  type OptionalAddonDraft,
  type OptionalAddonValidationErrors,
} from '../model/optional-insurance'
import styles from './FinanceInsurance.module.css'

type PendingOptionalAddonCreate = {
  payload: OptionalAddonInput
  draft: OptionalAddonDraft
  beforeIds: string[]
  message: string
}

const addonStatusLabels: Record<string, string> = {
  ACTIVE: 'Đang áp dụng',
  CONFIRMED: 'Đã xác nhận',
}

export function FinanceOptionalInsuranceSection({
  cruiseId,
  canCreate,
  suppliers,
  supplierSourceAvailable,
  supplierBlockedReason,
}: {
  cruiseId: string
  canCreate: boolean
  suppliers: readonly InsuranceSupplierOption[]
  supplierSourceAvailable: boolean
  supplierBlockedReason: string
}) {
  const access = useSessionAccess()
  const scopeKey = `${access.userId ?? 'anon'}:${cruiseId}`
  return (
    <FinanceOptionalInsuranceSectionInner
      key={scopeKey}
      scopeKey={scopeKey}
      cruiseId={cruiseId}
      canCreate={canCreate}
      suppliers={suppliers}
      supplierSourceAvailable={supplierSourceAvailable}
      supplierBlockedReason={supplierBlockedReason}
    />
  )
}

function FinanceOptionalInsuranceSectionInner({
  scopeKey,
  cruiseId,
  canCreate,
  suppliers,
  supplierSourceAvailable,
  supplierBlockedReason,
}: {
  scopeKey: string
  cruiseId: string
  canCreate: boolean
  suppliers: readonly InsuranceSupplierOption[]
  supplierSourceAvailable: boolean
  supplierBlockedReason: string
}) {
  const queryKey = `finance-optional-insurance:${scopeKey}`
  const addonsQuery = useReadQuery(
    queryKey,
    useCallback(signal => listOptionalInsuranceAddons(cruiseId, signal), [cruiseId]),
    queryKey,
  )

  const [modalOpen, setModalOpen] = useState(false)
  const [draft, setDraft] = useState<OptionalAddonDraft>(() => emptyOptionalAddonDraft())
  const [fieldErrors, setFieldErrors] = useState<OptionalAddonValidationErrors>({})
  const [submitError, setSubmitError] = useState('')
  const [savedMessage, setSavedMessage] = useState('')
  const [pendingCreate, setPendingCreate] = useState<PendingOptionalAddonCreate | null>(null)
  const [busy, setBusy] = useState(false)
  const lockRef = useRef(false)
  const formId = useId()

  const supplierById = useMemo(
    () => new Map(suppliers.map(s => [s.supplierId, s.name])),
    [suppliers],
  )
  const eligibleIds = useMemo(
    () => new Set(suppliers.map(s => s.supplierId)),
    [suppliers],
  )

  const updateField = <K extends keyof OptionalAddonDraft>(key: K, value: OptionalAddonDraft[K]) => {
    setDraft(prev => ({ ...prev, [key]: value }))
    setFieldErrors(prev => {
      const next = { ...prev }
      if (key === 'validFromLocal') delete next.validFrom
      else if (key === 'validToLocal') delete next.validTo
      else delete next[key as keyof OptionalAddonValidationErrors]
      return next
    })
  }

  const openModal = () => {
    if (pendingCreate) {
      setDraft(pendingCreate.draft)
      setSubmitError('')
      setModalOpen(true)
      return
    }
    setDraft(emptyOptionalAddonDraft())
    setFieldErrors({})
    setSubmitError('')
    setModalOpen(true)
  }

  async function reconcilePending(intent: PendingOptionalAddonCreate) {
    if (lockRef.current) return
    lockRef.current = true
    setBusy(true)
    setSubmitError('')
    try {
      const latest = await listOptionalInsuranceAddons(cruiseId)
      addonsQuery.retry()
      const matched = latest.find(
        item => !intent.beforeIds.includes(item.selectionId) && optionalAddonMatchesInput(item, intent.payload),
      )
      if (matched) {
        setPendingCreate(null)
        setModalOpen(false)
        setSavedMessage(`Đã xác minh gói bảo hiểm bổ sung ${matched.planCode} từ dữ liệu hiện hành trên máy chủ.`)
        return
      }
      setPendingCreate({
        ...intent,
        message: 'Chưa thấy gói bảo hiểm bổ sung mới trong danh sách từ máy chủ sau lỗi không rõ kết quả. Hệ thống không tự gửi lại POST để tránh tạo trùng; hãy dùng nút đối chiếu chỉ đọc.',
      })
    } catch {
      setPendingCreate({
        ...intent,
        message: 'Chưa đọc được danh sách đối chiếu từ máy chủ. Hệ thống không tự gửi lại POST; thử đối chiếu lại.',
      })
    } finally {
      lockRef.current = false
      setBusy(false)
    }
  }

  async function handleSubmit(event: React.FormEvent) {
    event.preventDefault()
    if (!canCreate || !supplierSourceAvailable || lockRef.current || pendingCreate) return

    const errors = validateOptionalAddonDraft(draft, eligibleIds)
    setFieldErrors(errors)
    if (Object.keys(errors).length > 0) return

    const payload = buildOptionalAddonInput(draft)
    const beforeIds = (addonsQuery.data ?? []).map(item => item.selectionId)

    lockRef.current = true
    setBusy(true)
    setSubmitError('')
    try {
      const created = await createOptionalInsuranceAddon(cruiseId, payload)
      setSavedMessage(`Đã thêm gói bảo hiểm bổ sung ${created.planCode}. Bảo hiểm cơ sở và tiến trình bàn giao không thay đổi.`)
      setModalOpen(false)
      setDraft(emptyOptionalAddonDraft())
      addonsQuery.retry()
    } catch (cause) {
      const uncertain = mutationOutcomeUnknown(cause) || (cause instanceof ApiError && cause.status >= 500)
      if (uncertain) {
        const intent: PendingOptionalAddonCreate = {
          payload,
          draft,
          beforeIds,
          message: 'Chưa xác nhận được kết quả tạo gói bảo hiểm bổ sung. Đang đối chiếu chỉ đọc…',
        }
        setPendingCreate(intent)
        lockRef.current = false
        setBusy(false)
        await reconcilePending(intent)
        return
      }
      setSubmitError(optionalInsuranceErrorText(cause))
    } finally {
      lockRef.current = false
      setBusy(false)
    }
  }

  const rows: OptionalAddonView[] = addonsQuery.data ?? []

  return (
    <Panel
      title="Gói bảo hiểm bổ sung (Tùy chọn cho hành khách)"
      subtitle="Hoàn toàn tách biệt với bảo hiểm cơ sở, không bắt buộc để hoàn tất bàn giao Tài chính và không kích hoạt chuyển bước phân bổ nhân sự."
    >
      <div className={styles.formStack}>
        {savedMessage && <Notice title="Đã tạo gói bảo hiểm bổ sung" tone="success"><p>{savedMessage}</p></Notice>}

        {pendingCreate && (
          <Notice title="Đang chờ đối chiếu kết quả tạo gói bảo hiểm bổ sung (chỉ đọc)" tone="warning">
            <p>{pendingCreate.message}</p>
            <p className={styles.subtitle}>
              Trạng thái chờ đối chiếu được giữ trong phiên làm việc hiện tại (không tự khôi phục sau khi tải lại trình duyệt) và khóa thao tác tạo trùng.
            </p>
            <div className={styles.footerActions}>
              <Button tone="secondary" size="compact" autoWidth disabled={busy} onClick={() => void reconcilePending(pendingCreate)}>
                Đối chiếu lại (chỉ đọc)
              </Button>
              {!modalOpen && (
                <Button tone="secondary" size="compact" autoWidth disabled={busy} onClick={openModal}>
                  Mở hộp thoại đối chiếu
                </Button>
              )}
            </div>
          </Notice>
        )}

        <div className={styles.headerTop}>
          <p className={styles.subtitle}>
            Đơn giá hiển thị theo mức VND/khách/ngày từ máy chủ; hệ thống không tự tính tổng phí cuối cùng theo số ngày giả định.
          </p>
          <div className={styles.footerActions}>
            <Button tone="secondary" size="compact" autoWidth disabled={addonsQuery.loading} onClick={addonsQuery.retry}>
              Làm mới
            </Button>
            {canCreate && (
              <Button
                size="compact"
                autoWidth
                disabled={!supplierSourceAvailable || Boolean(pendingCreate)}
                onClick={openModal}
              >
                Thêm gói bảo hiểm bổ sung
              </Button>
            )}
          </div>
        </div>

        {!supplierSourceAvailable && supplierBlockedReason && (
          <Notice title="Chưa thể tạo gói bảo hiểm bổ sung" tone="warning">
            <p>{supplierBlockedReason}</p>
          </Notice>
        )}

        {addonsQuery.error ? (
          <Notice title="Chưa tải được danh sách gói bảo hiểm bổ sung" tone="error">
            <p>{addonsQuery.error.message}</p>
            <Button tone="secondary" size="compact" autoWidth onClick={addonsQuery.retry}>Thử lại</Button>
          </Notice>
        ) : addonsQuery.loading ? (
          <Loading label="Đang tải gói bảo hiểm bổ sung…" />
        ) : rows.length === 0 ? (
          <Empty title="Chưa có gói bảo hiểm bổ sung nào cho chuyến này" />
        ) : (
          <DataTable
            label="Danh sách gói bảo hiểm bổ sung của chuyến"
            headers={['Mã gói & Nhà bảo hiểm', 'Phí / khách / ngày', 'Mức bảo hiểm', 'Hiệu lực', 'Chứng từ & Điều khoản', 'Trạng thái']}
            numericColumns={[1, 2]}
          >
            {rows.map(item => (
              <tr key={item.selectionId}>
                <th scope="row">
                  <strong>{item.planCode}</strong>
                  <p className={styles.subtitle}>{supplierById.get(item.supplierId) ?? `Nhà cung cấp (${item.supplierId.slice(0, 8)}…)`}</p>
                </th>
                <td>{formatMoney(item.premiumPerPersonDayVnd)} / khách / ngày</td>
                <td>{formatMoney(item.sumInsuredVnd)}</td>
                <td>
                  <div>{journeyTime(item.validFrom)}</div>
                  <div>→ {journeyTime(item.validTo)}</div>
                </td>
                <td>
                  <div>Số HĐ: {item.policyReference}</div>
                  <details>
                    <summary>Điều khoản & Loại trừ</summary>
                    <p><strong>Quyền lợi:</strong> {item.coverageTerms}</p>
                    <p><strong>Loại trừ:</strong> {item.exclusions || 'Không có ghi chú loại trừ.'}</p>
                  </details>
                </td>
                <td>
                  <Badge label={addonStatusLabels[item.status] ?? item.status} tone="success" />
                </td>
              </tr>
            ))}
          </DataTable>
        )}
      </div>

      {modalOpen && (
        <Modal
          wide
          title="Thêm gói bảo hiểm bổ sung (Tùy chọn)"
          busy={busy}
          dirty={!pendingCreate}
          onClose={() => setModalOpen(false)}
          footer={
            <>
              <Button tone="secondary" disabled={busy} data-overlay-dismiss onClick={() => setModalOpen(false)}>Đóng</Button>
              {pendingCreate ? (
                <Button tone="secondary" disabled={busy} onClick={() => void reconcilePending(pendingCreate)}>
                  Đối chiếu lại (chỉ đọc)
                </Button>
              ) : (
                <Button type="submit" form={formId} busy={busy} disabled={busy || !canCreate || !supplierSourceAvailable}>
                  Lưu gói bảo hiểm bổ sung
                </Button>
              )}
            </>
          }
        >
          <form id={formId} className={styles.formStack} noValidate onSubmit={handleSubmit}>
            {pendingCreate && (
              <Notice title="Đang chờ đối chiếu kết quả tạo gói (chỉ đọc)" tone="warning">
                <p>{pendingCreate.message}</p>
                <p className={styles.subtitle}>Hệ thống không tự gửi lại POST và khóa thao tác tạo trùng trong phiên hiện tại.</p>
              </Notice>
            )}
            {submitError && <Notice title="Chưa tạo được gói bảo hiểm bổ sung" tone="error"><p>{submitError}</p></Notice>}

            <Notice title="Lưu ý nghiệp vụ" tone="info">
              <p>Gói bảo hiểm bổ sung là lựa chọn thêm cho hành khách, không thay thế bảo hiểm cơ sở và không chuyển trạng thái bàn giao hồ sơ. Hiện máy chủ chỉ hỗ trợ tạo mới (chưa có API sửa hoặc xóa).</p>
            </Notice>

            <fieldset disabled={busy || Boolean(pendingCreate)} className={styles.formStack}>
              <div className={styles.twoCol}>
                <Field htmlFor={`${formId}-supplier`} label="Nhà bảo hiểm *" error={fieldErrors.supplierId}>
                  <select
                    id={`${formId}-supplier`}
                    value={draft.supplierId}
                    onChange={e => updateField('supplierId', e.target.value)}
                  >
                    <option value="">Chọn nhà bảo hiểm đủ điều kiện</option>
                    {suppliers.map(s => (
                      <option key={s.supplierId} value={s.supplierId}>{s.name}</option>
                    ))}
                  </select>
                </Field>
                <Field htmlFor={`${formId}-code`} label="Mã gói bảo hiểm bổ sung *" hint="Tối đa 100 ký tự, tự chuẩn hóa chữ hoa." error={fieldErrors.planCode}>
                  <input
                    id={`${formId}-code`}
                    maxLength={100}
                    placeholder="VD: PLUS-MEDICAL"
                    value={draft.planCode}
                    onChange={e => updateField('planCode', e.target.value)}
                  />
                </Field>
              </div>

              <div className={styles.twoCol}>
                <Field htmlFor={`${formId}-premium`} label="Phí mỗi khách/ngày (VND) *" hint="Phải lớn hơn 0 VND." error={fieldErrors.premiumPerPersonDayVnd}>
                  <input
                    id={`${formId}-premium`}
                    inputMode="decimal"
                    placeholder="50000"
                    value={draft.premiumPerPersonDayVnd}
                    onChange={e => updateField('premiumPerPersonDayVnd', e.target.value)}
                  />
                </Field>
                <Field htmlFor={`${formId}-sum`} label="Mức bảo hiểm (VND) *" hint="Phải lớn hơn 0 VND." error={fieldErrors.sumInsuredVnd}>
                  <input
                    id={`${formId}-sum`}
                    inputMode="decimal"
                    placeholder="1000000000"
                    value={draft.sumInsuredVnd}
                    onChange={e => updateField('sumInsuredVnd', e.target.value)}
                  />
                </Field>
              </div>

              <div className={styles.twoCol}>
                <Field htmlFor={`${formId}-from`} label="Bắt đầu hiệu lực (giờ VN, 24h) *" error={fieldErrors.validFrom}>
                  <input
                    id={`${formId}-from`}
                    type="datetime-local"
                    value={draft.validFromLocal}
                    onChange={e => updateField('validFromLocal', e.target.value)}
                  />
                </Field>
                <Field htmlFor={`${formId}-to`} label="Kết thúc hiệu lực (giờ VN, 24h) *" error={fieldErrors.validTo}>
                  <input
                    id={`${formId}-to`}
                    type="datetime-local"
                    value={draft.validToLocal}
                    onChange={e => updateField('validToLocal', e.target.value)}
                  />
                </Field>
              </div>

              <Field htmlFor={`${formId}-policy`} label="Số hợp đồng bảo hiểm *" hint="Tối đa 2.000 ký tự." error={fieldErrors.policyReference}>
                <input
                  id={`${formId}-policy`}
                  maxLength={2000}
                  value={draft.policyReference}
                  onChange={e => updateField('policyReference', e.target.value)}
                />
              </Field>

              <Field htmlFor={`${formId}-terms`} label="Điều khoản quyền lợi bảo hiểm *" hint="Tối đa 20.000 ký tự." error={fieldErrors.coverageTerms}>
                <textarea
                  id={`${formId}-terms`}
                  rows={3}
                  maxLength={20000}
                  value={draft.coverageTerms}
                  onChange={e => updateField('coverageTerms', e.target.value)}
                />
              </Field>

              <Field htmlFor={`${formId}-exclusions`} label="Các trường hợp loại trừ" hint="Tùy chọn, tối đa 20.000 ký tự." error={fieldErrors.exclusions}>
                <textarea
                  id={`${formId}-exclusions`}
                  rows={2}
                  maxLength={20000}
                  value={draft.exclusions}
                  onChange={e => updateField('exclusions', e.target.value)}
                />
              </Field>
            </fieldset>
          </form>
        </Modal>
      )}
    </Panel>
  )
}
