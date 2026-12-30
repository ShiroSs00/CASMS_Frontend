import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import {
  autoFormatVnDate,
  autoFormatVnDateTime,
  buildCalendarMonthGrid,
  normalizeFlexibleVnDateDisplay,
  normalizeFlexibleVnDateTimeDisplay,
} from '../src/shared/lib/clean-core-date-input.ts'
import {
  deriveAccountInitials,
  formatDeckCodeOrFallback,
  formatDeckLabelVi,
} from '../src/shared/lib/clean-core-labels.ts'
import { mapCleanCoreHttpMessage } from '../src/shared/api/clean-core-errors.ts'
import {
  formatPosDeviceTypeVi,
  formatShipModelCodeVi,
  formatShipSpeedSourceLabel,
} from '../src/features/fleet-clean-core/fleet-api.ts'
import { formatMaintenanceBlockerStatusVi } from '../src/features/fleet-clean-core/fleet-stage2-helpers.ts'
import { formatCatalogBlockerStatusVi } from '../src/features/catalog-clean-core/catalog-stage3-helpers.ts'
import {
  evaluateTemplateStopTimingsInline,
  normalizeFlexibleClockHm,
  parseFlexibleClockToOffset,
} from '../src/features/planning-clean-core/planning-integrity.ts'
import { CRUISE_STATUS_LABELS } from '../src/features/planning-clean-core/planning-api.ts'
import { formatSettlementLineDescriptionVi } from '../src/features/finance-clean-core/finance-ops-logic.ts'
import {
  formatCruiseStatusLabel,
  formatVnShortDate,
  formatVnShortDateTime,
} from '../src/features/dashboard-clean-core/dashboard-format.ts'

test('AUD-03 & AUD-04: flexible 24h clock normalization and inline template stop timing validation', () => {
  assert.equal(normalizeFlexibleClockHm('8:30'), '08:30')
  assert.equal(normalizeFlexibleClockHm('9:5'), '09:05')
  assert.equal(normalizeFlexibleClockHm('0830'), '08:30')
  assert.equal(normalizeFlexibleClockHm('830'), '08:30')
  assert.equal(normalizeFlexibleClockHm('8'), '08:00')
  assert.equal(normalizeFlexibleClockHm('23:59'), '23:59')
  assert.equal(normalizeFlexibleClockHm('24:00'), null)
  assert.equal(normalizeFlexibleClockHm('08:60'), null)
  assert.equal(normalizeFlexibleClockHm(''), null)

  // Day 2 8:30 -> 1440 + 510 = 1950 (never falls back to 1440)
  assert.equal(parseFlexibleClockToOffset(2, '8:30'), 1950)
  assert.equal(parseFlexibleClockToOffset(2, 'invalid'), null)

  const evaluated = evaluateTemplateStopTimingsInline([
    { arrivalDay: 1, arrivalTime: '12:00', departureDay: 1, departureTime: '00:00' },
    { arrivalDay: 1, arrivalTime: '10:00', departureDay: 2, departureTime: '8:30' },
    { arrivalDay: 2, arrivalTime: '08:30', departureDay: 2, departureTime: '10:00' },
  ])
  assert.equal(evaluated[0].hasError, true)
  assert.match(evaluated[0].departureError ?? '', /lớn hơn hoặc bằng mốc đến/)
  assert.equal(evaluated[1].departureOffset, 1950)
  assert.equal(evaluated[1].hasError, false)
  // Stop #3 arrives at exact same offset as stop #2 departs -> flagged inline
  assert.equal(evaluated[2].hasError, true)
  assert.match(evaluated[2].arrivalError ?? '', /điểm dừng #2/)
})

test('AUD-05 & AUD-06: flexible Vietnamese date/datetime auto-formatting & calendar grid', () => {
  assert.equal(autoFormatVnDate('5/'), '05/')
  assert.equal(autoFormatVnDate('05/3/'), '05/03/')
  assert.equal(autoFormatVnDate('28122026'), '28/12/2026')
  assert.equal(normalizeFlexibleVnDateDisplay('5/3/2027'), '05/03/2027')
  assert.equal(normalizeFlexibleVnDateDisplay('2027-3-5'), '05/03/2027')
  assert.equal(normalizeFlexibleVnDateDisplay('31/02/2027'), null)

  assert.equal(autoFormatVnDateTime('05/03/2027 8:'), '05/03/2027 08:')
  assert.equal(autoFormatVnDateTime('120120270930'), '12/01/2027 09:30')
  assert.equal(normalizeFlexibleVnDateTimeDisplay('5/3/2027 8:30'), '05/03/2027 08:30')
  assert.equal(normalizeFlexibleVnDateTimeDisplay('5/3/2027 8:5'), '05/03/2027 08:05')
  assert.equal(normalizeFlexibleVnDateTimeDisplay('5/3/2027 25:00'), null)

  const febLeap = buildCalendarMonthGrid(2028, 2)
  assert.equal(febLeap.length % 7, 0)
  assert.equal(febLeap.filter(c => c.inCurrentMonth).length, 29)
  assert.ok(febLeap.some(c => c.iso === '2028-02-29' && c.inCurrentMonth))

  const dateInputSrc = readFileSync(new URL('../src/shared/ui/CleanCoreDateInput.tsx', import.meta.url), 'utf8')
  const dateTimeInputSrc = readFileSync(new URL('../src/shared/ui/CleanCoreDateTimeInput.tsx', import.meta.url), 'utf8')
  assert.match(dateInputSrc, /createPortal/)
  assert.match(dateInputSrc, /closest\('dialog'\)/)
  assert.match(dateTimeInputSrc, /createPortal/)
  assert.match(dateTimeInputSrc, /Giờ VN \(24h\)/)
})

test('AUD-10, AUD-02, AUD-08, AUD-14: Overlay close alignment, AdminUI header/table guards, and Fleet detail overflow menu', () => {
  const adminOverlayCss = readFileSync(new URL('../src/shared/ui/Overlay.module.css', import.meta.url), 'utf8')
  const bookingOverlayCss = readFileSync(new URL('../../CASMS_WebBooking/src/shared/ui/Overlay.module.css', import.meta.url), 'utf8')
  assert.match(adminOverlayCss, /\.close\s*\{[^}]*display:\s*inline-flex[^}]*align-items:\s*center[^}]*justify-content:\s*center/)
  assert.match(bookingOverlayCss, /\.close\s*\{[^}]*display:\s*inline-flex[^}]*align-items:\s*center[^}]*justify-content:\s*center/)

  const adminUiCss = readFileSync(new URL('../src/shared/ui/AdminUI.module.css', import.meta.url), 'utf8')
  assert.match(adminUiCss, /\.table thead th\s*\{[^}]*overflow-wrap:\s*normal/)
  assert.match(adminUiCss, /@media\(max-width:960px\)[\s\S]*\.headerCopy\s*\{\s*flex:0 0 auto/)

  const shipsSrc = readFileSync(new URL('../src/features/fleet-clean-core/ShipsWorkspacePage.tsx', import.meta.url), 'utf8')
  assert.match(shipsSrc, /label="Quản trị tàu"/)
  assert.match(shipsSrc, /await refreshDevicesOnly\(selectedShip\.id\)/)
  assert.doesNotMatch(shipsSrc, /Số serial/)

  const placementsSrc = readFileSync(new URL('../src/features/fleet-clean-core/OnboardPlacementsPage.tsx', import.meta.url), 'utf8')
  assert.match(placementsSrc, /Trạng thái & đủ điều kiện/)
})

test('AUD-12 & AUD-13: Ports create form operational fields and CabinTypes duplicate 409 clarity', () => {
  const portsSrc = readFileSync(new URL('../src/features/fleet-clean-core/PortsPage.tsx', import.meta.url), 'utf8')
  assert.match(portsSrc, /id="create-port-kind"/)
  assert.match(portsSrc, /id="create-port-lat"/)
  assert.match(portsSrc, /id="create-port-lng"/)
  assert.match(portsSrc, /if \(needsDetailPatch\)/)

  assert.equal(
    mapCleanCoreHttpMessage(409, 'fleet', 'CABIN_TYPE_CODE_EXISTS'),
    'Mã hạng phòng này đã tồn tại trong danh mục. Vui lòng chọn mã khác.',
  )
  const cabinTypesSrc = readFileSync(new URL('../src/features/fleet-clean-core/CabinTypesPage.tsx', import.meta.url), 'utf8')
  assert.match(cabinTypesSrc, /Mã hạng phòng này đã tồn tại trong danh mục/)
  assert.doesNotMatch(cabinTypesSrc, /Tự nhập mã khác/)
})

test('AUD-15 & AUD-16: Deck/Model code sanitization and Vietnamese localization of speed/POS/cost labels', () => {
  assert.equal(formatDeckLabelVi(null, 'D04_SPIRIT'), 'Boong Spirit (Tầng 4)')
  assert.equal(formatDeckCodeOrFallback('D04_SPIRIT'), 'Boong Spirit (Tầng 4)')
  assert.equal(formatDeckLabelVi(null, 'BHAYA_SOUL_DECK_02_UPPER'), 'Boong trên (Tầng 2)')
  assert.equal(formatDeckLabelVi(null, 'BHAYA_SOUL_DECK_04_SPIRIT'), 'Boong Spirit (Tầng 4)')
  assert.equal(formatShipModelCodeVi('BHAYA_SOUL'), 'Bhaya Soul')
  assert.equal(formatShipModelCodeVi('OCV-01'), 'OCV-01')

  assert.equal(
    formatShipSpeedSourceLabel('Engineering reference assumption; not certified'),
    'Thông số kỹ thuật tham chiếu (chưa chứng nhận đăng kiểm)',
  )
  assert.equal(
    formatShipSpeedSourceLabel('Scenario standard sea state'),
    'Điều kiện mặt biển tiêu chuẩn theo kịch bản',
  )
  assert.equal(formatPosDeviceTypeVi('TABLET_POS', 'Tablet POS'), 'Máy tính bảng POS')
  assert.equal(formatPosDeviceTypeVi('HANDHELD_POS', 'Handheld POS'), 'Máy POS cầm tay')
  assert.equal(formatPosDeviceTypeVi('CUSTOM_NEW', 'Tablet POS'), 'Máy tính bảng POS')

  assert.equal(formatSettlementLineDescriptionVi('estimated'), 'Dự toán')
  assert.equal(formatSettlementLineDescriptionVi('Estimated port fee'), 'Dự toán port fee')
  assert.equal(formatSettlementLineDescriptionVi('Fuel allocation (estimated)'), 'Fuel allocation (dự toán)')
})

test('AUD-17 & AUD-18: Unified IN_PROGRESS label, consistent dd/MM slash dates, avatar initials, VND non-breaking space, and supplier shore tab guard', () => {
  assert.equal(CRUISE_STATUS_LABELS.IN_PROGRESS, 'Đang vận hành')
  assert.equal(formatCruiseStatusLabel('IN_PROGRESS'), 'Đang vận hành')
  assert.equal(formatCatalogBlockerStatusVi('IN_PROGRESS'), 'Đang vận hành')
  assert.equal(formatMaintenanceBlockerStatusVi('IN_PROGRESS'), 'Đang vận hành')

  // Short date & datetime always use "/" (never Chromium "30-12" hyphen)
  const shortDate = formatVnShortDate('2026-12-30T08:30:00Z')
  const shortDt = formatVnShortDateTime('2026-12-30T08:30:00Z')
  assert.equal(shortDate, '30/12')
  assert.equal(shortDt, '15:30 30/12')
  assert.equal(shortDt.includes('-'), false)

  const financeSrc = readFileSync(new URL('../src/features/finance-clean-core/FinanceOperationsPage.tsx', import.meta.url), 'utf8')
  assert.match(financeSrc, /\\u00A0₫/)

  const supplierPortalSrc = readFileSync(new URL('../src/features/catalog-clean-core/SupplierPortalPage.tsx', import.meta.url), 'utf8')
  assert.doesNotMatch(supplierPortalSrc, /số người dương/)
  assert.match(supplierPortalSrc, /!ownCaps\.includes\('SHORE_ACTIVITY'\)/)

  assert.equal(deriveAccountInitials('fin-01'), 'FI')
  assert.equal(deriveAccountInitials('st-01'), 'ST')
  assert.equal(deriveAccountInitials('ops-01'), 'OP')
  assert.equal(deriveAccountInitials('sup-s01'), 'SU')
  assert.equal(deriveAccountInitials('minh.nguyen'), 'MN')
  assert.equal(deriveAccountInitials(''), 'NV')

  const shellSrc = readFileSync(new URL('../src/features/auth/clean-core/CleanCoreShell.tsx', import.meta.url), 'utf8')
  assert.match(shellSrc, /deriveAccountInitials/)

  const accountCss = readFileSync(new URL('../src/features/auth/components/AdminAccountActions.module.css', import.meta.url), 'utf8')
  assert.match(accountCss, /max-width:\s*30ch/)
})
