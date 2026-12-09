import { ApiError, apiRequest } from '@/shared/api'
import type { Decimal } from './crm-v3-api'

export type BundleComponentKind = 'SERVICE' | 'ACTIVITY'
export type BundleVoucherType = 'NONE' | 'PERCENT' | 'FIXED'
export type BundleStatus = 'ACTIVE' | 'INACTIVE' | 'ARCHIVED'
export type BundlePriceStatus = 'APPROVED' | 'ESTIMATED' | 'MISSING' | 'UNKNOWN'

export const BUNDLE_COMPONENT_KIND_LABELS: Record<BundleComponentKind, string> = {
  SERVICE: 'Dịch vụ trên tàu',
  ACTIVITY: 'Hoạt động trên tàu',
}

export const BUNDLE_VOUCHER_TYPE_LABELS: Record<BundleVoucherType, string> = {
  NONE: 'Không áp dụng ưu đãi',
  FIXED: 'Giảm số tiền cố định (VND)',
  PERCENT: 'Giảm theo phần trăm (%)',
}

export const BUNDLE_STATUS_LABELS: Record<BundleStatus, string> = {
  INACTIVE: 'Bản nháp',
  ACTIVE: 'Đang kích hoạt',
  ARCHIVED: 'Đã lưu trữ',
}

export const BUNDLE_PRICE_STATUS_LABELS: Record<BundlePriceStatus, string> = {
  APPROVED: 'Giá đã duyệt',
  ESTIMATED: 'Giá tham chiếu',
  MISSING: 'Thiếu căn cứ giá',
  UNKNOWN: 'Chưa xác định căn cứ giá',
}

export const BUNDLE_OPTION_BLOCKER_LABELS: Record<string, string> = {
  SERVICE_MENU_ONLY_NOT_PACKAGABLE: 'Dịch vụ này chỉ bán sản phẩm theo thực đơn, không thể đưa vào quyền lợi gói.',
  V3_PROGRAM_PRICE_REQUIRED: 'Cần bổ sung căn cứ giá trước khi sử dụng trong gói.',
  PROGRAM_PRICE_NOT_APPROVED: 'Giá dịch vụ hoặc hoạt động chưa được phê duyệt để kích hoạt mở bán.',
  SERVICE_PACKAGE_PROGRAM_MISSING: 'Thành phần không còn tồn tại hoặc không còn hợp lệ trong chương trình chuyến.',
}

export function formatBundleOptionBlocker(code: string): string {
  return BUNDLE_OPTION_BLOCKER_LABELS[code] ?? code
}

export type BundleComponent = {
  componentKey: string
  kind: BundleComponentKind
  resourceId: string
  occurrenceId: string | null
  resourceName: string
  quantityLimit: number
  unitCode: string | null
  unitPrice: Decimal | null
  currency: string | null
  lineGrossAmount: Decimal | null
}

export type ServiceBundle = {
  packageId: string
  cruiseId: string
  packageCode: string
  packageName: string
  description: string | null
  status: BundleStatus
  commercialRevision: number
  currency: string
  grossPrice: Decimal | null
  netPrice: Decimal | null
  discountAmount: Decimal | null
  priceStatus: BundlePriceStatus
  voucherType: BundleVoucherType
  voucherValue: Decimal | null
  voucherCode: string | null
  voucherMaxDiscount: Decimal | null
  voucherValidFrom: string | null
  voucherValidTo: string | null
  maxSaleQuantity: number
  soldOrHeldCount: number
  quotaRemaining: number
  startDate: string | null
  endDate: string | null
  components: BundleComponent[]
  canEdit: boolean
  canActivate: boolean
  canArchive: boolean
}

export type BundleComponentOption = {
  kind: BundleComponentKind
  resourceId: string
  occurrenceId: string | null
  code: string
  name: string
  unitCode: string | null
  referenceUnitPrice: Decimal | null
  currency: string
  fulfillmentMode: string
  status: string
  priceStatus: 'APPROVED' | 'ESTIMATED' | 'MISSING'
  eligible: boolean
  blockers: string[]
}

export type TemplateMissingComponent = {
  kind: BundleComponentKind
  resourceId: string
  name: string
  reason: string
}

export type ServiceBundleComponentInput = {
  kind: BundleComponentKind
  resourceId: string
  occurrenceId?: string | null
  quantityLimit: number
  unitCode?: string | null
}

export type CatalogTemplateOption = {
  templatePackageId: string
  packageCode: string
  packageName: string
  description: string | null
  componentCount: number
  matchedCount: number
  compatible: boolean
  missingComponents: TemplateMissingComponent[]
  resolvedComponents: ServiceBundleComponentInput[]
}

export type CreateServiceBundleInput = {
  packageName: string
  description?: string | null
  maxSaleQuantity: number
  startDate?: string | null
  endDate?: string | null
  status: BundleStatus
  voucherType: BundleVoucherType
  voucherValue?: string | null
  voucherCode?: string | null
  voucherMaxDiscount?: string | null
  voucherValidFrom?: string | null
  voucherValidTo?: string | null
  components: ServiceBundleComponentInput[]
}

export type UpdateServiceBundleInput = CreateServiceBundleInput & {
  packageCode?: string
  expectedRevision: number
}

export type ServiceBundleInput = CreateServiceBundleInput & {
  packageCode?: string
  expectedRevision?: number | null
}

export type ApplyTemplateInput = {
  packageName?: string | null
  description?: string | null
  maxSaleQuantity?: number | null
  startDate?: string | null
  endDate?: string | null
  voucherType?: BundleVoucherType | null
  voucherValue?: string | null
  voucherCode?: string | null
  voucherMaxDiscount?: string | null
  voucherValidFrom?: string | null
  voucherValidTo?: string | null
}

const basePath = (cruiseId: string) =>
  `/cruise-plans/${encodeURIComponent(cruiseId)}/service-packages`

const isRecord = (v: unknown): v is Record<string, unknown> =>
  Boolean(v) && typeof v === 'object' && !Array.isArray(v)

const isNullableDecimal = (v: unknown): v is Decimal | null =>
  v === null
  || v === undefined
  || (typeof v === 'number' && Number.isFinite(v))
  || (typeof v === 'string' && /^-?\d+(?:\.\d+)?$/.test(v.trim()))

const VALID_KINDS = new Set<BundleComponentKind>(['SERVICE', 'ACTIVITY'])
const VALID_VOUCHERS = new Set<BundleVoucherType>(['NONE', 'PERCENT', 'FIXED'])
const VALID_STATUSES = new Set<BundleStatus>(['ACTIVE', 'INACTIVE', 'ARCHIVED'])
const VALID_PRICE_STATUSES = new Set<'APPROVED' | 'ESTIMATED' | 'MISSING'>(['APPROVED', 'ESTIMATED', 'MISSING'])

export function decodeComponent(raw: unknown): BundleComponent {
  if (!isRecord(raw) || typeof raw.componentKey !== 'string' || typeof raw.resourceId !== 'string') {
    throw new ApiError('Thành phần gói dịch vụ trả về không hợp lệ.', 502)
  }
  const kind = raw.kind as BundleComponentKind
  if (!VALID_KINDS.has(kind)) {
    throw new ApiError(`Loại thành phần gói dịch vụ không được hỗ trợ: ${String(raw.kind)}`, 502)
  }
  return {
    componentKey: raw.componentKey,
    kind,
    resourceId: raw.resourceId,
    occurrenceId: typeof raw.occurrenceId === 'string' && raw.occurrenceId.trim() ? raw.occurrenceId : null,
    resourceName: typeof raw.resourceName === 'string' ? raw.resourceName : '',
    quantityLimit: typeof raw.quantityLimit === 'number' && Number.isSafeInteger(raw.quantityLimit) ? raw.quantityLimit : 0,
    unitCode: typeof raw.unitCode === 'string' ? raw.unitCode : null,
    unitPrice: isNullableDecimal(raw.unitPrice) ? ((raw.unitPrice as Decimal | null) ?? null) : null,
    currency: typeof raw.currency === 'string' ? raw.currency : null,
    lineGrossAmount: isNullableDecimal(raw.lineGrossAmount) ? ((raw.lineGrossAmount as Decimal | null) ?? null) : null,
  }
}

export function decodeBundle(raw: unknown): ServiceBundle {
  if (
    !isRecord(raw)
    || typeof raw.packageId !== 'string'
    || !raw.packageId.trim()
    || typeof raw.cruiseId !== 'string'
    || !raw.cruiseId.trim()
    || typeof raw.packageCode !== 'string'
    || !raw.packageCode.trim()
    || typeof raw.packageName !== 'string'
    || !Array.isArray(raw.components)
    || typeof raw.commercialRevision !== 'number'
    || !Number.isSafeInteger(raw.commercialRevision)
    || raw.commercialRevision < 0
    || typeof raw.maxSaleQuantity !== 'number'
    || !Number.isSafeInteger(raw.maxSaleQuantity)
    || raw.maxSaleQuantity < 0
    || typeof raw.soldOrHeldCount !== 'number'
    || !Number.isSafeInteger(raw.soldOrHeldCount)
    || raw.soldOrHeldCount < 0
    || typeof raw.quotaRemaining !== 'number'
    || !Number.isSafeInteger(raw.quotaRemaining)
    || raw.quotaRemaining < 0
  ) {
    throw new ApiError('Chưa xác minh được dữ liệu gói dịch vụ của chuyến.', 502)
  }
  const status = raw.status as BundleStatus
  if (!VALID_STATUSES.has(status)) {
    throw new ApiError(`Trạng thái gói dịch vụ không hợp lệ: ${String(raw.status)}`, 502)
  }
  const voucherType = (raw.voucherType ?? 'NONE') as BundleVoucherType
  if (!VALID_VOUCHERS.has(voucherType)) {
    throw new ApiError(`Loại ưu đãi gói dịch vụ không hợp lệ: ${String(raw.voucherType)}`, 502)
  }
  // Never default missing priceStatus to APPROVED; unknown remains UNKNOWN.
  const rawPriceStatus = raw.priceStatus
  const priceStatus: BundlePriceStatus =
    typeof rawPriceStatus === 'string' && VALID_PRICE_STATUSES.has(rawPriceStatus as 'APPROVED' | 'ESTIMATED' | 'MISSING')
      ? (rawPriceStatus as 'APPROVED' | 'ESTIMATED' | 'MISSING')
      : 'UNKNOWN'

  return {
    packageId: raw.packageId,
    cruiseId: raw.cruiseId,
    packageCode: raw.packageCode,
    packageName: raw.packageName,
    description: typeof raw.description === 'string' ? raw.description : null,
    status,
    commercialRevision: raw.commercialRevision,
    currency: typeof raw.currency === 'string' ? raw.currency : 'VND',
    grossPrice: isNullableDecimal(raw.grossPrice) ? ((raw.grossPrice as Decimal | null) ?? null) : null,
    netPrice: isNullableDecimal(raw.netPrice) ? ((raw.netPrice as Decimal | null) ?? null) : null,
    discountAmount: isNullableDecimal(raw.discountAmount) ? ((raw.discountAmount as Decimal | null) ?? null) : null,
    priceStatus,
    voucherType,
    voucherValue: isNullableDecimal(raw.voucherValue) ? ((raw.voucherValue as Decimal | null) ?? null) : null,
    voucherCode: typeof raw.voucherCode === 'string' ? raw.voucherCode : null,
    voucherMaxDiscount: isNullableDecimal(raw.voucherMaxDiscount) ? ((raw.voucherMaxDiscount as Decimal | null) ?? null) : null,
    voucherValidFrom: typeof raw.voucherValidFrom === 'string' ? raw.voucherValidFrom : null,
    voucherValidTo: typeof raw.voucherValidTo === 'string' ? raw.voucherValidTo : null,
    maxSaleQuantity: raw.maxSaleQuantity,
    soldOrHeldCount: raw.soldOrHeldCount,
    quotaRemaining: raw.quotaRemaining,
    startDate: typeof raw.startDate === 'string' ? raw.startDate : null,
    endDate: typeof raw.endDate === 'string' ? raw.endDate : null,
    components: raw.components.map(decodeComponent),
    canEdit: raw.canEdit === true,
    canActivate: raw.canActivate === true,
    canArchive: raw.canArchive === true,
  }
}

export function decodeComponentOption(raw: unknown): BundleComponentOption {
  if (
    !isRecord(raw)
    || !VALID_KINDS.has(raw.kind as BundleComponentKind)
    || typeof raw.resourceId !== 'string'
    || !raw.resourceId.trim()
    || typeof raw.name !== 'string'
    || typeof raw.eligible !== 'boolean'
    || !Array.isArray(raw.blockers)
    || !raw.blockers.every(item => typeof item === 'string')
    || !VALID_PRICE_STATUSES.has(raw.priceStatus as 'APPROVED' | 'ESTIMATED' | 'MISSING')
    || !isNullableDecimal(raw.referenceUnitPrice)
  ) {
    throw new ApiError('Danh mục thành phần gói dịch vụ trả về không hợp lệ.', 502)
  }
  const occurrenceId = typeof raw.occurrenceId === 'string' && raw.occurrenceId.trim() ? raw.occurrenceId : null
  const fulfillmentMode = typeof raw.fulfillmentMode === 'string' ? raw.fulfillmentMode : ''
  // Guard invariant: MENU_ONLY can never be selectable as a bundle entitlement.
  const safeEligible = fulfillmentMode === 'MENU_ONLY' ? false : raw.eligible
  return {
    kind: raw.kind as BundleComponentKind,
    resourceId: raw.resourceId,
    occurrenceId,
    code: typeof raw.code === 'string' ? raw.code : '',
    name: raw.name,
    unitCode: typeof raw.unitCode === 'string' && raw.unitCode.trim() ? raw.unitCode : null,
    referenceUnitPrice: (raw.referenceUnitPrice as Decimal | null) ?? null,
    currency: typeof raw.currency === 'string' && raw.currency.trim() ? raw.currency : 'VND',
    fulfillmentMode,
    status: typeof raw.status === 'string' ? raw.status : '',
    priceStatus: raw.priceStatus as 'APPROVED' | 'ESTIMATED' | 'MISSING',
    eligible: safeEligible,
    blockers: raw.blockers as string[],
  }
}

export function decodeCatalogTemplate(raw: unknown): CatalogTemplateOption {
  if (
    !isRecord(raw)
    || typeof raw.templatePackageId !== 'string'
    || !raw.templatePackageId.trim()
    || typeof raw.packageCode !== 'string'
    || typeof raw.packageName !== 'string'
    || typeof raw.componentCount !== 'number'
    || !Number.isSafeInteger(raw.componentCount)
    || raw.componentCount < 0
    || typeof raw.matchedCount !== 'number'
    || !Number.isSafeInteger(raw.matchedCount)
    || raw.matchedCount < 0
    || typeof raw.compatible !== 'boolean'
    || !Array.isArray(raw.missingComponents)
    || !Array.isArray(raw.resolvedComponents)
  ) {
    throw new ApiError('Danh sách gói mẫu trả về không đúng định dạng.', 502)
  }
  const missingComponents: TemplateMissingComponent[] = raw.missingComponents.map(item => {
    if (
      !isRecord(item)
      || !VALID_KINDS.has(item.kind as BundleComponentKind)
      || typeof item.resourceId !== 'string'
      || typeof item.name !== 'string'
      || typeof item.reason !== 'string'
    ) {
      throw new ApiError('Thông tin thành phần còn thiếu của gói mẫu không hợp lệ.', 502)
    }
    return {
      kind: item.kind as BundleComponentKind,
      resourceId: item.resourceId,
      name: item.name,
      reason: item.reason,
    }
  })
  const resolvedComponents: ServiceBundleComponentInput[] = raw.resolvedComponents.map(item => {
    if (
      !isRecord(item)
      || !VALID_KINDS.has(item.kind as BundleComponentKind)
      || typeof item.resourceId !== 'string'
      || !item.resourceId.trim()
      || typeof item.quantityLimit !== 'number'
      || !Number.isSafeInteger(item.quantityLimit)
      || item.quantityLimit < 1
    ) {
      throw new ApiError('Thành phần đã ánh xạ của gói mẫu không hợp lệ.', 502)
    }
    return {
      kind: item.kind as BundleComponentKind,
      resourceId: item.resourceId,
      occurrenceId: typeof item.occurrenceId === 'string' && item.occurrenceId.trim() ? item.occurrenceId : null,
      quantityLimit: item.quantityLimit,
      unitCode: typeof item.unitCode === 'string' && item.unitCode.trim() ? item.unitCode : null,
    }
  })
  return {
    templatePackageId: raw.templatePackageId,
    packageCode: raw.packageCode,
    packageName: raw.packageName,
    description: typeof raw.description === 'string' ? raw.description : null,
    componentCount: raw.componentCount,
    matchedCount: raw.matchedCount,
    compatible: raw.compatible && missingComponents.length === 0,
    missingComponents,
    resolvedComponents,
  }
}

export function extractTemplateMissingDetails(cause: unknown): TemplateMissingComponent[] {
  if (!(cause instanceof ApiError) || !isRecord(cause.details)) return []
  const rawList = cause.details.missingComponents
  if (!Array.isArray(rawList)) return []
  const out: TemplateMissingComponent[] = []
  for (const item of rawList) {
    if (
      isRecord(item)
      && VALID_KINDS.has(item.kind as BundleComponentKind)
      && typeof item.resourceId === 'string'
      && typeof item.name === 'string'
      && typeof item.reason === 'string'
    ) {
      out.push({
        kind: item.kind as BundleComponentKind,
        resourceId: item.resourceId,
        name: item.name,
        reason: item.reason,
      })
    }
  }
  return out
}

export function createBundleIdempotencyKey(): string {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return crypto.randomUUID()
  }
  return `bundle-${Date.now()}-${Math.random().toString(36).slice(2, 10)}`
}

/**
 * Conservative client-side replay boundary for CREATE_SERVICE_BUNDLE / CREATE_SERVICE_BUNDLE_TEMPLATE.
 * Backend IdempotencyReservationService releases unfinished generic reservations after 60s
 * (unlike CREATE_CRUISE/CREATE_BOOKING). Keeping the replay window strictly below 60s (45s)
 * prevents blind replay after stale-reservation release while documenting D03-BE-IDEMPOTENCY-01.
 */
export const SAFE_IDEMPOTENCY_REPLAY_WINDOW_MS = 45_000
export const MAX_INTENT_FUTURE_SKEW_MS = 5_000

export type PendingCreateIntentMetadata = {
  kind: 'create' | 'create-template'
  userId: string
  cruiseId: string
  idempotencyKey: string
  templatePackageId?: string
  createdAtMs: number
  firstAttemptAtMs: number
  conflictBlocked?: boolean
}

export type PendingCreateReplayEvaluation =
  | { allowed: true; remainingMs: number }
  | { allowed: false; reason: 'SCOPE_MISMATCH' | 'CONFLICT' | 'INVALID_TIMESTAMP' | 'EXPIRED' }

export function evaluatePendingCreateReplay(
  intent: PendingCreateIntentMetadata,
  currentUserId: string | null | undefined,
  currentCruiseId: string,
  nowMs: number = Date.now(),
): PendingCreateReplayEvaluation {
  if (!currentUserId || intent.userId !== currentUserId || intent.cruiseId !== currentCruiseId) {
    return { allowed: false, reason: 'SCOPE_MISMATCH' }
  }
  if (!intent.idempotencyKey || typeof intent.idempotencyKey !== 'string') {
    return { allowed: false, reason: 'INVALID_TIMESTAMP' }
  }
  if (intent.kind === 'create-template' && (!intent.templatePackageId || typeof intent.templatePackageId !== 'string')) {
    return { allowed: false, reason: 'SCOPE_MISMATCH' }
  }
  if (intent.conflictBlocked) {
    return { allowed: false, reason: 'CONFLICT' }
  }
  if (
    typeof intent.createdAtMs !== 'number'
    || !Number.isFinite(intent.createdAtMs)
    || intent.createdAtMs <= 0
    || typeof intent.firstAttemptAtMs !== 'number'
    || !Number.isFinite(intent.firstAttemptAtMs)
    || intent.firstAttemptAtMs <= 0
    || typeof nowMs !== 'number'
    || !Number.isFinite(nowMs)
  ) {
    return { allowed: false, reason: 'INVALID_TIMESTAMP' }
  }
  if (
    intent.createdAtMs > nowMs + MAX_INTENT_FUTURE_SKEW_MS
    || intent.firstAttemptAtMs > nowMs + MAX_INTENT_FUTURE_SKEW_MS
    || intent.firstAttemptAtMs + MAX_INTENT_FUTURE_SKEW_MS < intent.createdAtMs
  ) {
    return { allowed: false, reason: 'INVALID_TIMESTAMP' }
  }
  const anchorMs = Math.min(intent.createdAtMs, intent.firstAttemptAtMs)
  const elapsedMs = Math.max(0, nowMs - anchorMs)
  if (elapsedMs > SAFE_IDEMPOTENCY_REPLAY_WINDOW_MS) {
    return { allowed: false, reason: 'EXPIRED' }
  }
  return { allowed: true, remainingMs: Math.max(0, SAFE_IDEMPOTENCY_REPLAY_WINDOW_MS - elapsedMs) }
}

export function verifyConfirmedBundleIdentity(bundle: ServiceBundle, expectedCruiseId: string): boolean {
  return (
    bundle.cruiseId === expectedCruiseId
    && Boolean(bundle.packageId?.trim())
    && Boolean(bundle.packageCode?.trim())
    && Boolean(bundle.packageName?.trim())
  )
}

export function templateResolvedComponentsSignature(components: readonly ServiceBundleComponentInput[]): string {
  return components
    .map(c => [c.kind, c.resourceId, c.occurrenceId ?? '', String(c.quantityLimit), (c.unitCode ?? '').trim()].join('|'))
    .sort()
    .join(';')
}

export const cruiseServiceBundleApi = {
  async list(cruiseId: string, signal?: AbortSignal): Promise<ServiceBundle[]> {
    const raw = await apiRequest<unknown>(basePath(cruiseId), { signal })
    if (!Array.isArray(raw)) throw new ApiError('Danh sách gói dịch vụ không hợp lệ.', 502)
    return raw.map(decodeBundle)
  },

  async componentOptions(cruiseId: string, signal?: AbortSignal): Promise<BundleComponentOption[]> {
    const raw = await apiRequest<unknown>(`${basePath(cruiseId)}/component-options`, { signal })
    if (!Array.isArray(raw)) throw new ApiError('Danh mục thành phần gói dịch vụ không hợp lệ.', 502)
    return raw.map(decodeComponentOption)
  },

  async catalogTemplates(cruiseId: string, signal?: AbortSignal): Promise<CatalogTemplateOption[]> {
    const raw = await apiRequest<unknown>(`${basePath(cruiseId)}/catalog-templates`, { signal })
    if (!Array.isArray(raw)) throw new ApiError('Danh sách gói mẫu không hợp lệ.', 502)
    return raw.map(decodeCatalogTemplate)
  },

  async get(cruiseId: string, packageId: string, signal?: AbortSignal): Promise<ServiceBundle> {
    return decodeBundle(await apiRequest<unknown>(`${basePath(cruiseId)}/${encodeURIComponent(packageId)}`, { signal }))
  },

  async create(cruiseId: string, body: CreateServiceBundleInput, idempotencyKey: string): Promise<ServiceBundle> {
    if (!idempotencyKey.trim()) {
      throw new ApiError('Thiếu mã chống gửi trùng (Idempotency-Key) khi tạo gói dịch vụ.', 400, 'INVALID_INPUT')
    }
    // Strip any accidental packageCode so BE generates canonical PK code.
    const cleanBody: CreateServiceBundleInput = {
      packageName: body.packageName,
      description: body.description ?? null,
      maxSaleQuantity: body.maxSaleQuantity,
      startDate: body.startDate ?? null,
      endDate: body.endDate ?? null,
      status: body.status,
      voucherType: body.voucherType,
      voucherValue: body.voucherValue ?? null,
      voucherCode: body.voucherCode ?? null,
      voucherMaxDiscount: body.voucherMaxDiscount ?? null,
      voucherValidFrom: body.voucherValidFrom ?? null,
      voucherValidTo: body.voucherValidTo ?? null,
      components: body.components,
    }
    const created = decodeBundle(
      await apiRequest<unknown>(basePath(cruiseId), {
        method: 'POST',
        body: cleanBody,
        idempotencyKey,
      }),
    )
    if (created.cruiseId !== cruiseId) {
      throw new ApiError('Phản hồi tạo gói dịch vụ không khớp chuyến khởi hành hiện tại.', 502)
    }
    return created
  },

  async createFromTemplate(
    cruiseId: string,
    templatePackageId: string,
    body: ApplyTemplateInput,
    idempotencyKey: string,
  ): Promise<ServiceBundle> {
    if (!idempotencyKey.trim()) {
      throw new ApiError('Thiếu mã chống gửi trùng (Idempotency-Key) khi tạo gói từ mẫu.', 400, 'INVALID_INPUT')
    }
    const created = decodeBundle(
      await apiRequest<unknown>(
        `${basePath(cruiseId)}/from-template/${encodeURIComponent(templatePackageId)}`,
        {
          method: 'POST',
          body,
          idempotencyKey,
        },
      ),
    )
    if (created.cruiseId !== cruiseId) {
      throw new ApiError('Phản hồi tạo gói từ mẫu không khớp chuyến khởi hành hiện tại.', 502)
    }
    return created
  },

  async update(cruiseId: string, packageId: string, body: UpdateServiceBundleInput): Promise<ServiceBundle> {
    return decodeBundle(
      await apiRequest<unknown>(`${basePath(cruiseId)}/${encodeURIComponent(packageId)}`, {
        method: 'PUT',
        body,
      }),
    )
  },

  async activate(cruiseId: string, packageId: string, expectedRevision: number): Promise<ServiceBundle> {
    return decodeBundle(
      await apiRequest<unknown>(`${basePath(cruiseId)}/${encodeURIComponent(packageId)}/activate`, {
        method: 'POST',
        body: { expectedRevision },
      }),
    )
  },

  async archive(cruiseId: string, packageId: string, expectedRevision: number): Promise<ServiceBundle> {
    return decodeBundle(
      await apiRequest<unknown>(`${basePath(cruiseId)}/${encodeURIComponent(packageId)}/archive`, {
        method: 'POST',
        body: { expectedRevision },
      }),
    )
  },
}
