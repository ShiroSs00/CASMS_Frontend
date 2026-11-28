import assert from 'node:assert/strict'
import test from 'node:test'
import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { allowedDepartureSections } from '../src/features/cruises/model/preparation.ts'
import { CruisePreparationOverview } from '../src/features/cruises/components/CruisePreparationOverview.tsx'
import { ScheduleContents } from '../src/features/cruises/components/DepartureData.tsx'
import { CruiseManagerTasks } from '../src/features/cruises/components/CruiseManagerTasks.tsx'
import { formatSessionPrice } from '../src/features/cruises/model/program-agenda.ts'

const access = (role, permissions) => ({
  roles: [role],
  has: permission => permissions.includes(permission),
  canDo: permission => permissions.includes(permission),
})

test('Part 02 tab architecture renames tabs consistently while keeping section keys and role boundaries', () => {
  const crmTabs = Object.fromEntries(
    allowedDepartureSections(
      access('CRUISE_MANAGER', ['CRUISE_READ', 'CRUISE_UPDATE_DRAFT', 'CRUISE_REGULATION_READ', 'CRUISE_PREPARATION_READ']),
    ),
  )
  assert.equal(crmTabs.overview, 'Chuẩn bị chuyến')
  assert.equal(crmTabs.schedule, 'Lịch trình')
  assert.equal(crmTabs.resources, 'Tàu và quy định')
  assert.equal(crmTabs.program, 'Chương trình')
  assert.equal(crmTabs['fare-packages'], 'Gói du thuyền')
  assert.equal(crmTabs.preparation, 'Hồ sơ xét duyệt')

  const opsTabs = Object.fromEntries(
    allowedDepartureSections(
      access('OPERATIONS_MANAGER', ['CRUISE_READ', 'CRUISE_PREPARATION_READ', 'ITINERARY_APPROVE']),
    ),
  )
  assert.equal(opsTabs.overview, 'Tổng quan')
  assert.equal(opsTabs.schedule, 'Lịch trình')
  assert.equal(opsTabs.preparation, 'Hồ sơ xét duyệt')
  assert.equal('program' in opsTabs, false)
})

test('Part 02 Object Header renders distinct statuses, ports, passengers, and drops redundant panel heading', () => {
  const html = renderToStaticMarkup(
    createElement(CruisePreparationOverview, {
      detail: {
        cruise: {
          cruiseCode: 'CR-2026',
          cruiseName: 'Vịnh Hạ Long 2N1Đ',
          cruiseType: 'MULTI_DAYS',
          status: 'PUBLISHED',
          expectedPassengerCount: 48,
          sourceTripCode: 'TR-HL',
          sourceVersionNumber: 2,
          departureDatetime: '2026-12-12T03:00:00Z',
          returnDatetime: '2026-12-13T05:00:00Z',
        },
        ship: { shipName: 'OceVie Pearl' },
        departurePort: { portName: 'Cảng Tuần Châu' },
        returnPort: { portName: 'Cảng Hạ Long' },
        itinerary: { itineraryType: 'ROUND_TRIP', status: 'OPEN_FOR_SALE' },
      },
      plan: {
        planStatus: 'APPROVED',
        readyStatus: 'READY',
        planBlockers: [],
        readyBlockers: [],
      },
      saleState: 'OPEN_FOR_SALE',
      loading: false,
      error: null,
      onRetry: () => {},
    }),
  )

  assert.doesNotMatch(html, /Thông tin chuyến khởi hành/)
  assert.match(html, /Cảng Tuần Châu/)
  assert.match(html, /Cảng Hạ Long/)
  assert.match(html, /OceVie Pearl/)
  assert.match(html, /48 khách dự kiến/)
  assert.match(html, /Đã công bố/)
  assert.match(html, /Đã phê duyệt/)
  assert.match(html, /Lịch trình đang áp dụng để mở bán/)
  assert.match(html, /Đang nhận đặt chỗ/)
  assert.match(html, /TR-HL · Phiên bản 2/)
})

test('Part 02 ScheduleContents shows chronological days, friendly timezone labels, and omits duplicate summary when embedded', () => {
  const schedule = {
    sourceVersionId: 'ver-1',
    departureDatetime: '2026-12-12T03:00:00Z',
    returnDatetime: '2026-12-12T10:00:00Z',
    days: [
      {
        dayNumber: 1,
        calendarDate: '2026-12-12',
        dayType: 'EMBARKATION_DAY',
        shipTimeZoneId: 'Asia/Ho_Chi_Minh',
        title: 'Ngày 1',
        stops: [
          {
            stopOrder: 1,
            portName: 'Cảng Tuần Châu',
            portTimeZoneId: 'Asia/Ho_Chi_Minh',
            plannedArrival: '2026-12-12T03:00:00Z',
            allAboardTime: '2026-12-12T09:00:00Z',
            plannedDeparture: '2026-12-12T10:00:00Z',
            arrivalMethod: 'BERTH',
          },
        ],
        entries: [],
      },
    ],
  }

  const embeddedHtml = renderToStaticMarkup(
    createElement(ScheduleContents, {
      schedule,
      allowActions: false,
      hideSummaryFacts: true,
    }),
  )
  assert.match(embeddedHtml, /Ngày 1/)
  assert.match(embeddedHtml, /Chặng 1 · Cảng Tuần Châu/)
  assert.match(embeddedHtml, /Giờ Việt Nam \(UTC\+7\)/)
  assert.doesNotMatch(embeddedHtml, /<dt>Khởi hành<\/dt>/)

  const previewHtml = renderToStaticMarkup(
    createElement(ScheduleContents, {
      schedule,
      preview: true,
      allowActions: false,
    }),
  )
  assert.match(previewHtml, /<dt>Bắt đầu dự kiến<\/dt>/)
})

test('Part 02 CruiseManagerTasks renders single unified dossier task row with unmet blockers and next action', () => {
  const html = renderToStaticMarkup(
    createElement(CruiseManagerTasks, {
      plan: {
        data: {
          planStatus: 'DRAFT',
          planBlockers: ['BOOKING_WINDOW_REQUIRED', 'SALE_TERMS_REQUIRED'],
          readyBlockers: [],
        },
        loading: false,
        error: null,
        retry: () => {},
      },
      canOpenDossier: true,
      onSection: () => {},
    }),
  )
  assert.match(html, /Hồ sơ xét duyệt chuyến/)
  assert.match(html, /Còn 2 điều kiện cần hoàn thiện trước khi nộp hồ sơ/)
  assert.match(html, /Hoàn thiện &amp; nộp hồ sơ/)
  assert.equal(formatSessionPrice(null, 'VND'), 'Chưa có giá riêng')
})
