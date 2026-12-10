import test from 'node:test'
import assert from 'node:assert/strict'
import React from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { readFileSync } from 'node:fs'
import {
  classifyTeamOption,
  collectTeamBlockers,
  formatWorkforceBlocker,
  isTeamSelectableInContext,
  summarizeWorkforceTeams,
} from '../src/features/cruises/model/supplier-workforce.ts'
import { CrmWorkforceTeamPicker } from '../src/features/cruises/components/CrmWorkforceTeamPicker.tsx'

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
  assert.match(formatWorkforceBlocker('CABIN_CAPACITY_MISMATCH'), /sức chứa cabin/)
  assert.match(formatWorkforceBlocker('ESTIMATE_NOT_OPERATIONAL'), /ESTIMATE/)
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

test('PUX-06 CrmWorkforceTeamPicker SSR: renders read-only unavailable teams with blockers and zero select buttons when 0 eligible', () => {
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
  assert.match(html, /Có 2 đội từ máy chủ nhưng chưa có đội nào đủ điều kiện chọn/)
  assert.match(html, /Đội Tàu 125 Cabin/)
  assert.match(html, /Chuyến yêu cầu 305 cabin, trong khi đội hiện chỉ đáp ứng tối đa 125 cabin\./)
  assert.match(html, /Chuyến yêu cầu 305 cabin, trong khi đội hiện chỉ đáp ứng tối đa 200 cabin\./)
  assert.match(html, /Không đủ điều kiện chọn/)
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
  assert.match(emptyHtml, /Chưa có đội nhân lực thuê ngoài nào từ máy chủ/)
})

test('PUX-07 Finance Insurance pages wrap exactly one AdminFrame shell without modifying workspace logic', () => {
  const inboxSrc = readFileSync(new URL('../src/features/cruises/pages/FinanceInsuranceInboxPage.tsx', import.meta.url), 'utf8')
  const detailSrc = readFileSync(new URL('../src/features/cruises/pages/FinanceInsuranceDetailPage.tsx', import.meta.url), 'utf8')
  const workspaceSrc = readFileSync(new URL('../src/features/cruises/components/FinanceInsuranceWorkspace.tsx', import.meta.url), 'utf8')

  assert.equal((inboxSrc.match(/<AdminFrame\b/g) ?? []).length, 1)
  assert.equal((detailSrc.match(/<AdminFrame\b/g) ?? []).length, 1)
  assert.equal((workspaceSrc.match(/<AdminFrame\b|<AdminShell\b/g) ?? []).length, 0)
})
