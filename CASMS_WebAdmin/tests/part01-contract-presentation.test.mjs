import assert from 'node:assert/strict'
import test from 'node:test'
import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import {
  compareOperatingClock,
  formatOperatingClock,
  isOvernightWindow,
  isServiceHoursRestricted,
  sameOperatingWindows,
  serviceHoursLabel,
  validOperatingWindows,
} from '../src/features/service-packages/model/service-hours.ts'
import {
  catalogMatchesDraft,
  emptyCatalogDraft,
  serializeCatalogDraft,
} from '../src/features/service-packages/model/catalog-editor.ts'
import { ServiceHoursEditor } from '../src/features/service-packages/components/ServiceHoursEditor.tsx'
import { resolveStaffingNeedsView } from '../src/features/cruises/staffing/staffing-filter.ts'
import {
  buildProgramAgenda,
  collectProgramItemIssues,
  formatSessionCapacity,
  formatSessionPrice,
  formatSessionStaff,
  resolveProgramFilterView,
} from '../src/features/cruises/model/program-agenda.ts'

const baseServiceItem = (overrides = {}) => ({
  id: 'svc-1',
  code: 'SPA-01',
  name: 'Spa',
  description: '',
  type: 'WELLNESS',
  price: 0,
  currency: 'VND',
  capacity: null,
  defaultRequiredStaff: 1,
  status: 'ACTIVE',
  operatingWindows: [],
  operatingPeriods: null,
  ...overrides,
})

const baseServiceDraft = (overrides = {}) => ({
  ...emptyCatalogDraft,
  name: 'Spa',
  type: 'WELLNESS',
  price: '0',
  currency: 'VND',
  defaultRequiredStaff: '1',
  ...overrides,
})

test('operating windows distinguish null (legacy fallback) vs [] (unrestricted) vs configured bounds', () => {
  assert.equal(isServiceHoursRestricted(null, ['DAYTIME']), true)
  assert.equal(isServiceHoursRestricted([], ['DAYTIME']), false)
  assert.equal(isServiceHoursRestricted([{ startsAt: '09:00', endsAt: '12:00' }], null), true)
  assert.equal(serviceHoursLabel([], ['DAYTIME']), 'Không giới hạn')
  assert.equal(serviceHoursLabel(null, ['DAYTIME']), 'Ban ngày')

  assert.deepEqual(emptyCatalogDraft.operatingWindows, [])
  assert.deepEqual(serializeCatalogDraft('services', baseServiceDraft({ operatingWindows: [] })).operatingWindows, [])
  assert.equal(serializeCatalogDraft('services', baseServiceDraft({ operatingWindows: null })).operatingWindows, undefined)
})

test('overnight windows and equivalent clock formats normalize and compare accurately', () => {
  assert.equal(compareOperatingClock('08:30', '08:30:00'), 0)
  assert.equal(compareOperatingClock('08:30:00.000', '08:30'), 0)
  assert.equal(compareOperatingClock('08:30:15.500', '08:30:15.5'), 0)

  assert.equal(validOperatingWindows([{ startsAt: '08:00', endsAt: '08:00:00' }]), false)
  assert.equal(validOperatingWindows([{ startsAt: '22:00', endsAt: '02:30' }]), true)
  assert.equal(validOperatingWindows([
    { startsAt: '06:30', endsAt: '10:00' },
    { startsAt: '22:00:00', endsAt: '02:00:00' },
  ]), true)

  assert.equal(isOvernightWindow({ startsAt: '22:00', endsAt: '02:00' }), true)
  assert.equal(isOvernightWindow({ startsAt: '08:00:00', endsAt: '12:00' }), false)
  assert.equal(isOvernightWindow({ startsAt: '08:00', endsAt: '08:00:00' }), false)
  assert.equal(formatOperatingClock('08:30:00'), '08:30')
  assert.equal(formatOperatingClock('08:30:15.500'), '08:30:15.5')
  assert.equal(
    serviceHoursLabel([{ startsAt: '22:00:00', endsAt: '02:30:00' }], null),
    '22:00–02:30 (qua đêm)',
  )
  assert.equal(
    sameOperatingWindows(
      [{ startsAt: '08:30', endsAt: '12:00:00.000' }],
      [{ startsAt: '08:30:00', endsAt: '12:00' }],
    ),
    true,
  )
})

test('catalogMatchesDraft performs strict operatingWindows recovery comparison without false positives', () => {
  assert.equal(
    catalogMatchesDraft('services', baseServiceItem({ operatingWindows: [] }), baseServiceDraft({ operatingWindows: null })),
    false,
  )
  assert.equal(
    catalogMatchesDraft('services', baseServiceItem({ operatingWindows: [{ startsAt: '08:00', endsAt: '12:00' }] }), baseServiceDraft({ operatingWindows: null })),
    false,
  )
  assert.equal(
    catalogMatchesDraft('services', baseServiceItem({ operatingWindows: null }), baseServiceDraft({ operatingWindows: [] })),
    false,
  )
  assert.equal(
    catalogMatchesDraft('services', baseServiceItem({ operatingWindows: null }), baseServiceDraft({ operatingWindows: null })),
    true,
  )
  assert.equal(
    catalogMatchesDraft(
      'services',
      baseServiceItem({ operatingWindows: [{ startsAt: '08:00:00', endsAt: '12:00:00' }] }),
      baseServiceDraft({ operatingWindows: [{ startsAt: '08:00', endsAt: '12:00' }] }),
    ),
    true,
  )
})

test('ServiceHoursEditor hides keep-legacy when disallowed and disables deleting the last window', () => {
  const withoutLegacyHtml = renderToStaticMarkup(createElement(ServiceHoursEditor, {
    value: [{ startsAt: '22:00', endsAt: '02:00' }],
    periods: ['DAYTIME'],
    allowKeepExisting: false,
    onChange: () => {},
  }))
  assert.doesNotMatch(withoutLegacyHtml, /Giữ cấu hình hiện tại/)
  assert.doesNotMatch(withoutLegacyHtml, /Phạm vi giờ phục vụ|Theo khung giờ cố định/)
  assert.match(withoutLegacyHtml, /Theo khung giờ/)
  assert.match(withoutLegacyHtml, /Qua đêm/)
  assert.match(withoutLegacyHtml, /<button[^>]*aria-label="Xóa khung giờ 1"[^>]*disabled/)

  const withLegacyHtml = renderToStaticMarkup(createElement(ServiceHoursEditor, {
    value: null,
    periods: ['EVENING'],
    allowKeepExisting: true,
    onChange: () => {},
  }))
  assert.match(withLegacyHtml, /Giữ cấu hình hiện tại · Buổi tối/)
})

test('StaffingV2 shortfall filter keeps toolbar accessible and prompts return when shortfall hits 0', () => {
  const serviceNeeds = [
    { serviceId: 's1', serviceName: 'Nhà hàng', areaId: 'a1', areaName: 'Boong 1', terminalId: null, terminalName: null, requiredCount: 2, assignedUserIds: ['u1', 'u2'] },
  ]
  const areaNeeds = [
    { needId: 'n1', areaId: 'a2', areaName: 'Boong 2', positionCode: 'ONBOARD_STAFF', planRevision: 1, requiredCount: 1, assignedUserIds: ['u3'] },
  ]

  const viewFilteredAtZero = resolveStaffingNeedsView(serviceNeeds, areaNeeds, true)
  assert.equal(viewFilteredAtZero.totalRows, 2)
  assert.equal(viewFilteredAtZero.shortfallRowCount, 0)
  assert.equal(viewFilteredAtZero.visibleServiceNeeds.length, 0)
  assert.equal(viewFilteredAtZero.visibleAreaNeeds.length, 0)
  assert.equal(viewFilteredAtZero.showFilterToolbar, true)
  assert.equal(viewFilteredAtZero.allCoveredWhileFiltered, true)

  const viewAll = resolveStaffingNeedsView(serviceNeeds, areaNeeds, false)
  assert.equal(viewAll.visibleServiceNeeds.length, 1)
  assert.equal(viewAll.visibleAreaNeeds.length, 1)
  assert.equal(viewAll.allCoveredWhileFiltered, false)
})

test('CruisePrograms issue detection, filter recovery, timezone grouping, and session metrics stay exact', () => {
  const excursionIssues = collectProgramItemIssues({
    kind: 'excursions',
    itemId: 'exc-1',
    programIssues: [{
      code: 'EXCURSION_OUTSIDE_PORT_CALL',
      kind: 'EXCURSION',
      itemId: 'exc-1',
      name: 'City Tour',
      startsAt: null,
      endsAt: null,
      earliestStart: null,
      latestEnd: null,
      timeZoneId: 'Asia/Tokyo',
    }],
    completionIssues: [{
      code: 'EXCURSION_DISEMBARKATION_OVERLAP',
      kind: 'EXCURSION',
      id: 'exc-1',
      message: 'Overlap',
    }],
  })
  assert.equal(excursionIssues.hasIssue, true)
  assert.deepEqual(excursionIssues.badges.map(b => b.label), ['Ngoài thời gian ghé cảng', 'Trùng giờ trả khách'])

  const windowIssues = collectProgramItemIssues({
    kind: 'serving-windows',
    itemId: 'win-1',
    completionIssues: [{ code: 'SERVING_WINDOW_INVALID', kind: 'SERVICE_WINDOW', id: 'win-1', message: 'Invalid' }],
  })
  assert.equal(windowIssues.hasIssue, true)
  assert.equal(windowIssues.badges[0].label, 'Lịch phục vụ chưa hợp lệ')

  const resolvedFilter = resolveProgramFilterView(
    [{ name: 'Gala', location: 'Sảnh' }],
    () => false,
    'Gala',
    true,
  )
  assert.equal(resolvedFilter.showIssueFilter, true)
  assert.equal(resolvedFilter.allIssuesResolvedWhileFiltered, true)
  assert.equal(resolvedFilter.isFiltered, true)

  const agenda = buildProgramAgenda([
    { item: { id: 'a1' }, name: 'Tiệc đêm', startIso: '2026-08-01T15:00:00Z', endIso: '2026-08-01T18:30:00Z', isPortBased: false },
    { item: { id: 'p1' }, name: 'Tour Tokyo', startIso: '2026-08-02T01:00:00Z', endIso: '2026-08-02T04:00:00Z', isPortBased: true, timeZoneId: 'Asia/Tokyo' },
    { item: { id: 'p2' }, name: 'Tour thiếu múi giờ', startIso: '2026-08-02T01:00:00Z', endIso: '2026-08-02T04:00:00Z', isPortBased: true, timeZoneId: null },
    { item: { id: 'm1' }, name: 'Chưa xếp giờ', startIso: null, endIso: null, isPortBased: false },
  ])

  assert.equal(agenda[0].rows[0].timeText, '22:00 – 01:30 (qua đêm)')
  assert.equal(agenda[1].title, '02/08/2026 · Giờ cảng (Asia/Tokyo)')
  assert.equal(agenda[1].rows[0].timeText, '10:00 – 13:00')
  assert.equal(agenda[2].groupKey, 'missing-timezone')
  assert.equal(agenda[3].groupKey, 'missing-time')

  assert.equal(formatSessionCapacity(null), 'Chưa có sức chứa')
  assert.equal(formatSessionCapacity(0), '0 chỗ')
  assert.equal(formatSessionStaff(null), 'Chưa định mức nhân sự')
  assert.equal(formatSessionStaff(2), '2 nhân sự')
  assert.equal(formatSessionPrice(0, 'VND'), '0 VND')
  assert.equal(formatSessionPrice(null, 'VND'), 'Theo gói du thuyền')
})
