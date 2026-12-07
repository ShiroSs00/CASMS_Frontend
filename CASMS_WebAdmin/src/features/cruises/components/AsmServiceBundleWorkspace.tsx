import { useCallback, useState } from 'react'
import { ApiError, apiRequest, useReadQuery } from '@/shared/api'
import { businessErrorMessage } from '@/shared/api/business-errors'
import { mutationOutcomeUnknown } from '@/shared/lib/mutation-outcome'
import { Badge, Button, DataTable, Empty, Field, Loading, Modal, Notice, Panel } from '@/shared/ui'
import {
  BUNDLE_COMPONENT_KIND_LABELS,
  BUNDLE_STATUS_LABELS,
  BUNDLE_VOUCHER_TYPE_LABELS,
  cruiseServiceBundleApi,
  type BundleComponentKind,
  type BundleStatus,
  type BundleVoucherType,
  type ServiceBundle,
  type ServiceBundleInput,
} from '../api/cruise-service-bundle-api'
import { decodeActivities, type ScopedActivity } from '../api/scoped-activity'
import { asmSupplyApi } from '../api/asm-v3-api'
import styles from './AsmCruiseWorkspace.module.css'

type ServiceChoice = {
  id: string
  name: string
  serviceId?: string | null
  occurrenceId?: string | null
  startsAt?: string | null
}

type ServingWindowDto = {
  id: string
  serviceId?: string | null
  name: string
  startsAt?: string | null
}

type IntendedComponent = {
  kind: BundleComponentKind
  resourceId: string
  occurrenceId: string | null
  quantityLimit: number
  unitCode: string | null
}

type IntendedBundleFields = {
  packageCode: string
  packageName: string
  description: string | null
  maxSaleQuantity: number
  startDate: string | null
  endDate: string | null
  status: BundleStatus
  voucherType: BundleVoucherType
  voucherValue: number | null
  voucherCode: string | null
  voucherMaxDiscount: number | null
  voucherValidFromMs: number | null
  voucherValidToMs: number | null
  components: IntendedComponent[]
}

type PendingBundleIntent =
  | ({ kind: 'create' } & IntendedBundleFields)
  | ({ kind: 'update'; packageId: string; expectedRevision: number | null } & IntendedBundleFields)
  | {
      kind: 'activate' | 'archive'
      packageId: string
      packageCode: string
      packageName: string
      targetStatus: BundleStatus
      expectedRevision: number
    }

function normOptText(v: string | null | undefined): string | null {
  const t = v?.trim() ?? ''
  return t ? t : null
}

function normOptNum(v: string | number | null | undefined): number | null {
  if (v === null || v === undefined || v === '') return null
  const n = Number(v)
  return Number.isFinite(n) ? n : null
}

function normIsoMs(v: string | null | undefined): number | null {
  if (!v) return null
  const ms = Date.parse(v)
  return Number.isFinite(ms) ? ms : null
}

function componentSignature(c: {
  kind: BundleComponentKind
  resourceId: string
  occurrenceId: string | null
  quantityLimit: number
  unitCode: string | null
}): string {
  return [
    c.kind,
    c.resourceId,
    c.occurrenceId ?? '',
    String(c.quantityLimit),
    normOptText(c.unitCode) ?? '',
  ].join('|')
}

function matchesIntendedBundleFields(b: ServiceBundle, intent: IntendedBundleFields): boolean {
  if (b.packageCode.toUpperCase() !== intent.packageCode.toUpperCase()) return false
  if (b.packageName.trim() !== intent.packageName.trim()) return false
  if (normOptText(b.description) !== normOptText(intent.description)) return false
  if (b.maxSaleQuantity !== intent.maxSaleQuantity) return false
  if ((b.startDate ?? null) !== intent.startDate) return false
  if ((b.endDate ?? null) !== intent.endDate) return false
  if (b.status !== intent.status) return false
  if (b.voucherType !== intent.voucherType) return false
  if (intent.voucherType !== 'NONE') {
    if (normOptNum(b.voucherValue) !== intent.voucherValue) return false
    if ((normOptText(b.voucherCode)?.toUpperCase() ?? null) !== (intent.voucherCode?.toUpperCase() ?? null)) return false
    if (normOptNum(b.voucherMaxDiscount) !== intent.voucherMaxDiscount) return false
    if (normIsoMs(b.voucherValidFrom) !== intent.voucherValidFromMs) return false
    if (normIsoMs(b.voucherValidTo) !== intent.voucherValidToMs) return false
  }
  if (b.components.length !== intent.components.length) return false
  const actualSigs = b.components.map(componentSignature).sort()
  const intendedSigs = intent.components.map(componentSignature).sort()
  return actualSigs.every((sig, idx) => sig === intendedSigs[idx])
}

function findMatchingPendingBundle(
  bundles: readonly ServiceBundle[],
  intent: PendingBundleIntent,
): ServiceBundle | undefined {
  if (intent.kind === 'create') {
    return bundles.find(b => matchesIntendedBundleFields(b, intent))
  }
  if (intent.kind === 'update') {
    return bundles.find(
      b =>
        b.packageId === intent.packageId
        && (intent.expectedRevision == null || b.commercialRevision > intent.expectedRevision)
        && matchesIntendedBundleFields(b, intent),
    )
  }
  return bundles.find(
    b =>
      b.packageId === intent.packageId
      && b.commercialRevision > intent.expectedRevision
      && b.status === intent.targetStatus,
  )
}

function hasDivergedOnServer(
  bundles: readonly ServiceBundle[],
  intent: PendingBundleIntent,
): boolean {
  if (intent.kind === 'create') {
    const sameCode = bundles.find(b => b.packageCode.toUpperCase() === intent.packageCode.toUpperCase())
    return Boolean(sameCode) && !matchesIntendedBundleFields(sameCode!, intent)
  }
  const existing = bundles.find(b => b.packageId === intent.packageId)
  if (!existing) return true
  if (intent.expectedRevision != null && existing.commercialRevision > intent.expectedRevision) {
    return true
  }
  return false
}

type ComponentRow = {
  kind: BundleComponentKind
  resourceId: string
  occurrenceId: string
  quantityLimit: string
  unitCode: string
}

type BundleDraft = {
  packageId: string | null
  expectedRevision: number | null
  packageCode: string
  packageName: string
  description: string
  status: BundleStatus
  maxSaleQuantity: string
  startDate: string
  endDate: string
  voucherType: BundleVoucherType
  voucherValue: string
  voucherCode: string
  voucherMaxDiscount: string
  voucherValidFrom: string
  voucherValidTo: string
  components: ComponentRow[]
}

const emptyDraft = (): BundleDraft => ({
  packageId: null,
  expectedRevision: null,
  packageCode: '',
  packageName: '',
  description: '',
  status: 'INACTIVE',
  maxSaleQuantity: '',
  startDate: '',
  endDate: '',
  voucherType: 'NONE',
  voucherValue: '',
  voucherCode: '',
  voucherMaxDiscount: '',
  voucherValidFrom: '',
  voucherValidTo: '',
  components: [{ kind: 'SERVICE', resourceId: '', occurrenceId: '', quantityLimit: '1', unitCode: '' }],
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

function statusTone(status: BundleStatus): 'success' | 'neutral' | 'warning' {
  if (status === 'ACTIVE') return 'success'
  if (status === 'ARCHIVED') return 'neutral'
  return 'warning'
}

function toIsoInstantOrNull(raw: string): string | null {
  const trimmed = raw.trim()
  if (!trimmed) return null
  const ms = Date.parse(trimmed)
  return Number.isFinite(ms) ? new Date(ms).toISOString() : null
}

function toDateTimeLocalValue(iso: string | null): string {
  if (!iso) return ''
  const ms = Date.parse(iso)
  if (!Number.isFinite(ms)) return ''
  return new Date(ms).toISOString().slice(0, 16)
}

export function AsmServiceBundleWorkspace({
  cruiseId,
  active = true,
  editable,
  onChanged,
}: {
  cruiseId: string
  active?: boolean
  editable: boolean
  onChanged: () => void
}) {
  const [epoch, setEpoch] = useState(0)
  const [draft, setDraft] = useState<BundleDraft | null>(null)
  const [saving, setSaving] = useState(false)
  const [lifecycleBusyId, setLifecycleBusyId] = useState('')
  const [reconciling, setReconciling] = useState(false)
  const [formError, setFormError] = useState('')
  const [pendingIntent, setPendingIntent] = useState<PendingBundleIntent | null>(null)
  const [feedback, setFeedback] = useState('')

  const editorOpen = draft !== null
  const hasUnresolved = pendingIntent !== null

  const bundlesQuery = useReadQuery(
    `asm-service-bundles:${cruiseId}:${active}:${epoch}`,
    useCallback(
      signal => (active ? cruiseServiceBundleApi.list(cruiseId, signal) : Promise.resolve(null)),
      [cruiseId, active],
    ),
  )

  const resourcesQuery = useReadQuery(
    `asm-bundle-resources:${cruiseId}:${editorOpen}`,
    useCallback(
      async signal => {
        if (!editorOpen) return null
        const [windows, supplyRows, acts] = await Promise.all([
          apiRequest<ServingWindowDto[]>(`/cruise-plans/${encodeURIComponent(cruiseId)}/serving-windows`, { signal }),
          asmSupplyApi.list(cruiseId, signal),
          apiRequest<ScopedActivity[]>(`/cruise-plans/${encodeURIComponent(cruiseId)}/activities`, { signal })
            .then(rows => decodeActivities(rows, cruiseId)),
        ])
        const menuOnlyScheduleIds = new Set<string>()
        for (const row of supplyRows) {
          if (
            row.status !== 'CANCELLED'
            && row.serviceScheduleId
            && row.fulfillmentMode === 'MENU_ONLY'
          ) {
            menuOnlyScheduleIds.add(row.serviceScheduleId)
          }
        }
        const serviceChoices: ServiceChoice[] = []
        for (const win of windows) {
          if (!win.serviceId) continue
          if (menuOnlyScheduleIds.has(win.id)) continue
          serviceChoices.push({
            id: win.serviceId,
            occurrenceId: win.id,
            name: win.startsAt ? `${win.name} (${win.startsAt.slice(0, 16).replace('T', ' ')})` : win.name,
            startsAt: win.startsAt,
          })
        }
        return {
          services: serviceChoices,
          activities: acts.map(a => ({ id: a.id, occurrenceId: a.id, name: a.name })),
        }
      },
      [cruiseId, editorOpen],
    ),
  )

  function openCreate() {
    if (pendingIntent) return
    setFormError('')
    setDraft(emptyDraft())
  }

  function openEdit(bundle: ServiceBundle) {
    if (pendingIntent) return
    setFormError('')
    setDraft({
      packageId: bundle.packageId,
      expectedRevision: bundle.commercialRevision,
      packageCode: bundle.packageCode,
      packageName: bundle.packageName,
      description: bundle.description ?? '',
      status: bundle.status,
      maxSaleQuantity: String(bundle.maxSaleQuantity),
      startDate: bundle.startDate ?? '',
      endDate: bundle.endDate ?? '',
      voucherType: bundle.voucherType,
      voucherValue: bundle.voucherValue != null && Number(bundle.voucherValue) > 0 ? String(bundle.voucherValue) : '',
      voucherCode: bundle.voucherCode ?? '',
      voucherMaxDiscount: bundle.voucherMaxDiscount != null ? String(bundle.voucherMaxDiscount) : '',
      voucherValidFrom: toDateTimeLocalValue(bundle.voucherValidFrom),
      voucherValidTo: toDateTimeLocalValue(bundle.voucherValidTo),
      components:
        bundle.components.length > 0
          ? bundle.components.map(c => ({
              kind: c.kind,
              resourceId: c.resourceId,
              occurrenceId: c.occurrenceId ?? '',
              quantityLimit: String(c.quantityLimit),
              unitCode: c.unitCode ?? '',
            }))
          : [{ kind: 'SERVICE', resourceId: '', occurrenceId: '', quantityLimit: '1', unitCode: '' }],
    })
  }

  async function handleSave() {
    if (!draft || saving || pendingIntent) return
    const code = draft.packageCode.trim()
    const name = draft.packageName.trim()
    if (!draft.packageId && !code) {
      setFormError('Nhập mã gói dịch vụ.')
      return
    }
    if (!name) {
      setFormError('Nhập tên gói dịch vụ.')
      return
    }
    const maxQty = Number(draft.maxSaleQuantity.trim())
    if (!draft.maxSaleQuantity.trim() || !Number.isSafeInteger(maxQty) || maxQty < 1) {
      setFormError('Hạn mức bán gói (số lượng tối đa) là bắt buộc và phải là số nguyên dương.')
      return
    }
    if (draft.startDate && draft.endDate && draft.endDate < draft.startDate) {
      setFormError('Ngày kết thúc mở bán không được trước ngày bắt đầu.')
      return
    }
    if (draft.voucherType === 'PERCENT') {
      const val = Number(draft.voucherValue.trim())
      if (!draft.voucherValue.trim() || !Number.isFinite(val) || val <= 0 || val > 100) {
        setFormError('Ưu đãi phần trăm phải lớn hơn 0 và không vượt quá 100%.')
        return
      }
    } else if (draft.voucherType === 'FIXED') {
      const val = Number(draft.voucherValue.trim())
      if (!draft.voucherValue.trim() || !Number.isFinite(val) || val <= 0) {
        setFormError('Ưu đãi số tiền cố định phải lớn hơn 0 VND.')
        return
      }
    }
    const validFromIso = draft.voucherType !== 'NONE' ? toIsoInstantOrNull(draft.voucherValidFrom) : null
    const validToIso = draft.voucherType !== 'NONE' ? toIsoInstantOrNull(draft.voucherValidTo) : null
    if (validFromIso && validToIso && Date.parse(validToIso) <= Date.parse(validFromIso)) {
      setFormError('Thời điểm hết hạn ưu đãi phải sau thời điểm bắt đầu.')
      return
    }

    const components: ServiceBundleInput['components'] = []
    for (const row of draft.components) {
      if (!row.resourceId) {
        setFormError('Chọn đầy đủ dịch vụ hoặc hoạt động trên tàu cho từng thành phần.')
        return
      }
      const qty = Number(row.quantityLimit)
      if (!Number.isSafeInteger(qty) || qty <= 0) {
        setFormError('Số lượng quyền lợi của từng thành phần phải là số nguyên dương.')
        return
      }
      components.push({
        kind: row.kind,
        resourceId: row.resourceId,
        occurrenceId: row.occurrenceId || null,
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
      maxSaleQuantity: maxQty,
      startDate: draft.startDate || null,
      endDate: draft.endDate || null,
      status: draft.status,
      voucherType: draft.voucherType,
      voucherValue: draft.voucherType !== 'NONE' && draft.voucherValue.trim() ? draft.voucherValue.trim() : null,
      voucherCode: draft.voucherType !== 'NONE' && draft.voucherCode.trim() ? draft.voucherCode.trim() : null,
      voucherMaxDiscount:
        draft.voucherType !== 'NONE' && draft.voucherMaxDiscount.trim() ? draft.voucherMaxDiscount.trim() : null,
      voucherValidFrom: validFromIso,
      voucherValidTo: validToIso,
      expectedRevision: draft.expectedRevision,
      components,
    }

    const intendedFields: IntendedBundleFields = {
      packageCode: code,
      packageName: name,
      description: body.description ?? null,
      maxSaleQuantity: maxQty,
      startDate: body.startDate ?? null,
      endDate: body.endDate ?? null,
      status: body.status,
      voucherType: body.voucherType,
      voucherValue: body.voucherType !== 'NONE' ? normOptNum(body.voucherValue) : null,
      voucherCode: body.voucherType !== 'NONE' ? normOptText(body.voucherCode)?.toUpperCase() ?? null : null,
      voucherMaxDiscount: body.voucherType !== 'NONE' ? normOptNum(body.voucherMaxDiscount) : null,
      voucherValidFromMs: normIsoMs(body.voucherValidFrom),
      voucherValidToMs: normIsoMs(body.voucherValidTo),
      components: components.map(c => ({
        kind: c.kind,
        resourceId: c.resourceId,
        occurrenceId: c.occurrenceId ?? null,
        quantityLimit: c.quantityLimit,
        unitCode: c.unitCode ?? null,
      })),
    }

    const intent: PendingBundleIntent = draft.packageId
      ? { kind: 'update', packageId: draft.packageId, expectedRevision: draft.expectedRevision, ...intendedFields }
      : { kind: 'create', ...intendedFields }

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
      if (mutationOutcomeUnknown(cause)) {
        try {
          const latest = await cruiseServiceBundleApi.list(cruiseId)
          const matched = findMatchingPendingBundle(latest, intent)
          if (matched) {
            setDraft(null)
            setFeedback(`Đã đối chiếu từ máy chủ: gói dịch vụ ${matched.packageName} đã được lưu.`)
            setEpoch(e => e + 1)
            onChanged()
            return
          }
        } catch {
          // Fall through to persistent uncertain state while preserving draft.
        }
        setPendingIntent(intent)
        return
      }
      setFormError(formatError(cause, 'Không lưu được gói dịch vụ độc lập.'))
    } finally {
      setSaving(false)
    }
  }

  async function reconcileUncertain() {
    if (!pendingIntent || saving || reconciling) return
    setReconciling(true)
    setFormError('')
    try {
      const latest = await cruiseServiceBundleApi.list(cruiseId)
      const matched = findMatchingPendingBundle(latest, pendingIntent)
      if (matched) {
        setPendingIntent(null)
        if (pendingIntent.kind === 'create' || pendingIntent.kind === 'update') {
          setDraft(null)
        }
        setFeedback(`Đã đối chiếu từ máy chủ: thao tác với gói dịch vụ ${matched.packageName} đã được ghi nhận.`)
        setEpoch(e => e + 1)
        onChanged()
      } else if (hasDivergedOnServer(latest, pendingIntent)) {
        setPendingIntent(null)
        setDraft(null)
        setEpoch(e => e + 1)
        onChanged()
        setFormError('Đối chiếu phát hiện gói dịch vụ đã thay đổi bởi cập nhật khác với giá trị khác biệt. Đã tải lại dữ liệu mới nhất; vui lòng kiểm tra trước khi thao tác tiếp.')
      } else {
        setEpoch(e => e + 1)
        setFormError(
          'Máy chủ hiện chưa hiển thị thay đổi vừa gửi. Yêu cầu bị gián đoạn trước đó có thể vẫn đang xử lý hoặc chưa tới máy chủ; trạng thái chờ đối chiếu vẫn được giữ để tránh gửi trùng. Hãy đối chiếu lại sau giây lát.',
        )
      }
    } catch (cause) {
      setFormError(formatError(cause, 'Chưa thể đối chiếu lại từ máy chủ. Trạng thái chờ xác nhận vẫn được giữ nguyên.'))
    } finally {
      setReconciling(false)
    }
  }

  async function handleLifecycle(bundle: ServiceBundle, action: 'activate' | 'archive') {
    if (lifecycleBusyId || pendingIntent) return
    const intent: PendingBundleIntent = {
      kind: action,
      packageId: bundle.packageId,
      packageCode: bundle.packageCode,
      packageName: bundle.packageName,
      targetStatus: action === 'activate' ? 'ACTIVE' : 'ARCHIVED',
      expectedRevision: bundle.commercialRevision,
    }
    setLifecycleBusyId(`${action}:${bundle.packageId}`)
    setFormError('')
    setFeedback('')
    try {
      if (action === 'activate') {
        await cruiseServiceBundleApi.activate(cruiseId, bundle.packageId, bundle.commercialRevision)
        setFeedback(`Đã kích hoạt mở bán gói dịch vụ ${bundle.packageName}.`)
      } else {
        await cruiseServiceBundleApi.archive(cruiseId, bundle.packageId, bundle.commercialRevision)
        setFeedback(`Đã lưu trữ gói dịch vụ ${bundle.packageName}.`)
      }
      setEpoch(e => e + 1)
      onChanged()
    } catch (cause) {
      if (mutationOutcomeUnknown(cause)) {
        try {
          const latest = await cruiseServiceBundleApi.list(cruiseId)
          const matched = findMatchingPendingBundle(latest, intent)
          if (matched) {
            setFeedback(`Đã đối chiếu từ máy chủ: trạng thái gói dịch vụ ${matched.packageName} đã được cập nhật.`)
            setEpoch(e => e + 1)
            onChanged()
            return
          }
        } catch {
          // Fall through to persistent uncertain state.
        }
        setPendingIntent(intent)
        return
      }
      setFormError(formatError(cause, action === 'activate'
        ? 'Không thể kích hoạt gói dịch vụ. Kiểm tra giá dịch vụ/hoạt động đã được phê duyệt.'
        : 'Không thể lưu trữ gói dịch vụ.'))
    } finally {
      setLifecycleBusyId('')
    }
  }

  const bundles = bundlesQuery.data ?? []
  const services = resourcesQuery.data?.services ?? []
  const activities = resourcesQuery.data?.activities ?? []

  return (
    <Panel
      title="Gói dịch vụ độc lập trên tàu"
      subtitle="Gộp dịch vụ và hoạt động trên tàu (không bao gồm cabin hoặc tour bờ). Chỉ kích hoạt mở bán khi giá dịch vụ/hoạt động đã được phê duyệt."
    >
      <div className={styles.workspace}>
        {editable && (
          <div className={styles.dossierHeader}>
            <span className={styles.summaryLabel}>Tổng số gói độc lập: {bundles.length}</span>
            <Button size="compact" onClick={openCreate} disabled={hasUnresolved}>
              Tạo gói dịch vụ
            </Button>
          </div>
        )}

        {pendingIntent && (
          <Notice title="Cần đối chiếu thao tác chưa xác nhận" tone="warning">
            <p>
              Kết nối bị gián đoạn trước khi máy chủ xác nhận thao tác cho gói <strong>{pendingIntent.packageCode}</strong>.
              Đối chiếu lại từ máy chủ trước khi thực hiện thêm thay đổi.
            </p>
            <Button size="compact" onClick={() => void reconcileUncertain()} busy={reconciling}>
              Đối chiếu lại từ máy chủ
            </Button>
          </Notice>
        )}
        {!draft && formError && <Notice title="Không hoàn tất thao tác gói dịch vụ" tone="error">{formError}</Notice>}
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
              <p>Tạo gói kết hợp dịch vụ và hoạt động trên tàu ở trạng thái nháp trước khi kích hoạt mở bán.</p>
            </Empty>
          ) : (
            <DataTable
              label="Danh sách gói dịch vụ độc lập"
              headers={['Gói dịch vụ', 'Giá gộp', 'Chiết khấu', 'Giá bán thuần', 'Hạn mức (Còn / Tổng)', 'Trạng thái', 'Thao tác']}
              numericColumns={[1, 2, 3, 4]}
            >
              {bundles.map(b => (
                <tr key={b.packageId}>
                  <td>
                    <strong>{b.packageName}</strong>
                    <div className={styles.summaryLabel}>
                      {b.packageCode} · {b.components.length} thành phần · Phiên bản {b.commercialRevision}
                    </div>
                  </td>
                  <td data-numeric="true">{fmtVnd(b.grossPrice)}</td>
                  <td data-numeric="true">{fmtVnd(b.discountAmount)}</td>
                  <td data-numeric="true">{fmtVnd(b.netPrice)}</td>
                  <td data-numeric="true">
                    {b.quotaRemaining} / {b.maxSaleQuantity}
                    {b.soldOrHeldCount > 0 ? ` (Đã giữ/bán: ${b.soldOrHeldCount})` : ''}
                  </td>
                  <td><Badge label={BUNDLE_STATUS_LABELS[b.status]} tone={statusTone(b.status)} /></td>
                  <td>
                    <div style={{ display: 'flex', gap: '8px', flexWrap: 'wrap' }}>
                      {(editable && b.canEdit) && (
                        <Button size="compact" tone="secondary" disabled={hasUnresolved} onClick={() => openEdit(b)}>
                          Chỉnh sửa
                        </Button>
                      )}
                      {b.canActivate && b.status === 'INACTIVE' && (
                        <Button
                          size="compact"
                          busy={lifecycleBusyId === `activate:${b.packageId}`}
                          disabled={Boolean(lifecycleBusyId) || hasUnresolved}
                          onClick={() => void handleLifecycle(b, 'activate')}
                        >
                          Kích hoạt mở bán
                        </Button>
                      )}
                      {b.canArchive && b.status !== 'ARCHIVED' && (
                        <Button
                          size="compact"
                          tone="text"
                          busy={lifecycleBusyId === `archive:${b.packageId}`}
                          disabled={Boolean(lifecycleBusyId) || hasUnresolved}
                          onClick={() => void handleLifecycle(b, 'archive')}
                        >
                          Lưu trữ
                        </Button>
                      )}
                      {!(editable && b.canEdit) && !b.canActivate && !b.canArchive && '—'}
                    </div>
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
              <Button tone="secondary" onClick={() => setDraft(null)} disabled={saving || reconciling}>
                Hủy
              </Button>
              {pendingIntent ? (
                <Button onClick={() => void reconcileUncertain()} busy={reconciling}>
                  Đối chiếu lại từ máy chủ
                </Button>
              ) : (
                <Button onClick={() => void handleSave()} busy={saving} disabled={saving}>
                  {saving ? 'Đang lưu…' : 'Lưu gói dịch vụ'}
                </Button>
              )}
            </>
          }
        >
          <div className={styles.workspace}>
            {formError && <Notice title="Kiểm tra thông tin gói dịch vụ" tone="error">{formError}</Notice>}
            {pendingIntent && (
              <Notice title="Cần đối chiếu trạng thái lưu" tone="warning">
                Chưa xác nhận được kết quả lưu cho gói <strong>{pendingIntent.packageCode}</strong> do gián đoạn kết nối. Đối chiếu lại từ máy chủ trước khi gửi lại.
              </Notice>
            )}
            {resourcesQuery.loading && <Loading label="Đang tải danh sách lịch dịch vụ và hoạt động của chuyến…" />}
            {resourcesQuery.error && (
              <Notice title="Không tải được danh sách chương trình chuyến" tone="error">
                {formatError(resourcesQuery.error, 'Không tải được dịch vụ và hoạt động trên tàu.')}
              </Notice>
            )}

            <div className={styles.factsStrip}>
              <Field htmlFor="bundle-code" label="Mã gói *">
                <input
                  id="bundle-code"
                  required
                  disabled={Boolean(draft.packageId)}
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
              <Field htmlFor="bundle-status" label="Trạng thái vòng đời *" hint="Tạo ở trạng thái Nháp trước; chỉ chuyển Đang mở bán khi giá dịch vụ đã duyệt.">
                <select
                  id="bundle-status"
                  value={draft.status}
                  onChange={e => setDraft({ ...draft, status: e.target.value as BundleStatus })}
                >
                  <option value="INACTIVE">{BUNDLE_STATUS_LABELS.INACTIVE}</option>
                  <option value="ACTIVE">{BUNDLE_STATUS_LABELS.ACTIVE}</option>
                  {draft.packageId && <option value="ARCHIVED">{BUNDLE_STATUS_LABELS.ARCHIVED}</option>}
                </select>
              </Field>
              <Field htmlFor="bundle-max-qty" label="Hạn mức bán tối đa *">
                <input
                  id="bundle-max-qty"
                  type="number"
                  required
                  min={1}
                  value={draft.maxSaleQuantity}
                  onChange={e => setDraft({ ...draft, maxSaleQuantity: e.target.value })}
                />
              </Field>
            </div>

            <div className={styles.factsStrip}>
              <Field htmlFor="bundle-start-date" label="Ngày bắt đầu mở bán">
                <input
                  id="bundle-start-date"
                  type="date"
                  value={draft.startDate}
                  onChange={e => setDraft({ ...draft, startDate: e.target.value })}
                />
              </Field>
              <Field htmlFor="bundle-end-date" label="Ngày kết thúc mở bán">
                <input
                  id="bundle-end-date"
                  type="date"
                  value={draft.endDate}
                  onChange={e => setDraft({ ...draft, endDate: e.target.value })}
                />
              </Field>
            </div>

            <div className={styles.factsStrip}>
              <Field htmlFor="bundle-voucher-type" label="Ưu đãi gói">
                <select
                  id="bundle-voucher-type"
                  value={draft.voucherType}
                  onChange={e => setDraft({ ...draft, voucherType: e.target.value as BundleVoucherType })}
                >
                  <option value="NONE">{BUNDLE_VOUCHER_TYPE_LABELS.NONE}</option>
                  <option value="FIXED">{BUNDLE_VOUCHER_TYPE_LABELS.FIXED}</option>
                  <option value="PERCENT">{BUNDLE_VOUCHER_TYPE_LABELS.PERCENT}</option>
                </select>
              </Field>
              {draft.voucherType !== 'NONE' && (
                <Field htmlFor="bundle-voucher-val" label={draft.voucherType === 'PERCENT' ? 'Mức giảm (%) *' : 'Mức giảm (VND) *'}>
                  <input
                    id="bundle-voucher-val"
                    inputMode="decimal"
                    value={draft.voucherValue}
                    onChange={e => setDraft({ ...draft, voucherValue: e.target.value })}
                  />
                </Field>
              )}
            </div>

            {draft.voucherType !== 'NONE' && (
              <>
                <div className={styles.factsStrip}>
                  <Field htmlFor="bundle-voucher-code" label="Mã ưu đãi (để trống nếu tự động áp dụng)">
                    <input
                      id="bundle-voucher-code"
                      value={draft.voucherCode}
                      onChange={e => setDraft({ ...draft, voucherCode: e.target.value })}
                    />
                  </Field>
                  <Field htmlFor="bundle-voucher-max" label="Giảm tối đa (VND)">
                    <input
                      id="bundle-voucher-max"
                      inputMode="decimal"
                      value={draft.voucherMaxDiscount}
                      onChange={e => setDraft({ ...draft, voucherMaxDiscount: e.target.value })}
                    />
                  </Field>
                </div>
                <div className={styles.factsStrip}>
                  <Field htmlFor="bundle-voucher-from" label="Ưu đãi hiệu lực từ">
                    <input
                      id="bundle-voucher-from"
                      type="datetime-local"
                      value={draft.voucherValidFrom}
                      onChange={e => setDraft({ ...draft, voucherValidFrom: e.target.value })}
                    />
                  </Field>
                  <Field htmlFor="bundle-voucher-to" label="Ưu đãi hiệu lực đến">
                    <input
                      id="bundle-voucher-to"
                      type="datetime-local"
                      value={draft.voucherValidTo}
                      onChange={e => setDraft({ ...draft, voucherValidTo: e.target.value })}
                    />
                  </Field>
                </div>
              </>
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
                      components: [
                        ...draft.components,
                        { kind: 'SERVICE', resourceId: '', occurrenceId: '', quantityLimit: '1', unitCode: '' },
                      ],
                    })
                  }
                >
                  Thêm thành phần
                </Button>
              </div>

              {draft.components.map((comp, idx) => {
                const choices = comp.kind === 'SERVICE' ? services : activities
                const selectedValue = comp.occurrenceId
                  ? `${comp.resourceId}::${comp.occurrenceId}`
                  : comp.resourceId
                return (
                  <div key={idx} className={styles.factsStrip}>
                    <Field htmlFor={`comp-kind-${idx}`} label="Loại thành phần">
                      <select
                        id={`comp-kind-${idx}`}
                        value={comp.kind}
                        onChange={e => {
                          const next = [...draft.components]
                          next[idx] = {
                            ...comp,
                            kind: e.target.value as BundleComponentKind,
                            resourceId: '',
                            occurrenceId: '',
                          }
                          setDraft({ ...draft, components: next })
                        }}
                      >
                        <option value="SERVICE">{BUNDLE_COMPONENT_KIND_LABELS.SERVICE}</option>
                        <option value="ACTIVITY">{BUNDLE_COMPONENT_KIND_LABELS.ACTIVITY}</option>
                      </select>
                    </Field>
                    <Field htmlFor={`comp-res-${idx}`} label="Hạng mục trên chuyến *">
                      <select
                        id={`comp-res-${idx}`}
                        value={selectedValue}
                        onChange={e => {
                          const raw = e.target.value
                          const [resId, occId] = raw.includes('::') ? raw.split('::') : [raw, '']
                          const next = [...draft.components]
                          next[idx] = { ...comp, resourceId: resId, occurrenceId: occId }
                          setDraft({ ...draft, components: next })
                        }}
                      >
                        <option value="">Chọn hạng mục…</option>
                        {choices.map(c => {
                          const val = c.occurrenceId ? `${c.id}::${c.occurrenceId}` : c.id
                          return (
                            <option key={val} value={val}>
                              {c.name}
                            </option>
                          )
                        })}
                        {comp.resourceId
                          && !choices.some(
                            c => c.id === comp.resourceId && (c.occurrenceId ?? '') === comp.occurrenceId,
                          ) && (
                            <option value={selectedValue}>
                              Hạng mục đã lưu ({comp.resourceId.slice(0, 8)})
                            </option>
                          )}
                      </select>
                    </Field>
                    <Field htmlFor={`comp-qty-${idx}`} label="Số lượng quyền lợi *">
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
