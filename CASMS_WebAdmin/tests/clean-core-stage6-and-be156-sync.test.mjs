import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'

import { mapCleanCoreHttpMessage, parseCleanCoreHttpError } from '../src/shared/api/clean-core-errors.ts'
import {
  clearCleanCoreSession,
  setCleanCoreAccessToken,
} from '../src/shared/api/clean-core-session.ts'
import { decodeAdminUserSummary } from '../src/features/admin-users/admin-users-api.ts'
import {
  decodePort,
  listPorts,
} from '../src/features/fleet-clean-core/fleet-api.ts'
import {
  decodeSupplierProfile,
  listSuppliers,
} from '../src/features/catalog-clean-core/catalog-api.ts'
import {
  assignCruiseTeamsBatch,
  decodeCruiseCost,
  mergeCruiseCostsWithVerification,
  patchCruiseOffering,
  patchOfferingWindow,
  previewOfferingWindow,
} from '../src/features/planning-clean-core/planning-api.ts'
import {
  decodeCostRow,
  decodeSettlement,
  listBankTransactions,
  listFinanceCosts,
  listFinanceSettlements,
} from '../src/features/finance-clean-core/finance-ops-api.ts'
import {
  formatCostHistoryActionVi,
  formatFinanceDateTimeVi,
} from '../src/features/finance-clean-core/finance-ops-logic.ts'
import {
  createWeatherBulletin,
  formatWeatherAlertStatusVi,
  formatWeatherHazardTypeVi,
  formatWeatherPriorityVi,
  isWeatherAlertActionable,
  sanitizeWeatherTextVi,
} from '../src/features/planning-clean-core/weather-monitoring-api.ts'
import {
  decodeActualStopEvent,
  sanitizeOpsNarrativeVi,
} from '../src/features/planning-clean-core/trip-operations-api.ts'

const PORT_ID = '85000000-0000-4000-8000-000000000001'
const SUP_ID = '10000000-0000-4000-8000-000000000001'
const CRUISE_ID = '30000000-0000-4000-8000-000000000001'
const COST_ID = '40000000-0000-4000-8000-000000000001'
const SETTLE_ID = '50000000-0000-4000-8000-000000000001'

function mockJsonFetch(body, captured) {
  return async (input, init) => {
    const url = typeof input === 'string' ? input : input.url
    captured.push({ url, body: init?.body ? JSON.parse(String(init.body)) : null })
    return new Response(JSON.stringify(body), {
      status: 200,
      headers: { 'content-type': 'application/json' },
    })
  }
}

test('SYNC-01: all 13 BE PR #156 structured error codes map to clean Vietnamese copy without leaking raw codes', () => {
  const codes = [
    'INVALID_ITINERARY_SNAPSHOT',
    'TEMPLATE_CODE_EXISTS',
    'EXTERNAL_EVENT_ID_REQUIRED',
    'ISSUER_REQUIRED',
    'HAZARD_TYPE_REQUIRED',
    'OFFICIAL_SEVERITY_REQUIRED',
    'TITLE_REQUIRED',
    'EFFECTIVE_FROM_REQUIRED',
    'EXPIRES_AT_REQUIRED',
    'INVALID_BULLETIN_WINDOW',
    'INVALID_PORT_STATUS',
    'INVALID_SUPPLIER_KIND',
    'INVALID_SUPPLIER_STATUS',
  ]
  const generic400 = mapCleanCoreHttpMessage(400, 'default')
  for (const code of codes) {
    const status = code === 'TEMPLATE_CODE_EXISTS' ? 409 : 400
    const msg = mapCleanCoreHttpMessage(status, 'default', code)
    assert.ok(msg.length > 10, `Expected readable Vietnamese message for ${code}`)
    assert.notEqual(msg, generic400, `Code ${code} must not fall back to generic 400 message`)
    assert.ok(!msg.includes(code), `Message for ${code} must not leak raw error code`)
  }
})

test('SYNC-04 (BUG-BE-05): decodePort decodes all 6 PR #156 fields and preserves backward compatibility; listPorts forwards ?status=', async () => {
  const minimal = decodePort({
    id: PORT_ID,
    code: 'VN-HLG',
    name: 'Cảng Hạ Long',
    countryCode: 'VN',
  })
  assert.deepEqual(minimal, {
    id: PORT_ID,
    code: 'VN-HLG',
    name: 'Cảng Hạ Long',
    countryCode: 'VN',
  })

  const full = decodePort({
    id: PORT_ID,
    code: 'VN-HLG',
    name: 'Cảng Hạ Long',
    countryCode: 'VN',
    status: 'ACTIVE',
    pointKind: 'ANCHORAGE',
    shoreAccessConfirmed: true,
    hasCoordinates: true,
    latitude: 20.9101,
    longitude: 107.0448,
  })
  assert.equal(full.status, 'ACTIVE')
  assert.equal(full.pointKind, 'ANCHORAGE')
  assert.equal(full.shoreAccessConfirmed, true)
  assert.equal(full.hasCoordinates, true)
  assert.equal(full.latitude, 20.9101)
  assert.equal(full.longitude, 107.0448)

  const captured = []
  setCleanCoreAccessToken('stage6-test-token')
  try {
    await listPorts({
      q: 'Ha Long',
      status: 'RETIRED',
      page: 0,
      size: 20,
      fetchImpl: mockJsonFetch({ items: [], total: 0, page: 0, size: 20 }, captured),
    })
    assert.equal(captured.length, 1)
    assert.match(captured[0].url, /status=RETIRED/)
    assert.match(captured[0].url, /q=Ha\+Long|q=Ha%20Long/)
  } finally {
    clearCleanCoreSession()
  }
})

test('SYNC-07 (BE-OPT-04 + BE-G6-01 resolved in PR #157-158): decodeSupplierProfile reads pending counts and listSuppliers forwards SERVICE_ACTIVITY & CREW', async () => {
  const sup = decodeSupplierProfile({
    id: SUP_ID,
    code: 'SUP-HL',
    name: 'Đối tác Hạ Long',
    kind: 'SERVICE_ACTIVITY',
    status: 'ACTIVE',
    revision: 3,
    capabilities: ['ONBOARD_SERVICE'],
    pending_contract_count: 2,
    pending_rate_count: 5,
  })
  assert.equal(sup.pendingContractCount, 2)
  assert.equal(sup.pendingRateCount, 5)

  const legacySup = decodeSupplierProfile({
    id: SUP_ID,
    code: 'SUP-OLD',
    name: 'Đối tác cũ',
    kind: 'CREW',
    status: 'DRAFT',
    revision: 0,
    capabilities: [],
  })
  assert.equal(legacySup.pendingContractCount, undefined)
  assert.equal(legacySup.pendingRateCount, undefined)

  const captured = []
  setCleanCoreAccessToken('stage6-test-token')
  try {
    await listSuppliers({
      status: 'ACTIVE',
      kind: 'CREW',
      fetchImpl: mockJsonFetch({ items: [], total: 0, page: 0, size: 20 }, captured),
    })
    assert.match(captured[0].url, /status=ACTIVE/)
    assert.match(captured[0].url, /kind=CREW/)

    // BE-G6-01 fixed in PR #157-158 (839592bf): forward kind=SERVICE_ACTIVITY directly server-side
    await listSuppliers({
      status: 'ACTIVE',
      kind: 'SERVICE_ACTIVITY',
      fetchImpl: mockJsonFetch({ items: [], total: 0, page: 0, size: 20 }, captured),
    })
    assert.match(captured[1].url, /status=ACTIVE/)
    assert.match(captured[1].url, /kind=SERVICE_ACTIVITY/)
  } finally {
    clearCleanCoreSession()
  }
})

test('SYNC-06 (BE-OPT-02/03/05): finance decoders read cruiseTitle, cruiseCode, supplierName and forward cruiseId server-side', async () => {
  const cost = decodeCostRow({
    id: COST_ID,
    cruiseId: CRUISE_ID,
    cruiseCode: 'OV-2701-0211',
    cruiseTitle: 'Vịnh Ngọc 3N2Đ',
    costGroup: 'OPERATION',
    costType: 'FUEL',
    description: 'Nhiên liệu hành trình',
    estimatedVnd: 15000000,
    actualVnd: 14800000,
    verificationStatus: 'SUBMITTED',
    evidenceRef: 'HD-2026-0098',
    revision: 2,
  })
  assert.equal(cost.cruiseCode, 'OV-2701-0211')
  assert.equal(cost.cruiseTitle, 'Vịnh Ngọc 3N2Đ')

  const settlement = decodeSettlement({
    id: SETTLE_ID,
    settlementCode: 'STL-2026-001',
    cruiseId: CRUISE_ID,
    cruiseCode: 'OV-2701-0211',
    supplierId: SUP_ID,
    supplierName: 'Nhà hàng Vịnh Ngọc',
    settlementType: 'COMMERCIAL',
    status: 'READY_FOR_REVIEW',
    paymentProgressStatus: 'UNPAID',
    grossAmountVnd: 10000000,
    commissionAmountVnd: 1000000,
    payableAmountVnd: 9000000,
    adjustmentAmountVnd: 0,
    approvedAmountVnd: 9000000,
    paidAmountVnd: 0,
    outstandingAmountVnd: 9000000,
    revision: 1,
    lines: [],
    payments: [],
  })
  assert.equal(settlement.cruiseCode, 'OV-2701-0211')
  assert.equal(settlement.supplierName, 'Nhà hàng Vịnh Ngọc')

  const captured = []
  setCleanCoreAccessToken('stage6-test-token')
  try {
    await listFinanceCosts({
      cruiseId: CRUISE_ID,
      verificationStatus: 'SUBMITTED',
      fetchImpl: mockJsonFetch([], captured),
    })
    await listFinanceSettlements({
      cruiseId: CRUISE_ID,
      status: 'READY_FOR_REVIEW',
      fetchImpl: mockJsonFetch([], captured),
    })
    assert.match(captured[0].url, new RegExp(`cruiseId=${CRUISE_ID}`))
    assert.match(captured[1].url, new RegExp(`cruiseId=${CRUISE_ID}`))
  } finally {
    clearCleanCoreSession()
  }
})

test('SYNC-03 & GĐ6-P0-02/03/05: optional bulletin summary, P01-P07 weather & ops sanitizers, and midnight 00:xx formatting', async () => {
  const captured = []
  setCleanCoreAccessToken('stage6-test-token')
  try {
    await createWeatherBulletin({
      externalEventId: 'NCHMF-2026-09',
      issuer: 'Trung tâm Dự báo KTTV Quốc gia',
      hazardType: 'FOG',
      officialSeverity: 'WATCH',
      affectedPortIds: [],
      title: 'Cảnh giác sương mù dày đặc Vịnh Bắc Bộ',
      summary: null,
      regionCode: null,
      sourceReference: null,
      issuedAt: '2026-12-30T05:00:00Z',
      effectiveFrom: '2026-12-30T06:00:00Z',
      expiresAt: '2026-12-31T06:00:00Z',
      fetchImpl: mockJsonFetch({
        id: '60000000-0000-4000-8000-000000000001',
        externalEventId: 'NCHMF-2026-09',
        bulletinVersion: 1,
        issuer: 'Trung tâm Dự báo KTTV Quốc gia',
        hazardType: 'FOG',
        officialSeverity: 'WATCH',
        affectedPortIds: [],
        title: 'Cảnh giác sương mù dày đặc Vịnh Bắc Bộ',
        summary: 'Cảnh giác sương mù dày đặc Vịnh Bắc Bộ',
        effectiveFrom: '2026-12-30T06:00:00Z',
        expiresAt: '2026-12-31T06:00:00Z',
        status: 'UNMAPPED_REGION_REQUIRES_OPS_MAPPING',
        impactedCruiseAlertCount: 0,
      }, captured),
    })
    assert.equal(captured[0].body.summary, null)
    assert.equal(captured[0].body.regionCode, null)
    assert.equal(captured[0].body.sourceReference, null)
  } finally {
    clearCleanCoreSession()
  }

  // Weather sanitizer strips internal BE tags & raw enum prefixes
  const cleanedReason = sanitizeWeatherTextVi(
    '[BẢN TIN CHÍNH THỨC - NCHMF v1] Bão số 5 (Nguồn: CV-12; ghi nhận thủ công MANUAL_INGESTION). [RETRACTED: Bão tan]',
  )
  assert.ok(!cleanedReason.includes('MANUAL_INGESTION'))
  assert.ok(!cleanedReason.includes('[RETRACTED'))
  assert.ok(cleanedReason.includes('nhập thủ công'))
  assert.ok(cleanedReason.includes('(Đã thu hồi: Bão tan)'))

  const cleanedConflict = sanitizeWeatherTextVi(
    'SHIP_MAINTENANCE_CONFLICT: Tàu có 1 lịch bảo trì trùng khung giờ đề xuất.',
  )
  assert.ok(!cleanedConflict.includes('SHIP_MAINTENANCE_CONFLICT'))
  assert.ok(cleanedConflict.includes('Trùng lịch bảo trì tàu'))

  const cleanedHistory = sanitizeWeatherTextVi('RESCHEDULE_CONSIDERED: Đề xuất lùi 6 giờ chờ sóng giảm')
  assert.ok(!cleanedHistory.includes('RESCHEDULE_CONSIDERED'))
  assert.ok(cleanedHistory.includes('Cân nhắc dời lịch khởi hành'))

  // Ops narrative sanitizer replaces OPS / ASM/Staff Manager abbreviations
  const cleanedOps = sanitizeOpsNarrativeVi(
    'Dự kiến kết thúc chuyến vượt mốc kết thúc đã duyệt 45 phút — cần chuyển OPS xem xét.',
  )
  assert.ok(!/\bOPS\b/.test(cleanedOps))
  assert.ok(cleanedOps.includes('Quản lý vận hành'))

  const cleanedImpact = sanitizeOpsNarrativeVi('Cần ASM/Staff Manager rà soát khung giờ dịch vụ.')
  assert.ok(!/ASM\/Staff Manager/i.test(cleanedImpact))
  assert.ok(cleanedImpact.includes('Quản lý dịch vụ và nhân sự chuyến'))

  // Finance midnight VN formatting never produces 24:xx
  assert.equal(formatFinanceDateTimeVi('2026-12-20T17:05:00Z'), '21/12/2026 00:05')
  assert.equal(formatFinanceDateTimeVi('2026-12-20T17:00:00Z'), '21/12/2026 00:00')
})

test('AUDIT-GD6-R2: V41 weather statuses/hazards/priorities, P01-P07 advisory sanitizer, bank cruiseId & ACTUAL_SUBMITTED', async () => {
  // GĐ6-R2-P0-01: Actionable vs terminal V41 alert statuses + INFO priority
  assert.equal(isWeatherAlertActionable('OPEN'), true)
  assert.equal(isWeatherAlertActionable('REVIEW_REQUIRED'), true)
  assert.equal(isWeatherAlertActionable('ACKNOWLEDGED'), true)
  assert.equal(isWeatherAlertActionable('RESOLVED'), false)
  assert.equal(isWeatherAlertActionable('RETRACTED'), false)
  assert.equal(isWeatherAlertActionable('SUPERSEDED'), false)
  assert.equal(isWeatherAlertActionable('EXPIRED'), false)

  assert.equal(formatWeatherAlertStatusVi('REVIEW_REQUIRED'), 'Cần rà soát lại')
  assert.equal(formatWeatherAlertStatusVi('RETRACTED'), 'Đã thu hồi')
  assert.equal(formatWeatherPriorityVi('INFO'), 'Thông tin dữ liệu')

  // Verify WeatherMonitoringPage no longer offers dead DB value REVIEWED
  const wxSource = readFileSync(
    resolve(process.cwd(), 'src/features/planning-clean-core/WeatherMonitoringPage.tsx'),
    'utf8',
  )
  assert.ok(!wxSource.includes('value="REVIEWED"'), 'Must not render non-existent V41 alert_status REVIEWED')
  assert.ok(wxSource.includes('value="REVIEW_REQUIRED"'), 'Must render V41 alert_status REVIEW_REQUIRED')
  assert.ok(wxSource.includes('value="INFO"'), 'Must render priority filter INFO')

  // GĐ6-R2-P0-02: All 5 automated model forecast hazard codes map to distinct Vietnamese labels
  for (const code of [
    'MODEL_THUNDERSTORM_INDICATED',
    'MODEL_HIGH_WAVE_INDICATED',
    'MODEL_STRONG_WIND_INDICATED',
    'MODEL_HEAVY_PRECIPITATION_INDICATED',
    'FORECAST_DATA_GAP',
  ]) {
    const label = formatWeatherHazardTypeVi(code)
    assert.notEqual(label, 'Cảnh báo thời tiết', `Model hazard ${code} must not fall back to generic label`)
  }

  // GĐ6-R2-P0-03: Sanitize BE reschedule advisories & screenSlot raw technical strings
  const cleanedDraftAdv = sanitizeWeatherTextVi(
    'Chuyến đang ở trạng thái DRAFT: sử dụng quy trình cập nhật lịch trình chuẩn (PUT /api/cruises/{id}/itinerary) với If-Match/revision và quy trình phê duyệt chuẩn.',
  )
  assert.ok(!cleanedDraftAdv.includes('PUT /api/'))
  assert.ok(!cleanedDraftAdv.includes('If-Match'))
  assert.ok(!/\bDRAFT\b/.test(cleanedDraftAdv))

  const cleanedPostApprovalAdv = sanitizeWeatherTextVi(
    'Cần quyết định chính sách chính thức từ Product Owner (POST_APPROVAL_RESCHEDULE_DECISION_REQUIRED) trước khi thực hiện sửa đổi sau phê duyệt.',
  )
  assert.ok(!cleanedPostApprovalAdv.includes('POST_APPROVAL_RESCHEDULE_DECISION_REQUIRED'))
  assert.ok(!cleanedPostApprovalAdv.includes('Product Owner'))

  const cleanedReReview = sanitizeWeatherTextVi(
    'Thay đổi lịch trình sẽ làm 2 bản rà soát thời tiết cũ chuyển sang cần rà soát lại (NEEDS_RE_REVIEW).',
  )
  assert.ok(!cleanedReReview.includes('NEEDS_RE_REVIEW'))

  const cleanedSlotReason = sanitizeWeatherTextVi(
    'Thiếu hoặc cũ dữ liệu dự báo (UNAVAILABLE): cần OPS đối chiếu bản tin chính thức (không tự kết luận SAFE/UNSAFE).',
  )
  assert.ok(!cleanedSlotReason.includes('UNAVAILABLE'))
  assert.ok(!cleanedSlotReason.includes('SAFE/UNSAFE'))
  assert.ok(!/\bOPS\b/.test(cleanedSlotReason))

  // GĐ6-R2-P0-04: ACTUAL_SUBMITTED action label + listBankTransactions forwards cruiseId
  assert.equal(formatCostHistoryActionVi('ACTUAL_SUBMITTED'), 'Gửi tài chính xác minh')
  assert.equal(formatCostHistoryActionVi('SUBMITTED'), 'Gửi tài chính xác minh')

  const captured = []
  setCleanCoreAccessToken('stage6-r2-test-token')
  try {
    await listBankTransactions({
      from: '2026-12-01',
      to: '2026-12-30',
      cruiseId: CRUISE_ID,
      q: 'VCB',
      fetchImpl: mockJsonFetch([], captured),
    })
    assert.equal(captured.length, 1)
    assert.match(captured[0].url, new RegExp(`cruiseId=${CRUISE_ID}`))
    assert.match(captured[0].url, /from=2026-12-01/)
    assert.match(captured[0].url, /to=2026-12-30/)
    assert.match(captured[0].url, /q=VCB/)
  } finally {
    clearCleanCoreSession()
  }

  // GĐ6-R2-P0-06: decodeActualStopEvent maps exceedsMaxSpeedFlag & discrepancyNote from TripOpsDtos.java
  const actualEv = decodeActualStopEvent({
    id: '70000000-0000-4000-8000-000000000001',
    cruisePortId: PORT_ID,
    eventType: 'ACTUAL_ARRIVAL',
    actualAt: '2026-12-30T08:00:00Z',
    exceedsMaxSpeedFlag: true,
    discrepancyNote: 'Vượt tốc độ tối đa; cần OPS kiểm chứng.',
  })
  assert.equal(actualEv?.exceedsMaxSpeed, true)
  assert.equal(actualEv?.discrepancyNote, 'Vượt tốc độ tối đa; cần OPS kiểm chứng.')
})

test('SYNC-BE157-158 (839592bf): BE-G3-01, BE-G4-01/02/03/04/11/12/13/14, BE-G6-03/05 sync contracts', async () => {
  // 1. BE-G3-01 (6 structured 409 trigger codes) & BE-G4-12 (MAX_PASSENGERS_EXCEEDS_CAPACITY + maxAllowed)
  const triggerCodes = [
    'CONTRACT_SIGNATURE_REQUIRED',
    'CONTRACT_TERMS_LOCKED',
    'SUPPLIER_CAPABILITY_IN_USE',
    'RATE_INELIGIBLE_OR_OVERLAPPING',
    'SUPPLIER_HAS_ACTIVE_RESOURCES',
    'MENU_DATES_REQUIRE_APPROVED_RATE',
  ]
  const generic409 = mapCleanCoreHttpMessage(409, 'default')
  for (const code of triggerCodes) {
    const msg = mapCleanCoreHttpMessage(409, 'default', code)
    assert.notEqual(msg, generic409, `Code ${code} must map to explicit Vietnamese copy`)
    assert.ok(!msg.includes(code), `Message for ${code} must not leak raw enum`)
  }
  const capErr = parseCleanCoreHttpError(
    409,
    JSON.stringify({ code: 'MAX_PASSENGERS_EXCEEDS_CAPACITY', field: 'maxPassengers', maxAllowed: 180 }),
    'application/json',
  )
  assert.equal(capErr.code, 'MAX_PASSENGERS_EXCEEDS_CAPACITY')
  assert.equal(capErr.maxAllowed, 180)
  assert.match(capErr.message, /180 khách/)

  // 2. BE-G4-03: decodeCruiseCost & mergeCruiseCostsWithVerification preserve verifiedAt
  const verifiedCost = decodeCruiseCost({
    id: COST_ID,
    costGroup: 'OPERATION',
    costType: 'FUEL',
    description: 'Nhiên liệu',
    estimatedVnd: 1000000,
    actualVnd: 950000,
    derivedSource: 'MANUAL',
    verificationStatus: 'VERIFIED',
    revision: 3,
    evidenceRef: 'HD-01',
    verifiedAt: '2026-12-30T08:30:00Z',
  })
  assert.equal(verifiedCost.verifiedAt, '2026-12-30T08:30:00Z')
  const merged = mergeCruiseCostsWithVerification(
    [{ ...verifiedCost, verifiedAt: null }],
    [verifiedCost],
  )
  assert.equal(merged[0].verifiedAt, '2026-12-30T08:30:00Z')

  // 3. BE-G6-03: decodeAdminUserSummary decodes neverActivated & hasPassword cleanly
  const neverActUser = decodeAdminUserSummary({
    id: '90000000-0000-4000-8000-000000000001',
    username: 'ops.new',
    role: 'OPERATIONS_MANAGER',
    status: 'DISABLED',
    supplierId: null,
    supplierStatus: null,
    activeShipAssignmentCount: 0,
    activeCruiseAssignmentCount: 0,
    email: 'ops.new@ocevie.vn',
    fleetCapabilities: [],
    neverActivated: true,
    hasPassword: false,
  })
  assert.equal(neverActUser.neverActivated, true)
  assert.equal(neverActUser.hasPassword, false)

  const legacyUser = decodeAdminUserSummary({
    id: '90000000-0000-4000-8000-000000000002',
    username: 'ops.legacy',
    role: 'OPERATIONS_MANAGER',
    status: 'ACTIVE',
    supplierId: null,
    supplierStatus: null,
    activeShipAssignmentCount: 0,
    activeCruiseAssignmentCount: 0,
    email: null,
  })
  assert.equal(legacyUser.neverActivated, undefined)
  assert.equal(legacyUser.hasPassword, undefined)

  // 4. BE-G4-01 (clearMenu), BE-G4-04 (excludeWindowId), BE-G4-13 (teams/batch), BE-G4-14 (clearCruisePort)
  const captured = []
  setCleanCoreAccessToken('be158-sync-token')
  try {
    await patchCruiseOffering({
      cruiseId: CRUISE_ID,
      cruiseOfferingId: COST_ID,
      menuId: null,
      clearMenu: true,
      revision: 2,
      fetchImpl: mockJsonFetch({
        id: COST_ID,
        offeringId: SUP_ID,
        placementId: null,
        sourceKind: 'COMMERCIAL',
        supplierId: SUP_ID,
        contractId: SETTLE_ID,
        rateId: PORT_ID,
        menuId: null,
        offeringName: 'Nhà hàng Vịnh Ngọc',
        pricePerPassengerVnd: 500000,
        commissionRate: 0.1,
        coverageMode: 'FULL_VOYAGE',
        frozen: false,
      }, captured),
    })
    assert.equal(captured[0].body.clearMenu, true)
    assert.equal(captured[0].body.menuId, null)

    await previewOfferingWindow({
      cruiseId: CRUISE_ID,
      cruiseOfferingId: COST_ID,
      cruisePortId: null,
      startsAt: '2026-12-30T08:00:00+07:00',
      endsAt: '2026-12-30T10:00:00+07:00',
      capacity: 40,
      excludeWindowId: SETTLE_ID,
      fetchImpl: mockJsonFetch({
        cruiseId: CRUISE_ID,
        cruiseOfferingId: COST_ID,
        status: 'FEASIBLE',
        issues: [],
      }, captured),
    })
    assert.equal(captured[1].body.excludeWindowId, SETTLE_ID)

    await patchOfferingWindow({
      cruiseId: CRUISE_ID,
      windowId: SETTLE_ID,
      cruisePortId: null,
      clearCruisePort: true,
      revision: 4,
      fetchImpl: mockJsonFetch({
        id: SETTLE_ID,
        cruiseOfferingId: COST_ID,
        cruisePortId: null,
        seq: 1,
        startsAt: '2026-12-30T08:00:00+07:00',
        endsAt: '2026-12-30T10:00:00+07:00',
        capacity: 40,
      }, captured),
    })
    assert.equal(captured[2].body.clearCruisePort, true)

    const batchRes = await assignCruiseTeamsBatch({
      cruiseId: CRUISE_ID,
      revision: 5,
      teams: [
        { teamRole: 'SHIP_CREW', supplierTeamId: SUP_ID, contractId: SETTLE_ID },
        { teamRole: 'HOUSEKEEPING_CREW', supplierTeamId: PORT_ID, contractId: SETTLE_ID },
      ],
      fetchImpl: async (input, init) => {
        const url = typeof input === 'string' ? input : input.url
        captured.push({ url, body: init?.body ? JSON.parse(String(init.body)) : null })
        return new Response(
          JSON.stringify([
            {
              id: COST_ID,
              teamRole: 'SHIP_CREW',
              supplierId: SUP_ID,
              supplierTeamId: SUP_ID,
              contractId: SETTLE_ID,
              headcountInfo: 12,
              billableDays: 3,
              dayRateVnd: 1000000,
              totalCostVnd: 3000000,
              validFrom: '2026-12-01',
              validTo: '2027-01-31',
              frozen: false,
            },
            {
              id: PORT_ID,
              teamRole: 'HOUSEKEEPING_CREW',
              supplierId: SUP_ID,
              supplierTeamId: PORT_ID,
              contractId: SETTLE_ID,
              headcountInfo: 8,
              billableDays: 3,
              dayRateVnd: 800000,
              totalCostVnd: 2400000,
              validFrom: '2026-12-01',
              validTo: '2027-01-31',
              frozen: false,
            },
          ]),
          { status: 200, headers: { 'content-type': 'application/json', 'x-cruise-revision': '7' } },
        )
      },
    })
    assert.match(captured[3].url, new RegExp(`/cruises/${CRUISE_ID}/teams/batch$`))
    assert.equal(captured[3].body.length, 2)
    assert.equal(batchRes.teams.length, 2)
    assert.equal(batchRes.cruiseRevision, 7)
  } finally {
    clearCleanCoreSession()
  }

  // 5. BE-G4-02 (RETIRED package status), BE-G4-11 (CANCELLED review event), BE-G6-05 (1000-char operationalNote)
  const commSrc = readFileSync(resolve(process.cwd(), 'src/features/planning-clean-core/StudioCommercialTab.tsx'), 'utf8')
  assert.match(commSrc, /<option value="RETIRED">Ngừng áp dụng<\/option>/, 'StudioCommercialTab must enable RETIRED package option')
  assert.doesNotMatch(commSrc, /value="INACTIVE" disabled/, 'StudioCommercialTab must remove temporary disabled INACTIVE workaround')

  const portOpsSrc = readFileSync(resolve(process.cwd(), 'src/features/planning-clean-core/PortOperationsWorkspacePage.tsx'), 'utf8')
  assert.match(portOpsSrc, /id="act-internal"[^>]*maxLength=\{1000\}/, 'PortOperationsWorkspacePage operationalNote must match BE 1000-char limit')
})
