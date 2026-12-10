import { apiRequest, apiRequestRaw } from '@/shared/api'

type Row = Record<string, unknown>
function row(value: unknown): Row { if (!value || typeof value !== 'object' || Array.isArray(value)) throw new Error('Dữ liệu dịch vụ không hợp lệ.'); return value as Row }
function text(value: unknown): string { if (typeof value !== 'string' || !value.trim()) throw new Error('Thông tin dịch vụ không đầy đủ.'); return value }
function optional(value: unknown): string | null { if (value == null) return null; if (typeof value !== 'string') throw new Error('Thông tin dịch vụ không hợp lệ.'); return value }
function count(value: unknown, min = 0): number { if (!Number.isSafeInteger(value) || (value as number) < min) throw new Error('Số lượng không hợp lệ.'); return value as number }
function money(value: unknown): number | null { if (value == null) return null; if (typeof value !== 'number' || !Number.isFinite(value) || value < 0) throw new Error('Giá không hợp lệ.'); return value }
function currency(value: unknown): string | null { if (value == null) return null; const code = text(value); if (!/^[A-Z]{3}$/.test(code)) throw new Error('Tiền tệ không hợp lệ.'); return code }
function time(value: unknown): string { const result = text(value); if (!Number.isFinite(Date.parse(result))) throw new Error('Thời gian không hợp lệ.'); return result }
function state(value: unknown, allowed: string[]): string { const result = text(value); if (!allowed.includes(result)) throw new Error('Trạng thái chưa được hỗ trợ.'); return result }
function list<T>(value: unknown, decode: (item: unknown) => T): T[] { if (!Array.isArray(value)) throw new Error('Danh sách dịch vụ không hợp lệ.'); return value.map(decode) }
function identity<T extends { id: string }>(item: T, id: string): T { if (item.id !== id) throw new Error('Dữ liệu trả về không khớp yêu cầu.'); return item }
const part = (id: string) => encodeURIComponent(text(id))

export type CustomerPackage = { id: string; name: string; code: string; description: string | null; type: string; price: number; currency: string; status: string; startDate: string | null; endDate: string | null }
export function decodeCustomerPackage(value: unknown): CustomerPackage {
  const v = row(value), price = money(v.price), code = currency(v.currency)
  if (price == null || code == null) throw new Error('Giá gói không đầy đủ.')
  for (const key of ['startDate', 'endDate']) if (v[key] != null && (!/^\d{4}-\d{2}-\d{2}$/.test(String(v[key])) || !Number.isFinite(Date.parse(String(v[key]))) || new Date(String(v[key])).toISOString().slice(0, 10) !== v[key])) throw new Error('Ngày áp dụng gói không hợp lệ.')
  return { id: text(v.id), name: text(v.name), code: text(v.code), description: optional(v.description), type: state(v.type, ['BASIC', 'PLUS', 'PREMIUM', 'PREMIUM_PLUS', 'ADVANCED', 'ADD_ON']), price, currency: code, status: state(v.status, ['DRAFT', 'ACTIVE', 'INACTIVE', 'EXPIRED', 'CANCELLED']), startDate: optional(v.startDate), endDate: optional(v.endDate) }
}
export type CustomerActivity = { id: string; cruiseId: string; name: string; description: string | null; startTime: string; endTime: string; location: string | null; capacity: number; price: number | null; currency: string | null; status: string }
export function decodeCustomerActivity(value: unknown): CustomerActivity {
  const v = row(value)
  return { id: text(v.id), cruiseId: text(v.cruiseId), name: text(v.name), description: optional(v.description), startTime: time(v.startTime), endTime: time(v.endTime), location: optional(v.location), capacity: count(v.capacity, 1), price: money(v.price), currency: currency(v.currencyCode), status: state(v.status, ['PLANNED', 'OPEN', 'FULL', 'IN_PROGRESS', 'COMPLETED', 'CANCELLED']) }
}
export type CustomerRegistration = { id: string; passengerId: string; bookingPassengerId: string; activityId: string | null; excursionId: string | null; quantity: number; status: string; notes?: string | null; registeredAt: string }
export function decodeCustomerRegistration(value: unknown): CustomerRegistration {
  const v = row(value), activityId = optional(v.activityId), excursionId = optional(v.excursionId)
  if (Boolean(activityId) === Boolean(excursionId)) throw new Error('Đăng ký cần đúng một hoạt động hoặc tour tham quan.')
  return { id: text(v.id), passengerId: text(v.passengerId), bookingPassengerId: text(v.bookingPassengerId), activityId, excursionId, quantity: count(v.quantity, 1), status: state(v.status, ['PENDING', 'CONFIRMED', 'CANCELLED', 'COMPLETED']), notes: optional(v.notes), registeredAt: time(v.registeredAt) }
}
export type CustomerService = { id: string; name: string; description: string | null; type: string; price: number | null; currency: string | null; capacity: number | null; status: string; requiresSchedule: boolean | null; unitCode: string | null; applicabilityScope: string | null }
export function decodeCustomerService(value: unknown): CustomerService {
  const v = row(value)
  if (v.requiresSchedule != null && typeof v.requiresSchedule !== 'boolean') throw new Error('Yêu cầu lịch phục vụ không hợp lệ.')
  return { id: text(v.id), name: text(v.name), description: optional(v.description), type: text(v.type), price: money(v.price), currency: currency(v.currency), capacity: v.capacity == null ? null : count(v.capacity, 1), status: state(v.status, ['ACTIVE', 'INACTIVE', 'SUSPENDED', 'CANCELLED']), requiresSchedule: v.requiresSchedule == null ? null : v.requiresSchedule as boolean, unitCode: optional(v.unitCode), applicabilityScope: optional(v.applicabilityScope) }
}
export type CustomerServiceRequest = { assignedUserId?: string | null; scheduledStart?: string | null; scheduledEnd?: string | null;
  serviceName?: string | null; location?: string | null; unitCode?: string | null; noShowAt?: string | null;
  usageMode: string | null; usagePolicySnapshot: string | null; usageLimitSnapshot: number | null
  usageTimeZoneSnapshot: string | null; fareBenefitSnapshotId: string | null
  fulfilledQuantity: number | null; fulfillmentUnitCode: string | null; id: string; passengerId: string; serviceId: string; scheduleId: string | null; bookingId: string | null; bookingPassengerId: string | null; quantity: number; unitPriceSnapshot: number | null; currencySnapshot: string | null; note: string | null; status: string; requestTime: string; completedAt: string | null }
export function decodeCustomerServiceRequest(value: unknown): CustomerServiceRequest {
  const v = row(value)
  return {
    assignedUserId: optional(v.assignedUserId), scheduledStart: v.scheduledStart == null ? null : time(v.scheduledStart), scheduledEnd: v.scheduledEnd == null ? null : time(v.scheduledEnd),
    serviceName: optional(v.serviceName), location: optional(v.location), unitCode: optional(v.unitCode), noShowAt: v.noShowAt == null ? null : time(v.noShowAt),
    usageMode: v.usageMode == null ? null : state(v.usageMode, ['LEGACY', 'PRE_CRUISE', 'ONBOARD']),
    usagePolicySnapshot: v.usagePolicySnapshot == null ? null : state(v.usagePolicySnapshot, ['UNLIMITED', 'PER_DAY', 'PER_CRUISE']),
    usageLimitSnapshot: v.usageLimitSnapshot == null ? null : count(v.usageLimitSnapshot, 1),
    usageTimeZoneSnapshot: optional(v.usageTimeZoneSnapshot), fareBenefitSnapshotId: optional(v.fareBenefitSnapshotId),
    fulfilledQuantity: v.fulfilledQuantity == null ? null : count(v.fulfilledQuantity), fulfillmentUnitCode: optional(v.fulfillmentUnitCode),
    id: text(v.id), passengerId: text(v.passengerId), serviceId: text(v.serviceId), scheduleId: optional(v.scheduleId), bookingId: optional(v.bookingId), bookingPassengerId: optional(v.bookingPassengerId), quantity: count(v.quantity, 1), unitPriceSnapshot: money(v.unitPriceSnapshot), currencySnapshot: currency(v.currencySnapshot), note: optional(v.note), status: state(v.status, ['REQUESTED', 'ACCEPTED', 'IN_PROGRESS', 'COMPLETED', 'REJECTED', 'CANCELLED', 'NO_SHOW']), requestTime: time(v.requestTime), completedAt: v.completedAt == null ? null : time(v.completedAt) }
}
export type CustomerServiceSchedule = { id: string; serviceId: string; cruiseId: string | null; startsAt: string; endsAt: string; location: string; capacity: number; remainingCapacity: number; status: string }
export function decodeCustomerServiceSchedule(value: unknown): CustomerServiceSchedule {
  const v = row(value), capacity = count(v.capacity, 1), remainingCapacity = count(v.remainingCapacity)
  const startsAt = time(v.startsAt), endsAt = time(v.endsAt)
  if (remainingCapacity > capacity || Date.parse(endsAt) <= Date.parse(startsAt)) throw new Error('Lịch phục vụ không hợp lệ.')
  return { id: text(v.id), serviceId: text(v.serviceId), cruiseId: optional(v.cruiseId), startsAt, endsAt, location: text(v.location), capacity, remainingCapacity, status: text(v.status) }
}
export type CustomerExcursion = { id: string; cruiseStopId: string; name: string; startTime: string; endTime: string; meetingPoint: string | null; maximumCapacity: number; availableCapacity: number; price: number | null; currency: string | null; status: string }
export function decodeCustomerExcursion(value: unknown): CustomerExcursion {
  const v = row(value), capacity = count(v.maximumCapacity, 1), available = count(v.availableCapacity)
  if (available > capacity) throw new Error('Chỗ trống tour tham quan không hợp lệ.')
  return { id: text(v.shoreExcursionId), cruiseStopId: text(v.cruiseStopId), name: text(v.excursionName), startTime: time(v.startTime), endTime: time(v.plannedReturnTime), meetingPoint: optional(v.meetingPoint), maximumCapacity: capacity, availableCapacity: available, price: money(v.price), currency: currency(v.currencyCode), status: state(v.status, ['PLANNED', 'OPEN', 'FULL', 'CLOSED', 'IN_PROGRESS', 'COMPLETED', 'CANCELLED']) }
}
function positive(quantity: number) { return count(quantity, 1) }
function note(value: string) { if (value.length > 500) throw new Error('Ghi chú tối đa 500 ký tự.'); return value.trim() || undefined }
function registrationResult(value: unknown, id: string | null, expected: string, quantity?: number) {
  const result = decodeCustomerRegistration(value)
  if ((id && result.id !== id) || result.status !== expected || (quantity != null && result.quantity !== quantity)) throw new Error('Kết quả đăng ký chưa khớp thao tác. Kiểm tra kết quả trước khi gửi lại.')
  return result
}
function requestResult(value: unknown, id: string | null, expected: string, quantity?: number) {
  const result = decodeCustomerServiceRequest(value)
  if ((id && result.id !== id) || result.status !== expected || (quantity != null && result.quantity !== quantity)) throw new Error('Kết quả dịch vụ chưa khớp thao tác. Kiểm tra kết quả trước khi gửi lại.')
  return result
}
const registrationPath = (id: string) => '/activities/registrations/' + part(id)
const requestPath = (id: string) => '/servicepackage/requests/' + part(id)

export type CustomerBenefit = { id: string; sourcePackageId: string; kind: 'services' | 'activities' | 'excursions'; benefitType: 'INCLUDED' | 'OPTIONAL' }
export function decodePackageBenefits(value: unknown, id: string) {
  const v = row(value)
  const packageInfo = identity(decodeCustomerPackage(v.packageInfo), id)
  const benefits: CustomerBenefit[] = []
  for (const kind of ['services', 'activities', 'excursions'] as const) {
    const idKey = { services: 'serviceId', activities: 'activityId', excursions: 'excursionId' }[kind]
    const seen = new Set<string>()
    for (const value of list(v[kind], row)) {
      const sourcePackageId = text(value.packageId)
      const componentId = text(value[idKey])
      if (seen.has(componentId)) throw new Error('Quyền lợi trong gói bị trùng.')
      seen.add(componentId)
      benefits.push({ id: componentId, sourcePackageId, kind, benefitType: state(value.benefitType, ['INCLUDED', 'OPTIONAL']) as CustomerBenefit['benefitType'] })
    }
  }
  return { packageInfo, benefits }
}

export type PassengerCataloguePlacement = {
  serviceId: string
  deckId: string
  deckName: string
  areaId: string | null
  areaName: string | null
}
export type PassengerCatalogueSchedule = {
  serviceId: string
  scheduleId: string
  location: string | null
  startsAt: string
  endsAt: string
  remainingCapacity: number
}
export type PassengerCatalogueEntry = {
  serviceId: string
  serviceName: string
  description: string | null
  unitCode: string | null
  unitPrice: number
  currency: string
  canBuyPreCruise: boolean
  canBuyOnboard: boolean
  canSellIndependently: boolean
  requiresSchedule: boolean
  remainingCapacity: number | null
  placements: PassengerCataloguePlacement[]
  schedules: PassengerCatalogueSchedule[]
}
export type PassengerServiceCatalogue = {
  cruiseId: string
  services: PassengerCatalogueEntry[]
}

export function decodePassengerCatalogue(value: unknown): PassengerServiceCatalogue {
  const root = row(value)
  if (typeof root.cruiseId !== 'string' || !root.cruiseId || !Array.isArray(root.services)) {
    throw new Error('Không đọc được danh mục dịch vụ của hành khách.')
  }
  const services: PassengerCatalogueEntry[] = root.services.map(item => {
    const entry = row(item)
    if (typeof entry.serviceId !== 'string' || !entry.serviceId || typeof entry.serviceName !== 'string') {
      throw new Error('Dữ liệu dịch vụ trong danh mục không hợp lệ.')
    }
    const placements: PassengerCataloguePlacement[] = Array.isArray(entry.placements)
      ? entry.placements.map(p => {
          const pl = row(p)
          return {
            serviceId: String(pl.serviceId ?? entry.serviceId),
            deckId: String(pl.deckId ?? ''),
            deckName: String(pl.deckName ?? ''),
            areaId: typeof pl.areaId === 'string' ? pl.areaId : null,
            areaName: typeof pl.areaName === 'string' ? pl.areaName : null,
          }
        })
      : []
    const schedules: PassengerCatalogueSchedule[] = Array.isArray(entry.schedules)
      ? entry.schedules.map(s => {
          const sc = row(s)
          return {
            serviceId: String(sc.serviceId ?? entry.serviceId),
            scheduleId: String(sc.scheduleId ?? ''),
            location: typeof sc.location === 'string' ? sc.location : null,
            startsAt: String(sc.startsAt ?? ''),
            endsAt: String(sc.endsAt ?? ''),
            remainingCapacity: Number(sc.remainingCapacity ?? 0),
          }
        })
      : []
    return {
      serviceId: entry.serviceId,
      serviceName: entry.serviceName,
      description: typeof entry.description === 'string' ? entry.description : null,
      unitCode: typeof entry.unitCode === 'string' ? entry.unitCode : null,
      unitPrice: Number(entry.unitPrice ?? 0),
      currency: typeof entry.currency === 'string' ? entry.currency : 'VND',
      canBuyPreCruise: Boolean(entry.canBuyPreCruise),
      canBuyOnboard: Boolean(entry.canBuyOnboard),
      canSellIndependently: Boolean(entry.canSellIndependently),
      requiresSchedule: Boolean(entry.requiresSchedule),
      remainingCapacity: entry.remainingCapacity == null ? null : Number(entry.remainingCapacity),
      placements,
      schedules,
    }
  })
  return { cruiseId: root.cruiseId, services }
}

export function isServiceNotRegisteredForCruiseError(error: unknown): boolean {
  return Boolean(error && typeof error === 'object' && 'code' in error && (error as { code?: string }).code === 'SERVICE_NOT_REGISTERED_FOR_CRUISE')
}
export function isIdempotencyConflictError(error: unknown): boolean {
  return Boolean(error && typeof error === 'object' && 'code' in error && (error as { code?: string }).code === 'IDEMPOTENCY_CONFLICT')
}

export const customerExtrasApi = {
  async packageBenefits(id: string, signal?: AbortSignal) { return decodePackageBenefits(await apiRequest<unknown>('/servicepackage/packages/' + part(id) + '/benefits', { signal }), id) },
  async package(id: string, signal?: AbortSignal) { return identity(decodeCustomerPackage(await apiRequest<unknown>('/servicepackage/packages/' + part(id), { signal })), id) },
  async activities(cruiseId: string, signal?: AbortSignal) {
    // This endpoint has no cruiseId filter and returns a complete, unpaged list.
    return list(await apiRequest<unknown>('/activities', { signal }), decodeCustomerActivity).filter(item => item.cruiseId === cruiseId)
  },
  async activity(id: string, cruiseId: string, signal?: AbortSignal) { const item = identity(decodeCustomerActivity(await apiRequest<unknown>('/activities/' + part(id), { signal })), id); if (item.cruiseId !== cruiseId) throw new Error('Hoạt động không thuộc chuyến khởi hành này.'); return item },
  async activityAvailability(id: string, signal?: AbortSignal) {
    const v = row(await apiRequest<unknown>('/activities/' + part(id) + '/availability', { signal }))
    if (v.activityId !== id) throw new Error('Chỗ trống trả về không khớp hoạt động.')
    const capacity = count(v.capacity, 1), availableSeats = count(v.availableSeats)
    if (availableSeats > capacity) throw new Error('Chỗ trống không hợp lệ.')
    return { capacity, availableSeats, status: state(v.status, ['PLANNED', 'OPEN', 'FULL', 'IN_PROGRESS', 'COMPLETED', 'CANCELLED']) }
  },
  async registrations(signal?: AbortSignal) { return list(await apiRequest<unknown>('/activities/registrations', { signal }), decodeCustomerRegistration) },
  async registration(id: string, signal?: AbortSignal) { return identity(decodeCustomerRegistration(await apiRequest<unknown>(registrationPath(id), { signal })), id) },
  async registerActivity(id: string, bookingPassengerId: string, quantity: number) {
    const result = registrationResult(await apiRequest<unknown>('/activities/' + part(id) + '/registrations', { method: 'POST', body: { bookingPassengerId, quantity: positive(quantity) } }), null, 'PENDING', quantity)
    if (result.activityId !== id || result.bookingPassengerId !== bookingPassengerId) throw new Error('Kết quả đăng ký không khớp yêu cầu. Kiểm tra trước khi gửi lại.')
    return result
  },
  async confirmRegistration(id: string) { return registrationResult(await apiRequest<unknown>(registrationPath(id) + '/confirm', { method: 'POST' }), id, 'CONFIRMED') },
  async updateRegistration(id: string, quantity: number, notes: string) { return registrationResult(await apiRequest<unknown>(registrationPath(id), { method: 'PUT', body: { quantity: positive(quantity), notes: note(notes) } }), id, 'PENDING', quantity) },
  async cancelRegistration(id: string, reason: string) { return registrationResult(await apiRequest<unknown>(registrationPath(id) + '/cancel', { method: 'POST', query: { reason: note(reason) } }), id, 'CANCELLED') },
  async excursions(cruiseStopId: string, signal?: AbortSignal) {
    const result = await apiRequestRaw('/shore-excursions', value => list(value, decodeCustomerExcursion), { query: { cruiseStopId, status: 'OPEN' }, signal })
    if (result.some(item => item.cruiseStopId !== cruiseStopId)) throw new Error('Tour trả về không thuộc điểm dừng của chuyến này.')
    return result
  },
  async excursion(id: string, cruiseStopId: string, signal?: AbortSignal) {
    const item = identity(await apiRequestRaw('/shore-excursions/' + part(id), decodeCustomerExcursion, { signal }), id)
    if (item.cruiseStopId !== cruiseStopId) throw new Error('Tour không thuộc điểm dừng của chuyến này.')
    return item
  },
  async excursionAvailability(id: string, cruiseStopId: string, participants: number, signal?: AbortSignal) {
    const item = identity(await apiRequestRaw('/shore-excursions/' + part(id) + '/availability', decodeCustomerExcursion, { query: { participants: positive(participants) }, signal }), id)
    if (item.cruiseStopId !== cruiseStopId || item.availableCapacity < participants) throw new Error('Chỗ trống tour không khớp yêu cầu.')
    return item
  },
  async registerExcursion(id: string, bookingPassengerId: string, quantity: number) {
    const result = registrationResult(await apiRequest<unknown>('/activities/excursions/' + part(id) + '/registrations', { method: 'POST', body: { bookingPassengerId, quantity: positive(quantity) } }), null, 'PENDING', quantity)
    if (result.excursionId !== id || result.bookingPassengerId !== bookingPassengerId) throw new Error('Kết quả tour không khớp yêu cầu. Kiểm tra trước khi gửi lại.')
    return result
  },
  async passengerCatalogue(bookingPassengerId: string, signal?: AbortSignal, expectedCruiseId?: string): Promise<PassengerServiceCatalogue> {
    const catalogue = decodePassengerCatalogue(
      await apiRequest<unknown>('/servicepackage/passenger/' + part(bookingPassengerId) + '/catalogue', { signal }),
    )
    if (expectedCruiseId && catalogue.cruiseId !== expectedCruiseId) throw new Error('Danh mục dịch vụ không thuộc chuyến đi đang chọn. Vui lòng tải lại.')
    return catalogue
  },
  async service(id: string, signal?: AbortSignal) { return identity(decodeCustomerService(await apiRequest<unknown>('/servicepackage/services/' + part(id), { signal })), id) },
  async serviceSchedules(id: string, cruiseId: string, signal?: AbortSignal) {
    const result = list(await apiRequest<unknown>('/servicepackage/services/' + part(id) + '/schedules', { signal }), decodeCustomerServiceSchedule)
    if (result.some(item => item.serviceId !== id) || new Set(result.map(item => item.id)).size !== result.length) throw new Error('Lịch phục vụ không khớp dịch vụ yêu cầu.')
    return result.filter(item => item.cruiseId === cruiseId && item.status === 'OPEN')
  },
  async serviceAvailability(id: string, quantity: number, signal?: AbortSignal) {
    const v = row(await apiRequest<unknown>('/servicepackage/services/' + part(id) + '/availability', { query: { quantity: positive(quantity) }, signal }))
    if (v.serviceId !== id || v.requestedQuantity !== quantity || typeof v.available !== 'boolean') throw new Error('Thông tin khả dụng không khớp dịch vụ yêu cầu.')
    return v.available
  },
  async requests(signal?: AbortSignal) { return list(await apiRequest<unknown>('/servicepackage/requests', { signal }), decodeCustomerServiceRequest) },
  async request(id: string, signal?: AbortSignal) { return identity(decodeCustomerServiceRequest(await apiRequest<unknown>(requestPath(id), { signal })), id) },
  async requestByOperationKey(key: string, signal?: AbortSignal) {
    return decodeCustomerServiceRequest(await apiRequest<unknown>('/servicepackage/requests/by-operation-key', { query: { key: text(key) }, signal }))
  },
  async createRequest(input: { serviceId: string; bookingPassengerId?: string; quantity: number; note: string; serviceScheduleId?: string; idempotencyKey: string }) {
    const { serviceId, bookingPassengerId, quantity, serviceScheduleId, idempotencyKey } = input
    if (!idempotencyKey.trim() || idempotencyKey.length > 100) throw new Error('Mã thao tác tạo yêu cầu không hợp lệ.')
    const saved = decodeCustomerServiceRequest(await apiRequest<unknown>('/servicepackage/requests', {
      method: 'POST', body: { serviceId, bookingPassengerId, quantity: positive(quantity), note: note(input.note), serviceScheduleId, idempotencyKey },
    }))
    if (saved.serviceId !== serviceId || saved.quantity !== quantity
        || (bookingPassengerId && saved.bookingPassengerId !== bookingPassengerId)
        || saved.scheduleId !== (serviceScheduleId ?? null) || (saved.note ?? '') !== input.note.trim()) {
      throw new Error('Kết quả dịch vụ không khớp yêu cầu. Kiểm tra trước khi gửi lại.')
    }
    return saved
  },
  async rescheduleRequest(id: string, body: { expectedScheduleId: string; scheduleId: string; quantity: number; idempotencyKey: string }) {
    const result = row(await apiRequest<unknown>(requestPath(id) + '/reschedule', { method: 'POST', body }))
    if (result.requestId !== id || result.scheduleId !== body.scheduleId || result.quantity !== body.quantity) throw new Error('Chưa xác nhận được giờ mới. Kiểm tra kết quả trước khi đổi tiếp.')
    return result
  },
  async updateRequest(id: string, quantity: number, value: string) { return requestResult(await apiRequest<unknown>(requestPath(id), { method: 'PUT', body: { quantity: positive(quantity), note: note(value) } }), id, 'REQUESTED', quantity) },
  async cancelRequest(id: string) { return requestResult(await apiRequest<unknown>(requestPath(id) + '/cancel', { method: 'POST' }), id, 'CANCELLED') },
}
