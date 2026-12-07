import { useCallback, useState } from 'react'
import { ApiError, apiRequest, useReadQuery } from '@/shared/api'
import { businessErrorMessage } from '@/shared/api/business-errors'
import { Badge, Button, DataTable, Empty, Field, Loading, Modal, Notice, Panel } from '@/shared/ui'
import {
  cruiseServiceBundleApi,
  type BundleComponentKind,
  type ServiceBundle,
  type ServiceBundleInput,
} from '../api/cruise-service-bundle-api'
import { decodeActivities, type ScopedActivity } from '../api/scoped-activity'
import styles from './AsmCruiseWorkspace.module.css'

type OptionItem = { id: string; name: string }
type ProgramOptionsDto = { services?: OptionItem[] }

type ComponentRow = {
  kind: BundleComponentKind
  resourceId: string
  quantityLimit: string
  unitCode: string
}

type BundleDraft = {
  packageId: string | null
  expectedRevision: number | null
  packageCode: string
  packageName: string
  description: string
  maxSaleQuantity: string
  startDate: string
  endDate: string
  voucherType: '' | 'FIXED_AMOUNT' | 'PERCENTAGE'
  voucherValue: string
  voucherCode: string
  voucherMaxDiscount: string
  components: ComponentRow[]
}

const emptyDraft = (): BundleDraft => ({
  packageId: null,
  expectedRevision: null,
  packageCode: '',
  packageName: '',
  description: '',
  maxSaleQuantity: '',
  startDate: '',
  endDate: '',
  voucherType: '',
  voucherValue: '',
  voucherCode: '',
  voucherMaxDiscount: '',
  components: [{ kind: 'SERVICE', resourceId: '', quantityLimit: '1', unitCode: '' }],
})

const fmtVnd = (v: string | number | null | undefined) => {
  if (v === null || v === undefined || v === '') return '—'
  const n = Number(v)
  return Number.isFinite(n) ? `${n.toLocaleString('vi-VN')} ₫` : String(v)
}

const formatError = (cause: unknown, fallback: string) =>
  cause instanceof ApiError
    ? (cause.code ? businessErrorMessage(cause.code, cause.message || fallback) : cause.message || fallback)
    : cause instanceof Error
      ? cause.message || fallback
      : fallback

export function AsmServiceBundleWorkspace({
  cruiseId,
  editable,
  onChanged,
}: {
  cruiseId: string
  editable: boolean
  onChanged: () => void
}) {
  const [epoch, setEpoch] = useState(0)
  const [draft, setDraft] = useState<BundleDraft | null>(null)
  const [saving, setSaving] = useState(false)
  const [formError, setFormError] = useState('')
  const [feedback, setFeedback] = useState('')

  const bundlesQuery = useReadQuery(
    `asm-service-bundles:${cruiseId}:${epoch}`,
    useCallback(signal => cruiseServiceBundleApi.list(cruiseId, signal), [cruiseId]),
  )

  const resourcesQuery = useReadQuery(
    `asm-bundle-resources:${cruiseId}:${Boolean(draft)}`,
    useCallback(
      async signal => {
        if (!draft) return null
        const [opts, acts] = await Promise.all([
          apiRequest<ProgramOptionsDto>(`/cruise-plans/${encodeURIComponent(cruiseId)}/program-options`, { signal }),
          apiRequest<ScopedActivity[]>(`/cruise-plans/${encodeURIComponent(cruiseId)}/activities`, { signal })
            .then(rows => decodeActivities(rows, cruiseId)),
        ])
        return {
          services: opts.services ?? [],
          activities: acts.map(a => ({ id: a.id, name: a.name })),
        }
      },
      [cruiseId, draft],
    ),
  )

  function openCreate() {
    setFormError('')
    setDraft(emptyDraft())
  }

  function openEdit(bundle: ServiceBundle) {
    setFormError('')
    setDraft({
      packageId: bundle.packageId,
      expectedRevision: bundle.commercialRevision,
      packageCode: bundle.packageCode,
      packageName: bundle.packageName,
      description: bundle.description ?? '',
      maxSaleQuantity: bundle.maxSaleQuantity != null ? String(bundle.maxSaleQuantity) : '',
      startDate: bundle.startDate ?? '',
      endDate: bundle.endDate ?? '',
      voucherType: bundle.voucherType === 'FIXED_AMOUNT' || bundle.voucherType === 'PERCENTAGE' ? bundle.voucherType : '',
      voucherValue: bundle.voucherValue != null ? String(bundle.voucherValue) : '',
      voucherCode: bundle.voucherCode ?? '',
      voucherMaxDiscount: bundle.voucherMaxDiscount != null ? String(bundle.voucherMaxDiscount) : '',
      components:
        bundle.components.length > 0
          ? bundle.components.map(c => ({
              kind: c.kind === 'ONBOARD_ACTIVITY' ? 'ONBOARD_ACTIVITY' : 'SERVICE',
              resourceId: c.resourceId,
              quantityLimit: String(c.quantityLimit),
              unitCode: c.unitCode ?? '',
            }))
          : [{ kind: 'SERVICE', resourceId: '', quantityLimit: '1', unitCode: '' }],
    })
  }

  async function handleSave() {
    if (!draft) return
    const code = draft.packageCode.trim()
    const name = draft.packageName.trim()
    if (!code || !name) {
      setFormError('Nhập mã gói và tên gói dịch vụ.')
      return
    }
    const components: ServiceBundleInput['components'] = []
    for (const row of draft.components) {
      if (!row.resourceId) {
        setFormError('Chọn đủ dịch vụ hoặc hoạt động trên tàu cho từng thành phần.')
        return
      }
      const qty = Number(row.quantityLimit)
      if (!Number.isSafeInteger(qty) || qty <= 0) {
        setFormError('Số lượng giới hạn của từng thành phần phải là số nguyên dương.')
        return
      }
      components.push({
        kind: row.kind,
        resourceId: row.resourceId,
        quantityLimit: qty,
        unitCode: row.unitCode.trim() || null,
      })
    }
    if (components.length === 0) {
      setFormError('Gói dịch vụ cần ít nhất 1 thành phần dịch vụ hoặc hoạt động trên tàu.')
      return
    }

    const body: ServiceBundleInput = {
      packageCode: code,
      packageName: name,
      description: draft.description.trim() || null,
      maxSaleQuantity: draft.maxSaleQuantity.trim() ? Number(draft.maxSaleQuantity.trim()) : null,
      startDate: draft.startDate || null,
      endDate: draft.endDate || null,
      voucherType: draft.voucherType || null,
      voucherValue: draft.voucherType && draft.voucherValue.trim() ? draft.voucherValue.trim() : null,
      voucherCode: draft.voucherType && draft.voucherCode.trim() ? draft.voucherCode.trim() : null,
      voucherMaxDiscount: draft.voucherType && draft.voucherMaxDiscount.trim() ? draft.voucherMaxDiscount.trim() : null,
      expectedRevision: draft.expectedRevision,
      components,
    }

    setSaving(true)
    setFormError('')
    try {
      if (draft.packageId) {
        await cruiseServiceBundleApi.update(cruiseId, draft.packageId, body)
        setFeedback(`Đã cập nhật gói dịch vụ ${name}.`)
      } else {
        await cruiseServiceBundleApi.create(cruiseId, body)
        setFeedback(`Đã tạo gói dịch vụ ${name}.`)
      }
      setDraft(null)
      setEpoch(e => e + 1)
      onChanged()
    } catch (cause) {
      setFormError(formatError(cause, 'Không lưu được gói dịch vụ độc lập.'))
    } finally {
      setSaving(false)
    }
  }

  const bundles = bundlesQuery.data ?? []
  const services = resourcesQuery.data?.services ?? []
  const activities = resourcesQuery.data?.activities ?? []

  return (
    <Panel
      title="Gói dịch vụ độc lập trên tàu (V3)"
      subtitle="Gộp dịch vụ và hoạt động trên tàu (không bao gồm giá cabin hay tour bờ). Tổng giá và chiết khấu do máy chủ tính toán."
    >
      <div className={styles.workspace}>
        {editable && (
          <div className={styles.dossierHeader}>
            <span className={styles.summaryLabel}>Gói độc lập bán kèm cho khách trên chuyến</span>
            <Button size="compact" onClick={openCreate}>
              Tạo gói dịch vụ
            </Button>
          </div>
        )}

        {feedback && <Notice title="Đã lưu gói dịch vụ" tone="success">{feedback}</Notice>}
        {bundlesQuery.loading && <Loading label="Đang tải gói dịch vụ của chuyến…" />}
        {bundlesQuery.error && (
          <Notice title="Không tải được gói dịch vụ" tone="error">
            {formatError(bundlesQuery.error, 'Không tải được danh sách gói dịch vụ.')}{' '}
            <Button size="compact" tone="secondary" onClick={() => bundlesQuery.retry()}>Thử lại</Button>
          </Notice>
        )}

        {!bundlesQuery.loading && !bundlesQuery.error && (
          bundles.length === 0 ? (
            <Empty title="Chưa có gói dịch vụ độc lập">
              <p>Tạo gói kết hợp dịch vụ và hoạt động trên tàu để bán kèm riêng ngoài gói cabin.</p>
            </Empty>
          ) : (
            <DataTable
              label="Danh sách gói dịch vụ độc lập"
              headers={['Gói dịch vụ', 'Giá gộp', 'Chiết khấu', 'Giá bán thuần', 'Trạng thái', 'Thao tác']}
              numericColumns={[1, 2, 3]}
            >
              {bundles.map(b => (
                <tr key={b.packageId}>
                  <td>
                    <strong>{b.packageName}</strong>
                    <div className={styles.summaryLabel}>
                      {b.packageCode} · {b.components.length} thành phần · Rev {b.commercialRevision}
                    </div>
                  </td>
                  <td data-numeric="true">{fmtVnd(b.grossPrice)}</td>
                  <td data-numeric="true">{fmtVnd(b.discountAmount)}</td>
                  <td data-numeric="true">{fmtVnd(b.netPrice)}</td>
                  <td><Badge label={b.status} tone={b.status === 'ACTIVE' ? 'success' : 'neutral'} /></td>
                  <td>
                    {editable ? (
                      <Button size="compact" tone="secondary" onClick={() => openEdit(b)}>
                        Chỉnh sửa
                      </Button>
                    ) : '—'}
                  </td>
                </tr>
              ))}
            </DataTable>
          )
        )}
      </div>

      {draft && (
        <Modal
          title={draft.packageId ? 'Chỉnh sửa gói dịch vụ độc lập' : 'Tạo gói dịch vụ độc lập'}
          wide
          busy={saving}
          onClose={() => !saving && setDraft(null)}
          footer={
            <>
              <Button tone="secondary" onClick={() => setDraft(null)} disabled={saving}>
                Hủy
              </Button>
              <Button onClick={() => void handleSave()} busy={saving}>
                {saving ? 'Đang lưu…' : 'Lưu gói dịch vụ'}
              </Button>
            </>
          }
        >
          <div className={styles.workspace}>
            {formError && <Notice title="Không thể lưu gói dịch vụ" tone="error">{formError}</Notice>}
            {resourcesQuery.loading && <Loading label="Đang tải danh sách dịch vụ và hoạt động trên tàu…" />}

            <div className={styles.factsStrip}>
              <Field htmlFor="bundle-code" label="Mã gói *">
                <input
                  id="bundle-code"
                  required
                  value={draft.packageCode}
                  onChange={e => setDraft({ ...draft, packageCode: e.target.value })}
                />
              </Field>
              <Field htmlFor="bundle-name" label="Tên gói *">
                <input
                  id="bundle-name"
                  required
                  value={draft.packageName}
                  onChange={e => setDraft({ ...draft, packageName: e.target.value })}
                />
              </Field>
            </div>

            <Field htmlFor="bundle-desc" label="Mô tả">
              <textarea
                id="bundle-desc"
                rows={2}
                value={draft.description}
                onChange={e => setDraft({ ...draft, description: e.target.value })}
              />
            </Field>

            <div className={styles.factsStrip}>
              <Field htmlFor="bundle-max-qty" label="Giới hạn lượt bán">
                <input
                  id="bundle-max-qty"
                  type="number"
                  min={1}
                  value={draft.maxSaleQuantity}
                  onChange={e => setDraft({ ...draft, maxSaleQuantity: e.target.value })}
                />
              </Field>
              <Field htmlFor="bundle-voucher-type" label="Loại ưu đãi (tùy chọn)">
                <select
                  id="bundle-voucher-type"
                  value={draft.voucherType}
                  onChange={e => setDraft({ ...draft, voucherType: e.target.value as BundleDraft['voucherType'] })}
                >
                  <option value="">Không áp dụng</option>
                  <option value="FIXED_AMOUNT">Giảm tiền cố định (VND)</option>
                  <option value="PERCENTAGE">Giảm theo phần trăm (%)</option>
                </select>
              </Field>
            </div>

            {draft.voucherType && (
              <div className={styles.factsStrip}>
                <Field htmlFor="bundle-voucher-val" label="Giá trị ưu đãi">
                  <input
                    id="bundle-voucher-val"
                    value={draft.voucherValue}
                    onChange={e => setDraft({ ...draft, voucherValue: e.target.value })}
                  />
                </Field>
                <Field htmlFor="bundle-voucher-code" label="Mã ưu đãi">
                  <input
                    id="bundle-voucher-code"
                    value={draft.voucherCode}
                    onChange={e => setDraft({ ...draft, voucherCode: e.target.value })}
                  />
                </Field>
              </div>
            )}

            <div className={styles.dossierBox}>
              <div className={styles.dossierHeader}>
                <h4 className={styles.dossierTitle}>Thành phần gói (Dịch vụ / Hoạt động trên tàu)</h4>
                <Button
                  size="compact"
                  tone="secondary"
                  onClick={() =>
                    setDraft({
                      ...draft,
                      components: [...draft.components, { kind: 'SERVICE', resourceId: '', quantityLimit: '1', unitCode: '' }],
                    })
                  }
                >
                  Thêm thành phần
                </Button>
              </div>

              {draft.components.map((comp, idx) => {
                const choices = comp.kind === 'SERVICE' ? services : activities
                return (
                  <div key={idx} className={styles.factsStrip}>
                    <Field htmlFor={`comp-kind-${idx}`} label="Loại">
                      <select
                        id={`comp-kind-${idx}`}
                        value={comp.kind}
                        onChange={e => {
                          const next = [...draft.components]
                          next[idx] = { ...comp, kind: e.target.value as BundleComponentKind, resourceId: '' }
                          setDraft({ ...draft, components: next })
                        }}
                      >
                        <option value="SERVICE">Dịch vụ trên tàu</option>
                        <option value="ONBOARD_ACTIVITY">Hoạt động trên tàu</option>
                      </select>
                    </Field>
                    <Field htmlFor={`comp-res-${idx}`} label="Hạng mục">
                      <select
                        id={`comp-res-${idx}`}
                        value={comp.resourceId}
                        onChange={e => {
                          const next = [...draft.components]
                          next[idx] = { ...comp, resourceId: e.target.value }
                          setDraft({ ...draft, components: next })
                        }}
                      >
                        <option value="">Chọn hạng mục…</option>
                        {choices.map(c => (
                          <option key={c.id} value={c.id}>{c.name}</option>
                        ))}
                      </select>
                    </Field>
                    <Field htmlFor={`comp-qty-${idx}`} label="Số lượng">
                      <input
                        id={`comp-qty-${idx}`}
                        type="number"
                        min={1}
                        value={comp.quantityLimit}
                        onChange={e => {
                          const next = [...draft.components]
                          next[idx] = { ...comp, quantityLimit: e.target.value }
                          setDraft({ ...draft, components: next })
                        }}
                      />
                    </Field>
                    <div style={{ alignSelf: 'end' }}>
                      <Button
                        size="compact"
                        tone="secondary"
                        disabled={draft.components.length <= 1}
                        onClick={() =>
                          setDraft({
                            ...draft,
                            components: draft.components.filter((_, i) => i !== idx),
                          })
                        }
                      >
                        Xóa
                      </Button>
                    </div>
                  </div>
                )
              })}
            </div>
          </div>
        </Modal>
      )}
    </Panel>
  )
}
