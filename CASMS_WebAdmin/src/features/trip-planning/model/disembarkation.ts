import type { Stop } from './plan'
import { timeNumber } from './plan'

/** Derive only the sole permitted day; never replace an explicit or cross-day choice. */
export function withKnownDisembarkationDay(stop: Stop, totalDays: number): Stop {
  if (!stop.isDisembarkation || stop.disembarkationDayNumber != null
    || stop.arrivalDayNumber !== stop.departureDayNumber
    || stop.arrivalDayNumber < 1 || stop.arrivalDayNumber > totalDays) return stop
  return { ...stop, disembarkationDayNumber: stop.arrivalDayNumber }
}

export function disembarkationErrors(stop: Stop): Record<string, string> {
  if (!stop.isDisembarkation) return {}
  const errors: Record<string, string> = {}
  if (!Number.isInteger(stop.disembarkationDayNumber) || !stop.disembarkationDayNumber || !stop.disembarkationStartTime)
    errors.disembarkationStartTime = 'Nhập ngày và giờ bắt đầu trả khách.'
  if (!Number.isInteger(stop.disembarkationMinutes) || !stop.disembarkationMinutes || stop.disembarkationMinutes < 1)
    errors.disembarkationMinutes = 'Nhập số phút nguyên dương.'
  // Check each known relationship even while another required field is still empty.
  if (!errors.disembarkationStartTime) {
    const start = timeNumber(stop.disembarkationDayNumber!, stop.disembarkationStartTime!)
    if (stop.plannedArrivalTime && start < timeNumber(stop.arrivalDayNumber, stop.plannedArrivalTime))
      errors.disembarkationStartTime = 'Bắt đầu trả khách phải từ giờ tàu cập cảng.'
    if (!errors.disembarkationMinutes && stop.plannedDepartureTime && start + stop.disembarkationMinutes! * 60 > timeNumber(stop.departureDayNumber, stop.plannedDepartureTime))
      errors.disembarkationMinutes = 'Kết thúc trả khách vượt giờ kết thúc chuyến dự kiến.'
  }
  return errors
}

export function finalPortTourBlocker(stop: Stop) {
  if (!stop.isDisembarkation) return ''
  if (Object.keys(disembarkationErrors(stop)).length || !stop.plannedArrivalTime)
    return 'Cần nhập giờ trả khách hợp lệ trước khi thêm tour.'
  return timeNumber(stop.disembarkationDayNumber!, stop.disembarkationStartTime!)
    - timeNumber(stop.arrivalDayNumber, stop.plannedArrivalTime) < 7200
    ? 'Không đủ 2 giờ trước khi trả khách.' : ''
}

export function disembarkationEndLabel(stop: Stop) {
  if (Object.keys(disembarkationErrors(stop)).length) return 'Chưa có giờ hợp lệ'
  const seconds = timeNumber(stop.disembarkationDayNumber!, stop.disembarkationStartTime!) + stop.disembarkationMinutes! * 60
  const minute = Math.floor(seconds % 86400 / 60)
  return `Ngày ${Math.floor(seconds / 86400) + 1} ${String(Math.floor(minute / 60)).padStart(2, '0')}:${String(minute % 60).padStart(2, '0')}`
}
