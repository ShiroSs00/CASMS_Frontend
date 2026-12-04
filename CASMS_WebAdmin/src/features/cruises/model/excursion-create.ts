export type ExcursionStop = {
  id: string; arrivalTime?: string | null; departureTime?: string | null; allAboardTime?: string | null
  tenderTransferMinutes?: number | null; disembarkationStartTime?: string | null; finalPort?: boolean
}
export type PlannedDestination = { id: string; name: string; cruiseStopId: string }

export function programCreationBlocker(kind: string, mode: unknown, editable: boolean, hasShip: boolean): string | null {
  if (!editable) return 'Chương trình hiện chỉ cho phép xem. Cần nhận công việc ASM và mở chỉnh sửa trước khi thêm nội dung.'
  if (mode !== 'FIXED' && mode !== 'CUSTOM') return 'Chưa đọc được loại hành trình của chuyến. Tải lại dữ liệu trước khi thêm chương trình.'
  if (kind !== 'activities' && kind !== 'excursions') return 'Chọn hoạt động hoặc tour bờ để thêm chương trình.'
  if (kind === 'activities' && mode === 'FIXED' && !hasShip) return 'Quản lý lịch trình cần gán tàu trước khi bố trí hoạt động.'
  return null
}

export function validateExcursionInput(input: {
  cruiseStopId: string; destinationId: string; supplierId: string; startTime: string; plannedReturnTime: string
  minimumParticipants: number; maximumCapacity: number; requiredStaffCount: number; price: string; currencyCode: string
}, stops: ExcursionStop[], destinations: PlannedDestination[], suppliers: { id: string }[]): string | null {
  const stop = stops.find(s => s.id === input.cruiseStopId)
  if (!stop) return 'Chọn lần ghé cảng trong hành trình của chuyến.'
  if (!destinations.some(d => d.id === input.destinationId && d.cruiseStopId === stop.id)) return 'Chọn điểm tham quan đã được Quản lý lịch trình lên kế hoạch cho lần ghé cảng này.'
  if (!suppliers.some(s => s.id === input.supplierId)) return 'Chọn nhà cung cấp đang hoạt động và đã xác minh.'
  if (![input.minimumParticipants, input.maximumCapacity, input.requiredStaffCount].every(n => Number.isSafeInteger(n) && n >= 1 && n <= 2147483647)) return 'Nhập số khách và số nhân viên là số nguyên từ 1 trở lên.'
  if (input.minimumParticipants > input.maximumCapacity) return 'Số khách tối thiểu không được vượt quá sức chứa tối đa.'
  if (!/^\d{1,15}(?:\.\d{1,4})?$/.test(input.price) || !Number.isFinite(Number(input.price))) return 'Nhập giá từ 0 trở lên, tối đa 4 chữ số thập phân. Nhập 0 nếu tour miễn phí.'
  if (!['VND', 'USD'].includes(input.currencyCode)) return 'Chọn tiền tệ VND hoặc USD.'
  const start = Date.parse(input.startTime), end = Date.parse(input.plannedReturnTime)
  const arrival = Date.parse(stop.arrivalTime ?? ''), departure = Date.parse(stop.departureTime ?? '')
  const allAboard = Date.parse(stop.allAboardTime ?? '')
  const deadline = Number.isFinite(allAboard) ? Math.min(allAboard, departure) : departure
  if (![start, end, arrival, deadline].every(Number.isFinite)) return 'Lần ghé cảng chưa có đủ thời gian hợp lệ. Liên hệ Quản lý lịch trình để bổ sung.'
  if (start < arrival + Math.max(0, stop.tenderTransferMinutes ?? 0) * 60000 || end <= start || end >= deadline) return 'Tour phải bắt đầu sau khi tàu cập cảng và đủ thời gian trung chuyển; giờ về phải sau giờ bắt đầu và trước hạn trở lại tàu.'
  if (end - start <= 3600000) return 'Thời lượng tour phải dài hơn 60 phút theo quy định bố trí chương trình.'
  const disembarkation = Date.parse(stop.disembarkationStartTime ?? '')
  if (stop.finalPort && !Number.isFinite(disembarkation)) return 'Cảng cuối chưa có kế hoạch trả khách hợp lệ. Liên hệ Quản lý lịch trình để bổ sung trước khi tạo tour.'
  if (Number.isFinite(disembarkation) && end > disembarkation) return 'Tour phải kết thúc trước hoặc đúng giờ bắt đầu trả khách.'
  return null
}
