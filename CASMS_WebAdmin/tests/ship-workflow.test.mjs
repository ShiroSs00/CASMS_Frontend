import test from 'node:test'
import assert from 'node:assert/strict'
import { ApiError, setApiAccessToken } from '../src/shared/api/client.ts'
import { apiPermissionRequirement, hasPermissions } from '../src/shared/auth/permission-policy.ts'
import { setSessionAccess } from '../src/shared/auth/session-access.ts'
import { actionInWorkScope } from '../src/shared/auth/work-policy.ts'
import { canRoleOpenAdminPath, roleNavigationItems } from '../src/shared/ui/admin-shell/admin-navigation.ts'
import { shipTypesApi, shipError, storedAssetPath, unknownOutcome } from '../src/features/ship-deck-cabin/ship-types/api.ts'
import { metadataIssues } from '../src/features/ship-deck-cabin/ship-types/design-metadata.ts'
import { missingProfileLabels, profilePayload, validateProfile } from '../src/features/ship-deck-cabin/ship-types/profile.ts'
import { shipDeckCabinApi } from '../src/features/ship-deck-cabin/api/ship-deck-cabin-api.ts'
import { readShipListFilters, shipListParams } from '../src/features/ship-deck-cabin/model/ship-list-filters.ts'

const access = (role, permissions) => ({ status: 'ready', userId: role, roles: [role], permissions, error: '' })
const admin = access('ADMIN', ['SHIP_READ', 'SHIP_CREATE', 'SHIP_MODEL_CREATE', 'SHIP_MODEL_READ'])
const manager = access('SHIP_MANAGER', ['SHIP_READ', 'SHIP_MODEL_READ'])
const crm = access('CRUISE_MANAGER', ['SHIP_READ'])
const design = { modelKey: 'test-vessel', assetVersion: 'zip-pinned' }

test('rejected ship status changes display the Backend business reason and keep current data', async t => {
  setSessionAccess(access('SHIP_MANAGER', ['SHIP_READ', 'SHIP_STATUS_CHANGE']))
  setApiAccessToken('qa-test-token')
  let rejection
  t.mock.method(globalThis, 'fetch', async () => Response.json(rejection, { status: 409 }))
  const revision = shipDeckCabinApi.getRevision()
  for (const [code, serverMessage, expected] of [
    ['SHIP_HAS_SCHEDULED_CRUISES', 'Không thể ngừng khai thác vĩnh viễn khi tàu vẫn còn chuyến đang hoặc sắp khai thác.',
      'Không thể ngừng hoạt động vĩnh viễn khi tàu vẫn còn chuyến đang hoặc sắp hoạt động.'],
    ['SHIP_ACTIVE_CRUISE', 'Không thể chuyển sang trạng thái MAINTENANCE khi tàu đang khai thác chuyến.',
      'Tàu đang hoạt động chuyến. Chưa thể chuyển sang trạng thái đã chọn.'],
  ]) {
    rejection = { success: false, code, error: serverMessage }
    await assert.rejects(shipDeckCabinApi.changeShipStatus('ship-id', 'RETIRED'), error => {
      assert.equal(error.code, code)
      assert.equal(error.message, expected)
      assert.equal(error.serverMessage, serverMessage)
      return true
    })
    assert.equal(shipDeckCabinApi.getRevision(), revision)
  }
})

const manifest = {
  modelId: design.modelKey, name: 'Test Vessel', shipManufacturerName: 'QA Shipyard',
  engineType: 'QA Engine', passengerCapacity: 12, deckCount: 8, length: 100, beam: 20,
  manufacturerShipCode: 'QA-HULL', shipyard: 'QA Yard', buildCountry: 'NL', buildYear: 2000,
  assets: { full: 'ship.glb' }, decks: [], cabins: [],
}

function authorized(state, method, path) {
  const rule = apiPermissionRequirement(path, method)
  assert.ok(rule, method + ' ' + path + ' must have a rule')
  return hasPermissions(state, rule)
}

test('archive endpoints require the Ship Manager role and ship archive permission', () => {
  assert.equal(actionInWorkScope(['SHIP_MANAGER'], 'SHIP_ARCHIVE'), true)
  assert.equal(actionInWorkScope(['ADMIN'], 'SHIP_ARCHIVE'), false)
  assert.equal(actionInWorkScope(['CRUISE_MANAGER'], 'SHIP_ARCHIVE'), false)
  for (const [method, endpoint] of [['GET', 'archive-eligibility'], ['POST', 'archive']]) {
    const path = '/ships/ship-id/' + endpoint
    assert.equal(authorized(manager, method, path), false)
    assert.equal(authorized(access('ADMIN', ['SHIP_ARCHIVE']), method, path), false)
    assert.equal(authorized(access('SHIP_MANAGER', ['SHIP_ARCHIVE']), method, path), true)
  }
  const filters = readShipListFilters(new URLSearchParams('archived=true&q=Zaandam'))
  assert.equal(filters.archived, true)
  assert.equal(shipListParams(filters, 2).toString(), 'q=Zaandam&archived=true&page=2')
  assert.equal(shipListParams(readShipListFilters(new URLSearchParams()), 0).has('archived'), false)
})

test('typed ship PATCH omits legacy origin and production year', async t => {
  const calls = []
  t.mock.method(globalThis, 'fetch', async (url, request) => {
    calls.push([url, request])
    return Response.json({ success: true, data: { shipId: 'ship-id', shipTypeId: 'type-id', shipName: 'New name' } })
  })
  setSessionAccess(access('ADMIN', ['SHIP_READ', 'SHIP_UPDATE']))
  setApiAccessToken('qa-test-token')
  const current = { id: 'ship-id', shipTypeId: 'type-id', name: 'Old name' }
  await shipDeckCabinApi.saveShip({ name: 'New name', commissionDate: '2000-01-01', origin: 'CA', productionYear: 1999 }, current)
  assert.equal(calls[0][0], '/api/ships/ship-id')
  assert.deepEqual(JSON.parse(calls[0][1].body), { shipName: 'New name', commissionDate: '2000-01-01' })
})

test('deck name edits omit pricing so an existing multiplier is preserved', async t => {
  const calls = []
  t.mock.method(globalThis, 'fetch', async (url, request) => {
    calls.push([url, request])
    return Response.json({ success: true, data: { deckId: 'deck-id', shipId: 'ship-id', deckNumber: 2, deckName: 'New name', priceMultiplier: 1.75 } })
  })
  setSessionAccess(access('SHIP_MANAGER', ['DECK_UPDATE', 'DECK_CREATE']))
  setApiAccessToken('qa-test-token')
  const updated = await shipDeckCabinApi.updateDeckOperations('deck-id', ' New name ')
  assert.equal(updated.priceMultiplier, 1.75)
  assert.deepEqual(JSON.parse(calls[0][1].body), { deckName: 'New name' })
  await shipDeckCabinApi.saveDeck({ shipId: 'ship-id', number: 2, name: 'New name', priceMultiplier: 1.75 }, 'deck-id')
  assert.equal(Object.hasOwn(JSON.parse(calls[1][1].body), 'priceMultiplier'), false)
  await shipDeckCabinApi.saveDeck({ shipId: 'ship-id', number: 2, name: 'New name' })
  assert.equal(Object.hasOwn(JSON.parse(calls[2][1].body), 'priceMultiplier'), false)
})

test('ShipType and physical ship routes follow the real role split', () => {
  const canOpen = (actor, path) => canRoleOpenAdminPath(actor.roles, path, '', actor)
  assert.equal(canOpen(admin, '/admin/ship-types'), true)
  assert.equal(canOpen(admin, '/admin/ship-import'), true)
  assert.equal(canOpen(manager, '/admin/ship-import'), false)
  assert.equal(canOpen(manager, '/admin/ship-types/new'), false)
  assert.equal(canOpen(manager, '/admin/ship-types/id/edit'), false)
  assert.equal(canOpen(manager, '/admin/ship-types/id'), true)
  assert.equal(canOpen(manager, '/admin/ships/new'), true)
  assert.equal(canOpen(admin, '/admin/ships/new'), false)
  assert.equal(canOpen(crm, '/admin/ships/new'), false)
  assert.equal(authorized(manager, 'POST', '/ship-model-assets'), false)
  assert.equal(authorized(manager, 'POST', '/ship-types/from-stored'), false)
  assert.equal(authorized(manager, 'GET', '/ship-types'), true)
  assert.equal(authorized(manager, 'GET', '/ships/vessel/models/model/assets/ship.glb'), true)
  assert.equal(authorized(manager, 'GET', storedAssetPath(design, 'ship.glb')), false)
  assert.equal(authorized(admin, 'GET', storedAssetPath(design, 'ship.glb')), true)
})

test('Ship Manager can find the scoped ship list in the sidebar with read permission', () => {
  assert.ok(roleNavigationItems(manager.roles, manager).some(item => item.to === '/ship-management/ships' && item.label === 'Danh sách tàu'))
  assert.equal(roleNavigationItems(manager.roles, manager).some(item => item.to === '/admin/fleet-dashboard'), false)
  const noRead = access('SHIP_MANAGER', [])
  assert.equal(roleNavigationItems(noRead.roles, noRead).some(item => item.to === '/ship-management/ships'), false)
})

test('staged workflow sends one multipart upload, then a pinned GET and a minimal confirm body', async t => {
  const calls = []
  t.mock.method(globalThis, 'fetch', async (url, init) => {
    calls.push([url, init])
    const isUpload = calls.length === 1
    const data = isUpload ? { ...design, fileCount: 5, expandedBytes: 123 } : calls.length === 2 ? manifest : { shipTypeId: 'created' }
    return Response.json({ success: true, data })
  })
  setSessionAccess(admin)
  setApiAccessToken('qa-test-token')
  const file = new File(['zip test'], 'test.zip', { type: 'application/zip' })
  const stored = await shipTypesApi.upload(design.modelKey, file)
  assert.deepEqual(stored, design)
  await shipTypesApi.preview(stored)
  await shipTypesApi.create({ ...stored, fileCount: 8, expandedBytes: 51 })
  assert.equal(calls[0][0], '/api/ship-model-assets')
  assert.equal(calls[0][1].body.get('modelKey'), design.modelKey)
  assert.equal(calls[0][1].body.get('bundle').name, file.name)
  assert.match(calls[1][0], /preview\?assetVersion=zip-pinned$/)
  assert.equal(calls[2][0], '/api/ship-types/from-stored')
  assert.deepEqual(JSON.parse(calls[2][1].body), design)
})

test('provisioning uses ACTIVE catalogue and never POSTs a new key when just checking the result', async t => {
  const calls = []
  t.mock.method(globalThis, 'fetch', async (url, init) => {
    calls.push([url, init])
    return Response.json({ success: true, data: { shipId: 'aurora-1', shipName: 'Aurora 01' } })
  })
  setSessionAccess(manager)
  setApiAccessToken('qa-test-token')
  const attempt = { typeId: 'type-id', key: 'd86eb12b-2e3a-43d4-b164-4f859fc09a60', payload: { shipName: 'Aurora 01', profile: null } }
  await shipTypesApi.list(0, '', 'ACTIVE')
  const created = await shipTypesApi.provision(attempt)
  const readBack = await shipTypesApi.result(attempt)
  await shipTypesApi.provision(attempt)
  assert.equal(created.shipName, 'Aurora 01')
  assert.equal(created.shipId, readBack.shipId)
  assert.match(calls[0][0], /status=ACTIVE/)
  assert.equal(calls[1][0], '/api/ship-types/type-id/ships')
  assert.deepEqual(JSON.parse(calls[1][1].body), attempt.payload)
  assert.equal(calls[2][1].method, 'GET')
  assert.match(calls[2][0], new RegExp('/provisioning/' + attempt.key + '$'))
  assert.equal(calls[1][1].headers['Idempotency-Key'], attempt.key)
  assert.equal(calls[3][1].headers['Idempotency-Key'], attempt.key)
})

test('validates draft profiles, manifest metadata and error recovery decisions', () => {
  assert.deepEqual(validateProfile({}), {})
  assert.ok(validateProfile({ imoNumber: '123' }).imoNumber)
  assert.ok(validateProfile({ registrationCountry: 'VN' }).registrationNumber)
  // Current ShipOperationalProfile validates the original 7 digits and checksum; it does not strip an IMO prefix.
  assert.ok(validateProfile({ imoNumber: 'IMO 9074729' }).imoNumber)
  assert.ok(validateProfile({ imoNumber: '9074728' }).imoNumber)
  assert.deepEqual(profilePayload({ imoNumber: '9074729', registrationCountry: 'vn', registrationNumber: 'r1',
    manufacturerShipCode: 'CLIENT', shipyard: 'Client yard', buildCountry: 'US', buildYear: '2020' }),
  { imoNumber: '9074729', registrationCountry: 'VN', registrationNumber: 'R1' })
  assert.deepEqual(metadataIssues(manifest), [])
  assert.match(metadataIssues({ ...manifest, shipManufacturerName: '' }).join(' '), /shipManufacturerName/)
  assert.match(metadataIssues({ ...manifest, engineType: '' }).join(' '), /engineType/)
  assert.match(metadataIssues({ ...manifest, shipTypeManufacturingIssues: ['buildCountry'] }).join(' '), /buildCountry/)
  assert.match(metadataIssues({ ...manifest, manufacturerShipCode: 25, buildYear: '2000' }).join(' '), /manufacturerShipCode.*buildYear/)
  assert.throws(() => storedAssetPath(design, '../wrong.glb'))
  assert.deepEqual(missingProfileLabels({ missingFields: ['deliveryDate', 'imoNumber'] }), ['Ngày bàn giao', 'Số IMO'])
  assert.deepEqual(missingProfileLabels({ missingGroups: ['certification', 'warranty'] }),
    ['Thông tin đăng kiểm', 'Hồ sơ bảo hành'])
  for (const status of [400, 403, 409, 410, 422]) {
    const error = new ApiError('Đã từ chối', status)
    assert.equal(unknownOutcome(error), false)
    assert.ok(shipError(error))
  }
  assert.equal(unknownOutcome(new ApiError('Timeout', 0)), true)
  assert.equal(unknownOutcome(new ApiError('Gateway timeout', 504)), true)
})


test('operational profile replacement follows current DTO and service requirements', () => {
  const complete = { imoNumber: '9074729', registrationCountry: 'CH', registrationNumber: 'ĐK 001',
    classificationSociety: 'DNV', deliveryDate: '2020-01-01', classificationDate: '2021-01-01', classificationExpiryDate: '2021-01-02' }
  assert.deepEqual(validateProfile(complete, { requireAll: true }), {})
  assert.ok(validateProfile({ ...complete, classificationExpiryDate: '2020-12-31' }).classificationExpiryDate)
  assert.ok(validateProfile({ ...complete, registrationCountry: 'ZZ' }).registrationCountry)
  for (const key of ['imoNumber','registrationCountry','registrationNumber','classificationSociety','deliveryDate','classificationDate','classificationExpiryDate']) {
    assert.ok(validateProfile({ ...complete, [key]: '' }, { requireAll: true })[key], key)
  }
  assert.ok(validateProfile({ ...complete, classificationExpiryDate: complete.classificationDate }).classificationExpiryDate)
  assert.ok(validateProfile(complete, { requireAll: true, requireCurrent: true }).classificationExpiryDate)
  assert.equal(Object.keys(validateProfile({}, { requireAll: true, requireCurrent: true })).length, 7)
  assert.deepEqual(validateProfile({ ...complete, classificationExpiryDate: '2099-01-01', certificateReferences: '',
    warrantyReferences: '', maintenanceReferences: '' }, { requireAll: true, requireCurrent: true }), {})
})


test('operational records use scoped roles and immutable maintenance PUT', async t => {
  assert.equal(authorized(manager, 'GET', '/ships/id/operational-profile/history'), true)
  assert.equal(authorized(admin, 'GET', '/ships/id/operational-profile/history'), false)
  assert.equal(authorized(crm, 'PUT', '/ships/id/maintenance-records/record-id'), false)
  const calls = []
  t.mock.method(globalThis, 'fetch', async (url, init) => {
    calls.push([url, init])
    return Response.json({ success: true, data: {} })
  })
  setSessionAccess(manager)
  setApiAccessToken('qa-test-token')
  const data = { work: 'Bảo dưỡng máy', performedOn: '2025-01-01', result: 'Đã thực hiện', notes: '', documentReferences: [] }
  await shipTypesApi.recordMaintenance('ship-id', 'record-id', data)
  await shipTypesApi.recordMaintenance('ship-id', 'record-id', data)
  assert.equal(calls[0][0], '/api/ships/ship-id/maintenance-records/record-id')
  assert.equal(calls[0][1].method, 'PUT')
  assert.deepEqual(JSON.parse(calls[0][1].body), data)
  assert.equal(calls[0][0], calls[1][0])
})


test('import errors preserve object identity and show Vietnamese messages', async () => {
  const { importIssues } = await import('../src/features/ship-deck-cabin/ship-types/api.ts')
  const error = new ApiError('Rejected', 422, 'SHIP_MODEL_IMPORT_REJECTED', {
    issues: [{ objectIdentifier: 'cabin-101', errorCode: 'INVALID_CABIN_ID', message: 'Cabin identifier is missing or duplicated' }],
  })
  assert.deepEqual(importIssues(error), [{ objectIdentifier: 'cabin-101', message: 'Mã cabin bị thiếu hoặc trùng.' }])
})


test('provision recovery retains the original key and blocks unreadable pending requests', async () => {
  const { restoreProvisionAttempt, saveAttempt } = await import('../src/features/ship-deck-cabin/ship-types/attempt-storage.ts')
  const previous = globalThis.window
  const values = new Map()
  globalThis.window = { sessionStorage: { getItem: key => values.get(key) ?? null,
    setItem: (key, value) => values.set(key, value), removeItem: key => values.delete(key) } }
  try {
    const pending = { typeId: 'd86eb12b-2e3a-43d4-b164-4f859fc09a61', key: 'd86eb12b-2e3a-43d4-b164-4f859fc09a60',
      payload: { shipName: 'Aurora 01', profile: null } }
    assert.equal(saveAttempt('pending', pending), true)
    assert.deepEqual(restoreProvisionAttempt('pending'), { attempt: pending, error: '' })
    values.set('pending', '{invalid')
    assert.ok(restoreProvisionAttempt('pending').error)
    assert.equal(values.get('pending'), '{invalid')
    assert.deepEqual(restoreProvisionAttempt('missing'), { attempt: null, error: '' })
  } finally {
    if (previous === undefined) delete globalThis.window
    else globalThis.window = previous
  }
})
