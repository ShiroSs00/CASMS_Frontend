import test from 'node:test'
import assert from 'node:assert/strict'
import React from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { readFileSync } from 'node:fs'
import {
  classifyTeamOption,
  collectTeamBlockers,
  formatWorkforceBlocker,
  groupWorkforceRolesByDepartment,
  isTeamSelectableInContext,
  resolveRequirementLifecycle,
  roleLabel,
  summarizeWorkforceTeams,
} from '../src/features/cruises/model/supplier-workforce.ts'
import { CrmWorkforceTeamPicker } from '../src/features/cruises/components/CrmWorkforceTeamPicker.tsx'
import { WorkforceRequirementEvidence } from '../src/features/suppliers/operations/components/WorkforceRequirementEvidence.tsx'

function makeTeam(overrides = {}) {
  return {
    teamId: 'team-1',
    teamCode: 'TM-01',
    teamName: 'Đội Vận Hành A',
    teamType: 'SHIP_CREW',
    revision: 1,
    supplierId: 'sup-1',
    supplierName: 'Nhà cung ứng Biển Đông',
    offeringId: 'off-1',
    pricingUnit: 'TEAM_TRIP',
    unitCostVnd: 15000000,
    currency: 'VND',
    costComponent: 'SHIP_CREW',
    status: 'ACTIVE',
    plannedHeadcount: 10,
    actualRosterCount: 10,
    roleCounts: { CAPTAIN: 1, SHIP_CREW: 9 },
    minPassengers: 50,
    maxPassengers: 400,
    maxCabins: 200,
    minTripDays: 1,
    maxTripDays: 5,
    trafficScope: 'DOMESTIC',
    billableDays: 2,
    billableQuantity: 1,
    estimatedTotalCostVnd: 15000000,
    members: [],
    selectable: false,
    blockers: [],
    planningReady: false,
    operationalReady: false,
    dataOrigin: 'OPERATIONAL',
    planningBlockers: [],
    operationalBlockers: [],
    ...overrides,
  }
}

test('PUX-06 formatWorkforceBlocker: translates capacity mismatch with exact backend numbers', () => {
  assert.equal(
    formatWorkforceBlocker('CABIN_CAPACITY_MISMATCH:required=305,max=200'),
    'Chuyến yêu cầu 305 cabin, trong khi đội hiện chỉ đáp ứng tối đa 200 cabin.',
  )
  assert.equal(
    formatWorkforceBlocker('PASSENGER_CAPACITY_EXCEEDED:required=500,available=250'),
    'Chuyến yêu cầu phục vụ 500 khách, trong khi đội hiện chỉ đáp ứng tối đa 250 khách.',
  )
  assert.equal(
    formatWorkforceBlocker('TRIP_DAYS_OUT_OF_RANGE:actual=2,allowed=5..5'),
    'Chuyến kéo dài 2 ngày, trong khi đội chỉ áp dụng cho chuyến 5 ngày.',
  )
  assert.equal(
    formatWorkforceBlocker('TRIP_DAYS_OUT_OF_RANGE:actual=2,allowed=3..7'),
    'Chuyến kéo dài 2 ngày, nằm ngoài phạm vi áp dụng của đội (3–7 ngày).',
  )
  assert.match(formatWorkforceBlocker('CABIN_CAPACITY_MISMATCH'), /sức chứa cabin/)
  assert.match(formatWorkforceBlocker('ESTIMATE_NOT_OPERATIONAL'), /dự toán/)
  assert.doesNotMatch(formatWorkforceBlocker('ESTIMATE_NOT_OPERATIONAL'), /\bESTIMATE\b/)
})

test('PUX-06 summarizeWorkforceTeams & eligibility guards: separates genuine empty, 0-eligible-out-of-N, and eligible teams', () => {
  const empty = summarizeWorkforceTeams([], new Set(), false)
  assert.equal(empty.totalCount, 0)
  assert.equal(empty.eligibleCount, 0)
  assert.equal(empty.unavailableTeams.length, 0)

  const blockedCabin = makeTeam({
    teamId: 't-blocked',
    maxCabins: 200,
    operationalReady: false,
    planningReady: false,
    operationalBlockers: ['CABIN_CAPACITY_MISMATCH:required=305,max=200'],
  })
  const eligibleOp = makeTeam({
    teamId: 't-op',
    teamName: 'Đội Đủ Điều Kiện',
    maxCabins: 350,
    selectable: true,
    operationalReady: true,
    planningReady: true,
  })
  const planningOnly = makeTeam({
    teamId: 't-plan',
    teamName: 'Đội Dự Toán',
    dataOrigin: 'ESTIMATE',
    operationalReady: false,
    planningReady: true,
    operationalBlockers: ['ESTIMATE_NOT_OPERATIONAL'],
  })

  // Eligibility helpers unchanged
  assert.equal(classifyTeamOption(blockedCabin), 'BLOCKED')
  assert.equal(isTeamSelectableInContext(blockedCabin, true), false)
  assert.equal(isTeamSelectableInContext(planningOnly, false), false)
  assert.equal(isTeamSelectableInContext(planningOnly, true), true)
  assert.equal(collectTeamBlockers(blockedCabin, false)[0], 'CABIN_CAPACITY_MISMATCH:required=305,max=200')

  const opSummary = summarizeWorkforceTeams([blockedCabin, eligibleOp, planningOnly], new Set(), false)
  assert.equal(opSummary.totalCount, 3)
  assert.equal(opSummary.eligibleCount, 1)
  assert.equal(opSummary.operationalEligibleCount, 1)
  assert.equal(opSummary.unavailableTeams.length, 2)
  assert.ok(opSummary.topBlockers.length >= 1)

  const planSummary = summarizeWorkforceTeams([blockedCabin, eligibleOp, planningOnly], new Set(), true)
  assert.equal(planSummary.eligibleCount, 2)
  assert.equal(planSummary.planningEligibleCount, 1)
  assert.equal(planSummary.unavailableTeams.length, 1)
})

test('PUX-06 / UX-GLOBAL CrmWorkforceTeamPicker SSR: hides unavailable teams and renders concise neutral empty state with zero select buttons when 0 eligible', () => {
  const unavailable = [
    makeTeam({
      teamId: 't-1',
      teamName: 'Đội Tàu 125 Cabin',
      maxCabins: 125,
      operationalBlockers: ['CABIN_CAPACITY_MISMATCH:required=305,max=125'],
    }),
    makeTeam({
      teamId: 't-2',
      teamName: 'Đội Tàu 200 Cabin',
      maxCabins: 200,
      operationalBlockers: ['CABIN_CAPACITY_MISMATCH:required=305,max=200'],
    }),
  ]
  const html = renderToStaticMarkup(
    React.createElement(CrmWorkforceTeamPicker, {
      cruiseId: 'cruise-1',
      teams: unavailable,
      offerings: [],
      assignments: [],
      editable: true,
      allowPlanningContext: false,
      refreshing: false,
      onMutated: () => {},
    }),
  )
  assert.match(html, /Chưa có đội nhân lực phù hợp với chuyến này\./)
  assert.match(html, /Kiểm tra lại định biên nhân lực đã duyệt/)
  assert.doesNotMatch(html, /Đội Tàu 125 Cabin/)
  assert.doesNotMatch(html, /Đội Tàu 200 Cabin/)
  assert.doesNotMatch(html, /Không đủ điều kiện chọn/)
  assert.doesNotMatch(html, /Đội chưa đủ điều kiện chọn/)
  assert.doesNotMatch(html, /Số nhóm nguyên nhân chặn/)
  assert.doesNotMatch(html, /Phân công đội nhân sự/)
  assert.doesNotMatch(html, /Chọn đội để lập dự toán/)

  const emptyHtml = renderToStaticMarkup(
    React.createElement(CrmWorkforceTeamPicker, {
      cruiseId: 'cruise-1',
      teams: [],
      offerings: [],
      assignments: [],
      editable: true,
      allowPlanningContext: false,
      refreshing: false,
      onMutated: () => {},
    }),
  )
  assert.match(emptyHtml, /Chưa có đội nhân lực phù hợp với chuyến này\./)
})

test('PUX-07 Finance Insurance pages wrap exactly one AdminFrame shell without modifying workspace logic', () => {
  const inboxSrc = readFileSync(new URL('../src/features/cruises/pages/FinanceInsuranceInboxPage.tsx', import.meta.url), 'utf8')
  const detailSrc = readFileSync(new URL('../src/features/cruises/pages/FinanceInsuranceDetailPage.tsx', import.meta.url), 'utf8')
  const workspaceSrc = readFileSync(new URL('../src/features/cruises/components/FinanceInsuranceWorkspace.tsx', import.meta.url), 'utf8')

  assert.equal((inboxSrc.match(/<AdminFrame\b/g) ?? []).length, 1)
  assert.equal((detailSrc.match(/<AdminFrame\b/g) ?? []).length, 1)
  assert.equal((workspaceSrc.match(/<AdminFrame\b|<AdminShell\b/g) ?? []).length, 0)
})

test('PUX-06 Additional: canonical role dictionary translates all live enums and groups by department with subtotals & total', () => {
  const liveCr0007Roles = {
    CAPTAIN: 1,
    DECK_OFFICER: 2,
    DECK_RATING: 4,
    ENGINE_OFFICER: 2,
    ENGINE_RATING: 2,
    SAFETY_STAFF: 1,
    HOUSEKEEPING_SUPERVISOR: 1,
    HOUSEKEEPING: 4,
    LAUNDRY: 1,
  }

  for (const code of Object.keys(liveCr0007Roles)) {
    const label = roleLabel(code)
    assert.notEqual(label, code, `Raw enum leaked for ${code}`)
    assert.doesNotMatch(label, /^[A-Z0-9_]+$/)
  }

  const breakdown = groupWorkforceRolesByDepartment(liveCr0007Roles)
  assert.equal(breakdown.totalHeadcount, 18)
  assert.equal(breakdown.roleCount, 9)
  assert.deepEqual(
    breakdown.groups.map(g => [g.id, g.subtotal]),
    [
      ['deck', 7],
      ['engine', 4],
      ['safety', 1],
      ['hospitality', 6],
    ],
  )

  const opsHtml = renderToStaticMarkup(
    React.createElement(WorkforceRequirementEvidence, {
      roles: liveCr0007Roles,
      credentials: {},
    }),
  )
  assert.match(opsHtml, /Tổng nhân lực: 18 người/)
  assert.match(opsHtml, /Boong &amp; Điều khiển tàu/)
  assert.match(opsHtml, /Kỹ thuật &amp; Máy tàu/)
  assert.match(opsHtml, /An toàn &amp; Y tế/)
  assert.match(opsHtml, /Buồng phòng &amp; Phục vụ khách/)
  assert.match(opsHtml, /Thủy thủ boong/)
  assert.match(opsHtml, /Sĩ quan máy/)
  assert.match(opsHtml, /Thợ máy/)
  assert.match(opsHtml, /Nhân viên an toàn/)
  assert.match(opsHtml, /Nhân viên giặt là/)
  assert.doesNotMatch(opsHtml, /DECK_RATING|ENGINE_RATING|ENGINE_OFFICER|SAFETY_STAFF|LAUNDRY/)
})

test('PUX-06 Additional: distinguishes ESTIMATE, DRAFT, and APPROVED staffing requirements with immediate validity warnings', () => {
  const estimate = resolveRequirementLifecycle({ operationalReady: false, planningReady: true, dataOrigin: 'ESTIMATE' })
  assert.equal(estimate.kind, 'ESTIMATE')
  assert.equal(estimate.badgeTone, 'warning')
  assert.ok(estimate.validityTitle)
  assert.match(estimate.validityTitle, /dự toán ngân sách/i)
  assert.doesNotMatch(estimate.badgeLabel, /^Đã duyệt/)

  const draft = resolveRequirementLifecycle({ status: 'DRAFT' })
  assert.equal(draft.kind, 'DRAFT')
  assert.equal(draft.badgeTone, 'warning')
  assert.ok(draft.validityTitle)
  assert.match(draft.validityTitle, /bản nháp/i)

  const approved = resolveRequirementLifecycle({ status: 'APPROVED', operationalReady: true })
  assert.equal(approved.kind, 'APPROVED')
  assert.equal(approved.badgeTone, 'success')
  assert.equal(approved.validityTitle, null)
})

test('PUX-06 Additional: blocker summary separates unique blocked teams from distinct reasons and drops contradictory TEAM_STATUS_ACTIVE', () => {
  const activeTeamBlocked = makeTeam({
    teamId: 't-active-1',
    status: 'ACTIVE',
    dataOrigin: 'OPERATIONAL',
    operationalReady: false,
    planningReady: false,
    operationalBlockers: ['CABIN_CAPACITY_MISMATCH:required=305,max=125', 'OFFERING_OR_CONTRACT_NOT_ACTIVE'],
    planningBlockers: ['TEAM_STATUS_ACTIVE'],
  })
  const estimateTeamBlocked = makeTeam({
    teamId: 't-est-1',
    status: 'ESTIMATE',
    dataOrigin: 'ESTIMATE',
    operationalReady: false,
    planningReady: false,
    operationalBlockers: ['TEAM_STATUS_ESTIMATE'],
    planningBlockers: ['CABIN_CAPACITY_MISMATCH:required=305,max=125'],
  })

  const activeBlockers = collectTeamBlockers(activeTeamBlocked, true)
  assert.ok(!activeBlockers.includes('TEAM_STATUS_ACTIVE'))
  assert.deepEqual(activeBlockers, ['CABIN_CAPACITY_MISMATCH:required=305,max=125', 'OFFERING_OR_CONTRACT_NOT_ACTIVE'])

  const summary = summarizeWorkforceTeams([activeTeamBlocked, estimateTeamBlocked], new Set(), true)
  assert.equal(summary.blockedTeamCount, 2)
  assert.equal(summary.distinctBlockerCount, 2)
  assert.equal(summary.topBlockers[0].count, 2)
  assert.equal(summary.topBlockers[1].count, 1)
})
