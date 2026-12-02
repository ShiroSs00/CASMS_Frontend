import assert from 'node:assert/strict'
import test from 'node:test'
import { realBookingApi, decodeBookingDetail, bookingCruisePackageSelectionErrors, bookingFieldErrors } from '../src/features/booking/api/real-booking-api.ts'
import { recoverQuotedBooking, requestBookingQuote, createQuotedBooking } from '../src/features/booking/api/booking-quote-api.ts'
import { bookingLookupErrors, readBookingRecovery, writeBookingRecovery } from '../src/features/booking/model/booking-agent.ts'
import { bookingMutationFailure, bookingTransactionFailure } from '../src/features/booking/model/booking-mutation.ts'
import { eligibleCabins, applyCabinToGroup, invalidateIncompatibleGroupCabins } from '../src/features/booking/model/booking-cabin-selection.ts'
import {
  initialCabinAllocationQueryKey,
  isInitialCabinAllocationVerified,
  reconcileInitialCabinAllocation,
} from '../src/features/booking/model/initial-cabin-allocation.ts'
import { canManageBooking } from '../src/features/booking/model/booking-permissions.ts'
import { bookingBirthDate, bookingWhen } from '../src/features/booking/model/real-booking-view.ts'
import { ApiError, setApiAccessToken } from '../src/shared/api/client.ts'
import { setSessionAccess } from '../src/shared/auth/session-access.ts'
import { canRoleOpenAdminPath } from '../src/shared/ui/admin-shell/admin-navigation.ts'
const booking={bookingId:'booking',bookingReference:'BK-QA',bookingStatus:'Draft',cruiseId:'cruise',cruiseName:'History cruise',passengers:[],installments:[],agreedFareAmount:100,requiredDepositAmount:30,currency:'VND',contractStatus:'Draft'}
const actor=(permissions=[])=>({status:'ready',userId:'agent-a',roles:['BOOKING_AGENT'],permissions,has:p=>permissions.includes(p),canDo:p=>permissions.includes(p)})
function setup(t){setSessionAccess(actor(['BOOKING_READ','BOOKING_CREATE','BOOKING_CONFIRM','BOOKING_CANCEL','BOOKING_CABIN_ASSIGN']));setApiAccessToken('test-only');t.after(()=>{setApiAccessToken(null);setSessionAccess({status:'anonymous',roles:[],permissions:[],userId:null,has:()=>false})})}
const ok=data=>Response.json({success:true,data})
test('booking timestamps display Vietnam time with minutes and a padded calendar date', () => {
  assert.equal(bookingWhen('2026-11-19T17:05:00Z'), '00:05 · 20/11/2026')
  assert.equal(bookingWhen('2026-02-01T01:00:00Z'), '08:00 · 01/02/2026')
  assert.equal(bookingWhen('invalid'), 'Chưa có thông tin')
})

test('passenger birth date retains its date-only value when formatted', () => {
  assert.equal(bookingBirthDate('1993-05-08'), '08/05/1993')
  assert.equal(bookingBirthDate(null), 'Chưa cung cấp')
})

test('history filters traverse every scoped booking page, never the sale catalogue',async t=>{setup(t);const calls=[];t.mock.method(globalThis,'fetch',async url=>{calls.push(url);const page=Number(new URL(url,'http://test').searchParams.get('page'));return ok({number:page,totalPages:2,totalElements:21,content:[{...booking,cruiseId:page?'closed':'open',cruiseName:page?'Closed':'Open'}]})});assert.deepEqual((await realBookingApi.historyCruises()).map(c=>c.cruiseId),['closed','open']);assert.equal(calls.length,2);assert.ok(calls.every(url=>url.startsWith('/api/booking?')))})
test('server pagination and filters serialize, mismatched page rejects',async t=>{setup(t);t.mock.method(globalThis,'fetch',async url=>{const q=new URL(url,'http://test').searchParams;assert.equal(q.get('page'),'2');assert.equal(q.get('status'),'Confirmed');assert.equal(q.get('cruiseId'),'closed');return ok({number:0,totalPages:3,totalElements:41,content:[]})});await assert.rejects(realBookingApi.list(2,'Confirmed','closed'),/trang/)})
for(const status of [403,404,500])test('list HTTP '+status+' remains error, not empty',async t=>{setup(t);t.mock.method(globalThis,'fetch',async()=>Response.json({success:false},{status}));await assert.rejects(realBookingApi.list(0),e=>e instanceof ApiError&&e.status===status)})
test('creation excludes unsellable cruises, inspection retains server decisions',async t=>{setup(t);t.mock.method(globalThis,'fetch',async url=>url.includes('/sellability')?ok({cruiseId:url.includes('/closed/')?'closed':'open',sellable:!url.includes('/closed/')}):ok({content:['open','closed'].map(cruiseId=>({cruiseId,cruiseName:cruiseId,cruiseCode:cruiseId,status:'PUBLISHED',shipId:'ship',departureDatetime:'2099-01-01T00:00:00Z'})),totalPages:1}));assert.equal((await realBookingApi.saleCruises()).length,2);assert.deepEqual((await realBookingApi.cruises()).map(c=>c.cruiseId),['open'])})
test('lookup validates contact and reference',()=>{assert.ok(bookingLookupErrors('','','').reference);assert.ok(bookingLookupErrors('BK','bad','').email);assert.ok(bookingLookupErrors('BK','','123').phone);assert.deepEqual(bookingLookupErrors('BK','guest@example.test',''),{});assert.deepEqual(bookingLookupErrors('BK','','+84912345678'),{})})
test('detail validates financial and signed contract fields without fake defaults',()=>{assert.equal(decodeBookingDetail({...booking,totalPaidAmount:10,outstandingBalance:90}).totalPaidAmount,10);for(const patch of [{outstandingBalance:-1},{totalPaidAmount:'100'},{contractAcceptedAt:'invalid'},{shipName:123},{installments:null}])assert.throws(()=>decodeBookingDetail({...booking,...patch}))})
test('recovery is GET-only and checks cruise identity',async t=>{setup(t);const calls=[];t.mock.method(globalThis,'fetch',async(url,options)=>{calls.push([url,options.method]);return ok(booking)});assert.equal((await recoverQuotedBooking({idempotencyKey:'key',cruiseId:'cruise'})).bookingId,'booking');assert.match(calls[0][0],/booking\/recovery\?idempotencyKey=key/);assert.equal(calls[0][1],'GET');await assert.rejects(recoverQuotedBooking({idempotencyKey:'key',cruiseId:'other'}))})
test('recovery persists only request references and isolates accounts',t=>{const store=new Map();Object.defineProperty(globalThis,'sessionStorage',{configurable:true,value:{getItem:k=>store.get(k)??null,setItem:(k,v)=>store.set(k,v),removeItem:k=>store.delete(k)}});t.after(()=>delete globalThis.sessionStorage);writeBookingRecovery('A',{idempotencyKey:'key',cruiseId:'cruise'});assert.equal(readBookingRecovery('B'),null);assert.deepEqual(readBookingRecovery('A'),{idempotencyKey:'key',cruiseId:'cruise'});writeBookingRecovery('A',null);assert.equal(readBookingRecovery('A'),null)})
for(const status of [400,403,404,409,422,500,0])test('mutation uncertainty at HTTP '+status,()=>assert.equal(bookingMutationFailure(new ApiError('',status)).uncertain,status===0||status>=500))
test('lifecycle and route guards require real permissions',()=>{for(const action of ['confirm','cancel','cabin'])assert.equal(canManageBooking(action,'Draft',actor()),false);assert.equal(canManageBooking('confirm','Confirmed',actor(['BOOKING_CONFIRM'])),false);assert.equal(canManageBooking('cabin','Cancelled',actor(['BOOKING_CABIN_ASSIGN'])),false);assert.equal(canManageBooking('cabin','Draft',actor(['BOOKING_UPDATE'])),true);assert.equal(canRoleOpenAdminPath(['BOOKING_AGENT'],'/admin/bookings/cruises','',actor(['BOOKING_READ'])),true);assert.equal(canRoleOpenAdminPath(['BOOKING_AGENT'],'/admin/bookings/new','',actor(['BOOKING_READ'])),false)})
const draft={cruiseId:'cruise',currency:'VND',paymentPlan:'FULL',notes:'',passengers:[{fullName:'QA Guest',dateOfBirth:'',nationality:'VN',documentType:'',documentNumber:'',email:'guest@example.test',phoneNumber:'',cabinId:'cabin',tourPackageId:''}]}
test('a new fare price revision requires a fresh selection and stale quote rejection never creates a booking', async t => {
  setup(t)
  const fareDraft = { ...draft, passengers: [{
    ...draft.passengers[0], farePackageOfferId: 'offer', farePackagePriceRevisionId: 'quoted-price', cabinSelectionMode: 'PHYSICAL_CABIN',
  }] }
  const catalog = { cruiseId: draft.cruiseId, fareManaged: true, offers: [
    { selection: { offerId: 'offer', priceRevisionId: 'new-price' } },
  ] }
  assert.ok(bookingCruisePackageSelectionErrors(fareDraft, catalog)['person-0-farePackageOfferId'])
  const calls = []
  t.mock.method(globalThis, 'fetch', async (url, options) => {
    calls.push(url)
    assert.equal(JSON.parse(options.body).passengers[0].farePackagePriceRevisionId, 'quoted-price')
    return Response.json({ success: false, code: 'FARE_QUOTED_PRICE_STALE' }, { status: 409 })
  })
  await assert.rejects(requestBookingQuote(fareDraft), error => error.status === 409 && error.code === 'FARE_QUOTED_PRICE_STALE')
  assert.deepEqual(calls, ['/api/booking/quotes'])
})

for (const scenario of [
  { run: () => realBookingApi.cancel('booking', 'QA'), code: 'CANCELLATION_CASE_REQUIRED', message: /gửi yêu cầu hủy/ },
  { run: () => realBookingApi.changeCabin('person', 'new-cabin', 'QA'), code: 'FARE_CABIN_CHANGE_NOT_SUPPORTED', message: /chưa hỗ trợ đổi cabin/i },
]) {
  test('booking mutation preserves Backend rejection ' + scenario.code, async t => {
    setup(t)
    t.mock.method(globalThis, 'fetch', async () => Response.json({ success: false, code: scenario.code }, { status: 409 }))
    await assert.rejects(scenario.run(), error => {
      assert.equal(error.code, scenario.code)
      assert.equal(bookingMutationFailure(error).uncertain, false)
      assert.match(bookingMutationFailure(error).message, scenario.message)
      return true
    })
  })
}

test('unsellable cruise and over-capacity cabin are invalid',()=>{const cruise={cruiseId:'cruise',status:'PUBLISHED',sellable:false,shipId:'ship',departureDatetime:'2099-01-01T00:00:00Z'},cabins=[{cabinId:'cabin',remainingCapacity:0,capacity:2}];assert.ok(bookingFieldErrors(draft,cruise,cabins)['real-booking-cruise']);assert.ok(bookingFieldErrors(draft,{...cruise,sellable:true},cabins)['person-0-cabinId'])})
test('BE quote price/currency and Idempotency-Key are retained',async t=>{setup(t);const quote={quoteId:'quote',cruiseId:'cruise',currency:'VND',status:'ACTIVE',expiresAt:'2099-01-01T00:00:00Z',totalAmount:100,policyVersion:'v1',fingerprint:'f1',paymentPlan:'FULL',lineItems:[{cabinId:'cabin'}]},calls=[];t.mock.method(globalThis,'fetch',async(url,options)=>{calls.push([url,options]);return ok(url==='/api/booking'?booking:quote)});const intent=await requestBookingQuote(draft);await createQuotedBooking(draft,intent);const req=calls.find(([url])=>url==='/api/booking')[1];assert.equal(req.headers['Idempotency-Key'],intent.idempotencyKey);assert.equal(JSON.parse(req.body).quoteId,'quote');assert.equal(JSON.parse(req.body).currency,'VND');assert.equal(Object.hasOwn(JSON.parse(req.body),'agreedFareAmount'),false)})
test('expired quote rejects without booking create',async t=>{setup(t);let calls=0;t.mock.method(globalThis,'fetch',async()=>{calls++;return ok({quoteId:'quote',cruiseId:'cruise',currency:'VND',status:'EXPIRED',expiresAt:'2000-01-01T00:00:00Z'})});await assert.rejects(requestBookingQuote(draft));assert.equal(calls,1)})

test('MF3-A04: bookingCruisePackageSelectionErrors and bookingFieldErrors reject independent groups sharing one physical cabin', () => {
  const twoGroupDraft = {
    cruiseId: 'cruise',
    currency: 'VND',
    paymentPlan: 'FULL',
    notes: '',
    passengers: [
      { fullName: 'Nguyen Van A', dateOfBirth: '', nationality: 'VN', documentType: '', documentNumber: '', email: 'a@test.vn', phoneNumber: '', cabinId: 'c401', tourPackageId: '', farePackageOfferId: 'o1', farePackagePriceRevisionId: 'p1', cabinSelectionMode: 'PHYSICAL_CABIN', cabinGroupKey: 'Gia đình 1' },
      { fullName: 'Nguyen Van B', dateOfBirth: '', nationality: 'VN', documentType: '', documentNumber: '', email: '', phoneNumber: '', cabinId: 'c401', tourPackageId: '', farePackageOfferId: 'o1', farePackagePriceRevisionId: 'p1', cabinSelectionMode: 'PHYSICAL_CABIN', cabinGroupKey: 'Gia đình 2' },
    ],
  }
  const catalog = {
    cruiseId: 'cruise',
    fareManaged: true,
    offers: [{ selection: { offerId: 'o1', priceRevisionId: 'p1', cabinType: 'BALCONY', physicalCabinIds: ['c401', 'c402'] } }],
  }
  const cruise = { cruiseId: 'cruise', status: 'PUBLISHED', sellable: true, shipId: 'ship', departureDatetime: '2099-01-01T00:00:00Z' }
  const cabins = [{ cabinId: 'c401', cabinNumber: 'B401', capacity: 4, remainingCapacity: 4 }]

  assert.ok(bookingCruisePackageSelectionErrors(twoGroupDraft, catalog)['person-1-cabinId'],
    'Expected bookingCruisePackageSelectionErrors to reject shared physical cabin across independent groups')
  assert.ok(bookingFieldErrors(twoGroupDraft, cruise, cabins, Date.now(), 1)['person-1-cabinId'],
    'Expected bookingFieldErrors to reject shared physical cabin across independent groups')
})

test('MF3-A04: eligibleCabins, applyCabinToGroup and invalidateIncompatibleGroupCabins enforce exclusive group policy', () => {
  const cabins = [
    { cabinId: 'c401', cabinNumber: 'B401', capacity: 4, remainingCapacity: 4 },
    { cabinId: 'c402', cabinNumber: 'B402', capacity: 4, remainingCapacity: 4 },
    { cabinId: 'c201', cabinNumber: 'B201', capacity: 2, remainingCapacity: 2 },
  ]
  const catalog = {
    cruiseId: 'cruise',
    fareManaged: true,
    offers: [
      { selection: { offerId: 'o1', priceRevisionId: 'p1', cabinType: 'BALCONY', physicalCabinIds: ['c401', 'c402', 'c201'] } },
      { selection: { offerId: 'o2', priceRevisionId: 'p2', cabinType: 'BALCONY', physicalCabinIds: ['c402'] } },
    ],
  }
  const base = [
    { fullName: 'A', dateOfBirth: '', nationality: 'VN', documentType: '', documentNumber: '', email: '', phoneNumber: '', cabinId: '', tourPackageId: '', farePackageOfferId: 'o1', farePackagePriceRevisionId: 'p1', cabinSelectionMode: 'PHYSICAL_CABIN', cabinGroupKey: 'Gia đình 1' },
    { fullName: 'B', dateOfBirth: '', nationality: 'VN', documentType: '', documentNumber: '', email: '', phoneNumber: '', cabinId: '', tourPackageId: '', farePackageOfferId: 'o1', farePackagePriceRevisionId: 'p1', cabinSelectionMode: 'PHYSICAL_CABIN', cabinGroupKey: 'Gia đình 1' },
    { fullName: 'C', dateOfBirth: '', nationality: 'VN', documentType: '', documentNumber: '', email: '', phoneNumber: '', cabinId: '', tourPackageId: '', farePackageOfferId: 'o1', farePackagePriceRevisionId: 'p1', cabinSelectionMode: 'PHYSICAL_CABIN', cabinGroupKey: 'Gia đình 2' },
    { fullName: 'D', dateOfBirth: '', nationality: 'VN', documentType: '', documentNumber: '', email: '', phoneNumber: '', cabinId: '', tourPackageId: '', farePackageOfferId: 'o1', farePackagePriceRevisionId: 'p1', cabinSelectionMode: 'PHYSICAL_CABIN', cabinGroupKey: 'Gia đình 2' },
  ]
  // Applying c401 to member 0 updates ALL members of Gia đình 1 without touching Gia đình 2
  const afterG1 = applyCabinToGroup(base, 0, 'c401', cabins, catalog)
  assert.equal(afterG1[0].cabinId, 'c401')
  assert.equal(afterG1[1].cabinId, 'c401')
  assert.equal(afterG1[2].cabinId, '')
  assert.equal(afterG1[3].cabinId, '')

  // Gia đình 2 cannot see c401 even though remainingCapacity(4) - 2 = 2 >= 2
  assert.deepEqual(eligibleCabins(cabins, afterG1, 2, catalog).map(c => c.cabinId), ['c402', 'c201'])

  // Changing member 1 to offer o2 (only c402) invalidates Gia đình 1's c401 while keeping Gia đình 2's valid c201
  const withG2 = applyCabinToGroup(afterG1, 2, 'c201', cabins, catalog)
  const mutated = withG2.map((p, i) => (i === 1 ? { ...p, farePackageOfferId: 'o2', farePackagePriceRevisionId: 'p2' } : p))
  const invalidated = invalidateIncompatibleGroupCabins(mutated, cabins, catalog)
  assert.equal(invalidated[0].cabinId, '')
  assert.equal(invalidated[1].cabinId, '')
  assert.equal(invalidated[2].cabinId, 'c201')
  assert.equal(invalidated[3].cabinId, 'c201')
  // Intersection of o1 and o2 for Gia đình 1 is ['c402']
  assert.deepEqual(eligibleCabins(cabins, invalidated, 0, catalog).map(c => c.cabinId), ['c402'])

  // Guided recovery copy for FARE_CATEGORY_CAPACITY_UNAVAILABLE
  assert.equal(
    bookingTransactionFailure(new ApiError('cap', 409, 'FARE_CATEGORY_CAPACITY_UNAVAILABLE')),
    'Hạng cabin này không còn đủ phòng phù hợp cho các nhóm đã chọn. Vui lòng chọn lại hạng phòng hoặc cách bố trí nhóm.',
  )
})

test('MF3-A05: initial cabin allocation query key isolates users and bookings, verifies full response, and reconciles lost response', () => {
  // 1. Query key isolation across accounts and bookings
  const keyA1 = initialCabinAllocationQueryKey('agent-1', 'bk-1', 'Confirmed', true)
  const keyB1 = initialCabinAllocationQueryKey('agent-2', 'bk-1', 'Confirmed', true)
  const keyA2 = initialCabinAllocationQueryKey('agent-1', 'bk-2', 'Confirmed', true)
  assert.notEqual(keyA1, keyB1, 'Query key must isolate different authenticated users')
  assert.notEqual(keyA1, keyA2, 'Query key must isolate different bookings')

  // 2. Strict allocation verification (bookingId, cabinGroupKey, active members, CATEGORY_HOLD preserved)
  const group = {
    cabinGroupKey: 'grp-1',
    members: [
      { bookingPassengerId: 'bp-1', fullName: 'A' },
      { bookingPassengerId: 'bp-2', fullName: 'B' },
    ],
  }
  const validSaved = {
    ...booking,
    bookingId: 'bk-1',
    passengers: [
      { bookingPassengerId: 'bp-1', participationStatus: 'Active', cabinId: 'c401', cabinSelectionMode: 'CATEGORY_HOLD', cabinGroupKey: 'grp-1' },
      { bookingPassengerId: 'bp-2', participationStatus: 'Active', cabinId: 'c401', cabinSelectionMode: 'CATEGORY_HOLD', cabinGroupKey: 'grp-1' },
    ],
  }
  assert.equal(isInitialCabinAllocationVerified(validSaved, 'bk-1', group, 'c401'), true)
  // Wrong bookingId, missing member, wrong mode, or wrong groupKey must fail verification
  assert.equal(isInitialCabinAllocationVerified({ ...validSaved, bookingId: 'bk-other' }, 'bk-1', group, 'c401'), false)
  assert.equal(isInitialCabinAllocationVerified({ ...validSaved, passengers: [validSaved.passengers[0]] }, 'bk-1', group, 'c401'), false)
  assert.equal(isInitialCabinAllocationVerified({
    ...validSaved,
    passengers: validSaved.passengers.map((p) => ({ ...p, cabinSelectionMode: 'PHYSICAL_CABIN' })),
  }, 'bk-1', group, 'c401'), false)
  assert.equal(isInitialCabinAllocationVerified({
    ...validSaved,
    passengers: validSaved.passengers.map((p) => ({ ...p, cabinGroupKey: 'grp-other' })),
  }, 'bk-1', group, 'c401'), false)

  // 3. Lost-response reconciliation: COMMITTED vs NOT_COMMITTED (with stale cabin) vs ALLOCATED_DIFFERENT
  const pending = { bookingId: 'bk-1', groupKey: 'grp-1', cabinId: 'c401', memberIds: ['bp-1', 'bp-2'] }
  const committed = reconcileInitialCabinAllocation(
    validSaved,
    { bookingId: 'bk-1', canAllocate: true, groups: [{ cabinGroupKey: 'grp-1', allocated: true, assignedCabinId: 'c401', assignedCabinNumber: 'B401', eligibleCabins: [] }] },
    pending,
  )
  assert.equal(committed.status, 'COMMITTED')

  const notCommittedStale = reconcileInitialCabinAllocation(
    { ...booking, bookingId: 'bk-1', passengers: [] },
    { bookingId: 'bk-1', canAllocate: true, groups: [{ cabinGroupKey: 'grp-1', allocated: false, eligibleCabins: [{ cabinId: 'c402', cabinNumber: 'B402' }] }] },
    pending,
  )
  assert.equal(notCommittedStale.status, 'NOT_COMMITTED')
  assert.equal(notCommittedStale.cabinStillEligible, false)

  const allocatedDifferent = reconcileInitialCabinAllocation(
    { ...booking, bookingId: 'bk-1', passengers: [] },
    { bookingId: 'bk-1', canAllocate: true, groups: [{ cabinGroupKey: 'grp-1', allocated: true, assignedCabinId: 'c402', assignedCabinNumber: 'B402', eligibleCabins: [] }] },
    pending,
  )
  assert.equal(allocatedDifferent.status, 'ALLOCATED_DIFFERENT')
})
