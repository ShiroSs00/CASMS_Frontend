import test from 'node:test'
import assert from 'node:assert/strict'
import {
  buildCreateCruisePreviewKey,
  detectAvailabilityCapacityContradiction,
  evaluateCreateCruiseEligibility,
  getActiveReturnedPlanEvent,
  mapReadinessCheckStatusVi,
  mapReadinessIssueToAction,
  matchesVietnameseSearch,
  normalizeVietnameseSearchText,
} from '../src/features/planning-clean-core/planning-integrity.ts'

test('U301 CAP01..CAP15: detectAvailabilityCapacityContradiction enforces BE invariants without fabricating capacity', () => {
  // CAP01: Consistent Deluxe (12*2=24) + Suite (8*2=16) = 40, op=40, feasible=40
  assert.deepEqual(
    detectAvailabilityCapacityContradiction({
      available: true,
      shipOperatingCapacity: 40,
      availableCabinCapacity: 40,
      feasibleGuestUpperBound: 40,
      cabinBreakdown: [{ availableCapacity: 24 }, { availableCapacity: 16 }],
    }),
    { contradictory: false, reason: null, breakdownSum: 40 },
  )

  // CAP03 & CAP04: Cabin capacity (32) < ship operating capacity (40) due to maintenance -> feasible=32 valid
  assert.deepEqual(
    detectAvailabilityCapacityContradiction({
      available: true,
      shipOperatingCapacity: 40,
      availableCabinCapacity: 32,
      feasibleGuestUpperBound: 32,
      cabinBreakdown: [{ availableCapacity: 20 }, { availableCapacity: 12 }],
    }),
    { contradictory: false, reason: null, breakdownSum: 32 },
  )

  // CAP06: Available cabin capacity = 0 -> consistent (not contradictory, blocked by feasible < 1)
  assert.deepEqual(
    detectAvailabilityCapacityContradiction({
      available: true,
      shipOperatingCapacity: 40,
      availableCabinCapacity: 0,
      feasibleGuestUpperBound: 0,
      cabinBreakdown: [{ availableCapacity: 0 }],
    }),
    { contradictory: false, reason: null, breakdownSum: 0 },
  )

  // CAP07 & CAP08: Null availableCabinCapacity or missing feasibleGuestUpperBound -> flagged
  assert.equal(
    detectAvailabilityCapacityContradiction({
      available: true,
      shipOperatingCapacity: 40,
      availableCabinCapacity: null,
      feasibleGuestUpperBound: 40,
      cabinBreakdown: [{ availableCapacity: 40 }],
    }).contradictory,
    true,
  )
  assert.equal(
    detectAvailabilityCapacityContradiction({
      available: true,
      shipOperatingCapacity: 40,
      availableCabinCapacity: 40,
      feasibleGuestUpperBound: null,
      cabinBreakdown: [{ availableCapacity: 40 }],
    }).contradictory,
    true,
  )

  // CAP09: Contradictory breakdown (Deluxe 24 != aggregate 40) -> MUST be detected & block submission
  const cap09 = detectAvailabilityCapacityContradiction({
    available: true,
    shipOperatingCapacity: 40,
    availableCabinCapacity: 40,
    feasibleGuestUpperBound: 40,
    cabinBreakdown: [{ availableCapacity: 24 }],
  })
  assert.equal(cap09.contradictory, true)
  assert.equal(cap09.breakdownSum, 24)

  // CAP11 & Contradiction blocks evaluateCreateCruiseEligibility
  const sel = {
    templateId: 'tpl-1',
    templateVersionId: 'ver-1',
    shipId: 'ship-1',
    departureIso: '2027-04-01T09:00:00+07:00',
    scopeCountry: 'VN',
  }
  const eligContradiction = evaluateCreateCruiseEligibility({
    ...sel,
    hasValidActiveVersion: true,
    preview: {
      templateId: 'tpl-1',
      templateVersionId: 'ver-1',
      shipId: 'ship-1',
      departureAt: '2027-04-01T09:00:00+07:00',
      computedReturnAt: '2027-04-03T09:00:00+07:00',
      durationDays: 3,
      durationNights: 2,
      overallStatus: 'FEASIBLE',
      stops: [],
      legs: [],
      issues: [],
    },
    previewSelectionKey: buildCreateCruisePreviewKey(sel),
    availabilityError: null,
    selectedAvailability: {
      shipId: 'ship-1',
      available: true,
      shipOperatingCapacity: 40,
      availableCabinCapacity: 40,
      feasibleGuestUpperBound: 40,
      cabinBreakdown: [{ availableCapacity: 24 }],
      unavailabilityReasons: [],
    },
    code: 'OV-CAP09',
    title: 'Chuyến kiểm tra mâu thuẫn sức chứa',
    maxPassengersRaw: '30',
    saleOpenIso: '2027-02-01T09:00:00+07:00',
    saleCloseIso: '2027-03-25T09:00:00+07:00',
    creating: false,
  })
  assert.equal(eligContradiction.canSubmit, false)
  assert.ok(eligContradiction.blockingReasons.some(r => r.includes('không nhất quán')))
})

test('U303: normalizeVietnameseSearchText handles Vietnamese diacritics, Đ/đ, case, whitespace, and special code chars', () => {
  assert.equal(normalizeVietnameseSearchText('  Hạ Long — Đặc Biệt 100%  '), 'ha long — dac biet 100%')
  assert.equal(matchesVietnameseSearch('Hạ Long Xuân Sang 2027', 'Ha Long'), true)
  assert.equal(matchesVietnameseSearch('Hạ Long Xuân Sang 2027', 'hạ long'), true)
  assert.equal(matchesVietnameseSearch('Hạ Long Xuân Sang 2027', 'HẠ LONG'), true)
  assert.equal(matchesVietnameseSearch('Chuyến Đặc Biệt 100% Hạ Long 247', 'Dac Biet 100%'), true)
  assert.equal(matchesVietnameseSearch('Chuyến Đặc Biệt 100% Hạ Long 247', 'Đặc Biệt'), true)
  assert.equal(matchesVietnameseSearch('Khung Đặc Biệt Đà Nẵng - Phú Quốc 5N4Đ', 'da nang - phu quoc'), true)
  assert.equal(matchesVietnameseSearch('OV_SPEC_247', '  OV_SPEC_247  '), true)
  assert.equal(matchesVietnameseSearch('OV-HL-2027-01', 'OV-HL-2027-01'), true)
  assert.equal(matchesVietnameseSearch('OV-HL-2027-01', 'OV_SPEC_247'), false)
})

test('U312..U314: Readiness presentation labels and role-safe blocker-to-action mapping', () => {
  assert.equal(mapReadinessCheckStatusVi('PASS').label, 'Đã đáp ứng')
  assert.equal(mapReadinessCheckStatusVi('BLOCKED').label, 'Cần bổ sung')
  assert.equal(mapReadinessCheckStatusVi('WARNING').label, 'Cần kiểm tra')
  assert.equal(mapReadinessCheckStatusVi('UNKNOWN').label, 'Chưa xác định')

  // CM on DRAFT can act on pricing-economics
  const cmPrice = mapReadinessIssueToAction('CABIN_AND_PRICING', 'cm', 'DRAFT')
  assert.equal(cmPrice.section, 'pricing-economics')
  assert.equal(cmPrice.canAct, true)
  assert.equal(cmPrice.actionLabel, 'Thiết lập giá & dự toán')

  // ASM on DRAFT does NOT get edit CTA for pricing-economics (coordination note instead!)
  const asmPrice = mapReadinessIssueToAction('CABIN_AND_PRICING', 'asm', 'DRAFT')
  assert.equal(asmPrice.canAct, false)
  assert.ok(asmPrice.coordinationNote?.includes('Quản lý chuyến'))

  // ASM on DRAFT gets edit CTA for program & packages
  const asmProg = mapReadinessIssueToAction('PROGRAM_OFFERING', 'asm', 'DRAFT')
  assert.equal(asmProg.section, 'program')
  assert.equal(asmProg.canAct, true)
  assert.equal(asmProg.actionLabel, 'Bổ sung chương trình')

  // Unknown issue falls back safely to review
  const unknown = mapReadinessIssueToAction('UNKNOWN_NEW_CODE', 'ops', 'PENDING_APPROVAL')
  assert.equal(unknown.section, 'review')
  assert.equal(unknown.canAct, true)
})

test('U315: Returned plan banner clears after resubmission (PENDING_APPROVAL) or approval (APPROVED)', () => {
  const ev = {
    id: 'rev-1',
    cruiseId: 'c-1',
    decision: 'RETURNED',
    actorUserId: 'ops-1',
    reviewedRevision: 1,
    reason: 'Cần bổ sung giá hạng Suite\nVà rà soát giờ rời Cát Bà.',
    createdAt: '2026-12-22T03:00:00Z',
  }
  assert.ok(getActiveReturnedPlanEvent({ status: 'DRAFT', latestReviewEvent: ev }))
  assert.equal(getActiveReturnedPlanEvent({ status: 'PENDING_APPROVAL', latestReviewEvent: ev }), null)
  assert.equal(getActiveReturnedPlanEvent({ status: 'APPROVED', latestReviewEvent: ev }), null)
})
