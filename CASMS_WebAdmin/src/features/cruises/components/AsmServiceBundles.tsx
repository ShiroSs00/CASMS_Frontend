import { useCallback, useId, useRef, useState } from 'react'
import { ApiError, apiRequest, useReadQuery } from '@/shared/api'
import { businessErrorMessage } from '@/shared/api/business-errors'
import { Badge, Button, DataTable, Empty, Field, Loading, Modal, Notice, Panel, RecordFacts } from '@/shared/ui'
import {
  serviceBundleApi,
  type BundleComponentKind,
  type BundleStatus,
  type BundleView,
  type BundleVoucherType,
} from '../api/service-bundle-api'
import { decodeActivities, type ScopedActivity } from '../api/scoped-activity'
import { formatMoney } from '../model/crm-v3-economics'
import {
  buildBundleInput,
  bundleErrorMessages,
  bundleQuotaSummary,
  bundleStatusLabels,
  bundleStatusTones,
  bundleToDraft,
  emptyBundleDraft,
  formatBundleVoucherSummary,
  validateBundleDraft,
  voucherTypeLabels,
  type BundleDraft,
} from '../model/service-bundle'
import styles from './CrmV3.module.css'

type ServingWindowOption = {
  id: string
  serviceId?: string
  name: string
  cruiseStopId?: string | null
}

function bundleErrorText(cause: unknown): string {
  if (cause instanceof ApiError) {
    return bundleErrorMessages[cause.code ?? ''] ?? businessErrorMessage(cause.code, cause.message)
  }
  return cause instanceof Error ? cause.message : 'Chưa hoàn tất thao tác gói dịch vụ.'
}

export function AsmServiceBundles({
  cruiseId,
  readOnly,
  onChanged,
}: {
  cruiseId: string
  readOnly: boolean
  onChanged?: () => void
}) {
  const queryKey = `v3-service-bundles:${cruiseId}`
  const bundles = useReadQuery(
    queryKey,
    useCallback(signal => serviceBundleApi.list(cruiseId, signal), [cruiseId]),
    queryKey,
  )
  const [editor, setEditor] = useState<{ existing: BundleView | null; draft: BundleDraft; expectedRevision: number | null } | null>(null)
  const [savedMessage, setSavedMessage] = useState('')
  const [staleConflict, setStaleConflict] = useState<BundleView | null>(null)
  const [submitError, setSubmitError] = useState('')
  const [fieldErrors, setFieldErrors] = useState<Record<string, string>>({})
  const [busy, setBusy] = useState(false)
  const [pickerKind, setPickerKind] = useState<BundleComponentKind>('SERVICE')
  const [pickerOccurrenceId, setPickerOccurrenceId] = useState('')
  const [pickerQty, setPickerQty] = useState('1')
  const lock = useRef(false)
  const formId = useId()

  const loadPrograms = Boolean(editor && !readOnly)
  const activities = useReadQuery(
    `bundle-activities:${cruiseId}:${loadPrograms}`,
    useCallback(
      async signal => {
        if (!loadPrograms) return null
        return decodeActivities(
          await apiRequest<ScopedActivity[]>(`/cruise-plans/${encodeURIComponent(cruiseId)}/activities`, { signal }),
          cruiseId,
        )
      },
      [cruiseId, loadPrograms],
    ),
  )
  const servingWindows = useReadQuery(
    `bundle-services:${cruiseId}:${loadPrograms}`,
    useCallback(
      signal => (loadPrograms ? apiRequest<ServingWindowOption[]>(`/cruise-plans/${encodeURIComponent(cruiseId)}/serving-windows`, { signal }) : Promise.resolve(null)),
      [cruiseId, loadPrograms],
    ),
  )

  const openCreate = () => {
    setSubmitError('')
    setFieldErrors({})
    setStaleConflict(null)
    setPickerKind('SERVICE')
    setPickerOccurrenceId('')
    setPickerQty('1')
    setEditor({ existing: null, draft: emptyBundleDraft(), expectedRevision: null })
  }

  const openEdit = (bundle: BundleView) => {
    setSubmitError('')
    setFieldErrors({})
    setStaleConflict(null)
    setPickerKind('SERVICE')
    setPickerOccurrenceId('')
    setPickerQty('1')
    setEditor({ existing: bundle, draft: bundleToDraft(bundle), expectedRevision: bundle.commercialRevision })
  }

  const updateDraft = <K extends keyof BundleDraft>(key: K, value: BundleDraft[K]) => {
    setEditor(prev => (prev ? { ...prev, draft: { ...prev.draft, [key]: value } } : null))
    setFieldErrors(prev => ({ ...prev, [key]: '' }))
  }

  const onboardServices = (servingWindows.data ?? []).filter(w => !w.cruiseStopId && Boolean(w.serviceId))
  const onboardActivities = activities.data ?? []

  const addComponent = () => {
    if (!editor || !pickerOccurrenceId) return
    if (pickerKind === 'SERVICE') {
      const win = onboardServices.find(w => w.id === pickerOccurrenceId)
      if (!win || !win.serviceId) return
      const key = `SERVICE:${win.id}`
      if (editor.draft.components.some(c => c.key === key)) return
      updateDraft('components', [
        ...editor.draft.components,
        {
          key,
          kind: 'SERVICE',
          resourceId: win.serviceId,
          occurrenceId: win.id,
          label: win.name,
          quantityLimit: pickerQty.trim() || '1',
          unitCode: 'SESSION',
        },
      ])
    } else {
      const act = onboardActivities.find(a => a.id === pickerOccurrenceId)
      if (!act) return
      const key = `ACTIVITY:${act.id}`
      if (editor.draft.components.some(c => c.key === key)) return
      updateDraft('components', [
        ...editor.draft.components,
        {
          key,
          kind: 'ACTIVITY',
          resourceId: act.id,
          occurrenceId: act.id,
          label: act.name,
          quantityLimit: pickerQty.trim() || '1',
          unitCode: 'PERSON',
        },
      ])
    }
    setPickerOccurrenceId('')
    setPickerQty('1')
  }

  async function submit(event: React.FormEvent) {
    event.preventDefault()
    if (!editor || readOnly || lock.current || staleConflict) return
    const errors = validateBundleDraft(editor.draft, editor.existing)
    setFieldErrors(errors)
    if (Object.keys(errors).length > 0) return

    lock.current = true
    setBusy(true)
    setSubmitError('')
    try {
      const payload = buildBundleInput(editor.draft, editor.expectedRevision)
      if (editor.existing) {
        const updated = await serviceBundleApi.update(cruiseId, editor.existing.packageId, payload)
        setSavedMessage(`Đã cập nhật gói ${updated.packageCode} (phiên bản thương mại ${updated.commercialRevision}).`)
      } else {
        const created = await serviceBundleApi.create(cruiseId, payload)
        setSavedMessage(`Đã tạo gói dịch vụ ${created.packageCode} (phiên bản thương mại ${created.commercialRevision}).`)
      }
      setEditor(null)
      bundles.retry()
      onChanged?.()
    } catch (cause) {
      setSubmitError(bundleErrorText(cause))
      if (cause instanceof ApiError && cause.status === 409 && cause.code === 'SERVICE_PACKAGE_STALE_REVISION' && editor.existing) {
        try {
          const latest = await serviceBundleApi.get(cruiseId, editor.existing.packageId)
          setStaleConflict(latest)
          bundles.retry()
        } catch {
          bundles.retry()
        }
      }
    } finally {
      lock.current = false
      setBusy(false)
    }
  }

  const rows = bundles.data ?? []

  return (
    <Panel
      title="Gói dịch vụ & Ưu đãi độc lập (V3)"
      subtitle="Chỉ gồm dịch vụ và hoạt động trên tàu (không gồm cabin và tour bờ). Giá gốc và giảm giá do máy chủ tính từ giá bán chính thức đã duyệt."
    >
      <div className={styles.section}>
        {savedMessage && <Notice title="Đã lưu gói dịch vụ" tone="success"><p>{savedMessage}</p></Notice>}
        <div className={styles.head}>
          <p className={styles.muted}>
            Ưu đãi / voucher chỉ áp dụng trên phần gói dịch vụ, không giảm giá cabin, thuế phí cảng hoặc bảo hiểm.
          </p>
          <div style={{ display: 'flex', gap: '8px', flexWrap: 'wrap' }}>
            <Button tone="secondary" size="compact" disabled={bundles.loading} onClick={bundles.retry}>Làm mới</Button>
            {!readOnly && (
              <Button size="compact" onClick={openCreate}>Tạo gói dịch vụ</Button>
            )}
          </div>
        </div>

        {bundles.error instanceof ApiError && [401, 403].includes(bundles.error.status) ? (
          <p role="status" className={styles.muted}>Chưa có quyền đọc danh sách gói dịch vụ V3 của chuyến.</p>
        ) : bundles.error ? (
          <Notice title="Chưa tải được danh sách gói dịch vụ" tone="error">
            <p>{bundles.error.message}</p>
            <Button tone="secondary" size="compact" onClick={bundles.retry}>Thử lại</Button>
          </Notice>
        ) : bundles.loading ? (
          <Loading label="Đang tải gói dịch vụ V3…" />
        ) : rows.length === 0 ? (
          <Empty title="Chưa có gói dịch vụ độc lập nào cho chuyến này" />
        ) : (
          <DataTable
            label="Danh sách gói dịch vụ độc lập V3"
            headers={['Gói dịch vụ', 'Thành phần', 'Giá gốc / Giảm / Thuần', 'Ưu đãi / Voucher', 'Hạn mức bán', 'Trạng thái & Phiên bản', ...(readOnly ? [] : ['Thao tác'])]}
            numericColumns={[2, 4]}
          >
            {rows.map(bundle => {
              const quota = bundleQuotaSummary(bundle)
              return (
                <tr key={bundle.packageId}>
                  <th scope="row">
                    <strong>{bundle.packageCode}</strong> · {bundle.packageName}
                    {bundle.description && <p className={styles.muted}>{bundle.description}</p>}
                  </th>
                  <td>
                    <span>{bundle.components.length} thành phần</span>
                    {bundle.components.length > 0 && (
                      <details>
                        <summary>Chi tiết thành phần</summary>
                        <ul>
                          {bundle.components.map(c => (
                            <li key={c.componentKey}>
                              {c.kind === 'SERVICE' ? 'Dịch vụ' : 'Hoạt động'}: {c.resourceName} ({c.quantityLimit} {c.unitCode}) · {formatMoney(c.lineGrossAmount, c.currency)}
                            </li>
                          ))}
                        </ul>
                      </details>
                    )}
                  </td>
                  <td>
                    <div>Gốc: {formatMoney(bundle.grossPrice, bundle.currency)}</div>
                    <div>Giảm: {formatMoney(bundle.discountAmount, bundle.currency)}</div>
                    <div><strong>Thuần: {formatMoney(bundle.netPrice, bundle.currency)}</strong></div>
                  </td>
                  <td>{formatBundleVoucherSummary(bundle)}</td>
                  <td>
                    <div>Đã bán/giữ: {quota.soldOrHeldCount} / {quota.maxSaleQuantity}</div>
                    <div>Còn lại: <strong>{quota.quotaRemaining}</strong></div>
                    {quota.hasSoldOrHeldRights && (
                      <p className={styles.muted}>Quyền lợi khách đã mua được khóa theo bản chụp bất biến.</p>
                    )}
                  </td>
                  <td>
                    <Badge label={bundleStatusLabels[bundle.status]} tone={bundleStatusTones[bundle.status]} />
                    <p className={styles.muted}>Phiên bản TM {bundle.commercialRevision}</p>
                  </td>
                  {!readOnly && (
                    <td>
                      <Button tone="secondary" size="compact" onClick={() => openEdit(bundle)}>
                        Chỉnh sửa
                      </Button>
                    </td>
                  )}
                </tr>
              )
            })}
          </DataTable>
        )}
      </div>

      {editor && !readOnly && (
        <Modal
          wide
          title={editor.existing ? `Chỉnh sửa gói ${editor.existing.packageCode}` : 'Tạo gói dịch vụ độc lập (V3)'}
          busy={busy}
          dirty
          onClose={() => setEditor(null)}
          footer={
            <>
              <Button tone="secondary" disabled={busy} data-overlay-dismiss onClick={() => setEditor(null)}>Hủy</Button>
              <Button type="submit" form={formId} busy={busy} disabled={busy || Boolean(staleConflict)}>
                {editor.existing ? 'Lưu thay đổi' : 'Tạo gói dịch vụ'}
              </Button>
            </>
          }
        >
          <form id={formId} className={styles.form} noValidate onSubmit={submit}>
            {editor.existing && editor.existing.soldOrHeldCount > 0 && (
              <Notice title="Bảo vệ quyền lợi khách đã mua / đang giữ chỗ" tone="info">
                <p>
                  Hiện có <strong>{editor.existing.soldOrHeldCount}</strong> gói đã bán hoặc đang giữ chỗ.
                  Mọi chỉnh sửa chỉ áp dụng cho phiên bản thương mại tiếp theo (cho đơn mới); quyền lợi của khách đã xác nhận được giữ nguyên trong bản chụp bất biến.
                  Để ngừng mở bán gói mới mà không ảnh hưởng khách cũ, chuyển trạng thái sang <strong>Đã lưu trữ</strong>.
                </p>
              </Notice>
            )}

            {submitError && <Notice title="Chưa lưu được gói dịch vụ" tone="error"><p>{submitError}</p></Notice>}

            {staleConflict && (
              <Notice title="Gói dịch vụ đã thay đổi trên máy chủ" tone="warning">
                <RecordFacts entries={[
                  ['Phiên bản thương mại mới nhất', String(staleConflict.commercialRevision)],
                  ['Trạng thái hiện hành', bundleStatusLabels[staleConflict.status]],
                  ['Hạn mức hiện hành', `${staleConflict.soldOrHeldCount} / ${staleConflict.maxSaleQuantity}`],
                  ['Giá thuần hiện hành', formatMoney(staleConflict.netPrice, staleConflict.currency)],
                ]} />
                <p>Nội dung bạn đang nhập vẫn được giữ. Đối chiếu dữ liệu mới nhất trước khi gửi lại.</p>
                <Button
                  tone="secondary"
                  size="compact"
                  onClick={() => {
                    setEditor(prev => (prev ? { ...prev, existing: staleConflict, expectedRevision: staleConflict.commercialRevision } : null))
                    setStaleConflict(null)
                    setSubmitError('')
                  }}
                >
                  Đã đối chiếu, tiếp tục lưu trên phiên bản {staleConflict.commercialRevision}
                </Button>
              </Notice>
            )}

            <fieldset disabled={busy} className={styles.formGrid}>
              <Field htmlFor={`${formId}-code`} label="Mã gói dịch vụ *" error={fieldErrors.packageCode}>
                <input
                  id={`${formId}-code`}
                  value={editor.draft.packageCode}
                  disabled={Boolean(editor.existing)}
                  maxLength={50}
                  onChange={e => updateDraft('packageCode', e.target.value)}
                />
              </Field>
              <Field htmlFor={`${formId}-name`} label="Tên gói dịch vụ *" error={fieldErrors.packageName}>
                <input
                  id={`${formId}-name`}
                  value={editor.draft.packageName}
                  maxLength={200}
                  onChange={e => updateDraft('packageName', e.target.value)}
                />
              </Field>
              <Field htmlFor={`${formId}-status`} label="Trạng thái mở bán *" hint="ACTIVE yêu cầu giá bán chính thức đã được OPS duyệt và kiểm tra sức chứa chia sẻ.">
                <select
                  id={`${formId}-status`}
                  value={editor.draft.status}
                  onChange={e => updateDraft('status', e.target.value as BundleStatus)}
                >
                  <option value="INACTIVE">Nháp / Tạm ngừng</option>
                  <option value="ACTIVE">Đang mở bán (ACTIVE)</option>
                  <option value="ARCHIVED">Đã lưu trữ (ngừng bán mới)</option>
                </select>
              </Field>
              <Field htmlFor={`${formId}-quota`} label="Hạn mức bán tối đa *" error={fieldErrors.maxSaleQuantity}>
                <input
                  id={`${formId}-quota`}
                  inputMode="numeric"
                  value={editor.draft.maxSaleQuantity}
                  onChange={e => updateDraft('maxSaleQuantity', e.target.value)}
                />
              </Field>
              <Field htmlFor={`${formId}-start`} label="Ngày bắt đầu bán">
                <input id={`${formId}-start`} type="date" value={editor.draft.startDate} onChange={e => updateDraft('startDate', e.target.value)} />
              </Field>
              <Field htmlFor={`${formId}-end`} label="Ngày kết thúc bán" error={fieldErrors.endDate}>
                <input id={`${formId}-end`} type="date" value={editor.draft.endDate} onChange={e => updateDraft('endDate', e.target.value)} />
              </Field>
              <div className={styles.block}>
                <Field htmlFor={`${formId}-desc`} label="Mô tả gói">
                  <textarea id={`${formId}-desc`} rows={2} maxLength={2000} value={editor.draft.description} onChange={e => updateDraft('description', e.target.value)} />
                </Field>
              </div>

              {/* Components */}
              <div className={styles.block}>
                <h4>Thành phần gói (chỉ Dịch vụ & Hoạt động trên tàu)</h4>
                {fieldErrors.components && <Notice title="Thiếu thành phần hợp lệ" tone="error"><p>{fieldErrors.components}</p></Notice>}
                <div style={{ display: 'flex', gap: '8px', flexWrap: 'wrap', alignItems: 'flex-end' }}>
                  <Field htmlFor={`${formId}-comp-kind`} label="Loại thành phần">
                    <select id={`${formId}-comp-kind`} value={pickerKind} onChange={e => { setPickerKind(e.target.value as BundleComponentKind); setPickerOccurrenceId('') }}>
                      <option value="SERVICE">Dịch vụ trên tàu</option>
                      <option value="ACTIVITY">Hoạt động trên tàu</option>
                    </select>
                  </Field>
                  <Field htmlFor={`${formId}-comp-item`} label={pickerKind === 'SERVICE' ? 'Chọn lịch dịch vụ' : 'Chọn hoạt động'}>
                    <select id={`${formId}-comp-item`} value={pickerOccurrenceId} onChange={e => setPickerOccurrenceId(e.target.value)}>
                      <option value="">Chọn thành phần</option>
                      {pickerKind === 'SERVICE'
                        ? onboardServices.map(w => <option key={w.id} value={w.id}>{w.name}</option>)
                        : onboardActivities.map(a => <option key={a.id} value={a.id}>{a.name}</option>)}
                    </select>
                  </Field>
                  <Field htmlFor={`${formId}-comp-qty`} label="Số lượt">
                    <input id={`${formId}-comp-qty`} inputMode="numeric" value={pickerQty} onChange={e => setPickerQty(e.target.value)} style={{ width: '80px' }} />
                  </Field>
                  <Button type="button" tone="secondary" size="compact" disabled={!pickerOccurrenceId} onClick={addComponent}>
                    Thêm thành phần
                  </Button>
                </div>
                {editor.draft.components.length > 0 && (
                  <ul>
                    {editor.draft.components.map(comp => (
                      <li key={comp.key} style={{ display: 'flex', gap: '8px', alignItems: 'center', marginTop: '6px' }}>
                        <span>{comp.kind === 'SERVICE' ? 'Dịch vụ' : 'Hoạt động'}: <strong>{comp.label}</strong> ({comp.quantityLimit} {comp.unitCode})</span>
                        <Button
                          type="button"
                          tone="text"
                          size="compact"
                          onClick={() => updateDraft('components', editor.draft.components.filter(c => c.key !== comp.key))}
                        >
                          Gỡ
                        </Button>
                      </li>
                    ))}
                  </ul>
                )}
              </div>

              {/* Voucher */}
              <div className={styles.block}>
                <h4>Ưu đãi / Voucher (chỉ giảm trên phần gói dịch vụ)</h4>
              </div>
              <Field htmlFor={`${formId}-vtype`} label="Loại ưu đãi">
                <select
                  id={`${formId}-vtype`}
                  value={editor.draft.voucherType}
                  onChange={e => updateDraft('voucherType', e.target.value as BundleVoucherType)}
                >
                  {(['NONE', 'PERCENT', 'FIXED'] as const).map(t => (
                    <option key={t} value={t}>{voucherTypeLabels[t]}</option>
                  ))}
                </select>
              </Field>
              {editor.draft.voucherType !== 'NONE' && (
                <>
                  <Field htmlFor={`${formId}-vval`} label={editor.draft.voucherType === 'PERCENT' ? 'Tỷ lệ giảm (%)' : 'Số tiền giảm (VND)'} error={fieldErrors.voucherValue}>
                    <input id={`${formId}-vval`} inputMode="decimal" value={editor.draft.voucherValue} onChange={e => updateDraft('voucherValue', e.target.value)} />
                  </Field>
                  <Field htmlFor={`${formId}-vcode`} label="Mã ưu đãi (để trống = tự động áp dụng)" hint="Để trống để giảm giá tự động; nhập mã để yêu cầu khách nhập mã khi đặt.">
                    <input id={`${formId}-vcode`} maxLength={50} value={editor.draft.voucherCode} onChange={e => updateDraft('voucherCode', e.target.value)} />
                  </Field>
                  <Field htmlFor={`${formId}-vmax`} label="Giảm tối đa (VND)" error={fieldErrors.voucherMaxDiscount}>
                    <input id={`${formId}-vmax`} inputMode="numeric" value={editor.draft.voucherMaxDiscount} onChange={e => updateDraft('voucherMaxDiscount', e.target.value)} />
                  </Field>
                  <Field htmlFor={`${formId}-vfrom`} label="Hiệu lực từ (UTC)">
                    <input id={`${formId}-vfrom`} type="datetime-local" value={editor.draft.voucherValidFrom} onChange={e => updateDraft('voucherValidFrom', e.target.value)} />
                  </Field>
                  <Field htmlFor={`${formId}-vto`} label="Hiệu lực đến (UTC)" error={fieldErrors.voucherValidTo}>
                    <input id={`${formId}-vto`} type="datetime-local" value={editor.draft.voucherValidTo} onChange={e => updateDraft('voucherValidTo', e.target.value)} />
                  </Field>
                </>
              )}
            </fieldset>
          </form>
        </Modal>
      )}
    </Panel>
  )
}
