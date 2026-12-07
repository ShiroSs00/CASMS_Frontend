import { ApiError, apiRequest } from '@/shared/api'

function row(value: unknown): Record<string, unknown> {
  if (!value || typeof value !== 'object' || Array.isArray(value)) throw new ApiError('Thông tin công khai chưa đầy đủ.', 502)
  return value as Record<string, unknown>
}
function text(value: unknown): string {
  if (typeof value !== 'string' || !value.trim()) throw new ApiError('Thông tin công khai chưa đầy đủ.', 502)
  return value
}
function instant(value: unknown): string {
  const result = text(value)
  if (!Number.isFinite(Date.parse(result))) throw new ApiError('Thời gian chưa được xác nhận.', 502)
  return result
}
function sequence(value: unknown): number {
  if (typeof value !== 'number' || !Number.isSafeInteger(value) || value < 1) throw new ApiError('Thứ tự lịch trình chưa hợp lệ.', 502)
  return value
}
function zone(value: unknown): string {
  const result = text(value)
  try { new Intl.DateTimeFormat('vi-VN', { timeZone: result }) }
  catch { throw new ApiError('Múi giờ lịch trình chưa được xác nhận.', 502) }
  return result
}
function list(value: unknown): unknown[] {
  if (!Array.isArray(value)) throw new ApiError('Chi tiết lịch trình chưa đầy đủ.', 502)
  return value
}
function duration(value: unknown): number | null {
  if (value == null) return null
  if (typeof value !== 'number' || !Number.isSafeInteger(value) || value < 0) throw new ApiError('Thời lượng chưa được xác nhận.', 502)
  return value
}

export const publicSaleLabels: Record<string, string> = {
  OPEN_FOR_SALE: 'Đang mở bán', NOT_YET_OPEN: 'Chưa mở bán', STOPPED: 'Đã ngừng bán',
  SOLD_OUT: 'Đã hết chỗ', DEPARTED: 'Đã khởi hành', DRAFT: 'Bản nháp', CANCELLED: 'Đã hủy',
}

export type PublicSaleScope = 'WHOLE_CRUISE' | 'CABIN_ONLY' | 'SELECTED_PACKAGES'

export function decodePublicSale(value: unknown, id: string) {
  const data = row(value)
  const state = text(data.publicSaleState)
  if (data.cruiseId !== id || typeof data.publicDisplayEligible !== 'boolean'
    || data.publicDisplayEligible && state !== 'OPEN_FOR_SALE'
    || !data.publicDisplayEligible && state === 'OPEN_FOR_SALE') throw new ApiError('Chưa xác nhận được trạng thái công khai.', 502)
  const openedForSaleAt = data.openedForSaleAt == null ? null : instant(data.openedForSaleAt)
  if (data.publicDisplayEligible && !openedForSaleAt) throw new ApiError('Chưa xác nhận được quyết định mở bán.', 502)
  const rawScope = data.saleScope
  const saleScope: PublicSaleScope | null = rawScope === 'WHOLE_CRUISE' || rawScope === 'CABIN_ONLY' || rawScope === 'SELECTED_PACKAGES' ? rawScope : null
  return { publicDisplayEligible: data.publicDisplayEligible, publicSaleState: state, saleScope,
    openedForSaleAt, evaluatedAt: instant(data.evaluatedAt) }
}

/** Explicit projection. Internal schedule fields never enter the view model. */
export function decodePublicItinerary(value: unknown, id: string) {
  const data = row(value)
  if (data.cruiseId !== id) throw new ApiError('Lịch trình không khớp chuyến khởi hành.', 502)
  return {
    cruiseId: id, departureDatetime: instant(data.departureDatetime), returnDatetime: instant(data.returnDatetime),
    departurePortName: typeof data.departurePortName === 'string' ? data.departurePortName : null,
    durationDays: duration(data.durationDays), durationNights: duration(data.durationNights),
    days: list(data.days).map(value => {
      const day = row(value)
      const date = text(day.date)
      if (!/^\d{4}-\d{2}-\d{2}$/.test(date) || !Number.isFinite(Date.parse(date)) || new Date(date).toISOString().slice(0, 10) !== date) throw new ApiError('Ngày lịch trình chưa hợp lệ.', 502)
      const shipTimeZoneId = zone(day.shipTimeZoneId)
      if (shipTimeZoneId !== 'Asia/Ho_Chi_Minh') throw new ApiError('Chưa xác nhận được múi giờ tàu.', 502)
      return { dayNumber: sequence(day.dayNumber), date, shipTimeZoneId,
        portCalls: list(day.portCalls).map(value => {
          const port = row(value)
          const seq = sequence(port.sequence)
          return { sequence: seq, portName: typeof port.portName === 'string' ? port.portName : null,
            countryCode: typeof port.countryCode === 'string' ? port.countryCode : null,
            portTimeZoneId: zone(port.portTimeZoneId), arrival: instant(port.arrival), departure: instant(port.departure),
            isEmbarkation: port.isEmbarkation === true,
            isDisembarkation: typeof port.isDisembarkation === 'boolean' ? port.isDisembarkation : false,
            disembarkationStartsAt: port.disembarkationStartsAt == null ? null : instant(port.disembarkationStartsAt),
            disembarkationEndsAt: port.disembarkationEndsAt == null ? null : instant(port.disembarkationEndsAt),
            destinationVisits: list(port.destinationVisits).map(value => {
              const visit = row(value)
              return { sequence: sequence(visit.sequence), destinationName: typeof visit.destinationName === 'string' ? visit.destinationName : null }
            }) }
        }) }
    }),
  }
}

export type PublicServiceBundleComponent = {
  componentKey: string
  kind: 'SERVICE' | 'ACTIVITY'
  resourceId: string
  occurrenceId: string | null
  resourceName: string
  quantityLimit: number
  unitCode: string
  unitPrice: string | number
  currency: string
  lineGrossAmount: string | number
}

export type PublicServiceBundle = {
  packageId: string
  cruiseId: string
  packageCode: string
  packageName: string
  description: string | null
  status: 'ACTIVE'
  commercialRevision: number
  currency: string
  grossPrice: string | number
  voucherType: 'NONE' | 'PERCENT' | 'FIXED'
  voucherValue: string | number
  requiresVoucherCode: boolean
  voucherCode: string | null
  voucherMaxDiscount: string | number | null
  voucherValidFrom: string | null
  voucherValidTo: string | null
  discountAmount: string | number
  netPrice: string | number
  maxSaleQuantity: number
  soldOrHeldCount: number
  quotaRemaining: number
  startDate: string | null
  endDate: string | null
  components: PublicServiceBundleComponent[]
}

const isNonNegativeDecimal = (v: unknown): v is string | number =>
  (typeof v === 'number' && Number.isFinite(v) && v >= 0)
  || (typeof v === 'string' && /^\d+(?:\.\d+)?$/.test(v.trim()))

export function decodePublicServiceBundles(value: unknown, cruiseId: string): PublicServiceBundle[] {
  return list(value).map(item => {
    const data = row(item)
    if (
      data.cruiseId !== cruiseId
      || data.status !== 'ACTIVE'
      || typeof data.commercialRevision !== 'number' || !Number.isSafeInteger(data.commercialRevision) || data.commercialRevision < 1
      || !isNonNegativeDecimal(data.grossPrice)
      || !isNonNegativeDecimal(data.discountAmount)
      || !isNonNegativeDecimal(data.netPrice)
      || !isNonNegativeDecimal(data.voucherValue)
      || (data.voucherType !== 'NONE' && data.voucherType !== 'PERCENT' && data.voucherType !== 'FIXED')
      || typeof data.maxSaleQuantity !== 'number' || !Number.isSafeInteger(data.maxSaleQuantity) || data.maxSaleQuantity < 1
      || typeof data.soldOrHeldCount !== 'number' || !Number.isSafeInteger(data.soldOrHeldCount) || data.soldOrHeldCount < 0
      || typeof data.quotaRemaining !== 'number' || !Number.isSafeInteger(data.quotaRemaining) || data.quotaRemaining < 0
    ) {
      throw new ApiError('Thông tin gói dịch vụ công khai chưa hợp lệ.', 502)
    }
    const voucherCode = typeof data.voucherCode === 'string' && data.voucherCode.trim() ? data.voucherCode.trim() : null
    const components: PublicServiceBundleComponent[] = list(data.components).map(rawComp => {
      const comp = row(rawComp)
      if (
        (comp.kind !== 'SERVICE' && comp.kind !== 'ACTIVITY')
        || !isNonNegativeDecimal(comp.unitPrice)
        || !isNonNegativeDecimal(comp.lineGrossAmount)
        || typeof comp.quantityLimit !== 'number' || !Number.isSafeInteger(comp.quantityLimit) || comp.quantityLimit < 1
      ) {
        throw new ApiError('Thành phần gói dịch vụ công khai chưa hợp lệ.', 502)
      }
      return {
        componentKey: text(comp.componentKey),
        kind: comp.kind,
        resourceId: text(comp.resourceId),
        occurrenceId: typeof comp.occurrenceId === 'string' ? comp.occurrenceId : null,
        resourceName: text(comp.resourceName),
        quantityLimit: comp.quantityLimit,
        unitCode: text(comp.unitCode),
        unitPrice: comp.unitPrice,
        currency: text(comp.currency),
        lineGrossAmount: comp.lineGrossAmount,
      }
    })
    return {
      packageId: text(data.packageId),
      cruiseId,
      packageCode: text(data.packageCode),
      packageName: text(data.packageName),
      description: typeof data.description === 'string' ? data.description : null,
      status: 'ACTIVE',
      commercialRevision: data.commercialRevision,
      currency: text(data.currency),
      grossPrice: data.grossPrice,
      voucherType: data.voucherType,
      voucherValue: data.voucherValue,
      requiresVoucherCode: data.voucherType !== 'NONE' && voucherCode !== null,
      voucherCode,
      voucherMaxDiscount: data.voucherMaxDiscount == null ? null : isNonNegativeDecimal(data.voucherMaxDiscount) ? data.voucherMaxDiscount : null,
      voucherValidFrom: typeof data.voucherValidFrom === 'string' ? data.voucherValidFrom : null,
      voucherValidTo: typeof data.voucherValidTo === 'string' ? data.voucherValidTo : null,
      discountAmount: data.discountAmount,
      netPrice: data.netPrice,
      maxSaleQuantity: data.maxSaleQuantity,
      soldOrHeldCount: data.soldOrHeldCount,
      quotaRemaining: data.quotaRemaining,
      startDate: typeof data.startDate === 'string' ? data.startDate : null,
      endDate: typeof data.endDate === 'string' ? data.endDate : null,
      components,
    }
  })
}

export async function fetchAvailableServiceBundles(cruiseId: string, signal?: AbortSignal): Promise<PublicServiceBundle[]> {
  return decodePublicServiceBundles(
    await apiRequest<unknown>(`/cruise/${encodeURIComponent(cruiseId)}/service-packages/available`, { signal }),
    cruiseId,
  )
}

export type PublicOptionalInsuranceAddon = {
  selectionId: string
  cruiseId: string
  supplierId: string
  planCode: string
  premiumPerPersonDayVnd: string | number
  sumInsuredVnd: string | number
  validFrom: string
  validTo: string
  policyReference: string
  coverageTerms: string
  exclusions: string
  status: 'ACTIVE' | 'CONFIRMED'
}

const isPositiveDecimal = (v: unknown): v is string | number =>
  (typeof v === 'number' && Number.isFinite(v) && v > 0)
  || (typeof v === 'string' && /^\d{1,15}(?:\.\d{1,4})?$/.test(v.trim()) && Number(v.trim()) > 0)

export function decodePublicOptionalInsuranceAddons(value: unknown, cruiseId: string): PublicOptionalInsuranceAddon[] {
  return list(value).map(item => {
    const data = row(item)
    const validFrom = instant(data.validFrom)
    const validTo = instant(data.validTo)
    if (
      data.cruiseId !== cruiseId
      || !isPositiveDecimal(data.premiumPerPersonDayVnd)
      || !isPositiveDecimal(data.sumInsuredVnd)
      || Date.parse(validTo) <= Date.parse(validFrom)
      || typeof data.exclusions !== 'string'
      || (data.status !== 'ACTIVE' && data.status !== 'CONFIRMED')
    ) {
      throw new ApiError('Thông tin gói bảo hiểm bổ sung công khai chưa hợp lệ.', 502)
    }
    return {
      selectionId: text(data.selectionId),
      cruiseId,
      supplierId: text(data.supplierId),
      planCode: text(data.planCode),
      premiumPerPersonDayVnd: data.premiumPerPersonDayVnd,
      sumInsuredVnd: data.sumInsuredVnd,
      validFrom,
      validTo,
      policyReference: text(data.policyReference),
      coverageTerms: text(data.coverageTerms),
      exclusions: data.exclusions,
      status: data.status,
    }
  })
}

export async function fetchPublicOptionalInsuranceAddons(
  cruiseId: string,
  signal?: AbortSignal,
): Promise<PublicOptionalInsuranceAddon[]> {
  return decodePublicOptionalInsuranceAddons(
    await apiRequest<unknown>(`/cruise/${encodeURIComponent(cruiseId)}/insurance/optional-addons`, { signal }),
    cruiseId,
  )
}
