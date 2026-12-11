import type { Stop } from './plan'
import { timeNumber } from './plan'

/** Candidate days use the existing arrival/start/duration/end contract, in the port's local clock. */
export function disembarkationDayChoices(stop: Stop, totalDays: number): number[] {
  if (!stop.isDisembarkation || !Number.isInteger(stop.arrivalDayNumber) || !Number.isInteger(stop.departureDayNumber)) return []
  const days: number[] = []
  for (let day = Math.max(1, stop.arrivalDayNumber); day <= Math.min(totalDays, stop.departureDayNumber); day++) {
    if (stop.disembarkationStartTime) {
      const start = timeNumber(day, stop.disembarkationStartTime)
      if (!Number.isFinite(start)) continue
      if (stop.plannedArrivalTime && start < timeNumber(stop.arrivalDayNumber, stop.plannedArrivalTime)) continue
      if (stop.plannedDepartureTime) {
        const end = timeNumber(stop.departureDayNumber, stop.plannedDepartureTime)
        if (start >= end) continue
        if (Number.isInteger(stop.disembarkationMinutes) && stop.disembarkationMinutes! > 0 && start + stop.disembarkationMinutes! * 60 > end) continue
      }
    }
    days.push(day)
  }
  return days
}

/** Derive only the sole permitted day; never replace an explicit choice requiring recovery. */
export function withKnownDisembarkationDay(stop: Stop, totalDays: number): Stop {
  if (!stop.isDisembarkation || stop.disembarkationDayNumber != null) return stop
  const choices = disembarkationDayChoices(stop, totalDays)
  return choices.length === 1 ? { ...stop, disembarkationDayNumber: choices[0] } : stop
}

export function disembarkationErrors(stop: Stop): Record<string, string> {
  if (!stop.isDisembarkation) return {}
  const errors: Record<string, string> = {}
  if (!Number.isInteger(stop.disembarkationDayNumber) || !stop.disembarkationDayNumber || !stop.disembarkationStartTime
    || !Number.isFinite(timeNumber(stop.disembarkationDayNumber, stop.disembarkationStartTime)))
    errors.disembarkationStartTime = 'Nhập ngày và giờ bắt đầu trả khách.'
  if (!Number.isInteger(stop.disembarkationMinutes) || !stop.disembarkationMinutes || stop.disembarkationMinutes < 1)
    errors.disembarkationMinutes = 'Nhập số phút nguyên dương.'
  // Check each known relationship even while another required field is still empty.
  if (!errors.disembarkationStartTime) {
    const start = timeNumber(stop.disembarkationDayNumber!, stop.disembarkationStartTime!)
    if (stop.plannedArrivalTime && start < timeNumber(stop.arrivalDayNumber, stop.plannedArrivalTime))
      errors.disembarkationStartTime = 'Bắt đầu trả khách phải từ giờ tàu cập cảng.'
    if (stop.plannedDepartureTime && start >= timeNumber(stop.departureDayNumber, stop.plannedDepartureTime))
      errors.disembarkationStartTime = 'Bắt đầu trả khách phải trước giờ kết thúc chuyến dự kiến.'
    if (!errors.disembarkationMinutes && stop.plannedDepartureTime && start + stop.disembarkationMinutes! * 60 > timeNumber(stop.departureDayNumber, stop.plannedDepartureTime))
      errors.disembarkationMinutes = 'Kết thúc trả khách vượt giờ kết thúc chuyến dự kiến.'
  }
  return errors
}

export function finalPortTourBlocker(stop: Stop) {
  if (!stop.isDisembarkation) return ''
  if (Object.keys(disembarkationErrors(stop)).length || !stop.plannedArrivalTime)
    return 'Cần nhập giờ trả khách hợp lệ trước khi thêm tour.'
  if (!stop.plannedDepartureTime) return 'Nhập giờ kết thúc chuyến dự kiến trước khi thêm tour.'
  return timeNumber(stop.disembarkationDayNumber!, stop.disembarkationStartTime!)
    - timeNumber(stop.arrivalDayNumber, stop.plannedArrivalTime) < 7200
    ? 'Không đủ 2 giờ trước khi trả khách.' : ''
}

export function disembarkationEndLabel(stop: Stop) {
  // A computed value is still useful when the schedule is ineligible. Keep the
  // boundary error beside the input instead of hiding the result of its arithmetic.
  if (!Number.isInteger(stop.disembarkationDayNumber) || !stop.disembarkationDayNumber || !stop.disembarkationStartTime
    || !Number.isInteger(stop.disembarkationMinutes) || !stop.disembarkationMinutes || stop.disembarkationMinutes < 1) return 'Chưa có giờ hợp lệ'
  const seconds = timeNumber(stop.disembarkationDayNumber!, stop.disembarkationStartTime!) + stop.disembarkationMinutes! * 60
  if (!Number.isFinite(seconds)) return 'Chưa có giờ hợp lệ'
  const remDay = seconds % 86400
  const hour = Math.floor(remDay / 3600)
  const minute = Math.floor((remDay % 3600) / 60)
  const sec = remDay % 60
  const base = `Ngày ${Math.floor(seconds / 86400) + 1} ${String(hour).padStart(2, '0')}:${String(minute).padStart(2, '0')}`
  return sec > 0 ? `${base}:${String(Math.round(sec)).padStart(2, '0')}` : base
}
