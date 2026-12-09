import { useCallback, useMemo, useRef, useState } from 'react'
import { ApiError, useReadQuery } from '@/shared/api'
import { useSessionAccess } from '@/shared/auth'
import { businessErrorMessage } from '@/shared/api/business-errors'
import { mutationOutcomeUnknown } from '@/shared/lib/mutation-outcome'
import { Badge, Button, Empty, Field, Loading, Modal, Notice, Panel } from '@/shared/ui'
import {
  BUNDLE_COMPONENT_KIND_LABELS,
  BUNDLE_PRICE_STATUS_LABELS,
  BUNDLE_STATUS_LABELS,
  BUNDLE_VOUCHER_TYPE_LABELS,
  createBundleIdempotencyKey,
  cruiseServiceBundleApi,
  evaluatePendingCreateReplay,
  extractTemplateMissingDetails,
  formatBundleOptionBlocker,
  templateResolvedComponentsSignature,
  verifyConfirmedBundleIdentity,
  type ApplyTemplateInput,
  type BundleComponentKind,
  type BundleComponentOption,
  type BundlePriceStatus,
  type BundleStatus,
  type BundleVoucherType,
  type CatalogTemplateOption,
  type CreateServiceBundleInput,
  type ServiceBundle,
  type TemplateMissingComponent,
  type UpdateServiceBundleInput,
} from '../api/cruise-service-bundle-api'
import styles from './AsmCruiseWorkspace.module.css'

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
  | {
      kind: 'create'
      userId: string
      cruiseId: string
      idempotencyKey: string
      createdAtMs: number
      firstAttemptAtMs: number
      conflictBlocked?: boolean
      payload: CreateServiceBundleInput
      packageName: string
    }
  | {
      kind: 'create-template'
      userId: string
      cruiseId: string
      idempotencyKey: string
      createdAtMs: number
      firstAttemptAtMs: number
      conflictBlocked?: boolean
      templatePackageId: string
      templateName: string
      payload: ApplyTemplateInput
      packageName: string
    }
  | ({ kind: 'update'; packageId: string; expectedRevision: number } & IntendedBundleFields)
  | {
      kind: 'activate' | 'archive'
      packageId: string
      packageCode: string
      packageName: string
      targetStatus: BundleStatus
      expectedRevision: number
    }

const UNSAFE_REPLAY_COPY =
  'Chưa xác định được kết quả tạo gói trước đó. Hệ thống chưa thể bảo đảm gửi lại sẽ không tạo gói trùng. Vui lòng đối chiếu danh sách gói trước khi tiếp tục.'

function pendingStorageKey(userId: string | null | undefined, cruiseId: string) {
  return `casms:asm-bundle-pending:${userId || 'anon'}:${cruiseId}`
}

function loadPendingIntent(userId: string | null | undefined, cruiseId: string): PendingBundleIntent | null {
  if (!userId) return null
  try {
    const raw = window.sessionStorage.getItem(pendingStorageKey(userId, cruiseId))
    if (!raw) return null
    const parsed = JSON.parse(raw) as PendingBundleIntent
    if (!parsed || typeof parsed !== 'object' || !('kind' in parsed)) return null
    if (parsed.kind === 'create' && typeof parsed.idempotencyKey === 'string' && parsed.payload) {
      if (parsed.userId !== userId || parsed.cruiseId !== cruiseId) return null
      return parsed
    }
    if (parsed.kind === 'create-template' && typeof parsed.idempotencyKey === 'string' && typeof parsed.templatePackageId === 'string') {
      if (parsed.userId !== userId || parsed.cruiseId !== cruiseId) return null
      return parsed
    }
    if ((parsed.kind === 'update' || parsed.kind === 'activate' || parsed.kind === 'archive') && typeof parsed.packageId === 'string') return parsed
    return null
  } catch {
    return null
  }
}

function savePendingIntent(userId: string | null | undefined, cruiseId: string, intent: PendingBundleIntent | null) {
  try {
    const key = pendingStorageKey(userId, cruiseId)
    if (!intent) window.sessionStorage.removeItem(key)
    else window.sessionStorage.setItem(key, JSON.stringify(intent))
  } catch {
    // Ignore storage restrictions
  }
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

function componentIdentityKey(kind: BundleComponentKind, resourceId: string, occurrenceId: string | null): string {
  return `${kind}|${resourceId}|${occurrenceId ?? ''}`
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

function findMatchingExistingPendingBundle(
  bundles: readonly ServiceBundle[],
  intent: Extract<PendingBundleIntent, { kind: 'update' | 'activate' | 'archive' }>,
): ServiceBundle | undefined {
  if (intent.kind === 'update') {
    return bundles.find(
      b =>
        b.packageId === intent.packageId
        && b.commercialRevision > intent.expectedRevision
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

function hasExistingDivergedOnServer(
  bundles: readonly ServiceBundle[],
  intent: Extract<PendingBundleIntent, { kind: 'update' | 'activate' | 'archive' }>,
): boolean {
  const existing = bundles.find(b => b.packageId === intent.packageId)
  if (!existing) return true
  return existing.commercialRevision > intent.expectedRevision
}

type ComponentRow = {
  kind: BundleComponentKind
  resourceId: string
  occurrenceId: string
  quantityLimit: string
  unitCode: string
  savedLabel?: string
}

type BundleDraft = {
  packageId: string | null
  expectedRevision: number | null
  soldOrHeldCount: number
  savedComponentSignatures: ReadonlySet<string>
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

type TemplateDraft = {
  template: CatalogTemplateOption
  reviewedSignature: string
  reviewChangedNotice: string
  packageName: string
  description: string
  maxSaleQuantity: string
  startDate: string
  endDate: string
  voucherType: BundleVoucherType
  voucherValue: string
  voucherCode: string
  voucherMaxDiscount: string
  voucherValidFrom: string
  voucherValidTo: string
  missingRace: TemplateMissingComponent[]
}

const emptyDraft = (): BundleDraft => ({
  packageId: null,
  expectedRevision: null,
  soldOrHeldCount: 0,
  savedComponentSignatures: new Set<string>(),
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
  if (v === null || v === undefined || v === '') return 'Chưa có căn cứ giá'
  const n = Number(v)
  return Number.isFinite(n) ? `${n.toLocaleString('vi-VN')} ₫` : String(v)
}

const BUNDLE_ERROR_OVERRIDES: Record<string, string> = {
  SERVICE_MENU_ONLY_NOT_PACKAGABLE: 'Dịch vụ chỉ bán theo thực đơn không thể đưa vào quyền lợi gói dịch vụ.',
  V3_PROGRAM_PRICE_REQUIRED: 'Cần bổ sung căn cứ giá dịch vụ/hoạt động trước khi lưu gói.',
  PROGRAM_PRICE_NOT_APPROVED: 'Giá dịch vụ/hoạt động chưa được phê duyệt để kích hoạt mở bán gói.',
  SERVICE_PACKAGE_PROGRAM_MISSING: 'Một số thành phần trong gói không còn thuộc chương trình chuyến.',
  SERVICE_PACKAGE_STALE_REVISION: 'Gói dịch vụ vừa được cập nhật ở nơi khác. Hệ thống cần tải lại phiên bản mới nhất.',
  SERVICE_PACKAGE_ARCHIVED: 'Gói dịch vụ đã lưu trữ không thể chỉnh sửa hoặc kích hoạt lại.',
  SERVICE_PACKAGE_ALREADY_ACTIVE: 'Gói dịch vụ đang ở trạng thái kích hoạt.',
  SERVICE_PACKAGE_QUOTA_BELOW_SOLD: 'Hạn mức bán tối đa không được thấp hơn số lượng khách đã đặt hoặc đang giữ chỗ.',
  SERVICE_PACKAGE_QUOTA_EXHAUSTED: 'Hạn mức gói dịch vụ đã hết.',
  SERVICE_PACKAGE_QUOTA_INVALID: 'Hạn mức bán gói dịch vụ không hợp lệ.',
  SERVICE_PACKAGE_FORBIDDEN: 'Bạn không có quyền truy cập gói dịch vụ của chuyến này.',
  SERVICE_PACKAGE_WRITE_FORBIDDEN: 'Chỉ Quản lý dịch vụ được phân công mới có quyền tạo hoặc chỉnh sửa gói.',
  SERVICE_PACKAGE_LIFECYCLE_FORBIDDEN: 'Bạn không có quyền thay đổi trạng thái vòng đời gói dịch vụ này.',
  PACKAGE_VOUCHER_INVALID: 'Cấu hình ưu đãi gói không hợp lệ. Kiểm tra loại, giá trị và giới hạn giảm.',
  PACKAGE_VOUCHER_EXPIRED: 'Thời gian hiệu lực ưu đãi gói đã hết hạn.',
  SERVICE_PACKAGE_TEMPLATE_COMPONENTS_MISSING: 'Một số thành phần của gói mẫu hiện không còn khớp với chương trình chuyến.',
}

const formatError = (cause: unknown, fallback: string) => {
  if (cause instanceof ApiError) {
    if (cause.code && BUNDLE_ERROR_OVERRIDES[cause.code]) return BUNDLE_ERROR_OVERRIDES[cause.code]
    return cause.code ? businessErrorMessage(cause.code, cause.message || fallback) : cause.message || fallback
  }
  return cause instanceof Error ? cause.message || fallback : fallback
}

function statusTone(status: BundleStatus): 'success' | 'neutral' | 'warning' {
  if (status === 'ACTIVE') return 'success'
  if (status === 'ARCHIVED') return 'neutral'
  return 'warning'
}

function priceStatusTone(status: BundlePriceStatus): 'success' | 'info' | 'warning' | 'neutral' {
  if (status === 'APPROVED') return 'success'
  if (status === 'ESTIMATED') return 'info'
  if (status === 'MISSING') return 'warning'
  return 'neutral'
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

function optionValueKey(opt: Pick<BundleComponentOption, 'resourceId' | 'occurrenceId'>): string {
  return opt.occurrenceId ? `${opt.resourceId}::${opt.occurrenceId}` : opt.resourceId
}

export function AsmServiceBundleWorkspace({
  cruiseId,
  active = true,
  editable,
  onChanged,
  onNavigateProgram,
}: {
  cruiseId: string
  active?: boolean
  editable: boolean
  onChanged: () => void
  onNavigateProgram?: () => void
}) {
  const access = useSessionAccess()
  const [epoch, setEpoch] = useState(0)
  const [draft, setDraft] = useState<BundleDraft | null>(null)
  const [templatePickerOpen, setTemplatePickerOpen] = useState(false)
  const [templateFilter, setTemplateFilter] = useState<'ALL' | 'COMPATIBLE' | 'MISSING'>('ALL')
  const [templateDraft, setTemplateDraft] = useState<TemplateDraft | null>(null)
  const [saving, setSaving] = useState(false)
  const [lifecycleBusyId, setLifecycleBusyId] = useState('')
  const [reconciling, setReconciling] = useState(false)
  const [formError, setFormError] = useState('')
  const [pendingIntent, setPendingIntent] = useState<PendingBundleIntent | null>(() => loadPendingIntent(access.userId, cruiseId))
  const [feedback, setFeedback] = useState('')
  const submitLock = useRef(false)

  const editorOpen = draft !== null
  const hasUnresolved = pendingIntent !== null

  const updatePending = useCallback(
    (next: PendingBundleIntent | null) => {
      setPendingIntent(next)
      savePendingIntent(access.userId, cruiseId, next)
    },
    [access.userId, cruiseId],
  )

  const bundlesQuery = useReadQuery(
    `asm-service-bundles:${access.userId}:${cruiseId}:${active}:${epoch}`,
    useCallback(
      signal => (active ? cruiseServiceBundleApi.list(cruiseId, signal) : Promise.resolve(null)),
      [cruiseId, active],
    ),
  )

  const optionsQuery = useReadQuery(
    `asm-bundle-component-options:${access.userId}:${cruiseId}:${editorOpen}:${epoch}`,
    useCallback(
      signal => (editorOpen ? cruiseServiceBundleApi.componentOptions(cruiseId, signal) : Promise.resolve(null)),
      [cruiseId, editorOpen],
    ),
  )

  const templatesQuery = useReadQuery(
    `asm-bundle-catalog-templates:${access.userId}:${cruiseId}:${templatePickerOpen || Boolean(templateDraft)}:${epoch}`,
    useCallback(
      signal => (templatePickerOpen || templateDraft ? cruiseServiceBundleApi.catalogTemplates(cruiseId, signal) : Promise.resolve(null)),
      [cruiseId, templatePickerOpen, templateDraft],
    ),
  )

  const componentOptions = useMemo(() => optionsQuery.data ?? [], [optionsQuery.data])
  const eligibleServices = useMemo(
    () => componentOptions.filter(o => o.kind === 'SERVICE' && o.eligible),
    [componentOptions],
  )
  const eligibleActivities = useMemo(
    () => componentOptions.filter(o => o.kind === 'ACTIVITY' && o.eligible),
    [componentOptions],
  )
  const ineligibleOptions = useMemo(
    () => componentOptions.filter(o => !o.eligible),
    [componentOptions],
  )

  const eligibleByKey = useMemo(() => {
    const map = new Map<string, BundleComponentOption>()
    for (const opt of componentOptions) {
      if (opt.eligible) map.set(componentIdentityKey(opt.kind, opt.resourceId, opt.occurrenceId), opt)
    }
    return map
  }, [componentOptions])

  const templates = useMemo(() => templatesQuery.data ?? [], [templatesQuery.data])
  const filteredTemplates = useMemo(() => {
    if (templateFilter === 'COMPATIBLE') return templates.filter(t => t.compatible)
    if (templateFilter === 'MISSING') return templates.filter(t => !t.compatible)
    return templates
  }, [templates, templateFilter])

  function openCreate() {
    if (!editable || pendingIntent) return
    setFormError('')
    setFeedback('')
    setDraft(emptyDraft())
  }

  function openTemplatePicker() {
    if (!editable || pendingIntent) return
    setFormError('')
    setFeedback('')
    setTemplateFilter('ALL')
    setTemplatePickerOpen(true)
  }

  function selectTemplateForReview(template: CatalogTemplateOption) {
    if (!template.compatible || pendingIntent) return
    setFormError('')
    setTemplatePickerOpen(false)
    setTemplateDraft({
      template,
      reviewedSignature: templateResolvedComponentsSignature(template.resolvedComponents),
      reviewChangedNotice: '',
      packageName: template.packageName,
      description: template.description ?? '',
      maxSaleQuantity: '30',
      startDate: '',
      endDate: '',
      voucherType: 'NONE',
      voucherValue: '',
      voucherCode: '',
      voucherMaxDiscount: '',
      voucherValidFrom: '',
      voucherValidTo: '',
      missingRace: [],
    })
  }

  function openEdit(bundle: ServiceBundle) {
    if (!editable || !bundle.canEdit || pendingIntent) return
    setFormError('')
    setFeedback('')
    setDraft({
      packageId: bundle.packageId,
      expectedRevision: bundle.commercialRevision,
      soldOrHeldCount: bundle.soldOrHeldCount,
      savedComponentSignatures: new Set(
        bundle.components.map(c => componentSignature({
          kind: c.kind,
          resourceId: c.resourceId,
          occurrenceId: c.occurrenceId,
          quantityLimit: c.quantityLimit,
          unitCode: c.unitCode,
        })),
      ),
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
              savedLabel: c.resourceName || c.componentKey,
            }))
          : [{ kind: 'SERVICE', resourceId: '', occurrenceId: '', quantityLimit: '1', unitCode: '' }],
    })
  }

  function validateCommercialFields(fields: {
    packageName: string
    maxSaleQuantity: string
    soldOrHeldCount?: number
    startDate: string
    endDate: string
    voucherType: BundleVoucherType
    voucherValue: string
    voucherMaxDiscount: string
    voucherValidFrom: string
    voucherValidTo: string
  }): { ok: false; error: string } | {
    ok: true
    name: string
    maxQty: number
    validFromIso: string | null
    validToIso: string | null
  } {
    const name = fields.packageName.trim()
    if (!name) return { ok: false, error: 'Nhập tên gói dịch vụ.' }
    const maxQty = Number(fields.maxSaleQuantity.trim())
    if (!fields.maxSaleQuantity.trim() || !Number.isSafeInteger(maxQty) || maxQty < 1) {
      return { ok: false, error: 'Hạn mức bán gói (số lượng tối đa) là bắt buộc và phải là số nguyên dương.' }
    }
    if ((fields.soldOrHeldCount ?? 0) > 0 && maxQty < (fields.soldOrHeldCount ?? 0)) {
      return {
        ok: false,
        error: `Hạn mức bán tối đa (${maxQty}) không được thấp hơn số lượng đã bán hoặc đang giữ chỗ (${fields.soldOrHeldCount}).`,
      }
    }
    if (fields.startDate && fields.endDate && fields.endDate < fields.startDate) {
      return { ok: false, error: 'Ngày kết thúc mở bán không được trước ngày bắt đầu.' }
    }
    if (fields.voucherType === 'PERCENT') {
      const val = Number(fields.voucherValue.trim())
      if (!fields.voucherValue.trim() || !Number.isFinite(val) || val <= 0 || val > 100) {
        return { ok: false, error: 'Ưu đãi phần trăm phải lớn hơn 0 và không vượt quá 100%.' }
      }
    } else if (fields.voucherType === 'FIXED') {
      const val = Number(fields.voucherValue.trim())
      if (!fields.voucherValue.trim() || !Number.isFinite(val) || val <= 0) {
        return { ok: false, error: 'Ưu đãi số tiền cố định phải lớn hơn 0 VND.' }
      }
    }
    if (fields.voucherType !== 'NONE' && fields.voucherMaxDiscount.trim()) {
      const cap = Number(fields.voucherMaxDiscount.trim())
      if (!Number.isFinite(cap) || cap < 0) {
        return { ok: false, error: 'Giới hạn giảm tối đa không được là số âm.' }
      }
    }
    const validFromIso = fields.voucherType !== 'NONE' ? toIsoInstantOrNull(fields.voucherValidFrom) : null
    const validToIso = fields.voucherType !== 'NONE' ? toIsoInstantOrNull(fields.voucherValidTo) : null
    if (validFromIso && validToIso && Date.parse(validToIso) <= Date.parse(validFromIso)) {
      return { ok: false, error: 'Thời điểm hết hạn ưu đãi phải sau thời điểm bắt đầu.' }
    }
    return { ok: true, name, maxQty, validFromIso, validToIso }
  }

  async function handleSave() {
    if (!editable || !draft || saving || pendingIntent || submitLock.current) return
    if (optionsQuery.loading || optionsQuery.error || optionsQuery.stale || !optionsQuery.data) {
      setFormError('Chưa xác minh được danh mục thành phần hợp lệ của chuyến. Tải lại trước khi lưu.')
      return
    }

    const validated = validateCommercialFields(draft)
    if (!validated.ok) {
      setFormError(validated.error)
      return
    }
    const { name, maxQty, validFromIso, validToIso } = validated

    const seenKeys = new Set<string>()
    const components: CreateServiceBundleInput['components'] = []
    for (const row of draft.components) {
      if (!row.resourceId) {
        setFormError('Chọn đầy đủ dịch vụ hoặc hoạt động trên tàu cho từng thành phần.')
        return
      }
      const occ = row.occurrenceId.trim() || null
      const idKey = componentIdentityKey(row.kind, row.resourceId, occ)
      if (seenKeys.has(idKey)) {
        setFormError('Không thể thêm trùng cùng một thành phần trong cùng gói dịch vụ.')
        return
      }
      seenKeys.add(idKey)
      const qty = Number(row.quantityLimit)
      if (!Number.isSafeInteger(qty) || qty <= 0) {
        setFormError('Số lượng quyền lợi của từng thành phần phải là số nguyên dương.')
        return
      }
      // TASK C: preserve truly unchanged persisted components (full signature including quantityLimit & unitCode);
      // require canonical eligibility for any newly added OR modified component.
      const matchedOpt = eligibleByKey.get(idKey)
      const resolvedUnitCode = row.unitCode.trim() || matchedOpt?.unitCode || null
      const currentSig = componentSignature({
        kind: row.kind,
        resourceId: row.resourceId,
        occurrenceId: occ,
        quantityLimit: qty,
        unitCode: resolvedUnitCode,
      })
      const isUnchangedExisting = Boolean(draft.packageId && draft.savedComponentSignatures.has(currentSig))
      if (!isUnchangedExisting && !matchedOpt) {
        setFormError('Thành phần mới thêm hoặc đã thay đổi số lượt/đơn vị hiện không đủ điều kiện đưa vào gói dịch vụ.')
        return
      }
      components.push({
        kind: row.kind,
        resourceId: row.resourceId,
        occurrenceId: occ,
        quantityLimit: qty,
        unitCode: resolvedUnitCode,
      })
    }
    if (components.length === 0) {
      setFormError('Gói dịch vụ cần ít nhất 1 thành phần dịch vụ hoặc hoạt động trên tàu.')
      return
    }

    const basePayload: CreateServiceBundleInput = {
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
      components,
    }

    submitLock.current = true
    setSaving(true)
    setFormError('')

    try {
      if (draft.packageId) {
        if (bundlesQuery.stale || bundlesQuery.error || !bundlesQuery.data) {
          setFormError('Dữ liệu gói hiện tại chưa được xác minh mới nhất. Tải lại danh sách trước khi lưu.')
          return
        }
        const currentTarget = bundlesQuery.data.find(b => b.packageId === draft.packageId)
        if (!currentTarget || !currentTarget.canEdit || currentTarget.status === 'ARCHIVED') {
          setFormError('Gói dịch vụ hiện không còn quyền chỉnh sửa hoặc đã lưu trữ.')
          return
        }
        if (draft.expectedRevision == null) {
          setFormError('Thiếu phiên bản thương mại của gói. Tải lại danh sách trước khi lưu.')
          return
        }
        const updateBody: UpdateServiceBundleInput = {
          ...basePayload,
          packageCode: draft.packageCode,
          expectedRevision: draft.expectedRevision,
        }
        const saved = await cruiseServiceBundleApi.update(cruiseId, draft.packageId, updateBody)
        setFeedback(`Đã cập nhật gói dịch vụ ${saved.packageName} (${saved.packageCode}).`)
        setDraft(null)
        setEpoch(e => e + 1)
        onChanged()
      } else {
        // G01/G02: persist original operation key, scope, payload & immutable timestamps BEFORE sending.
        const idempotencyKey = createBundleIdempotencyKey()
        const startedAtMs = Date.now()
        const createIntent: PendingBundleIntent = {
          kind: 'create',
          userId: access.userId ?? '',
          cruiseId,
          idempotencyKey,
          createdAtMs: startedAtMs,
          firstAttemptAtMs: startedAtMs,
          payload: basePayload,
          packageName: name,
        }
        savePendingIntent(access.userId, cruiseId, createIntent)
        try {
          const created = await cruiseServiceBundleApi.create(cruiseId, basePayload, idempotencyKey)
          if (!verifyConfirmedBundleIdentity(created, cruiseId)) {
            updatePending(createIntent)
            setFormError('Phản hồi máy chủ không khớp định danh chuyến hoặc thiếu mã gói. Giữ trạng thái chờ đối chiếu.')
            return
          }
          updatePending(null)
          setDraft(null)
          await refreshAfterConfirmedCreate(
            created,
            `Đã tạo gói dịch vụ ${created.packageName} — Mã hệ thống cấp: ${created.packageCode}.`,
          )
        } catch (cause) {
          if (mutationOutcomeUnknown(cause)) {
            updatePending(createIntent)
            return
          }
          if (cause instanceof ApiError && cause.code === 'IDEMPOTENCY_CONFLICT') {
            updatePending({ ...createIntent, conflictBlocked: true })
            setFormError(UNSAFE_REPLAY_COPY)
            return
          }
          savePendingIntent(access.userId, cruiseId, null)
          setFormError(formatError(cause, 'Không tạo được gói dịch vụ.'))
        }
      }
    } catch (cause) {
      if (draft.packageId && draft.expectedRevision != null && mutationOutcomeUnknown(cause)) {
        const updateIntent: PendingBundleIntent = {
          kind: 'update',
          packageId: draft.packageId,
          expectedRevision: draft.expectedRevision,
          packageCode: draft.packageCode,
          packageName: name,
          description: basePayload.description ?? null,
          maxSaleQuantity: maxQty,
          startDate: basePayload.startDate ?? null,
          endDate: basePayload.endDate ?? null,
          status: basePayload.status,
          voucherType: basePayload.voucherType,
          voucherValue: basePayload.voucherType !== 'NONE' ? normOptNum(basePayload.voucherValue) : null,
          voucherCode: basePayload.voucherType !== 'NONE' ? normOptText(basePayload.voucherCode)?.toUpperCase() ?? null : null,
          voucherMaxDiscount: basePayload.voucherType !== 'NONE' ? normOptNum(basePayload.voucherMaxDiscount) : null,
          voucherValidFromMs: normIsoMs(basePayload.voucherValidFrom),
          voucherValidToMs: normIsoMs(basePayload.voucherValidTo),
          components: components.map(c => ({
            kind: c.kind,
            resourceId: c.resourceId,
            occurrenceId: c.occurrenceId ?? null,
            quantityLimit: c.quantityLimit,
            unitCode: c.unitCode ?? null,
          })),
        }
        updatePending(updateIntent)
        return
      }
      setFormError(formatError(cause, 'Không lưu được gói dịch vụ.'))
    } finally {
      submitLock.current = false
      setSaving(false)
    }
  }

  async function handleCreateFromTemplate() {
    if (!editable || !templateDraft || saving || pendingIntent || submitLock.current) return
    // HOTFIX-02: require verified fresh templatesQuery state at actual mutation time.
    if (templatesQuery.loading || templatesQuery.error || templatesQuery.stale || !templatesQuery.data) {
      setFormError('Danh sách gói mẫu chưa được xác minh mới nhất từ máy chủ. Tải lại danh sách gói mẫu trước khi tạo.')
      return
    }
    const freshTemplate = templatesQuery.data.find(
      t => t.templatePackageId === templateDraft.template.templatePackageId,
    )
    if (!freshTemplate) {
      setFormError('Gói mẫu đã chọn không còn tồn tại trong danh sách mới nhất của chuyến.')
      return
    }
    if (!freshTemplate.compatible || templateDraft.missingRace.length > 0) {
      setTemplateDraft(prev => prev ? { ...prev, template: freshTemplate } : prev)
      setFormError('Gói mẫu hiện không còn tương thích với chương trình chuyến. Tải lại danh sách gói mẫu.')
      return
    }
    const freshSig = templateResolvedComponentsSignature(freshTemplate.resolvedComponents)
    if (freshSig !== templateDraft.reviewedSignature) {
      setTemplateDraft(prev => prev ? {
        ...prev,
        template: freshTemplate,
        reviewedSignature: freshSig,
        reviewChangedNotice: 'Thành phần đã ánh xạ của gói mẫu vừa thay đổi theo dữ liệu mới nhất của chuyến. Vui lòng kiểm tra lại quyền lợi trước khi bấm xác nhận lại.',
      } : prev)
      return
    }
    const validated = validateCommercialFields(templateDraft)
    if (!validated.ok) {
      setFormError(validated.error)
      return
    }
    const { name, maxQty, validFromIso, validToIso } = validated
    const body: ApplyTemplateInput = {
      packageName: name,
      description: templateDraft.description.trim() || null,
      maxSaleQuantity: maxQty,
      startDate: templateDraft.startDate || null,
      endDate: templateDraft.endDate || null,
      voucherType: templateDraft.voucherType,
      voucherValue: templateDraft.voucherType !== 'NONE' && templateDraft.voucherValue.trim() ? templateDraft.voucherValue.trim() : null,
      voucherCode: templateDraft.voucherType !== 'NONE' && templateDraft.voucherCode.trim() ? templateDraft.voucherCode.trim() : null,
      voucherMaxDiscount:
        templateDraft.voucherType !== 'NONE' && templateDraft.voucherMaxDiscount.trim() ? templateDraft.voucherMaxDiscount.trim() : null,
      voucherValidFrom: validFromIso,
      voucherValidTo: validToIso,
    }
    const idempotencyKey = createBundleIdempotencyKey()
    const startedAtMs = Date.now()
    const intent: PendingBundleIntent = {
      kind: 'create-template',
      userId: access.userId ?? '',
      cruiseId,
      idempotencyKey,
      createdAtMs: startedAtMs,
      firstAttemptAtMs: startedAtMs,
      templatePackageId: templateDraft.template.templatePackageId,
      templateName: templateDraft.template.packageName,
      payload: body,
      packageName: name,
    }
    savePendingIntent(access.userId, cruiseId, intent)

    submitLock.current = true
    setSaving(true)
    setFormError('')
    try {
      const created = await cruiseServiceBundleApi.createFromTemplate(
        cruiseId,
        templateDraft.template.templatePackageId,
        body,
        idempotencyKey,
      )
      if (!verifyConfirmedBundleIdentity(created, cruiseId)) {
        updatePending(intent)
        setFormError('Phản hồi máy chủ không khớp định danh chuyến hoặc thiếu mã gói. Giữ trạng thái chờ đối chiếu.')
        return
      }
      updatePending(null)
      setTemplateDraft(null)
      await refreshAfterConfirmedCreate(
        created,
        `Đã tạo gói từ mẫu: ${created.packageName} — Mã hệ thống cấp: ${created.packageCode}.`,
      )
    } catch (cause) {
      if (mutationOutcomeUnknown(cause)) {
        updatePending(intent)
        return
      }
      if (cause instanceof ApiError && cause.code === 'IDEMPOTENCY_CONFLICT') {
        updatePending({ ...intent, conflictBlocked: true })
        setFormError(UNSAFE_REPLAY_COPY)
        return
      }
      savePendingIntent(access.userId, cruiseId, null)
      if (cause instanceof ApiError && cause.code === 'SERVICE_PACKAGE_TEMPLATE_COMPONENTS_MISSING') {
        const missing = extractTemplateMissingDetails(cause)
        setTemplateDraft(prev => prev ? { ...prev, missingRace: missing } : prev)
        setEpoch(e => e + 1)
        templatesQuery.retry()
      }
      setFormError(formatError(cause, 'Không thể tạo gói từ mẫu đã chọn.'))
    } finally {
      submitLock.current = false
      setSaving(false)
    }
  }

  async function refreshAfterConfirmedCreate(created: ServiceBundle, successMessage: string) {
    try {
      const fresh = await cruiseServiceBundleApi.get(cruiseId, created.packageId)
      if (!verifyConfirmedBundleIdentity(fresh, cruiseId)) {
        throw new ApiError('Chi tiết gói đọc lại không khớp.', 502)
      }
      setFeedback(successMessage)
    } catch {
      setFeedback(
        `${successMessage} Tuy nhiên chưa tải lại được chi tiết quyền và phiên bản mới nhất từ máy chủ — vui lòng nhấn "Tải lại danh sách" trước khi chỉnh sửa hoặc kích hoạt.`,
      )
    }
    setEpoch(e => e + 1)
    onChanged()
  }

  async function replayPendingCreate() {
    if (!pendingIntent || (pendingIntent.kind !== 'create' && pendingIntent.kind !== 'create-template')) return
    if (saving || reconciling || submitLock.current) return
    // HOTFIX-03: require verified current create authorization before any replay POST.
    if (!editable) {
      setFormError('Tài khoản hiện ở chế độ chỉ đọc hoặc không còn quyền tạo gói dịch vụ. Trạng thái chờ đối chiếu vẫn được giữ nguyên.')
      return
    }
    // G01/G02: never send another POST when intent is expired, invalid, conflicted, or cross-scope.
    const replayCheck = evaluatePendingCreateReplay(pendingIntent, access.userId, cruiseId, Date.now())
    if (!replayCheck.allowed) {
      setFormError(UNSAFE_REPLAY_COPY)
      return
    }
    submitLock.current = true
    setReconciling(true)
    setFormError('')
    try {
      const created = pendingIntent.kind === 'create'
        ? await cruiseServiceBundleApi.create(cruiseId, pendingIntent.payload, pendingIntent.idempotencyKey)
        : await cruiseServiceBundleApi.createFromTemplate(
            cruiseId,
            pendingIntent.templatePackageId,
            pendingIntent.payload,
            pendingIntent.idempotencyKey,
          )
      if (!verifyConfirmedBundleIdentity(created, cruiseId)) {
        setFormError('Phản hồi xác nhận từ máy chủ không khớp định danh gói/chuyến. Giữ trạng thái chờ đối chiếu.')
        return
      }
      updatePending(null)
      setDraft(null)
      setTemplateDraft(null)
      await refreshAfterConfirmedCreate(
        created,
        `Đã xác nhận từ máy chủ: ${created.packageName} — Mã gói: ${created.packageCode}.`,
      )
    } catch (cause) {
      if (mutationOutcomeUnknown(cause)) {
        setFormError('Kết nối vẫn gián đoạn khi gửi lại bằng cùng mã thao tác. Giữ nguyên trạng thái chờ để tránh tạo gói trùng.')
        return
      }
      // HOTFIX-03: a replay rejection (401/403/422/409) does NOT prove the original creation failed.
      // Preserve pending intent and lock further blind replay until canonical reconciliation!
      updatePending({ ...pendingIntent, conflictBlocked: true })
      setFormError(
        cause instanceof ApiError && cause.code === 'IDEMPOTENCY_CONFLICT'
          ? UNSAFE_REPLAY_COPY
          : `${formatError(cause, 'Yêu cầu gửi lại bị máy chủ từ chối.')} ${UNSAFE_REPLAY_COPY}`,
      )
      setEpoch(e => e + 1)
    } finally {
      submitLock.current = false
      setReconciling(false)
    }
  }

  async function reconcileUncertain() {
    if (!pendingIntent || saving || reconciling) return
    if (pendingIntent.kind === 'create' || pendingIntent.kind === 'create-template') {
      await replayPendingCreate()
      return
    }
    setReconciling(true)
    setFormError('')
    try {
      const latest = await cruiseServiceBundleApi.list(cruiseId)
      const matched = findMatchingExistingPendingBundle(latest, pendingIntent)
      if (matched) {
        updatePending(null)
        if (pendingIntent.kind === 'update') setDraft(null)
        setFeedback(`Đã đối chiếu từ máy chủ: thao tác với gói dịch vụ ${matched.packageName} (${matched.packageCode}) đã được ghi nhận.`)
        setEpoch(e => e + 1)
        onChanged()
      } else if (hasExistingDivergedOnServer(latest, pendingIntent)) {
        updatePending(null)
        setDraft(null)
        setEpoch(e => e + 1)
        onChanged()
        setFormError('Đối chiếu phát hiện gói dịch vụ đã thay đổi bởi cập nhật khác. Đã tải lại dữ liệu mới nhất.')
      } else {
        setEpoch(e => e + 1)
        setFormError('Máy chủ hiện chưa ghi nhận thay đổi vừa gửi. Trạng thái chờ đối chiếu vẫn được giữ để tránh gửi trùng.')
      }
    } catch (cause) {
      setFormError(formatError(cause, 'Chưa thể đối chiếu lại từ máy chủ. Trạng thái chờ xác nhận vẫn được giữ nguyên.'))
    } finally {
      setReconciling(false)
    }
  }

  async function handleLifecycle(bundle: ServiceBundle, action: 'activate' | 'archive') {
    if (lifecycleBusyId || pendingIntent || submitLock.current) return
    // G04: enforce independent canonical lifecycle permissions & fresh bundle state inside the handler.
    if (bundlesQuery.stale || bundlesQuery.error || !bundlesQuery.data) {
      setFormError('Dữ liệu gói hiện tại chưa được xác minh mới nhất. Tải lại danh sách trước khi thao tác.')
      return
    }
    if (action === 'activate' && (!bundle.canActivate || bundle.status !== 'INACTIVE')) {
      setFormError('Gói dịch vụ hiện không đủ điều kiện hoặc không có quyền kích hoạt.')
      return
    }
    if (action === 'archive' && (!bundle.canArchive || bundle.status === 'ARCHIVED')) {
      setFormError('Gói dịch vụ đã lưu trữ hoặc không có quyền lưu trữ.')
      return
    }
    const intent: PendingBundleIntent = {
      kind: action,
      packageId: bundle.packageId,
      packageCode: bundle.packageCode,
      packageName: bundle.packageName,
      targetStatus: action === 'activate' ? 'ACTIVE' : 'ARCHIVED',
      expectedRevision: bundle.commercialRevision,
    }
    submitLock.current = true
    setLifecycleBusyId(`${action}:${bundle.packageId}`)
    setFormError('')
    setFeedback('')
    try {
      if (action === 'activate') {
        await cruiseServiceBundleApi.activate(cruiseId, bundle.packageId, bundle.commercialRevision)
        setFeedback(`Đã kích hoạt gói dịch vụ ${bundle.packageName} (${bundle.packageCode}).`)
      } else {
        await cruiseServiceBundleApi.archive(cruiseId, bundle.packageId, bundle.commercialRevision)
        setFeedback(`Đã lưu trữ gói dịch vụ ${bundle.packageName} (${bundle.packageCode}). Quyền lợi khách đã mua vẫn được bảo toàn.`)
      }
      setEpoch(e => e + 1)
      onChanged()
    } catch (cause) {
      if (mutationOutcomeUnknown(cause)) {
        updatePending(intent)
        return
      }
      setFormError(formatError(cause, action === 'activate'
        ? 'Không thể kích hoạt gói dịch vụ. Kiểm tra giá dịch vụ/hoạt động đã được phê duyệt.'
        : 'Không thể lưu trữ gói dịch vụ.'))
    } finally {
      submitLock.current = false
      setLifecycleBusyId('')
    }
  }

  const bundles = bundlesQuery.data ?? []
  const pendingCreateReplay = pendingIntent && (pendingIntent.kind === 'create' || pendingIntent.kind === 'create-template')
    ? evaluatePendingCreateReplay(pendingIntent, access.userId, cruiseId)
    : null

  return (
    <Panel
      title="Gói dịch vụ của chuyến"
      subtitle="Quản lý quyền lợi bổ sung dành cho hành khách (dịch vụ và hoạt động trên tàu). Kích hoạt gói không thay thế bước mở bán chuyến."
    >
      <div className={styles.workspace}>
        {editable && (
          <div className={styles.dossierHeader}>
            <div style={{ display: 'flex', gap: '10px', flexWrap: 'wrap' }}>
              <Button size="compact" onClick={openCreate} disabled={hasUnresolved}>
                + Tạo gói mới
              </Button>
              <Button size="compact" tone="secondary" onClick={openTemplatePicker} disabled={hasUnresolved}>
                Tạo từ gói mẫu
              </Button>
            </div>
            <span className={styles.summaryLabel}>Tổng số gói dịch vụ: {bundles.length}</span>
          </div>
        )}

        {pendingIntent && (
          <Notice title="Cần xác nhận thao tác chưa rõ kết quả" tone="warning">
            <p>
              {pendingIntent.kind === 'create' || pendingIntent.kind === 'create-template'
                ? pendingCreateReplay?.allowed
                  ? <>Kết nối bị gián đoạn khi tạo gói <strong>{pendingIntent.packageName}</strong>. Bạn có thể thử gửi lại bằng cùng mã thao tác (Idempotency-Key) trong khung thời gian an toàn hoặc tải lại danh sách để đối chiếu.</>
                  : UNSAFE_REPLAY_COPY
                : <>Kết nối bị gián đoạn trước khi máy chủ xác nhận thao tác cho gói <strong>{pendingIntent.packageCode}</strong>. Đối chiếu lại từ máy chủ trước khi thực hiện thêm thay đổi.</>}
            </p>
            <div style={{ display: 'flex', gap: '8px', flexWrap: 'wrap', marginTop: '8px' }}>
              {(!(pendingIntent.kind === 'create' || pendingIntent.kind === 'create-template') || (editable && pendingCreateReplay?.allowed)) && (
                <Button size="compact" onClick={() => void reconcileUncertain()} busy={reconciling}>
                  {pendingIntent.kind === 'create' || pendingIntent.kind === 'create-template'
                    ? 'Gửi lại an toàn (cùng mã thao tác)'
                    : 'Đối chiếu lại từ máy chủ'}
                </Button>
              )}
              <Button size="compact" tone="secondary" onClick={() => bundlesQuery.retry()} disabled={reconciling}>
                Tải lại danh sách
              </Button>
            </div>
          </Notice>
        )}

        {!draft && !templateDraft && formError && (
          <Notice title="Không hoàn tất thao tác gói dịch vụ" tone="error">{formError}</Notice>
        )}
        {feedback && <Notice title="Đã cập nhật gói dịch vụ" tone="success">{feedback}</Notice>}
        {bundlesQuery.loading && <Loading label="Đang tải gói dịch vụ của chuyến…" />}
        {bundlesQuery.error && (
          <Notice title="Không tải được gói dịch vụ" tone="error">
            {formatError(bundlesQuery.error, 'Không tải được danh sách gói dịch vụ.')}{' '}
            <Button size="compact" tone="secondary" onClick={() => bundlesQuery.retry()}>Thử lại</Button>
          </Notice>
        )}

        {!bundlesQuery.loading && !bundlesQuery.error && (
          bundles.length === 0 ? (
            <Empty title="Chưa có gói dịch vụ bổ sung">
              <p>Tạo gói kết hợp dịch vụ và hoạt động trên tàu ở trạng thái bản nháp, hoặc chọn từ gói mẫu tương thích.</p>
            </Empty>
          ) : (
            <div style={{ display: 'grid', gap: '14px' }}>
              {bundles.map(b => (
                <article
                  key={b.packageId}
                  style={{
                    border: '1px solid var(--border-subtle, #D6DFEA)',
                    borderRadius: '10px',
                    padding: '16px',
                    background: 'var(--surface-primary, #FFFFFF)',
                    display: 'grid',
                    gap: '12px',
                  }}
                >
                  <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', gap: '12px', flexWrap: 'wrap' }}>
                    <div>
                      <strong style={{ fontSize: '1rem', color: 'var(--ink-primary, #0B2A4A)' }}>{b.packageName}</strong>
                      <div className={styles.summaryLabel}>
                        {b.packageCode} · Gói bổ sung · Phiên bản {b.commercialRevision}
                      </div>
                      {b.description && <p style={{ margin: '4px 0 0', color: 'var(--ink-secondary, #475569)' }}>{b.description}</p>}
                    </div>
                    <div style={{ display: 'flex', gap: '8px', alignItems: 'center', flexWrap: 'wrap' }}>
                      <Badge label={BUNDLE_PRICE_STATUS_LABELS[b.priceStatus]} tone={priceStatusTone(b.priceStatus)} />
                      <Badge label={BUNDLE_STATUS_LABELS[b.status]} tone={statusTone(b.status)} />
                    </div>
                  </div>

                  <div>
                    <div className={styles.summaryLabel} style={{ marginBottom: '6px' }}>Quyền lợi mỗi gói</div>
                    <ul style={{ listStyle: 'none', margin: 0, padding: 0, display: 'grid', gap: '6px' }}>
                      {b.components.map(c => (
                        <li
                          key={c.componentKey}
                          style={{
                            display: 'flex',
                            justifyContent: 'space-between',
                            alignItems: 'center',
                            gap: '12px',
                            padding: '6px 0',
                            borderBottom: '1px solid var(--border-subtle, #EEF2F6)',
                          }}
                        >
                          <div>
                            <strong>{c.resourceName || c.componentKey}</strong>
                            <div className={styles.summaryLabel}>
                              {c.quantityLimit} lượt sử dụng · {BUNDLE_COMPONENT_KIND_LABELS[c.kind]}
                              {c.kind === 'SERVICE' && !c.occurrenceId ? ' · Chưa cần suất phục vụ cố định' : ''}
                            </div>
                          </div>
                          <span style={{ fontVariantNumeric: 'tabular-nums', fontWeight: 500 }}>
                            {fmtVnd(c.lineGrossAmount)}
                          </span>
                        </li>
                      ))}
                    </ul>
                  </div>

                  <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-end', gap: '16px', flexWrap: 'wrap' }}>
                    <div>
                      <div className={styles.summaryLabel}>{BUNDLE_PRICE_STATUS_LABELS[b.priceStatus]}</div>
                      <div style={{ fontSize: '1.15rem', fontWeight: 700, fontVariantNumeric: 'tabular-nums', color: 'var(--ink-primary, #0B2A4A)' }}>
                        {b.priceStatus === 'MISSING' ? 'Thiếu căn cứ giá' : fmtVnd(b.netPrice ?? b.grossPrice)}
                      </div>
                      {b.voucherType !== 'NONE' && b.discountAmount != null && Number(b.discountAmount) > 0 && (
                        <div className={styles.summaryLabel}>
                          Giá gộp: {fmtVnd(b.grossPrice)} · Ưu đãi gói: -{fmtVnd(b.discountAmount)}
                          {b.voucherCode ? ` (Mã: ${b.voucherCode})` : ''}
                        </div>
                      )}
                      {b.priceStatus === 'ESTIMATED' && (
                        <p className={styles.summaryLabel} style={{ margin: '4px 0 0' }}>
                          Giá đang ở mức tham chiếu. Chưa phải giá bán chính thức được OPS phê duyệt.
                        </p>
                      )}
                    </div>

                    <div style={{ textAlign: 'right' }}>
                      <div className={styles.summaryLabel}>Hạn mức bán</div>
                      <div style={{ fontWeight: 700, fontVariantNumeric: 'tabular-nums' }}>
                        {b.quotaRemaining} / {b.maxSaleQuantity} gói
                      </div>
                      {b.soldOrHeldCount > 0 && (
                        <div className={styles.summaryLabel}>Đã bán / giữ chỗ: {b.soldOrHeldCount}</div>
                      )}
                    </div>
                  </div>

                  <div style={{ display: 'flex', gap: '8px', flexWrap: 'wrap', justifyContent: 'flex-end', borderTop: '1px solid var(--border-subtle, #EEF2F6)', paddingTop: '10px' }}>
                    {editable && b.canEdit && (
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
                        Kích hoạt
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
                  </div>
                </article>
              ))}
            </div>
          )
        )}
      </div>

      {draft && (
        <Modal
          title={draft.packageId ? `Chỉnh sửa gói dịch vụ (${draft.packageCode})` : 'Tạo gói dịch vụ mới'}
          wide
          busy={saving}
          onClose={() => !saving && setDraft(null)}
          footer={
            <>
              <Button tone="secondary" onClick={() => setDraft(null)} disabled={saving || reconciling}>
                Hủy
              </Button>
              {pendingIntent ? (
                (!(pendingIntent.kind === 'create' || pendingIntent.kind === 'create-template') || (editable && pendingCreateReplay?.allowed)) ? (
                  <Button onClick={() => void reconcileUncertain()} busy={reconciling}>
                    {pendingIntent.kind === 'create' ? 'Gửi lại an toàn' : 'Đối chiếu lại từ máy chủ'}
                  </Button>
                ) : (
                  <Button tone="secondary" onClick={() => bundlesQuery.retry()} disabled={reconciling}>
                    Tải lại danh sách
                  </Button>
                )
              ) : (
                <Button
                  onClick={() => void handleSave()}
                  busy={saving}
                  disabled={saving || optionsQuery.loading || Boolean(optionsQuery.error)}
                >
                  {saving ? 'Đang lưu…' : 'Lưu gói dịch vụ'}
                </Button>
              )}
            </>
          }
        >
          <div className={styles.workspace}>
            {formError && <Notice title="Kiểm tra thông tin gói dịch vụ" tone="error">{formError}</Notice>}
            {optionsQuery.loading && <Loading label="Đang tải danh mục dịch vụ và hoạt động của chuyến…" />}
            {optionsQuery.error && (
              <Notice title="Không tải được danh mục thành phần chuyến" tone="error">
                {formatError(optionsQuery.error, 'Không tải được dịch vụ và hoạt động hợp lệ của chuyến.')}{' '}
                <Button size="compact" tone="secondary" onClick={() => optionsQuery.retry()}>Thử lại</Button>
              </Notice>
            )}

            {draft.packageId ? (
              <div className={styles.summaryLabel}>
                Mã gói: <strong>{draft.packageCode}</strong> (cố định) · Phiên bản thương mại: <strong>{draft.expectedRevision}</strong>
                {draft.soldOrHeldCount > 0 ? ` · Đã bán/giữ chỗ: ${draft.soldOrHeldCount}` : ''}
              </div>
            ) : (
              <p className={styles.summaryLabel}>Mã gói sẽ được hệ thống cấp tự động khi lưu.</p>
            )}

            <div className={styles.factsStrip}>
              <Field htmlFor="bundle-name" label="Tên gói dịch vụ *">
                <input
                  id="bundle-name"
                  required
                  value={draft.packageName}
                  onChange={e => setDraft({ ...draft, packageName: e.target.value })}
                />
              </Field>
              <Field htmlFor="bundle-max-qty" label="Hạn mức bán tối đa (gói) *">
                <input
                  id="bundle-max-qty"
                  type="number"
                  required
                  min={Math.max(1, draft.soldOrHeldCount)}
                  value={draft.maxSaleQuantity}
                  onChange={e => setDraft({ ...draft, maxSaleQuantity: e.target.value })}
                />
              </Field>
            </div>

            <Field htmlFor="bundle-desc" label="Mô tả quyền lợi">
              <textarea
                id="bundle-desc"
                rows={2}
                value={draft.description}
                onChange={e => setDraft({ ...draft, description: e.target.value })}
              />
            </Field>

            <div className={styles.factsStrip}>
              <Field htmlFor="bundle-status" label="Trạng thái" hint="Nên tạo ở trạng thái Bản nháp trước khi kích hoạt.">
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
              <Field htmlFor="bundle-voucher-type" label="Ưu đãi trên phần gói" hint="Chỉ áp dụng trên phần gói dịch vụ, không áp dụng cho cabin, thuế hoặc bảo hiểm.">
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
            </div>

            <div className={styles.factsStrip}>
              <Field htmlFor="bundle-start-date" label="Ngày bắt đầu áp dụng">
                <input id="bundle-start-date" type="date" value={draft.startDate} onChange={e => setDraft({ ...draft, startDate: e.target.value })} />
              </Field>
              <Field htmlFor="bundle-end-date" label="Ngày kết thúc áp dụng">
                <input id="bundle-end-date" type="date" value={draft.endDate} onChange={e => setDraft({ ...draft, endDate: e.target.value })} />
              </Field>
            </div>

            {draft.voucherType !== 'NONE' && (
              <>
                <div className={styles.factsStrip}>
                  <Field htmlFor="bundle-voucher-val" label={draft.voucherType === 'PERCENT' ? 'Mức giảm (%) *' : 'Mức giảm (VND) *'}>
                    <input id="bundle-voucher-val" inputMode="decimal" value={draft.voucherValue} onChange={e => setDraft({ ...draft, voucherValue: e.target.value })} />
                  </Field>
                  <Field htmlFor="bundle-voucher-code" label="Mã ưu đãi (để trống nếu tự động)">
                    <input id="bundle-voucher-code" value={draft.voucherCode} onChange={e => setDraft({ ...draft, voucherCode: e.target.value })} />
                  </Field>
                  <Field htmlFor="bundle-voucher-max" label="Giảm tối đa (VND)">
                    <input id="bundle-voucher-max" inputMode="decimal" value={draft.voucherMaxDiscount} onChange={e => setDraft({ ...draft, voucherMaxDiscount: e.target.value })} />
                  </Field>
                </div>
                <div className={styles.factsStrip}>
                  <Field htmlFor="bundle-voucher-from" label="Ưu đãi hiệu lực từ">
                    <input id="bundle-voucher-from" type="datetime-local" value={draft.voucherValidFrom} onChange={e => setDraft({ ...draft, voucherValidFrom: e.target.value })} />
                  </Field>
                  <Field htmlFor="bundle-voucher-to" label="Ưu đãi hiệu lực đến">
                    <input id="bundle-voucher-to" type="datetime-local" value={draft.voucherValidTo} onChange={e => setDraft({ ...draft, voucherValidTo: e.target.value })} />
                  </Field>
                </div>
              </>
            )}

            <div className={styles.dossierBox}>
              <div className={styles.dossierHeader}>
                <h4 className={styles.dossierTitle}>Quyền lợi trong gói (Dịch vụ / Hoạt động trên tàu)</h4>
                <Button
                  size="compact"
                  tone="secondary"
                  onClick={() =>
                    setDraft({
                      ...draft,
                      components: [...draft.components, { kind: 'SERVICE', resourceId: '', occurrenceId: '', quantityLimit: '1', unitCode: '' }],
                    })
                  }
                >
                  Thêm thành phần
                </Button>
              </div>

              {draft.components.map((comp, idx) => {
                const choices = comp.kind === 'SERVICE' ? eligibleServices : eligibleActivities
                const selectedValue = comp.occurrenceId ? `${comp.resourceId}::${comp.occurrenceId}` : comp.resourceId
                const matchedOpt = choices.find(c => optionValueKey(c) === selectedValue)
                const isSavedUnavailable = Boolean(comp.resourceId && !matchedOpt && !optionsQuery.loading && optionsQuery.data)
                return (
                  <div key={idx} style={{ display: 'grid', gap: '6px', paddingBottom: '10px', borderBottom: '1px solid var(--border-subtle, #EEF2F6)' }}>
                    <div className={styles.factsStrip}>
                      <Field htmlFor={`comp-kind-${idx}`} label="Loại thành phần">
                        <select
                          id={`comp-kind-${idx}`}
                          value={comp.kind}
                          onChange={e => {
                            const next = [...draft.components]
                            next[idx] = { ...comp, kind: e.target.value as BundleComponentKind, resourceId: '', occurrenceId: '', unitCode: '', savedLabel: undefined }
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
                            const picked = choices.find(c => optionValueKey(c) === raw)
                            const next = [...draft.components]
                            next[idx] = {
                              ...comp,
                              resourceId: resId,
                              occurrenceId: occId,
                              unitCode: picked?.unitCode ?? comp.unitCode,
                              savedLabel: undefined,
                            }
                            setDraft({ ...draft, components: next })
                          }}
                        >
                          <option value="">Chọn hạng mục hợp lệ…</option>
                          {choices.map(opt => {
                            const val = optionValueKey(opt)
                            const priceLabel = opt.priceStatus === 'MISSING' ? 'Thiếu giá' : fmtVnd(opt.referenceUnitPrice)
                            const schedTag = opt.kind === 'SERVICE' && !opt.occurrenceId ? ' · Chưa cần suất phục vụ' : ''
                            return (
                              <option key={val} value={val}>
                                {opt.name} · {priceLabel}{opt.unitCode ? `/${opt.unitCode}` : ''}{schedTag}
                              </option>
                            )
                          })}
                          {isSavedUnavailable && (
                            <option value={selectedValue}>
                              {comp.savedLabel || 'Thành phần đã lưu'} (không còn trong danh mục hiện hành)
                            </option>
                          )}
                        </select>
                      </Field>
                      <Field htmlFor={`comp-qty-${idx}`} label="Số lượt quyền lợi *">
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
                          onClick={() => setDraft({ ...draft, components: draft.components.filter((_, i) => i !== idx) })}
                        >
                          Xóa
                        </Button>
                      </div>
                    </div>
                    {matchedOpt && matchedOpt.kind === 'SERVICE' && !matchedOpt.occurrenceId && (
                      <p className={styles.summaryLabel} style={{ margin: 0 }}>
                        Dịch vụ đã được chọn cho chuyến, chưa cần xác định suất phục vụ để tạo gói nháp.
                      </p>
                    )}
                    {isSavedUnavailable && (
                      <p style={{ margin: 0, color: 'var(--status-warning, #B45309)', fontSize: '0.85rem' }}>
                        Thành phần đã lưu hiện không còn trong danh mục khả dụng của chuyến. Giữ nguyên hoặc thay thế rõ ràng trước khi lưu.
                      </p>
                    )}
                  </div>
                )
              })}

              {ineligibleOptions.length > 0 && (
                <details style={{ marginTop: '10px' }}>
                  <summary style={{ cursor: 'pointer', fontWeight: 500 }}>
                    Không thể đưa vào gói ({ineligibleOptions.length} hạng mục)
                  </summary>
                  <ul style={{ margin: '8px 0 0', paddingLeft: '18px', display: 'grid', gap: '4px' }}>
                    {ineligibleOptions.map(opt => (
                      <li key={componentIdentityKey(opt.kind, opt.resourceId, opt.occurrenceId)}>
                        <strong>{opt.name}</strong> ({BUNDLE_COMPONENT_KIND_LABELS[opt.kind]}):{' '}
                        {opt.blockers.length > 0
                          ? opt.blockers.map(formatBundleOptionBlocker).join(' ')
                          : opt.fulfillmentMode === 'MENU_ONLY'
                            ? formatBundleOptionBlocker('SERVICE_MENU_ONLY_NOT_PACKAGABLE')
                            : 'Chưa đủ điều kiện đưa vào gói.'}
                      </li>
                    ))}
                  </ul>
                </details>
              )}
            </div>
          </div>
        </Modal>
      )}

      {templatePickerOpen && (
        <Modal
          title="Chọn gói mẫu"
          description="Đối chiếu các thành phần có sẵn trong chương trình chuyến."
          wide
          onClose={() => setTemplatePickerOpen(false)}
          footer={<Button tone="secondary" onClick={() => setTemplatePickerOpen(false)}>Đóng</Button>}
        >
          <div className={styles.workspace}>
            <div style={{ display: 'flex', gap: '8px', flexWrap: 'wrap' }} role="tablist" aria-label="Lọc gói mẫu">
              {([
                ['ALL', `Tất cả (${templates.length})`],
                ['COMPATIBLE', `Có thể sử dụng (${templates.filter(t => t.compatible).length})`],
                ['MISSING', `Còn thiếu (${templates.filter(t => !t.compatible).length})`],
              ] as const).map(([key, label]) => (
                <Button
                  key={key}
                  size="compact"
                  tone={templateFilter === key ? 'primary' : 'secondary'}
                  onClick={() => setTemplateFilter(key)}
                >
                  {label}
                </Button>
              ))}
            </div>

            {templatesQuery.loading && <Loading label="Đang đối chiếu gói mẫu với chương trình chuyến…" />}
            {templatesQuery.error && (
              <Notice title="Không tải được danh sách gói mẫu" tone="error">
                {formatError(templatesQuery.error, 'Không tải được danh sách gói mẫu.')}{' '}
                <Button size="compact" tone="secondary" onClick={() => templatesQuery.retry()}>Thử lại</Button>
              </Notice>
            )}

            {!templatesQuery.loading && !templatesQuery.error && filteredTemplates.length === 0 && (
              <Empty title="Không có gói mẫu phù hợp bộ lọc" />
            )}

            {!templatesQuery.loading && !templatesQuery.error && filteredTemplates.length > 0 && (
              <div style={{ display: 'grid', gap: '12px' }}>
                {filteredTemplates.map(tpl => {
                  const pct = tpl.componentCount > 0 ? Math.round((tpl.matchedCount / tpl.componentCount) * 100) : 0
                  return (
                    <article
                      key={tpl.templatePackageId}
                      style={{
                        border: '1px solid var(--border-subtle, #D6DFEA)',
                        borderRadius: '10px',
                        padding: '14px',
                        display: 'grid',
                        gap: '8px',
                      }}
                    >
                      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', gap: '10px' }}>
                        <div>
                          <strong>{tpl.packageName}</strong>
                          <div className={styles.summaryLabel}>
                            Đã có {tpl.matchedCount}/{tpl.componentCount} thành phần trong chương trình chuyến
                          </div>
                          {tpl.description && <p className={styles.summaryLabel} style={{ margin: '2px 0 0' }}>{tpl.description}</p>}
                        </div>
                        <Badge label={tpl.compatible ? 'Tương thích' : 'Còn thiếu'} tone={tpl.compatible ? 'success' : 'warning'} />
                      </div>

                      <div style={{ height: '6px', borderRadius: '999px', background: '#E2E8F0', overflow: 'hidden' }}>
                        <div
                          style={{
                            width: `${pct}%`,
                            height: '100%',
                            background: tpl.compatible ? '#15803D' : '#D97706',
                          }}
                        />
                      </div>

                      {tpl.compatible ? (
                        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: '8px', flexWrap: 'wrap' }}>
                          <span style={{ color: '#15803D', fontSize: '0.9rem' }}>Có thể sử dụng mẫu cho chuyến này.</span>
                          <Button size="compact" onClick={() => selectTemplateForReview(tpl)}>
                            Sử dụng mẫu này
                          </Button>
                        </div>
                      ) : (
                        <div>
                          <div className={styles.summaryLabel}>Cần bổ sung vào chương trình chuyến:</div>
                          <ul style={{ margin: '4px 0 6px', paddingLeft: '18px' }}>
                            {tpl.missingComponents.map((m, i) => (
                              <li key={`${m.resourceId}-${i}`}>
                                <strong>{m.name}</strong> ({BUNDLE_COMPONENT_KIND_LABELS[m.kind]}) — {m.reason}
                              </li>
                            ))}
                          </ul>
                          {onNavigateProgram && (
                            <Button
                              size="compact"
                              tone="secondary"
                              onClick={() => {
                                setTemplatePickerOpen(false)
                                onNavigateProgram()
                              }}
                            >
                              Mở chương trình chuyến để bổ sung
                            </Button>
                          )}
                        </div>
                      )}
                    </article>
                  )
                })}
              </div>
            )}
          </div>
        </Modal>
      )}

      {templateDraft && (
        <Modal
          title={`Tạo gói từ mẫu: ${templateDraft.template.packageName}`}
          wide
          busy={saving}
          onClose={() => !saving && setTemplateDraft(null)}
          footer={
            <>
              <Button tone="secondary" onClick={() => setTemplateDraft(null)} disabled={saving}>
                Hủy
              </Button>
              <Button
                onClick={() => void handleCreateFromTemplate()}
                busy={saving}
                disabled={saving || !templateDraft.template.compatible || templateDraft.missingRace.length > 0}
              >
                {saving ? 'Đang tạo từ mẫu…' : 'Tạo gói nháp từ mẫu'}
              </Button>
            </>
          }
        >
          <div className={styles.workspace}>
            {formError && <Notice title="Không thể tạo gói từ mẫu" tone="error">{formError}</Notice>}
            {templateDraft.reviewChangedNotice && (
              <Notice title="Cần xác nhận lại thành phần gói mẫu" tone="warning">
                <p>{templateDraft.reviewChangedNotice}</p>
              </Notice>
            )}
            {templateDraft.missingRace.length > 0 && (
              <Notice title="Gói mẫu không còn đủ thành phần trong chuyến" tone="warning">
                <ul style={{ margin: '4px 0 0', paddingLeft: '18px' }}>
                  {templateDraft.missingRace.map((m, i) => (
                    <li key={`${m.resourceId}-${i}`}>
                      <strong>{m.name}</strong> ({BUNDLE_COMPONENT_KIND_LABELS[m.kind]}) — {m.reason}
                    </li>
                  ))}
                </ul>
              </Notice>
            )}
            <p className={styles.summaryLabel}>
              Gói mới được tạo ở trạng thái <strong>Bản nháp</strong> với mã gói do hệ thống cấp tự động. Danh mục mẫu gốc không bị thay đổi.
            </p>
            <div className={styles.factsStrip}>
              <Field htmlFor="tpl-bundle-name" label="Tên gói cho chuyến *">
                <input
                  id="tpl-bundle-name"
                  required
                  value={templateDraft.packageName}
                  onChange={e => setTemplateDraft({ ...templateDraft, packageName: e.target.value })}
                />
              </Field>
              <Field htmlFor="tpl-bundle-qty" label="Hạn mức bán tối đa (gói) *">
                <input
                  id="tpl-bundle-qty"
                  type="number"
                  min={1}
                  required
                  value={templateDraft.maxSaleQuantity}
                  onChange={e => setTemplateDraft({ ...templateDraft, maxSaleQuantity: e.target.value })}
                />
              </Field>
            </div>
            <Field htmlFor="tpl-bundle-desc" label="Mô tả">
              <textarea
                id="tpl-bundle-desc"
                rows={2}
                value={templateDraft.description}
                onChange={e => setTemplateDraft({ ...templateDraft, description: e.target.value })}
              />
            </Field>
            <div className={styles.summaryLabel}>
              Thành phần sẽ ánh xạ tự động ({templateDraft.template.resolvedComponents.length} thành phần từ chương trình chuyến hiện tại).
            </div>
          </div>
        </Modal>
      )}
    </Panel>
  )
}
