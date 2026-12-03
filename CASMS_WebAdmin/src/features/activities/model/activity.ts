import {journeyTime,wallTimeToInstant,SHIP_TIME_ZONE} from '@/shared/lib/journey-time'
export type ActivityCurrency = 'VND' | 'USD'
export function isActivityCurrency(value: string): value is ActivityCurrency {
  return value === 'VND' || value === 'USD'
}
export type Activity = {
  catalogEntry?: false
  sourceActivityId?: string | null; responsibleUserId?: string | null
  id: string; code: string; name: string; description: string | null; startTime: string; endTime: string
  location: string | null;deckId?:string|null;deckNumber?:number|null;deckName?:string|null;cabinId?:string|null;cabinNumber?:string|null; capacity: number; price: number | null; currencyCode: string | null; status: string; cruiseId: string | null
}
export type ActivityDraft = {deckId?:string|null;cabinId?:string|null; activityCode: string; activityName: string; description: string; startTime: string; endTime: string; location: string; capacity: number; price: number | null; currencyCode: string; cruiseId: string }
export type CruiseOption = { cruiseId: string; cruiseCode: string; cruiseName: string; departureDatetime: string; returnDatetime: string; status?: string; shipId?: string | null }
export type Availability = {
  activityId: string
  capacity: number
  availableSeats: number
  status: string
  physicalRemaining?: number
  acceptingRegistrations?: boolean
  registrationBlocker?: string | null
  canManageLifecycle?: boolean
  lifecycleBlocker?: string | null
  cruiseStatus?: string | null
}
export type ScheduleCheck = { activityId: string; conflictFree: boolean; conflicts: number }
export type Registration = { id: string; bookingPassengerId: string; passengerName?: string | null; bookingReference?: string | null; activityId: string | null; excursionId: string | null; quantity: number; status: string; registeredAt: string; notes?: string | null }
export type Participation = { id: string; registrationId: string; status: string; checkInTime: string | null; checkOutTime: string | null }
export const activityStatusLabels: Record<string, string> = { PLANNED: 'Đã lên kế hoạch', OPEN: 'Mở đăng ký', FULL: 'Đủ chỗ', IN_PROGRESS: 'Đang diễn ra', COMPLETED: 'Hoàn thành', CANCELLED: 'Đã hủy' }
export const registrationLabels:Record<string,string>={PENDING:'Chờ xác nhận',CONFIRMED:'Đã xác nhận',CANCELLED:'Đã hủy',COMPLETED:'Đã hoàn tất đăng ký'}
export const participationLabels:Record<string,string>={REGISTERED:'Đã ghi danh',CHECKED_IN:'Đã điểm danh vào',IN_PROGRESS:'Đang tham gia',COMPLETED:'Đã hoàn thành',NO_SHOW:'Vắng mặt'}
export function activityTime(value: string | null) { return value && Number.isFinite(Date.parse(value)) ? `${journeyTime(value, SHIP_TIME_ZONE)} (giờ tàu UTC+7)` : 'Chưa có thông tin' }
export function validateActivity(draft: ActivityDraft, cruises: CruiseOption[] | null, checkTimingPolicy = true): Record<string, string> {
  const errors: Record<string, string> = {}, cruise = cruises?.find(item => item.cruiseId === draft.cruiseId)
  if (!cruise) errors.cruiseId = 'Vui lòng chọn chuyến từ danh sách đã tải.'
  if (draft.activityCode.trim().length > 50) errors.activityCode = 'Mã hoạt động tối đa 50 ký tự.'
  if (!draft.activityName.trim() || draft.activityName.trim().length > 200) errors.activityName = 'Tên hoạt động bắt buộc, tối đa 200 ký tự.'
  if (draft.description.length > 1000) errors.description = 'Mô tả tối đa 1000 ký tự.'
  if (draft.location.length > 250) errors.location = 'Địa điểm tối đa 250 ký tự.'
  let start=NaN,end=NaN
  try{start=Date.parse(wallTimeToInstant(draft.startTime,SHIP_TIME_ZONE))}catch{/* Field validation below. */}
  try{end=Date.parse(wallTimeToInstant(draft.endTime,SHIP_TIME_ZONE))}catch{/* Field validation below. */}
  if (!Number.isFinite(start)) errors.startTime = 'Vui lòng chọn giờ bắt đầu.'
  if (!Number.isFinite(end) || end <= start) errors.endTime = 'Giờ kết thúc phải sau giờ bắt đầu.'
  else if (checkTimingPolicy && end - start <= 60 * 60_000) errors.endTime = 'Thời lượng hoạt động phải lớn hơn 60 phút.'
  if (cruise && Number.isFinite(start) && Number.isFinite(end)) {
    const dep = Date.parse(cruise.departureDatetime), ret = Date.parse(cruise.returnDatetime)
    if (start < dep || end > ret) errors.endTime = 'Thời gian hoạt động phải nằm trong khoảng thời gian chuyến.'
    else if (checkTimingPolicy && !errors.endTime && end > ret - 60 * 60_000) errors.endTime = 'Hoạt động phải kết thúc trước giờ kết thúc chuyến ít nhất 60 phút (dành cho trả phòng và hành lý).'
  }
  if (!Number.isSafeInteger(draft.capacity) || draft.capacity < 1) errors.capacity = 'Sức chứa phải là số nguyên dương.'
  if (draft.price !== null && (!Number.isFinite(draft.price) || draft.price < 0)) errors.price = 'Giá phải là số không âm.'
  if (!isActivityCurrency(draft.currencyCode)) errors.currencyCode = 'Chọn VND hoặc USD.'
  return errors
}
