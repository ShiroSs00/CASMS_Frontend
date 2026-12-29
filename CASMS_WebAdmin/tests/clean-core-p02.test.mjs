import test from 'node:test'
import assert from 'node:assert/strict'
import { validateCleanCoreRelativePath } from '../src/shared/api/clean-core-client.ts'
import { clearCleanCoreSession, setCleanCoreAccessToken } from '../src/shared/api/clean-core-session.ts'
import {
  createShip,
  createShipCabin,
  importShipModelBundle,
  listShipAreas,
  listShipModels,
  moveShipDevice,
  placeOfferingOnboard,
  reassignShipManager,
} from '../src/features/fleet-clean-core/fleet-api.ts'
import {
  decodeCommercialRate,
  decodeSupplierContract,
  decodeSupplierProfile,
  formatContractStatusLabel,
  getOfferingShoreLocation,
  isContractDurationValid,
  listSupplierContracts,
  parseExactVnd,
  percentToCommissionFraction,
  proposeContractRate,
  putOfferingShoreLocation,
  transitionCrewTeam,
} from '../src/features/catalog-clean-core/catalog-api.ts'
import {
  CLEAN_CORE_ROLE_ALLOWED_PATHS,
  CLEAN_CORE_ROLE_HOME,
} from '../src/shared/api/clean-core-roles.ts'

const ID_1 = '11111111-1111-4111-8111-111111111111'
const ID_2 = '22222222-2222-4222-8222-222222222222'
const ID_3 = '33333333-3333-4333-8333-333333333333'

function jsonResponse(body, status = 200) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'content-type': 'application/json' },
  })
}

test('P02-A: Fleet allowlist, multipart ZIP import, Ship self-provision omits managerUserId, cabin/device/handoff', async () => {
  assert.equal(validateCleanCoreRelativePath('/ship-models/import-bundle'), '/ship-models/import-bundle')
  assert.equal(validateCleanCoreRelativePath(`/ships/${ID_1}/manager/reassign`), `/ships/${ID_1}/manager/reassign`)
  assert.equal(validateCleanCoreRelativePath(`/ships/${ID_1}/offering-placements`), `/ships/${ID_1}/offering-placements`)
  assert.throws(() => validateCleanCoreRelativePath('/pos-terminals'), /UNAPPROVED_CLEAN_CORE_PATH|chưa được đăng ký/i)

  clearCleanCoreSession()
  setCleanCoreAccessToken('tok-p02')

  // Multipart ZIP import (FormData — no manual Content-Type header)
  const imported = await importShipModelBundle({
    code: 'OV-35M',
    name: 'OceVie 35m',
    file: new Blob(['PK\x03\x04'], { type: 'application/zip' }),
    fileName: 'ocevie-35m.zip',
    fetchImpl: async (url, init) => {
      assert.equal(url, '/api/ship-models/import-bundle')
      assert.equal(init.method, 'POST')
      assert.ok(init.body instanceof FormData)
      assert.equal(init.headers['Content-Type'], undefined)
      return jsonResponse({
        id: ID_1,
        code: 'OV-35M',
        name: 'OceVie 35m',
        status: 'ACTIVE',
        version: {
          id: ID_2,
          modelId: ID_1,
          version: 1,
          manifestSha256: 'abc',
          manifest: { capacity: 60, decks: [{ code: 'D1', name: 'Boong 1', ordinal: 1 }], areas: [], cabins: [] },
          binaryAssetAvailable: true,
        },
      }, 201)
    },
  })
  assert.equal(imported.version?.binaryAssetAvailable, true)
  assert.equal(imported.version?.manifest.capacity, 60)

  // Ship self-provision omits managerUserId
  const ship = await createShip({
    code: 'OV-01',
    name: 'OceVie Ha Long 01',
    modelVersionId: ID_2,
    registrationNumber: 'VN-9999',
    registrationCountry: 'vn',
    operatingCapacity: 56,
    fetchImpl: async (url, init) => {
      assert.equal(url, '/api/ships')
      const body = JSON.parse(init.body)
      assert.equal('managerUserId' in body, false)
      assert.equal(body.registrationCountry, 'VN')
      return jsonResponse({
        id: ID_3,
        code: 'OV-01',
        name: 'OceVie Ha Long 01',
        modelVersionId: ID_2,
        registrationNumber: 'VN-9999',
        registrationCountry: 'VN',
        operatingCapacity: 56,
        status: 'ACTIVE',
        revision: 1,
        decommissionReason: null,
      }, 201)
    },
  })
  assert.equal(ship.operatingCapacity, 56)

  // Explicit cabin create + area list (null capacity preserved, NOT coerced to 0)
  const areas = await listShipAreas({
    shipId: ID_3,
    fetchImpl: async () => jsonResponse({
      items: [{ id: ID_1, shipId: ID_3, modelVersionId: ID_2, modelAreaId: ID_2, code: 'REST', deckCode: 'D1', name: 'Nhà hàng', areaType: 'SERVICE', operatingCapacity: null, status: 'ACTIVE', revision: 1 }],
      total: 1, page: 0, size: 50,
    }),
  })
  assert.equal(areas.items[0].operatingCapacity, null)

  const cabin = await createShipCabin({
    shipId: ID_3,
    cabinTypeId: ID_1,
    deckCode: 'D1',
    code: 'D1-101',
    fetchImpl: async () => jsonResponse({
      id: ID_2, shipId: ID_3, modelVersionId: ID_2, deckCode: 'D1', cabinTypeId: ID_1, cabinTypeCode: 'DELUXE', code: 'D1-101', minOccupancy: 1, maxOccupancy: 2, status: 'ACTIVE', revision: 1,
    }, 201),
  })
  assert.equal(cabin.code, 'D1-101')

  // Move device + OPS handoff + Onboard placement
  const pos = await moveShipDevice({
    shipId: ID_3, deviceId: ID_1, shipAreaId: ID_2, revision: 1,
    fetchImpl: async () => jsonResponse({ id: ID_1, deviceId: ID_1, shipId: ID_3, shipAreaId: ID_2, placedAt: '2026-12-16T00:00:00Z', placedBy: ID_1, releasedAt: null, releasedBy: null }, 201),
  })
  assert.equal(pos.releasedAt, null)

  const handedOff = await reassignShipManager({
    shipId: ID_3, managerUserId: ID_2, reason: 'Chuyển ca quản lý', revision: 1,
    fetchImpl: async () => jsonResponse({ ...ship, revision: 2 }),
  })
  assert.equal(handedOff.revision, 2)

  const placed = await placeOfferingOnboard({
    shipId: ID_3, offeringId: ID_1, modelVersionId: ID_2, shipAreaId: ID_1,
    fetchImpl: async () => jsonResponse({ id: ID_2, offeringId: ID_1, shipId: ID_3, shipAreaId: ID_1, portId: null, destinationId: null, operatingConditions: null, operationallyEligible: true }, 201),
  })
  assert.equal(placed.operationallyEligible, true)

  // Models list
  const models = await listShipModels({ fetchImpl: async () => jsonResponse({ items: [imported], total: 1, page: 0, size: 20 }) })
  assert.equal(models.items.length, 1)
  clearCleanCoreSession()
})

test('P02-B: Catalog snake_case decoding, exact VND, commission fraction, >3-month contract rule & planning date query', async () => {
  // Exact calendar >3 months rule (LocalDate.plusMonths(3))
  assert.equal(isContractDurationValid('2026-01-01', '2026-04-01'), false) // exact 3 months -> false
  assert.equal(isContractDurationValid('2026-01-01', '2026-04-02'), true)
  assert.equal(isContractDurationValid('2026-01-31', '2026-04-30'), false) // clamped plusMonths(3) = 04-30
  assert.equal(isContractDurationValid('2026-01-31', '2026-05-01'), true)

  // Exact VND & commission conversion
  assert.equal(parseExactVnd('15.000.000'), 15000000)
  assert.equal(parseExactVnd('12.5'), null)
  assert.equal(parseExactVnd('100.50'), null)
  assert.equal(parseExactVnd('-100'), null)
  assert.equal(percentToCommissionFraction('12.5'), 0.125)
  assert.equal(percentToCommissionFraction('101'), null)

  // snake_case decoding
  const sup = decodeSupplierProfile({ id: ID_1, code: 'SUP-01', name: 'Ha Long Dining', kind: 'SERVICE_ACTIVITY', contact_name: 'Anh A', status: 'ACTIVE', revision: 2, capabilities: ['ONBOARD_SERVICE'] })
  assert.equal(sup.contactName, 'Anh A')
  assert.deepEqual(sup.capabilities, ['ONBOARD_SERVICE'])

  const con = decodeSupplierContract({ id: ID_2, supplier_id: ID_1, code: 'HD-01', valid_from: '2026-01-01', valid_to: '2026-12-31', status: 'DRAFT', submitted_at: '2026-01-02T00:00:00Z', revision: 2, planning_eligible: false, planning_blocker_reason: 'Hợp đồng chưa duyệt' })
  assert.equal(formatContractStatusLabel(con), 'Đã gửi duyệt')
  assert.equal(con.planningBlockerReason, 'Hợp đồng chưa duyệt')

  const rate = decodeCommercialRate({ id: ID_3, contract_id: ID_2, offering_id: ID_1, price_vnd: 500000, commission_rate: 0.1, effective_from: '2026-01-01', effective_to: '2026-12-31', status: 'PROPOSED', revision: 1 })
  assert.equal(rate.priceVnd, 500000)
  assert.equal(rate.commissionRate, 0.1)

  setCleanCoreAccessToken('tok-p02-cat')
  await listSupplierContracts({
    supplierId: ID_1,
    useFrom: '2026-06-01',
    useTo: '2026-06-05',
    planningEligibleOnly: true,
    fetchImpl: async url => {
      assert.ok(String(url).includes('useFrom=2026-06-01'))
      assert.ok(String(url).includes('useTo=2026-06-05'))
      assert.ok(String(url).includes('planningEligibleOnly=true'))
      return jsonResponse({ items: [], total: 0, page: 0, size: 20 })
    },
  })

  await proposeContractRate({
    contractId: ID_2, offeringId: ID_1, priceVnd: 500000, commissionRate: 0.1, effectiveFrom: '2026-01-01', effectiveTo: '2026-12-31',
    fetchImpl: async () => jsonResponse({ id: ID_3, contract_id: ID_2, offering_id: ID_1, price_vnd: 500000, commission_rate: 0.1, effective_from: '2026-01-01', effective_to: '2026-12-31', status: 'PROPOSED', revision: 1 }, 201),
  })

  const approvedTeam = await transitionCrewTeam({
    supplierId: ID_1, teamId: ID_3, action: 'approve', revision: 1,
    fetchImpl: async () => jsonResponse({ id: ID_3, supplier_id: ID_1, contract_id: ID_2, code: 'CREW-01', name: 'Đội thuyền viên A', team_type: 'SHIP_CREW', headcount: 10, price_per_day_vnd: 12000000, version: 1, status: 'APPROVED', revision: 2 }),
  })
  assert.equal(approvedTeam.status, 'APPROVED')
  clearCleanCoreSession()
})

test('P02 Refinement: Supplier 5-route navigation paths & Shore Activity Location GET/PUT contract', async () => {
  assert.equal(CLEAN_CORE_ROLE_HOME.SUPPLIER, '/overview')
  const supPaths = CLEAN_CORE_ROLE_ALLOWED_PATHS.SUPPLIER
  for (const route of ['/overview', '/supplier/offerings', '/supplier/products', '/supplier/menus', '/supplier/contracts', '/supplier/teams', '/supplier/workspace']) {
    assert.ok(supPaths.includes(route), `Missing SUPPLIER route ${route}`)
  }

  assert.equal(
    validateCleanCoreRelativePath(`/supplier/me/offerings/${ID_1}/shore-location`),
    `/supplier/me/offerings/${ID_1}/shore-location`,
  )

  setCleanCoreAccessToken('tok-p02-shore')
  let capturedBody = null
  const saved = await putOfferingShoreLocation({
    offeringId: ID_1,
    portId: ID_2,
    destinationId: ID_3,
    operatingConditions: 'Thời tiết ổn định, sóng dưới 1m',
    fetchImpl: async (url, init) => {
      assert.equal(init?.method, 'PUT')
      assert.ok(String(url).endsWith(`/supplier/me/offerings/${ID_1}/shore-location`))
      capturedBody = JSON.parse(String(init?.body))
      return jsonResponse({
        id: ID_1,
        offeringId: ID_1,
        shipId: null,
        shipAreaId: null,
        portId: ID_2,
        destinationId: ID_3,
        operatingConditions: 'Thời tiết ổn định, sóng dưới 1m',
        operationallyEligible: true,
      })
    },
  })
  assert.deepEqual(capturedBody, {
    portId: ID_2,
    destinationId: ID_3,
    operatingConditions: 'Thời tiết ổn định, sóng dưới 1m',
  })
  assert.equal(saved.portId, ID_2)
  assert.equal(saved.destinationId, ID_3)
  assert.equal(saved.operationallyEligible, true)

  const readBack = await getOfferingShoreLocation({
    offeringId: ID_1,
    fetchImpl: async (url, init) => {
      assert.equal(init?.method ?? 'GET', 'GET')
      assert.ok(String(url).endsWith(`/supplier/me/offerings/${ID_1}/shore-location`))
      return jsonResponse({
        id: ID_1,
        offeringId: ID_1,
        shipId: null,
        shipAreaId: null,
        portId: ID_2,
        destinationId: ID_3,
        operatingConditions: 'Thời tiết ổn định, sóng dưới 1m',
        operationallyEligible: true,
      })
    },
  })
  assert.equal(readBack.operatingConditions, 'Thời tiết ổn định, sóng dưới 1m')
  clearCleanCoreSession()
})
