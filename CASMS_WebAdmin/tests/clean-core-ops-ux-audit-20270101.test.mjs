import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { dirname, resolve } from 'node:path'

import {
  clearCleanCoreSession,
  setCleanCoreAccessToken,
} from '../src/shared/api/clean-core-session.ts'
import {
  assignCruiseManager,
  formatWeatherProviderSourceVi,
  listCruiseAssignments,
} from '../src/features/planning-clean-core/planning-api.ts'
import { getCleanCoreNavGroups } from '../src/features/auth/clean-core/clean-core-nav.ts'

const HERE = dirname(fileURLToPath(import.meta.url))
const readSrc = rel => readFileSync(resolve(HERE, '..', 'src', rel), 'utf8')

function jsonResponse(body, status = 200) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'content-type': 'application/json' },
  })
}

test('OPS UX Audit Item 1: Ports destinations panel stays sticky on desktop and highlights active port row', () => {
  const portsTsx = readSrc('features/fleet-clean-core/PortsPage.tsx')
  const fleetCss = readSrc('features/fleet-clean-core/FleetWorkspace.module.css')

  assert.match(portsTsx, /className=\{styles\.stickySidePanel\}/)
  assert.match(portsTsx, /selectedTableRow/)
  assert.match(fleetCss, /\.stickySidePanel\s*\{[\s\S]*?position:\s*sticky;[\s\S]*?top:\s*var\(--workspace-sticky-top/)
  assert.match(fleetCss, /@media\s*\(max-width:\s*1024px\)[\s\S]*?\.stickySidePanel\s*\{[\s\S]*?position:\s*static;/)
})

test('OPS UX Audit Item 2: Staff directory clarifies purpose and links directly to assignment workspaces', () => {
  const opsNav = getCleanCoreNavGroups('OPERATIONS_MANAGER').flatMap(g => g.items)
  const cmNav = getCleanCoreNavGroups('CRUISE_MANAGER').flatMap(g => g.items)
  assert.equal(opsNav.find(i => i.to === '/assignments/candidates')?.label, 'Danh bạ nhân sự')
  assert.equal(cmNav.find(i => i.to === '/assignments/candidates')?.label, 'Danh bạ nhân sự')

  const pageSrc = readSrc('features/assignments/AssignmentCandidatesPage.tsx')
  const pickerSrc = readSrc('features/assignments/AssignmentCandidatePicker.tsx')

  assert.doesNotMatch(pageSrc, /Chọn tại đây chỉ để tra cứu/)
  assert.match(pageSrc, /Danh bạ nhân sự sẵn sàng phân công/)
  assert.match(pageSrc, /renderRowAction=/)
  assert.match(pageSrc, /\/ops\/cruises/)
  assert.match(pageSrc, /\/ops\/fleet/)
  assert.match(pickerSrc, /currentAssignedUserId\?: string \| null/)
  assert.match(pickerSrc, /Đang phụ trách/)
})

test('OPS UX Audit Item 3: Route leg create modal uses wide dialog and aligned 2/3-column form grids', () => {
  const routeLegsSrc = readSrc('features/planning-clean-core/RouteLegsPage.tsx')
  const css = readSrc('features/planning-clean-core/PlanningWorkspace.module.css')

  assert.match(routeLegsSrc, /title="Thêm chặng di chuyển"[\s\S]*?\bwide\b/)
  assert.match(routeLegsSrc, /styles\.formGrid2/)
  assert.match(routeLegsSrc, /styles\.formGrid3/)
  assert.match(routeLegsSrc, /styles\.inlineControlRow/)
  assert.match(css, /\.formGrid2\s*\{[\s\S]*?repeat\(2,\s*minmax\(0,\s*1fr\)\)/)
  assert.match(css, /\.formGrid3\s*\{[\s\S]*?repeat\(3,\s*minmax\(0,\s*1fr\)\)/)
})

test('OPS UX Audit Items 4, 5, 6: Templates stays read-only for OPS and removes minute-offset clutter', () => {
  const tplSrc = readSrc('features/planning-clean-core/TemplatesPage.tsx')

  // Item 5: no raw minute offset toggle or "(0 phút)" / "Sau giờ khởi hành:" hints
  assert.doesNotMatch(tplSrc, /showRawOffsets/)
  assert.doesNotMatch(tplSrc, /Hiện mốc phút quy đổi chi tiết/)
  assert.doesNotMatch(tplSrc, /Sau giờ khởi hành:/)
  assert.match(tplSrc, /Ngày \$\{day\} · \$\{String\(hours\)\.padStart\(2, '0'\)\}:\$\{String\(minutes\)\.padStart\(2, '0'\)\}/)

  // Items 4 & 6: every mutation modal and handler is gated by canManageTemplates (CM-only)
  assert.match(tplSrc, /const canManageTemplates = basePath === '\/cm\/templates'/)
  assert.match(tplSrc, /canManageTemplates && modal === 'create-template'/)
  assert.match(tplSrc, /canManageTemplates && modal === 'edit-template'/)
  assert.match(tplSrc, /canManageTemplates && modal === 'create-version'/)
  assert.match(tplSrc, /canManageTemplates && retireTemplateConfirmOpen/)
  assert.match(tplSrc, /canManageTemplates && retireVersionTarget/)
})

test('OPS UX Audit Item 7: Weather bulletins & alerts use severity badges and dedicated detail modals', () => {
  const wxSrc = readSrc('features/planning-clean-core/WeatherMonitoringPage.tsx')

  assert.match(wxSrc, /function severityBadgeMeta/)
  assert.match(wxSrc, /Ổn định \/ Tốt/)
  assert.match(wxSrc, /Chi tiết bản tin khí tượng chính thức/)
  assert.match(wxSrc, /Chi tiết cảnh báo thời tiết/)
  assert.match(wxSrc, /setDetailBulletin\(b\)/)
  assert.match(wxSrc, /setDetailAlert\(al\)/)
  assert.match(wxSrc, /formatWeatherRegionVi/)
})

test('OPS UX Audit Item 8: Readiness alerts collapse into interactive pill toggle buttons by default', () => {
  const reviewSrc = readSrc('features/planning-clean-core/StudioReviewTab.tsx')
  const css = readSrc('features/planning-clean-core/PlanningWorkspace.module.css')

  assert.match(reviewSrc, /useState<'inspection' \| 'weather' \| 'blockers' \| 'attention' \| null>\(null\)/)
  assert.match(reviewSrc, /styles\.alertToggleBar/)
  assert.match(reviewSrc, /aria-expanded=\{openAlertPanel === 'inspection'\}/)
  assert.match(reviewSrc, /aria-expanded=\{openAlertPanel === 'weather'\}/)
  assert.match(css, /\.alertToggleBar\s*\{/)
  assert.match(css, /\.alertToggleBtn\s*\{/)
})

test('OPS UX Audit Item 9: OPS plan approval lands on Overview first and guides step-by-step review to Approval', () => {
  const studioSrc = readSrc('features/planning-clean-core/CruiseStudioPage.tsx')
  const reviewSrc = readSrc('features/planning-clean-core/StudioReviewTab.tsx')

  assert.match(studioSrc, /const defaultSection: StudioSectionKey = actorMode === 'ops' \? 'overview'/)
  assert.match(studioSrc, /const OPS_REVIEW_STEPS/)
  assert.match(studioSrc, /Trình tự rà soát và phê duyệt kế hoạch/)
  assert.match(studioSrc, /Lộ trình rà soát từng phần trước khi phê duyệt/)
  assert.match(studioSrc, /Bắt đầu xem từng phần →/)
  assert.match(studioSrc, /Hoàn tất xem → Phê duyệt & mở bán/)
  assert.match(studioSrc, /visitedSections=\{actorMode === 'ops' \? activeVisitedSections : undefined\}/)
  assert.match(reviewSrc, /Tiến độ rà soát hồ sơ trong phiên này/)
})

test('OPS UX Audit Item 10: Cruise assignments decode managerUsername and display active manager cards clearly', async () => {
  const cruiseId = '11111111-1111-4111-8111-111111111111'
  const userId = '22222222-2222-4222-8222-222222222222'
  setCleanCoreAccessToken('test-ops-token')
  try {
    const listed = await listCruiseAssignments({
      cruiseId,
      fetchImpl: async () => jsonResponse([
        {
          id: '33333333-3333-4333-8333-333333333333',
          cruiseId,
          managerUserId: userId,
          managerUsername: 'cm-01',
          assignmentType: 'CRUISE_MANAGER',
          assignedBy: '44444444-4444-4444-8444-444444444444',
          assignedAt: '2026-12-31T13:22:00Z',
          active: true,
        },
      ]),
    })
    assert.equal(listed.length, 1)
    assert.equal(listed[0].managerUsername, 'cm-01')

    const assigned = await assignCruiseManager({
      cruiseId,
      managerUserId: userId,
      assignmentType: 'STAFF_MANAGER',
      revision: 4,
      fetchImpl: async () => jsonResponse({
        id: '55555555-5555-4555-8555-555555555555',
        cruiseId,
        managerUserId: userId,
        managerUsername: 'staff-01',
        assignmentType: 'STAFF_MANAGER',
        assignedBy: '44444444-4444-4444-8444-444444444444',
        assignedAt: '2027-01-01T06:00:00Z',
        active: true,
      }),
    })
    assert.equal(assigned.managerUsername, 'staff-01')
  } finally {
    clearCleanCoreSession()
  }

  const resSrc = readSrc('features/planning-clean-core/StudioResourcesTab.tsx')
  assert.match(resSrc, /aria-label="Nhân sự đang quản lý chuyến"/)
  assert.match(resSrc, /slot\.assignment\.managerUsername/)
  assert.match(resSrc, /currentAssignedUserId:/)
  assert.match(resSrc, /Đang chọn: \{selectedOpsCandidate\.username\}/)
})

test('OPS UX Audit Item 11: Weather reference details collapse behind a modal trigger with localized source names', () => {
  assert.equal(formatWeatherProviderSourceVi('OPEN_METEO_MARINE_FORECAST'), 'Dự báo hàng hải Open-Meteo')
  assert.equal(formatWeatherProviderSourceVi('OPEN_METEO_WEATHER_FORECAST'), 'Dự báo khí tượng Open-Meteo')
  assert.equal(formatWeatherProviderSourceVi('OFFICIAL_BULLETIN'), 'Bản tin khí tượng chính thức')
  assert.equal(formatWeatherProviderSourceVi('MANUAL_INGESTION'), 'Bản tin nhập thủ công')
  assert.equal(formatWeatherProviderSourceVi(null), '—')

  const resSrc = readSrc('features/planning-clean-core/StudioResourcesTab.tsx')
  assert.match(resSrc, /Xem dữ liệu chi tiết \(\{weatherRefs\.length\}\)/)
  assert.match(resSrc, /openWeatherDetailModal &&/)
  assert.match(resSrc, /formatWeatherProviderSourceVi\(wx\.providerSource\)/)
})
