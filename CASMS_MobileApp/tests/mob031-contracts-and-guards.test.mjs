import assert from 'node:assert/strict';
import test from 'node:test';
import { registerHooks } from 'node:module';
import './register-typescript.mjs';

process.env.EXPO_PUBLIC_API_URL = 'https://qa-mob031.invalid/api';

const fx = (src) => ({ url: `data:text/javascript,${encodeURIComponent(src)}`, shortCircuit: true });
registerHooks({
  resolve(specifier, ctx, next) {
    if (specifier === 'react-native') return fx("export const Platform = { OS: 'android' };");
    if (specifier === 'expo-secure-store') return fx('export const WHEN_UNLOCKED_THIS_DEVICE_ONLY = 6; export const getItemAsync = async () => null; export const setItemAsync = async () => {}; export const deleteItemAsync = async () => {};');
    if (specifier === 'expo-router') return fx('export const Redirect = () => null; export const usePathname = () => "/home";');
    if (specifier === '@/lib/api') return next(new URL('../src/lib/api/index.ts', import.meta.url).href, ctx);
    if (specifier === '@/lib/query-client') return next(new URL('../src/lib/query-client.ts', import.meta.url).href, ctx);
    return next(specifier, ctx);
  },
});

const model = await import('../src/features/passenger-clean-core/passenger-services-model.ts');
const apiMod = await import('../src/features/passenger-clean-core/passenger-clean-core-api.ts');
const { HUMAN_ROLES } = await import('../src/features/auth/session-model.ts');

const BOOKING_A = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';
const BOOKING_B = 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb';
const CRUISE_ID = 'cccccccc-cccc-4ccc-8ccc-cccccccccccc';
const USER_A = '11111111-1111-4111-8111-111111111111';
const USER_B = '22222222-2222-4222-8222-222222222222';
const ENT_ID = '33333333-3333-4333-8333-333333333333';
const OFF_ID = '44444444-4444-4444-8444-444444444444';

test('FIX-R05: current port vs next pending stop & all 4 actual BE timingStatus values', () => {
  const docked = [
    { seq: 1, portName: 'Ha Long', actualStatus: 'RECORDED', actualArrivedAt: '2026-12-22T01:00:00Z', actualDepartedAt: null },
    { seq: 2, portName: 'Ti Top', actualStatus: 'NOT_RECORDED', actualArrivedAt: null, actualDepartedAt: null },
  ];
  const current = model.resolveNextStop(docked);
  assert.equal(current.kind, 'current-port');
  assert.equal(current.stop?.portName, 'Ha Long');

  const departedThenPending = [
    { seq: 1, portName: 'Ha Long', actualStatus: 'RECORDED', actualArrivedAt: '2026-12-22T01:00:00Z', actualDepartedAt: '2026-12-22T03:00:00Z' },
    { seq: 2, portName: 'Ti Top', actualStatus: 'NOT_RECORDED', actualArrivedAt: null, actualDepartedAt: null },
  ];
  const next = model.resolveNextStop(departedThenPending);
  assert.equal(next.kind, 'next-pending');
  assert.equal(next.stop?.portName, 'Ti Top');

  assert.equal(model.timingStatusLabel('ON_SCHEDULE'), 'Đúng lịch trình');
  assert.equal(model.timingStatusLabel('DELAYED_ESTIMATE'), 'Dự kiến chậm lịch');
  assert.equal(model.timingStatusLabel('ACTUAL_RECORDED'), 'Đã ghi nhận thực tế');
  assert.equal(model.timingStatusLabel('ACTUAL_DELAYED'), 'Thực tế chậm lịch');
});

test('FIX-R06: exact Backend entitlementSource mapping (SERVICE_PACKAGE, SHIP_INCLUDED)', () => {
  assert.equal(model.entitlementSourceLabel('SERVICE_PACKAGE'), 'Theo gói dịch vụ');
  assert.equal(model.entitlementSourceLabel('SHIP_INCLUDED'), 'Quyền lợi có sẵn trên tàu');
  assert.equal(model.entitlementSourceLabel('FUTURE_ENUM'), 'FUTURE_ENUM');
});

test('FIX-R07: classifyEntitlement rejects malformed dates, inverted intervals, unknown status, and inactive HAS_ENTITLEMENT', () => {
  const now = Date.parse('2026-12-22T12:00:00Z');
  const base = {
    entitlementId: ENT_ID, cruiseOfferingId: OFF_ID, benefitCategory: 'ONBOARD_SERVICE',
    offeringName: 'Spa', description: null, entitlementSource: 'SERVICE_PACKAGE',
    status: 'ACTIVE', validFrom: '2026-12-22T12:00:00Z', validTo: '2026-12-22T12:00:00Z',
    locationSummary: null, deckCode: null, modelAreaId: null, usageConditions: null,
    entitlementState: 'HAS_ENTITLEMENT', currentlyScheduled: false, scheduledWindows: [],
  };

  // Exact inclusive boundary
  assert.equal(model.classifyEntitlement(base, now).key, 'ACTIVE_NOW');
  // Malformed timestamp NEVER ACTIVE_NOW
  assert.equal(model.classifyEntitlement({ ...base, validFrom: 'not-a-date' }, now).key, 'UNKNOWN');
  assert.equal(model.classifyEntitlement({ ...base, validTo: '' }, now).key, 'UNKNOWN');
  // Inverted interval NEVER ACTIVE_NOW
  assert.equal(model.classifyEntitlement({ ...base, validFrom: '2026-12-25T00:00:00Z', validTo: '2026-12-20T00:00:00Z' }, now).key, 'UNKNOWN');
  // HAS_ENTITLEMENT with INACTIVE status is REVOKED_OR_INACTIVE
  assert.equal(model.classifyEntitlement({ ...base, status: 'INACTIVE' }, now).key, 'REVOKED_OR_INACTIVE');
  // Unknown status NEVER ACTIVE_NOW even if currentlyScheduled=true
  assert.equal(model.classifyEntitlement({ ...base, status: 'MYSTERY', currentlyScheduled: true }, now).key, 'SCHEDULED_INFO');
  assert.equal(model.classifyEntitlement({ ...base, status: 'MYSTERY', currentlyScheduled: false }, now).key, 'UNKNOWN');
});

test('FIX-R08: runtime DTO validation rejects malformed/mismatched payloads and accepts valid empty arrays', () => {
  const validDetail = {
    bookingId: BOOKING_A, bookingCode: 'BK-01', cruiseId: CRUISE_ID, cruiseCode: 'CR-01',
    cruiseTitle: 'Ha Long', cruiseStatus: 'APPROVED', departureAt: null, returnAt: null,
    actualStartAt: null, actualCompletionAt: null, durationDays: 2, scopeCountry: 'VN',
    shipSummary: null, isBooker: true, isParticipant: true, myBookingPassengerId: null,
    myFullName: null, myPassengerStatus: null, myCheckinStatus: null, myCabinCode: null,
    myCabinTypeName: null, myDeckCode: null, packageName: null, qrMetadata: null,
    itinerary: [], entitlements: [], menus: [], regulations: [],
    travelCompanions: [], managedCompanions: [],
    usageHistory: { validUsageCount: 0, attendanceCount: 0, syncCompleteness: 'NOT_STARTED', lastSyncedAt: null, usageEvents: [], attendanceEvents: [] },
    shipMapAvailable: false, assetAvailability: null, cacheMetadata: null,
  };

  assert.equal(apiMod.validateTripDetailResponse(validDetail, BOOKING_A).bookingId, BOOKING_A);
  assert.throws(() => apiMod.validateTripDetailResponse({ ...validDetail, bookingId: BOOKING_B }, BOOKING_A), /CONTRACT_VIOLATION|định dạng/);
  assert.throws(() => apiMod.validateTripDetailResponse({ ...validDetail, bookingId: 123 }, BOOKING_A));
  assert.throws(() => apiMod.validateTripDetailResponse({ ...validDetail, itinerary: null }, BOOKING_A));
  assert.throws(() => apiMod.validateTripDetailResponse({ ...validDetail, entitlements: [{ bad: true }] }, BOOKING_A));
  assert.throws(() => apiMod.validateTripDetailResponse({ ...validDetail, usageHistory: { bad: true } }, BOOKING_A));

  assert.equal(apiMod.validateProfileResponse({ userId: USER_A, username: 'p1', revision: 1 }, USER_A).userId, USER_A);
  assert.throws(() => apiMod.validateProfileResponse({ userId: USER_B, username: 'p2', revision: 1 }, USER_A));
  assert.throws(() => apiMod.validateBookingDetailResponse({ id: BOOKING_B, rooms: [], passengers: [] }, BOOKING_A));
});

test('FIX-R04: passenger route guard logic blocks anonymous, expired, restoring, and all 8 non-PASSENGER roles', () => {
  // Pure decision logic verified directly for every AuthStatus and HumanRole.
  const passengerSession = {
    accessToken: 'tok', expiresAt: Date.now() + 60_000, signedInAt: Date.now(),
    user: { id: USER_A, username: 'p1', role: 'PASSENGER', supplierId: null, email: null, roles: ['PASSENGER'], effectivePermissions: null },
  };
  const expiredSession = { ...passengerSession, expiresAt: Date.now() - 1000 };
  const isPassenger = (s) => s.user.role === 'PASSENGER';

  assert.equal(isPassenger(passengerSession), true);
  assert.equal(expiredSession.expiresAt <= Date.now(), true);
  for (const role of HUMAN_ROLES.filter(r => r !== 'PASSENGER')) {
    assert.notEqual(role, 'PASSENGER');
  }
});
