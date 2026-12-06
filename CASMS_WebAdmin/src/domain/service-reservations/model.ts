export type FixedReservation = {
  id: string | null
  startsAt: string
  endsAt: string
  timeZoneId: string
  capacity: number
  reserved: number
  remaining: number
  status: string
  available: boolean
  blocker: string | null
  poolCapacity?: number | null
  poolAllocated?: boolean
}

export function decodeFixedReservations(value: unknown, preview = false): FixedReservation[] {
  if (!Array.isArray(value)) throw new Error('Chưa đọc được các lượt đặt. Vui lòng tải lại.')
  const ids = new Set<string>()
  return value.map(raw => {
    const row = raw as FixedReservation | null
    if (!row || typeof row !== 'object'
      || (!preview && (typeof row.id !== 'string' || !row.id))
      || (row.id !== null && (typeof row.id !== 'string' || !row.id))
      || typeof row.startsAt !== 'string' || typeof row.endsAt !== 'string'
      || !Number.isFinite(Date.parse(row.startsAt)) || Date.parse(row.endsAt) <= Date.parse(row.startsAt) || !Number.isFinite(Date.parse(row.endsAt))
      || typeof row.timeZoneId !== 'string'
      || !Number.isSafeInteger(row.capacity) || row.capacity < 1
      || !Number.isSafeInteger(row.reserved) || row.reserved < 0
      || !Number.isSafeInteger(row.remaining) || row.remaining < 0
      || row.remaining !== Math.max(0, row.capacity - row.reserved)
      || typeof row.status !== 'string' || typeof row.available !== 'boolean'
      || (row.blocker !== null && typeof row.blocker !== 'string')
      || (row.poolCapacity != null && (!Number.isSafeInteger(row.poolCapacity) || row.poolCapacity < 1))
      || (row.poolAllocated !== undefined && typeof row.poolAllocated !== 'boolean')) throw new Error('Thông tin lượt đặt chưa đầy đủ. Tải lại trước khi thao tác.')
    try { new Intl.DateTimeFormat('vi-VN', { timeZone: row.timeZoneId }) }
    catch { throw new Error('Chưa xác định được múi giờ phục vụ. Tải lại để kiểm tra.') }
    const key = row.id ?? `${row.startsAt}/${row.endsAt}`
    if (ids.has(key)) throw new Error('Danh sách lượt đặt bị trùng. Vui lòng tải lại.')
    ids.add(key)
    return {
      ...row,
      poolCapacity: row.poolCapacity ?? null,
      poolAllocated: row.poolAllocated ?? false,
    }
  })
}

export function reservationMessage(code: string | null | undefined): string {
  const messages: Record<string, string> = {
    NOT_GENERATED: 'Chưa tạo lượt', PREVIEW: 'Dự kiến', DRAFT: 'Chưa mở nhận đặt', CLOSED: 'Tạm đóng nhận đặt',
    CANCELLED: 'Đã hủy', OPEN: 'Đang nhận đặt', FULL: 'Đã đủ chỗ', PAST: 'Đã qua giờ bắt đầu',
    NOTICE_EXPIRED: 'Đã qua hạn nhận đặt trước', NEEDS_REVALIDATION: 'Bố trí phục vụ đã thay đổi. Cần kiểm tra lại trước khi nhận khách.',
    CRUISE_NOT_BOOKABLE: 'Chuyến chưa đến giai đoạn nhận đặt dịch vụ.', SERVICE_NOT_BOOKABLE: 'Dịch vụ hiện chưa nhận đặt trước.',
    FIXED_SLOT_CATALOG_INCOMPLETE: 'Cần Quản lý dịch vụ bổ sung thời lượng mỗi lượt và sức chứa trong danh mục dịch vụ.',
    FIXED_SLOT_PLACEMENT_REQUIRED: 'Cần Quản lý tàu bố trí khu vực phục vụ và POS trước khi mở nhận đặt.',
    FIXED_SLOT_SHARED_CAPACITY: 'Có dịch vụ khác đang sử dụng cùng khu vực hoặc máy POS trong khoảng giờ này. Kiểm tra phương án bố trí và các lượt đang phục vụ.',
    FIXED_SLOT_ALLOCATION_REQUIRES_OPEN: 'Chỉ cấu hình công suất khi mở lượt đặt.',
    FIXED_SLOT_POOL_CAPACITY_MISMATCH: 'Giới hạn phục vụ chung đã được xác lập. Tải lại để dùng giới hạn hiện tại.',
    FIXED_SLOT_CAPACITY_HAS_HISTORY: 'Lượt này đã có lịch sử đặt. Giữ nguyên sức chứa và điều chỉnh các lượt khác.',
    FIXED_SLOT_CAPACITY_BELOW_RESERVED: 'Sức chứa không được thấp hơn số chỗ khách đã đặt.',
    FIXED_SLOT_NOT_BOOKABLE: 'Chưa thể mở lượt này. Kiểm tra giai đoạn chuyến, thời hạn nhận đặt và cấu hình dịch vụ.',
    FIXED_SLOT_OVERLAP: 'Đã có lượt đặt trùng giờ. Tải lại danh sách và kiểm tra các lượt hiện có.',
    FIXED_SLOT_WINDOW_INACTIVE: 'Khung mở cửa này không còn hoạt động. Chọn khung khác hoặc cập nhật khung mở cửa.',
    OPERATIONAL_WINDOW_HAS_FIXED_SLOTS: 'Khung này đã có lượt đặt. Giữ giờ hiện tại và quản lý nhận khách tại từng lượt.',
    FIXED_SLOT_CRUISE_INACTIVE: 'Chuyến đã kết thúc hoặc bị hủy, không thể tạo thêm lượt đặt.',
    FIXED_SLOT_BATCH_LIMIT: 'Khung mở cửa tạo quá nhiều lượt. Chia thành các khung ngắn hơn, tối đa 500 lượt mỗi khung.',
    SERVICE_BOOKING_NOT_OPEN: 'Chuyến chưa mở nhận đặt dịch vụ hoặc đã kết thúc. Không nhận đăng ký trong giai đoạn chuẩn bị.',
    SERVICE_NO_SHOW_TOO_EARLY: 'Chỉ có thể ghi nhận khách không đến sau khi lượt phục vụ đã kết thúc. Chờ hết khung giờ rồi thực hiện lại.',
    SERVICE_NO_SHOW_INVALID_STATE: 'Chỉ ghi nhận không đến cho yêu cầu đang chờ hoặc đã tiếp nhận, chưa bắt đầu phục vụ. Tải lại danh sách để kiểm tra trạng thái mới nhất.',
    SERVICE_ASSIGNEE_REQUIRED: 'Vui lòng chọn nhân viên trên tàu đủ điều kiện trước khi xác nhận phân công.',
    SERVICE_ASSIGNEE_INELIGIBLE: 'Nhân viên vừa chọn không còn hoạt động hoặc không thuộc danh sách nhân viên trên tàu của chuyến này. Giữ nguyên yêu cầu và chọn nhân viên khác.',
    SERVICE_START_NOT_ALLOWED: 'Chưa thể bắt đầu phục vụ: chuyến phải đang khởi hành, đặt chỗ, hành khách và phân công phải còn hiệu lực. Tải lại thông tin trước khi thao tác.',
    SERVICE_START_OUTSIDE_WINDOW: 'Chỉ có thể bắt đầu phục vụ trong khung giờ đã đặt của lượt này. Kiểm tra lại giờ phục vụ hiện tại.',
  }
  return code ? messages[code] ?? 'Thông tin phục vụ cần được kiểm tra lại. Tải lại danh sách trước khi tiếp tục.' : 'Đang nhận đặt'
}

export type RosterRequestStatus = 'REQUESTED' | 'ACCEPTED' | 'IN_PROGRESS' | 'COMPLETED' | 'REJECTED' | 'CANCELLED' | 'NO_SHOW'

export type RosterRequest = {
  id: string
  passengerId: string
  serviceId: string
  scheduleId: string | null
  bookingId: string | null
  bookingPassengerId: string | null
  quantity: number
  unitPriceSnapshot: number | null
  currencySnapshot: string | null
  note: string | null
  status: RosterRequestStatus
  assignedUserId: string | null
  requestTime: string
  completedAt: string | null
  noShowAt: string | null
  usageMode: string | null
  fareBenefitSnapshotId: string | null
  fulfilledQuantity: number | null
  fulfillmentUnitCode: string | null
  serviceName: string | null
  passengerName: string | null
  bookingReference: string | null
  cruiseName: string | null
  shipName: string | null
  scheduledStart: string | null
  scheduledEnd: string | null
  location: string | null
  unitCode: string | null
}

export type RosterPage = {
  content: RosterRequest[]
  totalElements: number
  totalPages: number
  number: number
  size: number
}

const ROSTER_STATUSES: readonly string[] = ['REQUESTED', 'ACCEPTED', 'IN_PROGRESS', 'COMPLETED', 'REJECTED', 'CANCELLED', 'NO_SHOW']

function optStr(v: unknown): string | null {
  if (v == null) return null
  if (typeof v !== 'string') throw new Error('Thông tin khách đặt không hợp lệ.')
  return v
}

function optTime(v: unknown): string | null {
  if (v == null) return null
  if (typeof v !== 'string' || !Number.isFinite(Date.parse(v))) throw new Error('Thời điểm trong danh sách khách không hợp lệ.')
  return v
}

export function decodeRosterRequest(raw: unknown): RosterRequest {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) throw new Error('Không đọc được thông tin yêu cầu dịch vụ.')
  const r = raw as Record<string, unknown>
  if (typeof r.id !== 'string' || !r.id || typeof r.passengerId !== 'string' || typeof r.serviceId !== 'string'
    || !Number.isSafeInteger(r.quantity) || (r.quantity as number) < 1
    || typeof r.status !== 'string' || !ROSTER_STATUSES.includes(r.status)
    || typeof r.requestTime !== 'string' || !Number.isFinite(Date.parse(r.requestTime))) {
    throw new Error('Dữ liệu khách đặt lượt chưa đầy đủ. Tải lại danh sách trước khi thao tác.')
  }
  const unitPriceSnapshot = r.unitPriceSnapshot == null ? null : Number(r.unitPriceSnapshot)
  if (unitPriceSnapshot !== null && (!Number.isFinite(unitPriceSnapshot) || unitPriceSnapshot < 0)) {
    throw new Error('Giá tham chiếu trong yêu cầu không hợp lệ.')
  }
  const fulfilledQuantity = r.fulfilledQuantity == null ? null : Number(r.fulfilledQuantity)
  if (fulfilledQuantity !== null && (!Number.isSafeInteger(fulfilledQuantity) || fulfilledQuantity < 0)) {
    throw new Error('Số lượng đã ghi nhận không hợp lệ.')
  }
  return {
    id: r.id,
    passengerId: r.passengerId,
    serviceId: r.serviceId,
    scheduleId: optStr(r.scheduleId),
    bookingId: optStr(r.bookingId),
    bookingPassengerId: optStr(r.bookingPassengerId),
    quantity: r.quantity as number,
    unitPriceSnapshot,
    currencySnapshot: optStr(r.currencySnapshot),
    note: optStr(r.note),
    status: r.status as RosterRequestStatus,
    assignedUserId: optStr(r.assignedUserId),
    requestTime: r.requestTime,
    completedAt: optTime(r.completedAt),
    noShowAt: optTime(r.noShowAt),
    usageMode: optStr(r.usageMode),
    fareBenefitSnapshotId: optStr(r.fareBenefitSnapshotId),
    fulfilledQuantity,
    fulfillmentUnitCode: optStr(r.fulfillmentUnitCode),
    serviceName: optStr(r.serviceName),
    passengerName: optStr(r.passengerName),
    bookingReference: optStr(r.bookingReference),
    cruiseName: optStr(r.cruiseName),
    shipName: optStr(r.shipName),
    scheduledStart: optTime(r.scheduledStart),
    scheduledEnd: optTime(r.scheduledEnd),
    location: optStr(r.location),
    unitCode: optStr(r.unitCode),
  }
}

export function decodeRosterPage(raw: unknown): RosterPage {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) throw new Error('Không đọc được danh sách khách đã đặt.')
  const page = raw as Record<string, unknown>
  if (!Array.isArray(page.content) || !Number.isSafeInteger(page.totalElements) || (page.totalElements as number) < 0
    || !Number.isSafeInteger(page.totalPages) || (page.totalPages as number) < 0) {
    throw new Error('Cấu trúc trang danh sách khách chưa hợp lệ. Tải lại trước khi thao tác.')
  }
  return {
    content: page.content.map(decodeRosterRequest),
    totalElements: page.totalElements as number,
    totalPages: page.totalPages as number,
    number: Number.isSafeInteger(page.number) ? (page.number as number) : 0,
    size: Number.isSafeInteger(page.size) ? (page.size as number) : page.content.length,
  }
}

export function rosterStatusLabel(status: string): string {
  const labels: Record<string, string> = {
    REQUESTED: 'Chờ tiếp nhận',
    ACCEPTED: 'Đã tiếp nhận',
    IN_PROGRESS: 'Đang phục vụ',
    COMPLETED: 'Đã phục vụ',
    REJECTED: 'Đã từ chối',
    CANCELLED: 'Đã hủy',
    NO_SHOW: 'Khách không đến · Đã tính quyền lợi',
  }
  return labels[status] ?? 'Trạng thái chưa hỗ trợ'
}

export function rosterStatusTone(status: string): 'neutral' | 'info' | 'success' | 'warning' | 'error' {
  if (status === 'COMPLETED') return 'success'
  if (status === 'IN_PROGRESS') return 'info'
  if (status === 'NO_SHOW' || status === 'REQUESTED' || status === 'ACCEPTED') return 'warning'
  return 'neutral'
}

export function canRecordNoShow(request: Pick<RosterRequest, 'status'>, slotEndsAt: string, nowMs: number): boolean {
  return (request.status === 'REQUESTED' || request.status === 'ACCEPTED') && Date.parse(slotEndsAt) <= nowMs
}

export function reservationSummary(rows: FixedReservation[]) {
  return {
    slots: rows.length,
    seats: rows.reduce((sum, row) => sum + row.capacity, 0),
    reserved: rows.reduce((sum, row) => sum + row.reserved, 0),
    accepting: rows.filter(row => row.available).length,
  }
}
