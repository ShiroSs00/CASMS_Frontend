import assert from 'node:assert/strict'
import test from 'node:test'
import { departureApi } from '../src/features/cruises/api/departure-api.ts'
import { STOP_SALE_PRESETS, STOP_SALE_PRESET_LABELS } from '../src/features/cruises/model/stop-sale.ts'
import { setApiAccessToken } from '../src/shared/api/client.ts'
import { getSessionAccess, setSessionAccess } from '../src/shared/auth/session-access.ts'

test('STOP_SALE_PRESETS has 4 official reasons matching product requirements', () => {
  assert.equal(STOP_SALE_PRESETS.length, 4)
  const values = STOP_SALE_PRESETS.map(p => p.value)
  assert.deepEqual(values, [
    'WEATHER_STORM',
    'SHIP_TECHNICAL_ISSUE',
    'PORT_AUTHORITY_REQUIREMENT',
    'COMMERCIAL_ADJUSTMENT',
  ])
  assert.equal(STOP_SALE_PRESET_LABELS.WEATHER_STORM, 'Thời tiết xấu / Bão')
  assert.equal(STOP_SALE_PRESET_LABELS.SHIP_TECHNICAL_ISSUE, 'Sự cố kỹ thuật tàu')
  assert.equal(STOP_SALE_PRESET_LABELS.PORT_AUTHORITY_REQUIREMENT, 'Yêu cầu cảng vụ / Biên phòng')
  assert.equal(STOP_SALE_PRESET_LABELS.COMMERCIAL_ADJUSTMENT, 'Điều chỉnh thương mại')
})

test('departureApi.stopSale sends formatted payload conforming to Backend CruiseStopSaleRequest', async () => {
  const original = globalThis.fetch
  const previousAccess = getSessionAccess()
  const permissions = ['CRUISE_STOP_SALE', 'CRUISE_OPEN_SALE', 'CRUISE_READ']
  setSessionAccess({
    status: 'ready',
    userId: 'ops-manager-1',
    roles: ['OPERATIONS_MANAGER'],
    permissions,
    has: p => permissions.includes(p),
    canDo: p => permissions.includes(p),
    can: () => true,
  })
  setApiAccessToken('test-token')
  let capturedUrl = ''
  let capturedMethod = ''
  let capturedBody = null

  globalThis.fetch = async (url, options) => {
    capturedUrl = String(url)
    capturedMethod = options.method
    capturedBody = JSON.parse(options.body)
    return Response.json({
      success: true,
      data: {
        cruiseId: 'c-101',
        cruiseCode: 'CR-2026-001',
        cruiseName: 'Hạ Long 3N2Đ',
        cruiseType: 'MULTI_DAYS',
        departureDatetime: '2026-12-01T08:00:00Z',
        returnDatetime: '2026-12-03T17:00:00Z',
        departurePortId: 'p-1',
        returnPortId: 'p-1',
        status: 'PUBLISHED',
        saleStopped: true,
        stoppedAt: '2026-11-12T12:00:00Z',
        stopReason: '[Thời tiết xấu / Bão] — Dự báo bão số 7 đổ bộ vịnh Hạ Long',
        stopScope: 'CRUISE',
        revision: 2,
        createdAt: '2026-11-01T00:00:00Z',
        updatedAt: '2026-11-12T12:00:00Z',
      },
    })
  }

  try {
    const payload = {
      reason: '[Thời tiết xấu / Bão] — Dự báo bão số 7 đổ bộ vịnh Hạ Long',
      expectedRevision: 1,
      scope: 'CRUISE',
      eventIdentity: 'stop-sale-c-101-1731412800000',
    }
    const result = await departureApi.stopSale('c-101', payload)

    assert.equal(capturedUrl, '/api/cruise/c-101/stop-sale')
    assert.equal(capturedMethod, 'POST')
    assert.equal(capturedBody.reason, '[Thời tiết xấu / Bão] — Dự báo bão số 7 đổ bộ vịnh Hạ Long')
    assert.equal(capturedBody.expectedRevision, 1)
    assert.equal(capturedBody.scope, 'CRUISE')
    assert.equal(capturedBody.eventIdentity, 'stop-sale-c-101-1731412800000')

    assert.equal(result.cruiseId, 'c-101')
    assert.equal(result.saleStopped, true)
    assert.equal(result.stoppedAt, '2026-11-12T12:00:00Z')
    assert.equal(result.stopReason, '[Thời tiết xấu / Bão] — Dự báo bão số 7 đổ bộ vịnh Hạ Long')
  } finally {
    globalThis.fetch = original
    setApiAccessToken(null)
    setSessionAccess(previousAccess)
  }
})

test('departureApi.resumeSale sends POST to /cruise/:id/resume-sale', async () => {
  const original = globalThis.fetch
  const previousAccess = getSessionAccess()
  const permissions = ['CRUISE_RESUME_SALE', 'CRUISE_OPEN_SALE', 'CRUISE_READ']
  setSessionAccess({
    status: 'ready',
    userId: 'ops-manager-1',
    roles: ['OPERATIONS_MANAGER'],
    permissions,
    has: p => permissions.includes(p),
    canDo: p => permissions.includes(p),
    can: () => true,
  })
  setApiAccessToken('test-token')
  let capturedUrl = ''
  let capturedMethod = ''

  globalThis.fetch = async (url, options) => {
    capturedUrl = String(url)
    capturedMethod = options.method
    return Response.json({
      success: true,
      data: {
        cruiseId: 'c-101',
        cruiseCode: 'CR-2026-001',
        cruiseName: 'Hạ Long 3N2Đ',
        cruiseType: 'MULTI_DAYS',
        departureDatetime: '2026-12-01T08:00:00Z',
        returnDatetime: '2026-12-03T17:00:00Z',
        departurePortId: 'p-1',
        returnPortId: 'p-1',
        status: 'PUBLISHED',
        saleStopped: false,
        stoppedAt: null,
        stopReason: null,
        revision: 3,
        createdAt: '2026-11-01T00:00:00Z',
        updatedAt: '2026-11-12T12:05:00Z',
      },
    })
  }

  try {
    const result = await departureApi.resumeSale('c-101', { expectedRevision: 2 })
    assert.equal(capturedUrl, '/api/cruise/c-101/resume-sale')
    assert.equal(capturedMethod, 'POST')
    assert.equal(result.cruiseId, 'c-101')
    assert.equal(result.saleStopped, false)
  } finally {
    globalThis.fetch = original
    setApiAccessToken(null)
    setSessionAccess(previousAccess)
  }
})
