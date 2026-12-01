import '../helpers/booking-loader.mjs'
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { eligibleCabins } from '../../src/features/booking/model/booking-cabin-selection.ts'
import { bookingCruisePackageSelectionErrors, bookingFieldErrors } from '../../src/features/booking/api/real-booking-api.ts'
import { bookingTransactionFailure } from '../../src/features/booking/model/booking-mutation.ts'
import { ApiError } from '../../src/shared/api/index.ts'
const cabins = ['a', 'b', 'c'].map(cabinId => ({ cabinId, capacity: 2, remainingCapacity: 2 }))
const catalog = { fareManaged: true, offers: [
  { selection: { offerId: 'one', priceRevisionId: 'v1', physicalCabinIds: ['a', 'b'] } },
  { selection: { offerId: 'two', priceRevisionId: 'v2', physicalCabinIds: ['b', 'c'] } },
] }
const people = [{ cabinGroupKey: 'room', farePackageOfferId: 'one', farePackagePriceRevisionId: 'v1', cabinSelectionMode: 'PHYSICAL_CABIN' }, { cabinGroupKey: 'room', farePackageOfferId: 'two', farePackagePriceRevisionId: 'v2', cabinSelectionMode: 'PHYSICAL_CABIN' }]
test('mixed-offer groups use intersection and retain both offers', () => {
  assert.deepEqual(eligibleCabins(cabins, people, 0, catalog).map(c => c.cabinId), ['b'])
  assert.equal(people[1].farePackageOfferId, 'two')
})
test('partial inventory, insufficient capacity, missing revisions and category hold cannot become physical choices', () => {
  assert.deepEqual(eligibleCabins(cabins.map(c => ({ ...c, remainingCapacity: 1 })), people, 0, catalog), [])
  assert.deepEqual(eligibleCabins(cabins.map(c => ({ ...c, capacity: 1, remainingCapacity: 1 })), people, 0, catalog), [])
  assert.deepEqual(eligibleCabins(cabins, [{ ...people[0], farePackagePriceRevisionId: 'stale' }], 0, catalog), [])
  assert.deepEqual(eligibleCabins(cabins, [{ ...people[0], cabinSelectionMode: 'CATEGORY_HOLD' }], 0, catalog), [])
})

test('MF3-A03: cabin selected by independent group 1 is excluded from group 2 even when beds remain', () => {
  const fourBedCabins = [
    { cabinId: 'c401', cabinNumber: '401', capacity: 4, remainingCapacity: 4 },
    { cabinId: 'c402', cabinNumber: '402', capacity: 4, remainingCapacity: 4 },
  ]
  const fareCatalog = {
    cruiseId: 'cr-1',
    fareManaged: true,
    offers: [{ selection: { offerId: 'o1', priceRevisionId: 'p1', cabinType: 'BALCONY', physicalCabinIds: ['c401', 'c402'] } }],
  }
  const twoGroups = [
    { cabinGroupKey: 'grp-1', cabinId: 'c401', farePackageOfferId: 'o1', farePackagePriceRevisionId: 'p1', cabinSelectionMode: 'PHYSICAL_CABIN' },
    { cabinGroupKey: 'grp-1', cabinId: 'c401', farePackageOfferId: 'o1', farePackagePriceRevisionId: 'p1', cabinSelectionMode: 'PHYSICAL_CABIN' },
    { cabinGroupKey: 'grp-2', cabinId: '', farePackageOfferId: 'o1', farePackagePriceRevisionId: 'p1', cabinSelectionMode: 'PHYSICAL_CABIN' },
    { cabinGroupKey: 'grp-2', cabinId: '', farePackageOfferId: 'o1', farePackagePriceRevisionId: 'p1', cabinSelectionMode: 'PHYSICAL_CABIN' },
  ]
  // Group 1 still sees c401 (its own selection) and c402
  assert.deepEqual(eligibleCabins(fourBedCabins, twoGroups, 0, fareCatalog).map(c => c.cabinId), ['c401', 'c402'])
  // Group 2 MUST NOT see c401 even though remainingCapacity (4) - 2 = 2 >= 2!
  assert.deepEqual(eligibleCabins(fourBedCabins, twoGroups, 2, fareCatalog).map(c => c.cabinId), ['c402'])
})

test('MF3-A03: bookingCruisePackageSelectionErrors and bookingFieldErrors reject two independent groups sharing one physical cabin', () => {
  const draft = {
    cruiseId: 'cr-1',
    currency: 'VND',
    paymentPlan: 'FULL',
    notes: '',
    passengers: [
      { fullName: 'Nguyen Van A', email: 'a@test.vn', phoneNumber: '', dateOfBirth: '', nationality: 'VN', documentType: '', documentNumber: '', cabinGroupKey: 'grp-1', cabinId: 'c401', tourPackageId: '', farePackageOfferId: 'o1', farePackagePriceRevisionId: 'p1', cabinSelectionMode: 'PHYSICAL_CABIN' },
      { fullName: 'Nguyen Van B', email: '', phoneNumber: '', dateOfBirth: '', nationality: 'VN', documentType: '', documentNumber: '', cabinGroupKey: 'grp-2', cabinId: 'c401', tourPackageId: '', farePackageOfferId: 'o1', farePackagePriceRevisionId: 'p1', cabinSelectionMode: 'PHYSICAL_CABIN' },
    ],
  }
  const fareCatalog = {
    cruiseId: 'cr-1',
    fareManaged: true,
    offers: [{ selection: { offerId: 'o1', priceRevisionId: 'p1', cabinType: 'BALCONY', physicalCabinIds: ['c401', 'c402'] } }],
  }
  const cruise = { cruiseId: 'cr-1', status: 'PUBLISHED', sellable: true, shipId: 's-1', departureDatetime: new Date(Date.now() + 86400000).toISOString() }
  const fourBedCabins = [{ cabinId: 'c401', cabinNumber: '401', capacity: 4, remainingCapacity: 4 }]

  const pkgErrors = bookingCruisePackageSelectionErrors(draft, fareCatalog)
  assert.ok(pkgErrors['person-1-cabinId'], 'Expected bookingCruisePackageSelectionErrors to reject shared physical cabin across independent groups')

  const fieldErrors = bookingFieldErrors(draft, cruise, fourBedCabins, Date.now(), 1)
  assert.ok(fieldErrors['person-1-cabinId'], 'Expected bookingFieldErrors to reject shared physical cabin across independent groups')
})

test('MF3-A03: FARE_CATEGORY_CAPACITY_UNAVAILABLE renders guided Vietnamese recovery microcopy', () => {
  const msg = bookingTransactionFailure(new ApiError('capacity', 409, 'FARE_CATEGORY_CAPACITY_UNAVAILABLE'))
  assert.equal(msg, 'Hạng cabin này không còn đủ phòng phù hợp cho các nhóm đã chọn. Vui lòng chọn lại hạng phòng hoặc cách bố trí nhóm.')
})
