export const excursionStatuses = ['PLANNED', 'OPEN', 'FULL', 'CLOSED', 'IN_PROGRESS', 'COMPLETED', 'CANCELLED'] as const
export type ExcursionStatus = typeof excursionStatuses[number]
export const statusLabels: Record<ExcursionStatus, string> = {
  PLANNED: 'Đã lên kế hoạch', OPEN: 'Đang mở đăng ký', FULL: 'Hết chỗ', CLOSED: 'Đã đóng đăng ký',
  IN_PROGRESS: 'Đang diễn ra', COMPLETED: 'Hoàn thành', CANCELLED: 'Đã hủy',
}
export const definitionStatuses = ['DRAFT', 'ACTIVE', 'INACTIVE', 'ARCHIVED'] as const
export type ExcursionDefinitionStatus = typeof definitionStatuses[number]
export const definitionStatusLabels: Record<ExcursionDefinitionStatus, string> = {
  DRAFT: 'Bản nháp',
  ACTIVE: 'Đang áp dụng',
  INACTIVE: 'Ngừng áp dụng',
  ARCHIVED: 'Đã lưu trữ',
}
export type ShoreExcursionDefinition = {
  definitionId: string
  excursionCode: string | null
  excursionName: string
  description: string | null
  destinationId: string | null
  destinationName: string | null
  supplierId: string
  supplierName: string
  estimatedDurationMinutes: number | null
  defaultMinimumParticipants: number | null
  defaultMaximumCapacity: number | null
  defaultRequiredStaffCount: number | null
  defaultPrice: number | null
  currencyCode: string | null
  defaultMeetingPoint: string | null
  notes: string | null
  status: ExcursionDefinitionStatus
  createdAt: string | null
  updatedAt: string | null
}
export type ShoreExcursionDefinitionRequest = {
  excursionName: string
  description?: string
  destinationId: string
  supplierId: string
  estimatedDurationMinutes: number
  defaultMinimumParticipants?: number
  defaultMaximumCapacity?: number
  defaultRequiredStaffCount: number
  defaultPrice?: number
  currencyCode?: string
  defaultMeetingPoint?: string
  notes?: string
  status?: ExcursionDefinitionStatus
}
export type ShoreExcursionDefinitionFormValues = {
  excursionName: string
  description: string
  destinationId: string
  supplierId: string
  estimatedDurationMinutes: string
  defaultMinimumParticipants: string
  defaultMaximumCapacity: string
  defaultRequiredStaffCount: string
  defaultPrice: string
  currencyCode: string
  defaultMeetingPoint: string
  notes: string
  status: ExcursionDefinitionStatus
}
export const emptyDefinitionForm: ShoreExcursionDefinitionFormValues = {
  excursionName: '',
  description: '',
  destinationId: '',
  supplierId: '',
  estimatedDurationMinutes: '120',
  defaultMinimumParticipants: '',
  defaultMaximumCapacity: '',
  defaultRequiredStaffCount: '1',
  defaultPrice: '',
  currencyCode: 'VND',
  defaultMeetingPoint: '',
  notes: '',
  status: 'DRAFT',
}
export type ScheduleFromDefinitionRequest = {
  definitionId: string
  cruiseStopId: string
  startTime: string
  plannedReturnTime: string
  meetingPoint: string
  minimumParticipants?: number
  maximumCapacity?: number
  requiredStaffCount?: number
  price?: number
  currencyCode?: string
}
export type ShoreExcursion = {
  shoreExcursionId: string; definitionId: string | null; cruiseStopId: string | null; destinationId: string | null
  supplierId: string; supplierName: string
  excursionCode: string | null; excursionName: string; description: string | null; estimatedDurationMinutes: number | null
  startTime: string; plannedReturnTime: string; meetingPoint: string
  minimumParticipants: number | null; maximumCapacity: number; requiredStaffCount: number; registeredParticipants: number; availableCapacity: number
  price: number | null; currencyCode: string | null; status: ExcursionStatus; cancellationReason: string | null
  createdAt: string; updatedAt: string
  cruiseStatus?: string | null; canManageLifecycle?: boolean | null; lifecycleBlocker?: string | null
}
export type ExcursionRequest = {
  cruiseStopId: string; supplierId: string; excursionName: string
  startTime: string; plannedReturnTime: string; meetingPoint: string
  minimumParticipants?: number; maximumCapacity: number; requiredStaffCount?: number; price?: number; currencyCode?: string
}
export type ExcursionFormValues = Record<keyof ExcursionRequest, string>
export const emptyExcursionForm: ExcursionFormValues = {
  cruiseStopId: '', supplierId: '', excursionName: '', startTime: '', plannedReturnTime: '',
  meetingPoint: '', minimumParticipants: '', maximumCapacity: '', requiredStaffCount: '1', price: '', currencyCode: '',
}
export const isUuid = (value: string) => /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(value)
export const displayTime = (value: string) => new Date(value).toLocaleString('vi-VN', { hourCycle: 'h23' })

// ShoreExcursionResponse, from the live OpenAPI and activity DTO (2026-10-18).
// An envelope or malformed row is an error, never a fabricated empty result.
export function normalizeExcursion(value: unknown): ShoreExcursion {
  const invalid = () => new Error('Dữ liệu chuyến tham quan không đúng định dạng.')
  if (!value || typeof value !== 'object' || Array.isArray(value)) throw invalid()
  const row = value as Record<string, unknown>
  function text(key: string): string {
    if (typeof row[key] !== 'string') throw invalid()
    return row[key]
  }
  function optionalText(key: string): string | null { return row[key] == null ? null : text(key) }
  function id(key: string) { const result = text(key); if (!isUuid(result)) throw invalid(); return result }
  function optionalId(key: string): string | null { return row[key] == null ? null : id(key) }
  function date(key: string) {
    const result = text(key)
    if (!/T.*(?:Z|[+-]\d{2}:\d{2})$/i.test(result) || !Number.isFinite(Date.parse(result))) throw invalid()
    return result
  }
  function number(key: string, minimum: number, integer = true): number {
    const result = row[key]
    if (typeof result !== 'number' || !Number.isFinite(result) || result < minimum || (integer && !Number.isSafeInteger(result))) throw invalid()
    return result
  }
  const status = excursionStatuses.find((item) => item === row.status)
  if (!status) throw invalid()
  return {
    shoreExcursionId: id('shoreExcursionId'),
    definitionId: optionalId('definitionId'),
    cruiseStopId: optionalId('cruiseStopId'),
    destinationId: optionalId('destinationId'),
    supplierId: id('supplierId'),
    supplierName: text('supplierName'),
    excursionCode: optionalText('excursionCode'),
    excursionName: text('excursionName'),
    description: optionalText('description'),
    estimatedDurationMinutes: row.estimatedDurationMinutes == null ? null : number('estimatedDurationMinutes', 1),
    startTime: date('startTime'),
    plannedReturnTime: date('plannedReturnTime'),
    meetingPoint: text('meetingPoint'),
    minimumParticipants: row.minimumParticipants == null ? null : number('minimumParticipants', 1),
    maximumCapacity: number('maximumCapacity', 1),
    requiredStaffCount: row.requiredStaffCount == null ? 1 : number('requiredStaffCount', 1),
    registeredParticipants: number('registeredParticipants', 0),
    availableCapacity: number('availableCapacity', 0),
    price: row.price == null ? null : number('price', 0, false),
    currencyCode: optionalText('currencyCode'),
    status,
    cancellationReason: optionalText('cancellationReason'),
    createdAt: date('createdAt'),
    updatedAt: date('updatedAt'),
    cruiseStatus: optionalText('cruiseStatus'),
    canManageLifecycle: typeof row.canManageLifecycle === 'boolean' ? row.canManageLifecycle : null,
    lifecycleBlocker: optionalText('lifecycleBlocker'),
  }
}
export function normalizeExcursions(value: unknown): ShoreExcursion[] {
  if (!Array.isArray(value)) throw new Error('Danh sách chuyến tham quan không đúng định dạng.')
  return value.map(normalizeExcursion)
}
export function normalizeDefinition(value: unknown): ShoreExcursionDefinition {
  const invalid = () => new Error('Dữ liệu danh mục tour trên bờ không đúng định dạng.')
  if (!value || typeof value !== 'object' || Array.isArray(value)) throw invalid()
  const row = value as Record<string, unknown>
  const text = (key: string) => {
    if (typeof row[key] !== 'string') throw invalid()
    return row[key] as string
  }
  const optionalText = (key: string) => row[key] == null ? null : text(key)
  const id = (key: string) => { const v = text(key); if (!isUuid(v)) throw invalid(); return v }
  const optionalId = (key: string) => row[key] == null ? null : id(key)
  const optionalNumber = (key: string, min: number, integer = true) => {
    if (row[key] == null) return null
    const v = row[key]
    if (typeof v !== 'number' || !Number.isFinite(v) || v < min || (integer && !Number.isSafeInteger(v))) throw invalid()
    return v
  }
  const optionalDate = (key: string) => {
    if (row[key] == null) return null
    const v = text(key)
    if (!Number.isFinite(Date.parse(v))) throw invalid()
    return v
  }
  const status = definitionStatuses.find(item => item === row.status)
  if (!status) throw invalid()
  return {
    definitionId: id('definitionId'),
    excursionCode: optionalText('excursionCode'),
    excursionName: text('excursionName'),
    description: optionalText('description'),
    destinationId: optionalId('destinationId'),
    destinationName: optionalText('destinationName'),
    supplierId: id('supplierId'),
    supplierName: text('supplierName'),
    estimatedDurationMinutes: optionalNumber('estimatedDurationMinutes', 1),
    defaultMinimumParticipants: optionalNumber('defaultMinimumParticipants', 1),
    defaultMaximumCapacity: optionalNumber('defaultMaximumCapacity', 1),
    defaultRequiredStaffCount: optionalNumber('defaultRequiredStaffCount', 1),
    defaultPrice: optionalNumber('defaultPrice', 0, false),
    currencyCode: optionalText('currencyCode'),
    defaultMeetingPoint: optionalText('defaultMeetingPoint'),
    notes: optionalText('notes'),
    status,
    createdAt: optionalDate('createdAt'),
    updatedAt: optionalDate('updatedAt'),
  }
}
export function definitionToForm(value: ShoreExcursionDefinition): ShoreExcursionDefinitionFormValues {
  return {
    excursionName: value.excursionName,
    description: value.description ?? '',
    destinationId: value.destinationId ?? '',
    supplierId: value.supplierId,
    estimatedDurationMinutes: value.estimatedDurationMinutes?.toString() ?? '',
    defaultMinimumParticipants: value.defaultMinimumParticipants?.toString() ?? '',
    defaultMaximumCapacity: value.defaultMaximumCapacity?.toString() ?? '',
    defaultRequiredStaffCount: String(value.defaultRequiredStaffCount ?? 1),
    defaultPrice: value.defaultPrice?.toString() ?? '',
    currencyCode: value.currencyCode ?? 'VND',
    defaultMeetingPoint: value.defaultMeetingPoint ?? '',
    notes: value.notes ?? '',
    status: value.status,
  }
}
export function validateDefinitionForm(values: ShoreExcursionDefinitionFormValues): Partial<Record<keyof ShoreExcursionDefinitionFormValues, string>> {
  const errors: Partial<Record<keyof ShoreExcursionDefinitionFormValues, string>> = {}
  if (!values.excursionName.trim() || values.excursionName.trim().length > 250) errors.excursionName = 'Nhập tên tour từ 1 đến 250 ký tự.'
  if (!isUuid(values.destinationId.trim())) errors.destinationId = 'Chọn điểm đến đang hoạt động.'
  if (!isUuid(values.supplierId.trim())) errors.supplierId = 'Chọn nhà cung cấp từ danh sách.'
  if (!/^\d+$/.test(values.estimatedDurationMinutes.trim()) || Number(values.estimatedDurationMinutes) < 1 || Number(values.estimatedDurationMinutes) > 2147483647) {
    errors.estimatedDurationMinutes = 'Nhập thời lượng dự kiến (phút) là số nguyên dương.'
  }
  if (!/^\d+$/.test(values.defaultRequiredStaffCount.trim()) || Number(values.defaultRequiredStaffCount) < 1 || Number(values.defaultRequiredStaffCount) > 2147483647) {
    errors.defaultRequiredStaffCount = 'Nhập số nhân viên phục vụ mặc định từ 1 trở lên.'
  }
  for (const key of ['defaultMinimumParticipants', 'defaultMaximumCapacity'] as const) {
    const raw = values[key].trim()
    if (!raw) continue
    if (!/^\d+$/.test(raw) || Number(raw) < 1 || Number(raw) > 2147483647) errors[key] = 'Nhập số nguyên dương hợp lệ.'
  }
  if (!errors.defaultMinimumParticipants && !errors.defaultMaximumCapacity && values.defaultMinimumParticipants.trim() && values.defaultMaximumCapacity.trim() && Number(values.defaultMinimumParticipants) > Number(values.defaultMaximumCapacity)) {
    errors.defaultMinimumParticipants = 'Số khách tối thiểu không được lớn hơn sức chứa mặc định.'
  }
  if (values.defaultPrice.trim() && !/^\d{1,15}(?:\.\d{1,4})?$/.test(values.defaultPrice.trim())) {
    errors.defaultPrice = 'Giá không âm, tối đa 15 chữ số nguyên và 4 chữ số thập phân.'
  }
  if (values.defaultPrice.trim() && !['VND', 'USD'].includes(values.currencyCode.trim().toUpperCase())) {
    errors.currencyCode = 'Chọn đơn vị tiền tệ VND hoặc USD.'
  }
  if (values.defaultMeetingPoint.trim().length > 250) errors.defaultMeetingPoint = 'Điểm tập trung tối đa 250 ký tự.'
  if (values.description.trim().length > 2000) errors.description = 'Mô tả tối đa 2000 ký tự.'
  return errors
}
export function formToDefinitionRequest(values: ShoreExcursionDefinitionFormValues): ShoreExcursionDefinitionRequest {
  if (Object.keys(validateDefinitionForm(values)).length) throw new Error('Vui lòng kiểm tra các trường chưa hợp lệ.')
  const price = values.defaultPrice.trim() ? Number(values.defaultPrice) : undefined
  return {
    excursionName: values.excursionName.trim(),
    description: values.description.trim() || undefined,
    destinationId: values.destinationId.trim(),
    supplierId: values.supplierId.trim(),
    estimatedDurationMinutes: Number(values.estimatedDurationMinutes),
    defaultMinimumParticipants: values.defaultMinimumParticipants.trim() ? Number(values.defaultMinimumParticipants) : undefined,
    defaultMaximumCapacity: values.defaultMaximumCapacity.trim() ? Number(values.defaultMaximumCapacity) : undefined,
    defaultRequiredStaffCount: Number(values.defaultRequiredStaffCount),
    defaultPrice: price,
    currencyCode: price !== undefined ? (values.currencyCode.trim().toUpperCase() || 'VND') : undefined,
    defaultMeetingPoint: values.defaultMeetingPoint.trim() || undefined,
    notes: values.notes.trim() || undefined,
    status: values.status,
  }
}
export function toLocalTime(value: string): string {
  const date = new Date(value)
  const pad = (n: number, length = 2) => String(n).padStart(length, '0')
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}T${pad(date.getHours())}:${pad(date.getMinutes())}`
}
export function excursionToForm(value: ShoreExcursion): ExcursionFormValues {
  return {
    cruiseStopId: value.cruiseStopId ?? '', supplierId: value.supplierId, excursionName: value.excursionName,
    startTime: toLocalTime(value.startTime), plannedReturnTime: toLocalTime(value.plannedReturnTime), meetingPoint: value.meetingPoint,
    minimumParticipants: value.minimumParticipants?.toString() ?? '', maximumCapacity: String(value.maximumCapacity),
    requiredStaffCount: String(value.requiredStaffCount ?? 1),
    price: value.price?.toString() ?? '', currencyCode: value.currencyCode ?? '',
  }
}
export function validateExcursionForm(values: ExcursionFormValues): Partial<Record<keyof ExcursionFormValues, string>> {
  const errors: Partial<Record<keyof ExcursionFormValues, string>> = {}
  if (!isUuid(values.cruiseStopId.trim())) errors.cruiseStopId = 'Vui lòng chọn điểm dừng hợp lệ từ danh sách.'
  if (!isUuid(values.supplierId.trim())) errors.supplierId = 'Vui lòng chọn nhà cung cấp hợp lệ từ danh sách.'
  for (const key of ['excursionName', 'meetingPoint'] as const) if (!values[key].trim() || values[key].trim().length > 250) errors[key] = 'Nhập nội dung từ 1 đến 250 ký tự.'
  for (const key of ['startTime', 'plannedReturnTime'] as const) if (!values[key] || !Number.isFinite(Date.parse(values[key]))) errors[key] = 'Nhập thời gian hợp lệ.'
  if (!errors.startTime && !errors.plannedReturnTime && Date.parse(values.plannedReturnTime) <= Date.parse(values.startTime)) errors.plannedReturnTime = 'Thời gian trở về phải sau thời gian bắt đầu.'
  for (const key of ['maximumCapacity', 'minimumParticipants', 'requiredStaffCount'] as const) {
    if (key === 'minimumParticipants' && !values[key].trim()) continue
    if (!/^\d+$/.test(values[key]) || Number(values[key]) < 1 || Number(values[key]) > 2147483647) errors[key] = 'Nhập số nguyên dương hợp lệ.'
  }
  if (!errors.minimumParticipants && !errors.maximumCapacity && values.minimumParticipants.trim() && Number(values.minimumParticipants) > Number(values.maximumCapacity)) errors.minimumParticipants = 'Số khách tối thiểu không được lớn hơn sức chứa tối đa.'
  if (!values.price.trim()) errors.price = 'Vui lòng nhập giá bán (nhập 0 nếu miễn phí).'
  else if (!/^\d{1,15}(?:\.\d{1,4})?$/.test(values.price.trim())) errors.price = 'Giá không âm, tối đa 15 chữ số nguyên và 4 chữ số thập phân.'
  if (values.currencyCode.trim() && !/^[A-Z]{3}$/.test(values.currencyCode.trim())) errors.currencyCode = 'Nhập 3 chữ cái viết hoa.'
  return errors
}
export function formToExcursionRequest(values: ExcursionFormValues): ExcursionRequest {
  if (Object.keys(validateExcursionForm(values)).length) throw new Error('Vui lòng kiểm tra các trường chưa hợp lệ.')
  return {
    cruiseStopId: values.cruiseStopId.trim(), supplierId: values.supplierId.trim(), excursionName: values.excursionName.trim(),
    meetingPoint: values.meetingPoint.trim(),
    startTime: new Date(values.startTime).toISOString(), plannedReturnTime: new Date(values.plannedReturnTime).toISOString(),
    maximumCapacity: Number(values.maximumCapacity), minimumParticipants: values.minimumParticipants.trim() ? Number(values.minimumParticipants) : undefined,
    requiredStaffCount: values.requiredStaffCount.trim() ? Number(values.requiredStaffCount) : 1,
    price: values.price.trim() ? Number(values.price) : undefined, currencyCode: values.currencyCode.trim() || undefined,
  }
}
export type LifecycleAction = 'confirm' | 'close' | 'reopen' | 'start' | 'complete' | 'cancel'
export const canEditExcursion = (status: ExcursionStatus) => ['PLANNED', 'OPEN', 'FULL', 'CLOSED'].includes(status)
export const canDeleteExcursion = (status: ExcursionStatus) => status === 'PLANNED'
export const actionLabels: Record<LifecycleAction, string> = { confirm: 'Mở đăng ký', close: 'Đóng đăng ký', reopen: 'Mở lại đăng ký', start: 'Bắt đầu', complete: 'Hoàn thành', cancel: 'Hủy chuyến tham quan' }
// Source-state gates only. The backend checks timing, supplier, registrations and schedule.
// ShoreExcursionService.confirm/close/reopen/start/complete/cancel (2026-11-30).
export function lifecycleActions(status: ExcursionStatus): LifecycleAction[] {
  switch (status) {
    case 'PLANNED': return ['confirm', 'cancel']
    case 'OPEN': case 'FULL': return ['close', 'start', 'cancel']
    case 'CLOSED': return ['reopen', 'cancel']
    case 'IN_PROGRESS': return ['complete', 'cancel']
    default: return []
  }
}
