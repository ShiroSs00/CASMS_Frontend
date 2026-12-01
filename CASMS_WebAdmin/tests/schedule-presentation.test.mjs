import assert from 'node:assert/strict'
import test from 'node:test'
import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { ScheduleContents } from '../src/features/cruises/components/DepartureData.tsx'

const day = (dayNumber, extra = {}) => ({ dayNumber, calendarDate: `2026-11-${25 + dayNumber}`, shipTimeZoneId: 'Asia/Ho_Chi_Minh', title: `Hành trình ngày ${dayNumber}`, dayType: 'PORT_DAY', stops: [], entries: [], ...extra })
const stop = (extra = {}) => ({ portName: 'Cảng quốc tế có tên dài để kiểm tra nội dung thực tế', portTimeZoneId: 'Asia/Singapore', stopOrder: 1, plannedArrival: '2026-11-26T01:00:00Z', allAboardTime: '2026-11-26T02:30:00Z', plannedDeparture: '2026-11-26T03:00:00Z', arrivalMethod: 'BERTH', ...extra })
const entry = (extra = {}) => ({ title: 'Tham quan di sản', kind: 'SHORE_EXCURSION', plannedStartTime: '2026-11-26T01:15:00Z', plannedEndTime: '2026-11-26T02:15:00Z', stopOrder: 1, meetingPoint: 'Sảnh đón khách', notes: 'Mang giấy tờ cần thiết', locationText: 'Cầu cảng', ...extra })
const render = (days, props = {}) => renderToStaticMarkup(createElement(ScheduleContents, { schedule: { days, departureDatetime: '2026-11-26T00:00:00Z', returnDatetime: '2026-11-28T04:00:00Z' }, allowActions: false, ...props }))

test('whole-journey review exposes every day and all rich content without opening a day', () => {
  const html = render([
    day(1, { stops: [stop(), stop({ stopOrder: 2, portName: 'Cảng thứ hai', plannedDeparture: '2026-11-27T01:00:00Z', arrivalMethod: 'ANCHOR_TENDER', tenderTransferMinutes: 20, visits: [{ visitId: 'visit', destinationName: 'Bảo tàng biển' }] })], entries: [entry()], description: 'Đón khách và tham quan hai cảng.' }),
    day(2, { dayType: 'SEA_DAY' }),
    day(3, { entries: [entry({ title: 'Chương trình ngày cuối', kind: 'ONBOARD_ACTIVITY', stopOrder: null, timeZoneId: 'Asia/Ho_Chi_Minh' })] }),
  ])
  for (const content of ['Ngày 1', 'Ngày 2', 'Ngày 3', 'Cảng thứ hai', 'Bảo tàng biển', 'Trung chuyển 20 phút', 'Sảnh đón khách', 'Mang giấy tờ cần thiết', 'Chương trình ngày cuối', 'Đón khách và tham quan hai cảng.']) assert.ok(html.includes(content), content)
  assert.doesNotMatch(html, /<details|<summary/)
  assert.ok(html.includes('09:00'), 'arrival retains Singapore local time')
  assert.ok(html.includes('09:00 27/11/26'), 'next-day departure retains its date')
  assert.ok(html.includes('Ngày trên biển · Chưa có chương trình trong lịch.'))
})

test('missing port, time and timezone stay visible without invented defaults', () => {
  const html = render([day(1, { stops: [stop({ portName: null, portTimeZoneId: null, plannedArrival: null, allAboardTime: null, arrivalMethod: null })] }), day(2)])
  for (const text of ['Chưa có tên cảng', 'Chưa xác định múi giờ', 'Chưa xác định hình thức cập cảng', 'Chưa có lịch ghé cảng hoặc chương trình cho ngày này.']) assert.ok(html.includes(text), text)
  assert.doesNotMatch(html, /Ngày trên biển ·/)
})

test('long journeys are not truncated and the existing selected-day editor remains scoped', () => {
  const days = Array.from({ length: 14 }, (_, i) => day(i + 1))
  assert.equal((render(days).match(/aria-label="Ngày \d+"/g) ?? []).length, 14)
  const selected = render(days, { selectedDay: 8 })
  assert.ok(selected.includes('Hành trình ngày 8'))
  assert.ok(!selected.includes('Hành trình ngày 1'))
})
