import assert from 'node:assert/strict'
import test from 'node:test'
import { shoreExcursionApi } from '../src/features/shore-excursions/api/shore-excursion-api.ts'
import {
  emptyDefinitionForm,
  formToDefinitionRequest,
  lifecycleActions,
  normalizeDefinition,
  validateDefinitionForm,
} from '../src/features/shore-excursions/model/shore-excursion.ts'
import { setApiAccessToken } from '../src/shared/api/client.ts'
import { apiPermissionRequirement, hasPermissions } from '../src/shared/auth/permission-policy.ts'
import { getSessionAccess, setSessionAccess } from '../src/shared/auth/session-access.ts'

const DEF_ID = '11111111-1111-4111-8111-111111111111'
const DEST_ID = '22222222-2222-4222-8222-222222222222'
const SUP_ID = '33333333-3333-4333-8333-333333333333'
const STOP_ID = '44444444-4444-4444-8444-444444444444'
const EXC_ID = '55555555-5555-4555-8555-555555555555'

test('shore excursion definition validation and normalization enforce required fields', () => {
  const invalid = validateDefinitionForm(emptyDefinitionForm)
  assert.ok(invalid.excursionName)
  assert.ok(invalid.destinationId)
  assert.ok(invalid.supplierId)

  const validValues = {
    ...emptyDefinitionForm,
    excursionName: 'Tham quan Vịnh Hạ Long',
    destinationId: DEST_ID,
    supplierId: SUP_ID,
    estimatedDurationMinutes: '180',
    defaultRequiredStaffCount: '2',
    defaultMaximumCapacity: '30',
    defaultMinimumParticipants: '5',
    defaultPrice: '650000',
    currencyCode: 'VND',
    defaultMeetingPoint: 'Cổng cảng Tuần Châu',
    status: 'ACTIVE',
  }
  assert.deepEqual(validateDefinitionForm(validValues), {})
  const body = formToDefinitionRequest(validValues)
  assert.equal(body.estimatedDurationMinutes, 180)
  assert.equal(body.defaultRequiredStaffCount, 2)
  assert.equal(body.defaultPrice, 650000)
  assert.equal(body.currencyCode, 'VND')

  const normalized = normalizeDefinition({
    definitionId: DEF_ID,
    excursionCode: 'EX-001',
    excursionName: 'Tham quan Vịnh Hạ Long',
    description: null,
    destinationId: DEST_ID,
    destinationName: 'Hạ Long',
    supplierId: SUP_ID,
    supplierName: 'Đối tác A',
    estimatedDurationMinutes: 180,
    defaultMinimumParticipants: 5,
    defaultMaximumCapacity: 30,
    defaultRequiredStaffCount: 2,
    defaultPrice: 650000,
    currencyCode: 'VND',
    defaultMeetingPoint: 'Cổng cảng Tuần Châu',
    notes: null,
    status: 'ACTIVE',
    createdAt: '2026-11-30T10:00:00Z',
    updatedAt: '2026-11-30T10:00:00Z',
  })
  assert.equal(normalized.definitionId, DEF_ID)
  assert.equal(normalized.status, 'ACTIVE')
  assert.deepEqual(lifecycleActions('CLOSED'), ['reopen', 'cancel'])
})

test('shore excursion definition endpoints map permissions and unwrap ApiResponse vs raw DTOs', async () => {
  const previousFetch = globalThis.fetch
  const previousAccess = getSessionAccess()
  const asm = {
    status: 'ready',
    userId: 'asm-1',
    roles: ['ACTIVITY_SERVICE_MANAGER'],
    permissions: ['EXCURSION_READ', 'EXCURSION_CREATE', 'EXCURSION_UPDATE', 'EXCURSION_STATUS_CHANGE'],
    error: '',
  }
  setSessionAccess(asm)
  setApiAccessToken('excursion-test-token')

  for (const [method, path] of [
    ['GET', '/shore-excursions/definitions'],
    ['GET', `/shore-excursions/definitions/${DEF_ID}`],
    ['POST', '/shore-excursions/definitions'],
    ['PUT', `/shore-excursions/definitions/${DEF_ID}`],
    ['PATCH', `/shore-excursions/definitions/${DEF_ID}/status`],
    ['POST', '/shore-excursions/from-definition'],
    ['PATCH', `/shore-excursions/${EXC_ID}/reopen`],
  ]) {
    const req = apiPermissionRequirement(path, method)
    assert.ok(req, `${method} ${path}`)
    assert.equal(hasPermissions(asm, req), true, `${method} ${path}`)
  }

  const defDto = {
    definitionId: DEF_ID,
    excursionCode: 'EX-001',
    excursionName: 'Tour Hạ Long',
    description: null,
    destinationId: DEST_ID,
    destinationName: 'Hạ Long',
    supplierId: SUP_ID,
    supplierName: 'Nhà cung cấp A',
    estimatedDurationMinutes: 120,
    defaultMinimumParticipants: 2,
    defaultMaximumCapacity: 20,
    defaultRequiredStaffCount: 1,
    defaultPrice: 500000,
    currencyCode: 'VND',
    defaultMeetingPoint: 'Bến tàu',
    notes: null,
    status: 'ACTIVE',
    createdAt: '2026-11-30T10:00:00Z',
    updatedAt: '2026-11-30T10:00:00Z',
  }
  const scheduledDto = {
    shoreExcursionId: EXC_ID,
    definitionId: DEF_ID,
    cruiseStopId: STOP_ID,
    destinationId: DEST_ID,
    excursionCode: 'EX-002',
    excursionName: 'Tour Hạ Long',
    description: null,
    estimatedDurationMinutes: 120,
    supplierId: SUP_ID,
    supplierName: 'Nhà cung cấp A',
    startTime: '2026-12-01T02:00:00Z',
    plannedReturnTime: '2026-12-01T04:00:00Z',
    meetingPoint: 'Bến tàu',
    minimumParticipants: 2,
    maximumCapacity: 20,
    requiredStaffCount: 1,
    registeredParticipants: 0,
    availableCapacity: 20,
    price: 500000,
    currencyCode: 'VND',
    status: 'PLANNED',
    cancellationReason: null,
    createdAt: '2026-11-30T10:00:00Z',
    updatedAt: '2026-11-30T10:00:00Z',
  }

  const calls = []
  globalThis.fetch = async (url, options) => {
    const u = String(url)
    calls.push([options?.method ?? 'GET', u])
    if (u.includes('/definitions') && (!options?.method || options.method === 'GET') && !u.includes(DEF_ID)) {
      return Response.json({ success: true, data: { content: [defDto], totalPages: 1 } })
    }
    if (u.includes('/definitions')) {
      return Response.json({ success: true, data: defDto })
    }
    return Response.json(scheduledDto)
  }

  try {
    const list = await shoreExcursionApi.listDefinitions({ status: 'ACTIVE' })
    assert.equal(list.length, 1)
    assert.equal(list[0].definitionId, DEF_ID)
    const created = await shoreExcursionApi.createDefinition({
      excursionName: 'Tour Hạ Long',
      destinationId: DEST_ID,
      supplierId: SUP_ID,
      estimatedDurationMinutes: 120,
      defaultRequiredStaffCount: 1,
    })
    assert.equal(created.definitionId, DEF_ID)
    const scheduled = await shoreExcursionApi.createFromDefinition({
      definitionId: DEF_ID,
      cruiseStopId: STOP_ID,
      startTime: '2026-12-01T02:00:00Z',
      plannedReturnTime: '2026-12-01T04:00:00Z',
      meetingPoint: 'Bến tàu',
    })
    assert.equal(scheduled.shoreExcursionId, EXC_ID)
    assert.equal(scheduled.definitionId, DEF_ID)
    assert.equal(calls.length, 3)
  } finally {
    globalThis.fetch = previousFetch
    setApiAccessToken(null)
    setSessionAccess(previousAccess)
  }
})
