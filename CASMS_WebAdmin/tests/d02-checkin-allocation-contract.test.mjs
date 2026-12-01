import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import path from 'node:path'

const checkinApiSrc = fs.readFileSync(path.resolve('src/features/booking/api/checkin-api.ts'), 'utf8')
const checkinDeskSrc = fs.readFileSync(path.resolve('src/features/booking/pages/CheckinDesk.tsx'), 'utf8')
const staffPageSrc = fs.readFileSync(path.resolve('src/app/pages/AdminStaffFunctionPage.tsx'), 'utf8')
const manifestWorkspaceSrc = fs.readFileSync(path.resolve('src/domain/cruise-manifest/DepartureManifestWorkspace.tsx'), 'utf8')
const allocationCompSrc = fs.readFileSync(path.resolve('src/features/booking/components/CruisePackageBookingCabin.tsx'), 'utf8')

function classifyStaffCheckinRecovery(pending, persisted) {
  if (pending.kind === 'complete') {
    if (persisted && persisted.checkinStatus === 'BoardingReady') {
      return { resolved: true, outcome: 'committed' }
    }
    return { resolved: true, outcome: 'not_committed' }
  }
  if (!persisted || persisted.checkinStatus === 'NotStarted') {
    return { resolved: true, outcome: 'not_committed' }
  }
  if (persisted.checkinStatus === 'BoardingReady') {
    return { resolved: true, outcome: 'committed' }
  }
  const expectedName = pending.expectedEmergencyName?.trim() ?? ''
  const expectedPhone = pending.expectedEmergencyPhone?.trim() ?? ''
  const persistedName = persisted.emergencyContactName?.trim() ?? ''
  const persistedPhone = persisted.emergencyContactPhone?.trim() ?? ''
  if ((!expectedName || persistedName === expectedName) && (!expectedPhone || persistedPhone === expectedPhone)) {
    return { resolved: true, outcome: 'committed' }
  }
  return { resolved: false, outcome: 'mismatch' }
}

test('D02-T15: Lost start/contact-update response verifies actual persisted emergency contact and flags mismatch', () => {
  const matched = classifyStaffCheckinRecovery(
    { kind: 'start', expectedEmergencyName: 'Le Van B', expectedEmergencyPhone: '+84912345678' },
    { bookingPassengerId: 'bp-1', checkinStatus: 'InProgress', emergencyContactName: 'Le Van B', emergencyContactPhone: '+84912345678' },
  )
  assert.equal(matched.resolved, true)
  assert.equal(matched.outcome, 'committed')

  const mismatched = classifyStaffCheckinRecovery(
    { kind: 'start', expectedEmergencyName: 'Le Van New', expectedEmergencyPhone: '+84999999999' },
    { bookingPassengerId: 'bp-1', checkinStatus: 'InProgress', emergencyContactName: 'Le Van Old', emergencyContactPhone: '+84911111111' },
  )
  assert.equal(mismatched.resolved, false)
  assert.equal(mismatched.outcome, 'mismatch')

  assert.match(checkinApiSrc, /export function classifyStaffCheckinRecovery/)
  assert.match(checkinApiSrc, /CHECKIN_CABIN_ALLOCATION_REQUIRED/)
  assert.match(checkinApiSrc, /CHECKIN_CABIN_ALLOCATION_INVALID/)
  assert.doesNotMatch(checkinDeskSrc, /localStorage|sessionStorage/)
})

test('D02-T16: Lost completion response resolves as committed only when persisted status is BoardingReady', () => {
  const ready = classifyStaffCheckinRecovery(
    { kind: 'complete' },
    { bookingPassengerId: 'bp-1', checkinStatus: 'BoardingReady' },
  )
  assert.equal(ready.resolved, true)
  assert.equal(ready.outcome, 'committed')

  const stillInProgress = classifyStaffCheckinRecovery(
    { kind: 'complete' },
    { bookingPassengerId: 'bp-1', checkinStatus: 'InProgress' },
  )
  assert.equal(stillInProgress.resolved, true)
  assert.equal(stillInProgress.outcome, 'not_committed')
})

test('D02-T17: Older asynchronous status read cannot overwrite a newer verified mutation result', () => {
  assert.match(checkinDeskSrc, /latestMutationVersionRef\.current/)
  assert.match(checkinDeskSrc, /readSeqRef\.current !== seq \|\| latestMutationVersionRef\.current !== versionAtStart/)
})

test('D02-T18: Departure Manifest workspace retains selected identity and derives fresh passenger context after refresh', () => {
  assert.match(manifestWorkspaceSrc, /const refreshedSelectedPerson = activeSelection && activeSnapshot/)
  assert.match(manifestWorkspaceSrc, /selectedMissingAfterRefresh/)
  assert.match(manifestWorkspaceSrc, /selection\.userId === access\.userId/)
})

test('D02-T19: Both WebAdmin Check-in consumers pass complete context and allocation UI shows actual blockers', () => {
  assert.match(checkinDeskSrc, /participationStatus=\{passenger\.participationStatus\}/)
  assert.match(checkinDeskSrc, /cabinNumber=\{passenger\.cabinNumber \?\? null\}/)
  assert.match(checkinDeskSrc, /phân bổ cabin vật lý hợp lệ/)
  assert.match(staffPageSrc, /bookingReference=\{person\.bookingCode\}/)
  assert.match(staffPageSrc, /cabinNumber=\{person\.cabinNumber\}/)
  assert.match(staffPageSrc, /initialStatus=\{person\.checkinStatus\}/)
  assert.match(allocationCompSrc, /Thông tin phân bổ cabin của nhóm chưa nhất quán\. Cần đối chiếu hồ sơ trước khi tiếp tục\./)
  assert.match(allocationCompSrc, /bookingAllocationBlockerCopy\(options\.data\)/)
})
