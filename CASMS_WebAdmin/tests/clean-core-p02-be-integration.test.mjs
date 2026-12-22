import test from 'node:test'
import assert from 'node:assert/strict'

import {
  decodeCatalogMenu,
  listSuppliers,
} from '../src/features/catalog-clean-core/catalog-api.ts'
import {
  decodeOfferingLocation,
  decodeOfferingPlacementCandidate,
  decodeOfferingPlacementDetail,
  FLEET_OFFERING_SOURCE_LABELS,
  FLEET_PLACEMENT_STATUS_LABELS,
  listPortDestinations,
  listPorts,
  listShipOfferingPlacementCandidates,
} from '../src/features/fleet-clean-core/fleet-api.ts'
import {
  clearCleanCoreSession,
  setCleanCoreAccessToken,
} from '../src/shared/api/clean-core-session.ts'

const SHIP_ID = '80000000-0000-4000-8000-000000000001'
const MV_ID = '81000000-0000-4000-8000-000000000001'
const AREA_ID = '82000000-0000-4000-8000-000000000001'
const SUP_ID = '10000000-0000-4000-8000-000000000001'
const OFF_ID_1 = '21000000-0000-4000-8000-000000000001'
const OFF_ID_2 = '21000000-0000-4000-8000-000000000002'
const LOC_ID = '90000000-0000-4000-8000-000000000001'
const PORT_ID = '85000000-0000-4000-8000-000000000001'

function mockJsonFetch(body, capturedUrls) {
  return async (input) => {
    const url = typeof input === 'string' ? input : input.url
    capturedUrls.push(url)
    return new Response(JSON.stringify(body), {
      status: 200,
      headers: { 'content-type': 'application/json' },
    })
  }
}

// ============================================================
// INT01 — BE01 Supplier Search (name or code) query contract
// ============================================================

test('INT01/T01-T05: listSuppliers sends trimmed q (code, name, literal %/_), omits blank q', async () => {
  setCleanCoreAccessToken('test-token')
  try {
    const urls = []
    const emptyPage = { items: [], total: 0, page: 0, size: 20 }

    await listSuppliers({ q: '  SUP-247  ', page: 0, size: 20, fetchImpl: mockJsonFetch(emptyPage, urls) })
    await listSuppliers({ q: '   ', page: 0, size: 20, fetchImpl: mockJsonFetch(emptyPage, urls) })
    await listSuppliers({ q: '100%_test', page: 1, size: 20, fetchImpl: mockJsonFetch(emptyPage, urls) })

    const u0 = new URL(urls[0], 'http://localhost')
    assert.equal(u0.pathname, '/api/suppliers')
    assert.equal(u0.searchParams.get('q'), 'SUP-247')
    assert.equal(u0.searchParams.get('page'), '0')
    assert.equal(u0.searchParams.get('size'), '20')

    const u1 = new URL(urls[1], 'http://localhost')
    assert.equal(u1.searchParams.has('q'), false, 'Whitespace-only q must be omitted')

    const u2 = new URL(urls[2], 'http://localhost')
    assert.equal(u2.searchParams.get('q'), '100%_test', 'Literal % and _ must be preserved in query')
    assert.equal(u2.searchParams.get('page'), '1')
  } finally {
    clearCleanCoreSession()
  }
})

// ============================================================
// INT02 — BE02 Port Search (name or code) & Destination Search
// ============================================================

test('INT02/T06-T10: listPorts and listPortDestinations send exact trimmed query params and omit blank q', async () => {
  setCleanCoreAccessToken('test-token')
  try {
    const urls = []
    const emptyPage = { items: [], total: 0, page: 0, size: 20 }

    await listPorts({ q: '  vn-p001  ', page: 0, size: 20, fetchImpl: mockJsonFetch(emptyPage, urls) })
    await listPorts({ q: '   ', page: 0, size: 20, fetchImpl: mockJsonFetch(emptyPage, urls) })
    await listPorts({ q: 'VN_50%', page: 0, size: 20, fetchImpl: mockJsonFetch(emptyPage, urls) })
    await listPortDestinations({ portId: PORT_ID, q: '  Vịnh Hạ Long  ', page: 0, size: 20, fetchImpl: mockJsonFetch(emptyPage, urls) })

    const u0 = new URL(urls[0], 'http://localhost')
    assert.equal(u0.pathname, '/api/ports')
    assert.equal(u0.searchParams.get('q'), 'vn-p001')

    const u1 = new URL(urls[1], 'http://localhost')
    assert.equal(u1.searchParams.has('q'), false)

    const u2 = new URL(urls[2], 'http://localhost')
    assert.equal(u2.searchParams.get('q'), 'VN_50%')

    const u3 = new URL(urls[3], 'http://localhost')
    assert.equal(u3.pathname, `/api/ports/${PORT_ID}/destinations`)
    assert.equal(u3.searchParams.get('q'), 'Vịnh Hạ Long')
  } finally {
    clearCleanCoreSession()
  }
})

// ============================================================
// INT03 — BE03 Menu List item_count & enabled_item_count
// ============================================================

const BASE_MENU_LIST_ROW = {
  id: '40000000-0000-4000-8000-000000000001',
  supplier_id: SUP_ID,
  offering_id: OFF_ID_1,
  name: 'Thực đơn Hải sản 001',
  effective_from: '2026-12-01',
  effective_to: '2026-12-31',
  status: 'DRAFT',
  version: 1,
  revision: 2,
}

test('INT03/T11-T15: decodeCatalogMenu handles BE03 item_count/enabled_item_count (0/0, 2/3, missing=null, invalid rejected)', () => {
  // T11: 0/0 valid
  const emptyMenu = decodeCatalogMenu({ ...BASE_MENU_LIST_ROW, item_count: 0, enabled_item_count: 0 })
  assert.equal(emptyMenu.itemCount, 0)
  assert.equal(emptyMenu.enabledItemCount, 0)

  // T12: 2/3 valid (both snake_case and camelCase)
  const partialSnake = decodeCatalogMenu({ ...BASE_MENU_LIST_ROW, item_count: 3, enabled_item_count: 2 })
  assert.equal(partialSnake.itemCount, 3)
  assert.equal(partialSnake.enabledItemCount, 2)

  const partialCamel = decodeCatalogMenu({ ...BASE_MENU_LIST_ROW, itemCount: 5, enabledItemCount: 3 })
  assert.equal(partialCamel.itemCount, 5)
  assert.equal(partialCamel.enabledItemCount, 3)

  // T13: Missing counts stay null (never coerced to 0)
  const legacy = decodeCatalogMenu({ ...BASE_MENU_LIST_ROW })
  assert.equal(legacy.itemCount, null)
  assert.equal(legacy.enabledItemCount, null)

  // T14: Negative / float / non-numeric counts rejected
  assert.throws(
    () => decodeCatalogMenu({ ...BASE_MENU_LIST_ROW, item_count: -1, enabled_item_count: 0 }),
    err => err.code === 'INVALID_MENU_ITEM_COUNTS',
  )
  assert.throws(
    () => decodeCatalogMenu({ ...BASE_MENU_LIST_ROW, item_count: 2.5, enabled_item_count: 1 }),
    err => err.code === 'INVALID_MENU_ITEM_COUNTS',
  )
  assert.throws(
    () => decodeCatalogMenu({ ...BASE_MENU_LIST_ROW, item_count: 3, enabled_item_count: -1 }),
    err => err.code === 'INVALID_MENU_ITEM_COUNTS',
  )

  // T15: enabled_item_count > item_count rejected
  assert.throws(
    () => decodeCatalogMenu({ ...BASE_MENU_LIST_ROW, item_count: 2, enabled_item_count: 3 }),
    err => err.code === 'INVALID_MENU_ITEM_COUNTS',
  )
})

// ============================================================
// INT04.1 — BE04 Placement Candidates Decoder & API Adapter
// ============================================================

const VALID_SUPPLIER_CANDIDATE = {
  id: OFF_ID_1,
  code: 'OFF-001',
  name: 'Dịch vụ Nhà hàng & Spa 001',
  kind: 'SERVICE',
  locationType: 'ONBOARD',
  status: 'ACTIVE',
  capacity: 40,
  sourceType: 'SUPPLIER',
  supplierId: SUP_ID,
  supplierName: 'Đối tác Ẩm thực Biển Đông',
}

const VALID_SHIP_INCLUDED_CANDIDATE = {
  id: OFF_ID_2,
  code: 'SHIP-ACT-001',
  name: 'Hoạt động Trên Tàu Miễn Phí 001',
  kind: 'ACTIVITY',
  locationType: 'ONBOARD',
  status: 'DRAFT',
  capacity: null,
  sourceType: 'SHIP_INCLUDED',
  supplierId: null,
  supplierName: null,
}

test('INT04.1/T16-T20: decodeOfferingPlacementCandidate validates all 10 fields and sourceType invariants', () => {
  const c1 = decodeOfferingPlacementCandidate(VALID_SUPPLIER_CANDIDATE)
  assert.equal(c1.id, OFF_ID_1)
  assert.equal(c1.sourceType, 'SUPPLIER')
  assert.equal(c1.supplierId, SUP_ID)
  assert.equal(c1.supplierName, 'Đối tác Ẩm thực Biển Đông')
  assert.equal(c1.capacity, 40)

  const c2 = decodeOfferingPlacementCandidate(VALID_SHIP_INCLUDED_CANDIDATE)
  assert.equal(c2.id, OFF_ID_2)
  assert.equal(c2.status, 'DRAFT')
  assert.equal(c2.capacity, null, 'Null capacity must remain null, never coerced to 0')
  assert.equal(c2.supplierId, null)
  assert.equal(c2.supplierName, null)

  // Reject RETIRED
  assert.throws(
    () => decodeOfferingPlacementCandidate({ ...VALID_SUPPLIER_CANDIDATE, status: 'RETIRED' }),
    err => err.code === 'INVALID_PLACEMENT_CANDIDATE_STATUS',
  )

  // Reject ONSHORE
  assert.throws(
    () => decodeOfferingPlacementCandidate({ ...VALID_SUPPLIER_CANDIDATE, locationType: 'ONSHORE' }),
    err => err.code === 'INVALID_PLACEMENT_CANDIDATE_LOCATION',
  )

  // Reject capacity <= 0 or float
  assert.throws(
    () => decodeOfferingPlacementCandidate({ ...VALID_SUPPLIER_CANDIDATE, capacity: 0 }),
    err => err.code === 'INVALID_PLACEMENT_CANDIDATE_CAPACITY',
  )
  assert.throws(
    () => decodeOfferingPlacementCandidate({ ...VALID_SUPPLIER_CANDIDATE, capacity: 12.5 }),
    err => err.code === 'INVALID_PLACEMENT_CANDIDATE_CAPACITY',
  )

  // Reject SHIP_INCLUDED with supplierId or supplierName
  assert.throws(
    () => decodeOfferingPlacementCandidate({ ...VALID_SHIP_INCLUDED_CANDIDATE, supplierId: SUP_ID }),
    err => err.code === 'INVALID_PLACEMENT_CANDIDATE_SOURCE_MISMATCH',
  )
  assert.throws(
    () => decodeOfferingPlacementCandidate({ ...VALID_SHIP_INCLUDED_CANDIDATE, supplierName: 'Unexpected' }),
    err => err.code === 'INVALID_PLACEMENT_CANDIDATE_SOURCE_MISMATCH',
  )

  // Reject SUPPLIER with missing supplierId or supplierName
  assert.throws(
    () => decodeOfferingPlacementCandidate({ ...VALID_SUPPLIER_CANDIDATE, supplierId: null }),
    err => err.code === 'INVALID_PLACEMENT_CANDIDATE_SUPPLIER_MISSING',
  )
  assert.throws(
    () => decodeOfferingPlacementCandidate({ ...VALID_SUPPLIER_CANDIDATE, supplierName: null }),
    err => err.code === 'INVALID_PLACEMENT_CANDIDATE_SUPPLIER_MISSING',
  )
})

test('INT04.1/T21-T24: listShipOfferingPlacementCandidates validates query bounds, sends exact params, and rejects duplicate IDs', async () => {
  setCleanCoreAccessToken('test-token')
  try {
    const urls = []
    const page = await listShipOfferingPlacementCandidates({
      shipId: SHIP_ID,
      modelVersionId: MV_ID,
      shipAreaId: AREA_ID,
      q: '  OFF-001  ',
      page: 0,
      size: 20,
      fetchImpl: mockJsonFetch({ items: [VALID_SUPPLIER_CANDIDATE], total: 1, page: 0, size: 20 }, urls),
    })
    assert.equal(page.items.length, 1)
    const u = new URL(urls[0], 'http://localhost')
    assert.equal(u.pathname, `/api/ships/${SHIP_ID}/offering-placement-candidates`)
    assert.deepEqual(
      [...u.searchParams.keys()].sort(),
      ['modelVersionId', 'page', 'q', 'shipAreaId', 'size'],
    )
    assert.equal(u.searchParams.get('modelVersionId'), MV_ID)
    assert.equal(u.searchParams.get('shipAreaId'), AREA_ID)
    assert.equal(u.searchParams.get('q'), 'OFF-001')

    // Blank q omitted
    const urls2 = []
    await listShipOfferingPlacementCandidates({
      shipId: SHIP_ID,
      modelVersionId: MV_ID,
      shipAreaId: AREA_ID,
      q: '   ',
      page: 1,
      size: 10,
      fetchImpl: mockJsonFetch({ items: [], total: 0, page: 1, size: 10 }, urls2),
    })
    const u2 = new URL(urls2[0], 'http://localhost')
    assert.equal(u2.searchParams.has('q'), false)

    // Parameter guardrails
    assert.throws(
      () => listShipOfferingPlacementCandidates({ shipId: SHIP_ID, modelVersionId: MV_ID, shipAreaId: AREA_ID, size: 101 }),
      err => err.code === 'INVALID_CANDIDATE_SIZE',
    )
    assert.throws(
      () => listShipOfferingPlacementCandidates({ shipId: SHIP_ID, modelVersionId: MV_ID, shipAreaId: AREA_ID, size: 0 }),
      err => err.code === 'INVALID_CANDIDATE_SIZE',
    )
    assert.throws(
      () => listShipOfferingPlacementCandidates({ shipId: SHIP_ID, modelVersionId: MV_ID, shipAreaId: AREA_ID, page: -1 }),
      err => err.code === 'INVALID_CANDIDATE_PAGE',
    )
    assert.throws(
      () => listShipOfferingPlacementCandidates({ shipId: SHIP_ID, modelVersionId: MV_ID, shipAreaId: AREA_ID, q: 'x'.repeat(101) }),
      err => err.code === 'INVALID_CANDIDATE_QUERY',
    )

    // Duplicate candidate ID rejected
    await assert.rejects(
      () =>
        listShipOfferingPlacementCandidates({
          shipId: SHIP_ID,
          modelVersionId: MV_ID,
          shipAreaId: AREA_ID,
          fetchImpl: mockJsonFetch(
            { items: [VALID_SUPPLIER_CANDIDATE, VALID_SUPPLIER_CANDIDATE], total: 2, page: 0, size: 20 },
            [],
          ),
        }),
      err => err.code === 'DUPLICATE_PLACEMENT_CANDIDATE_ID',
    )
  } finally {
    clearCleanCoreSession()
  }
})

// ============================================================
// INT05 — Strict operationallyEligible Boolean Decoding
// ============================================================

const BASE_LOCATION = {
  id: LOC_ID,
  offeringId: OFF_ID_1,
  shipId: SHIP_ID,
  shipAreaId: AREA_ID,
  portId: null,
  destinationId: null,
  operatingConditions: 'Phục vụ 08:00-22:00',
  operationallyEligible: true,
}

test('INT05/R302: decodeOfferingLocation & decodeOfferingPlacementDetail enforce strict C01/C02 metadata, status, revision & boolean eligibility', () => {
  assert.equal(FLEET_OFFERING_SOURCE_LABELS.SHIP_INCLUDED, 'Tàu tự cung cấp')
  assert.equal(FLEET_OFFERING_SOURCE_LABELS.SUPPLIER, 'Đối tác cung ứng')
  assert.equal(FLEET_PLACEMENT_STATUS_LABELS.ACTIVE, 'Đang bố trí')
  assert.equal(FLEET_PLACEMENT_STATUS_LABELS.RETIRED, 'Đã ngừng bố trí')

  // Full C01 Location metadata
  const fullLoc = decodeOfferingLocation({
    ...BASE_LOCATION,
    offeringName: 'Nhà hàng Biển Đông',
    offeringCode: 'OFF-001',
    offeringSourceType: 'SUPPLIER',
    status: 'ACTIVE',
    operationallyEligible: true,
  })
  assert.equal(fullLoc.offeringName, 'Nhà hàng Biển Đông')
  assert.equal(fullLoc.offeringCode, 'OFF-001')
  assert.equal(fullLoc.offeringSourceType, 'SUPPLIER')
  assert.equal(fullLoc.status, 'ACTIVE')
  assert.equal(fullLoc.operationallyEligible, true)

  // Legacy Location without metadata stays null (never coerced to ACTIVE or SUPPLIER)
  const legacyLoc = decodeOfferingLocation({ ...BASE_LOCATION, operationallyEligible: false })
  assert.equal(legacyLoc.offeringName, null)
  assert.equal(legacyLoc.offeringCode, null)
  assert.equal(legacyLoc.offeringSourceType, null)
  assert.equal(legacyLoc.status, null)
  assert.equal(legacyLoc.operationallyEligible, false)

  // Reject invalid enum values (including 'ALL' filter value as status)
  assert.throws(
    () => decodeOfferingLocation({ ...BASE_LOCATION, status: 'ALL' }),
    err => err.code === 'INVALID_PLACEMENT_STATUS',
  )
  assert.throws(
    () => decodeOfferingLocation({ ...BASE_LOCATION, offeringSourceType: 'INTERNAL' }),
    err => err.code === 'INVALID_PLACEMENT_SOURCE_TYPE',
  )
  assert.throws(
    () => decodeOfferingLocation({ ...BASE_LOCATION, offeringName: 123 }),
    err => err.code === 'INVALID_PLACEMENT_OFFERING_NAME',
  )

  // Strict operationallyEligible boolean
  for (const bad of ['false', 'true', null, undefined, 0, 1, {}]) {
    assert.throws(
      () => decodeOfferingLocation({ ...BASE_LOCATION, operationallyEligible: bad }),
      err => err.code === 'INVALID_PLACEMENT_ELIGIBILITY',
      `Expected reject for operationallyEligible=${JSON.stringify(bad)}`,
    )
  }

  // PlacementDetail requires explicit ACTIVE|RETIRED status & safe integer revision >= 0 (accepts 0, rejects missing)
  const validDetail = decodeOfferingPlacementDetail({
    ...BASE_LOCATION,
    offeringName: 'Yoga Bình Minh',
    offeringCode: 'SHIP-ACT-001',
    offeringSourceType: 'SHIP_INCLUDED',
    status: 'RETIRED',
    revision: 0,
    operationallyEligible: false,
    affectedCruiseIds: [],
    affectedWindowCount: 0,
    affectedPosCount: 0,
  })
  assert.equal(validDetail.status, 'RETIRED')
  assert.equal(validDetail.revision, 0)
  assert.equal(validDetail.offeringSourceType, 'SHIP_INCLUDED')

  assert.throws(
    () => decodeOfferingPlacementDetail({ ...BASE_LOCATION, revision: 1 }), // missing status must NOT default to ACTIVE
    err => err.code === 'INVALID_PLACEMENT_DETAIL_STATUS',
  )
  assert.throws(
    () => decodeOfferingPlacementDetail({ ...BASE_LOCATION, status: 'ACTIVE' }), // missing revision must NOT default to 0
    err => err.code === 'INVALID_PLACEMENT_DETAIL_REVISION',
  )
})
