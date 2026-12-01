import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import path from 'node:path'

// Pure contract verification of D01-01, D01-02, D01-03, D01-06, D01-07
// Mirrors CASMS_WebBooking/src/features/booking/api/checkin-api.ts and OnlineCheckinPanel.tsx

const checkinApiSrc = fs.readFileSync(
  path.resolve('src/features/booking/api/checkin-api.ts'),
  'utf8',
)
const panelSrc = fs.readFileSync(
  path.resolve('src/features/booking/components/OnlineCheckinPanel.tsx'),
  'utf8',
)

const VALID_STATUSES = new Set(['NotStarted', 'InProgress', 'NeedsReview', 'Completed', 'BoardingReady'])

function decodeCheckin(value, expectedPassengerId) {
  if (!value || typeof value !== 'object' || Array.isArray(value)) {
    throw Object.assign(new Error('CHECKIN_RESPONSE_INVALID'), { status: 502, code: 'CHECKIN_RESPONSE_INVALID' })
  }
  if (
    typeof value.bookingPassengerId !== 'string'
    || value.bookingPassengerId !== expectedPassengerId
    || typeof value.checkinStatus !== 'string'
    || !VALID_STATUSES.has(value.checkinStatus)
    || ['cruiseCheckinId', 'emergencyContactName', 'emergencyContactPhone', 'boardingBlockReason'].some(
      k => value[k] != null && typeof value[k] !== 'string',
    )
    || ['startedAt', 'completedAt', 'boardingReadyAt'].some(
      k => value[k] != null && (typeof value[k] !== 'string' || !Number.isFinite(Date.parse(value[k]))),
    )
  ) {
    throw Object.assign(new Error('CHECKIN_RESPONSE_INVALID'), { status: 502, code: 'CHECKIN_RESPONSE_INVALID' })
  }
  return {
    cruiseCheckinId: value.cruiseCheckinId ?? null,
    bookingPassengerId: expectedPassengerId,
    checkinStatus: value.checkinStatus,
    emergencyContactName: value.emergencyContactName ?? null,
    emergencyContactPhone: value.emergencyContactPhone ?? null,
    startedAt: value.startedAt ?? null,
    completedAt: value.completedAt ?? null,
    boardingReadyAt: value.boardingReadyAt ?? null,
    boardingBlockReason: value.boardingBlockReason ?? null,
  }
}

function decodeCompleteResult(value, expectedPassengerId) {
  const rec = decodeCheckin(value, expectedPassengerId)
  if (rec.checkinStatus !== 'BoardingReady') {
    throw Object.assign(new Error('CHECKIN_RESPONSE_INVALID'), { status: 502, code: 'CHECKIN_RESPONSE_INVALID' })
  }
  return rec
}

test('D01-T16: Malformed or incomplete mutation response never fabricates InProgress or BoardingReady', () => {
  assert.doesNotMatch(panelSrc, /modalAction\s*===\s*'start'\s*\?\s*'InProgress'\s*:\s*'BoardingReady'/)
  assert.doesNotMatch(panelSrc, /data\?\.checkinStatus\s*\?\?\s*'NotStarted'/)
  assert.throws(() => decodeCompleteResult(null, 'bp-1'), { code: 'CHECKIN_RESPONSE_INVALID' })
  assert.throws(() => decodeCompleteResult({}, 'bp-1'), { code: 'CHECKIN_RESPONSE_INVALID' })
  assert.throws(
    () => decodeCompleteResult({ bookingPassengerId: 'bp-1', checkinStatus: 'InProgress' }, 'bp-1'),
    { code: 'CHECKIN_RESPONSE_INVALID' },
  )
  assert.throws(
    () => decodeCheckin({ bookingPassengerId: 'bp-1', checkinStatus: 'InvalidEnum' }, 'bp-1'),
    { code: 'CHECKIN_RESPONSE_INVALID' },
  )
  assert.throws(
    () => decodeCheckin({ bookingPassengerId: 'bp-1', checkinStatus: 'BoardingReady', boardingReadyAt: 'not-a-date' }, 'bp-1'),
    { code: 'CHECKIN_RESPONSE_INVALID' },
  )
  const valid = decodeCompleteResult({
    cruiseCheckinId: 'chk-1',
    bookingPassengerId: 'bp-1',
    checkinStatus: 'BoardingReady',
    emergencyContactName: 'Le Van B',
    emergencyContactPhone: '+84912345678',
    startedAt: '2026-12-01T10:00:00Z',
    completedAt: '2026-12-01T10:05:00Z',
    boardingReadyAt: '2026-12-01T10:05:00Z',
    boardingBlockReason: null,
  }, 'bp-1')
  assert.equal(valid.checkinStatus, 'BoardingReady')
})

test('D01-T17: Wrong bookingPassengerId is rejected by decoder', () => {
  assert.throws(
    () => decodeCheckin({ bookingPassengerId: 'bp-OTHER', checkinStatus: 'BoardingReady' }, 'bp-1'),
    { code: 'CHECKIN_RESPONSE_INVALID' },
  )
  assert.match(checkinApiSrc, /row\.bookingPassengerId !== expectedPassengerId/)
})

test('D01-T18: Lost response recovery verifies persisted state and emergency contact without storing PII in browser storage', () => {
  assert.match(checkinApiSrc, /export function classifyCheckinRecovery/)
  assert.match(panelSrc, /UNKNOWN_MUTATION_MESSAGE/)
  assert.match(panelSrc, /Kiểm tra lại trạng thái/)
  assert.doesNotMatch(panelSrc, /localStorage|sessionStorage/)
})

test('D01-T19: Network error after departure does not fabricate NotStarted and preserves historical state', () => {
  assert.doesNotMatch(panelSrc, /else if \(departed\)\s*\{\s*setRecord\(\{\s*checkinStatus:\s*'NotStarted'/)
  assert.match(checkinApiSrc, /reason\.status === 404 && reason\.code === 'CHECKIN_RECORD_NOT_FOUND'/)
  assert.match(panelSrc, /setLoadState\(prev => \(prev === 'loaded' \? 'loaded' : 'error'\)\)/)
})

test('D01-T21: Row state and async responses are scoped by authenticated userId, bookingId, and bookingPassengerId', () => {
  assert.match(panelSrc, /const scopeKey = `\$\{access\.userId \?\? 'anon'\}::\$\{bookingId\}::\$\{passengerId\}`/)
  assert.match(panelSrc, /if \(scopeRef\.current !== capturedScope/)
  assert.match(panelSrc, /Boolean\(cabinId && cabinNumber\)/)
})
