import assert from 'node:assert/strict';
import test from 'node:test';
import { registerHooks } from 'node:module';
import './register-typescript.mjs';

const BACKEND = 'https://qa-mob02.invalid/api';
const USER_A = '11111111-1111-4111-8111-111111111111';
const USER_B = '22222222-2222-4222-8222-222222222222';
const BOOKING_1 = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';
const BOOKING_2 = 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb';

process.env.EXPO_PUBLIC_API_URL = BACKEND;

const calls = [];
globalThis.fetch = async (url, init) => {
  calls.push({ url: String(url), method: init?.method ?? 'GET' });
  if (String(url).endsWith('/passenger/me/home')) {
    return new Response(JSON.stringify({
      profile: null, currentTrip: null, currentTripConflict: false,
      nearestUpcomingTrip: null, upcomingTripCount: 1, completedTripCount: 0,
      pendingClaimCount: 0, managedCompanionCount: 0, totalActiveEntitlementCount: 0,
      qrEligibleTripCount: 0, bookerOnlyBookingCount: 0,
    }), { status: 200 });
  }
  if (String(url).endsWith('/passenger/me/trips')) {
    return new Response(JSON.stringify([{ bookingId: BOOKING_1, bookingCode: 'BK-01', cruiseId: USER_A, cruiseCode: 'CR-01', cruiseTitle: 'Ha Long', cruiseStatus: 'APPROVED', departureAt: null, returnAt: null, shipId: USER_B, shipName: 'OceVie', isBooker: true }]), { status: 200 });
  }
  if (String(url).endsWith(`/passenger/me/trips/${BOOKING_1}`)) {
    return new Response(JSON.stringify({
      bookingId: BOOKING_1, bookingCode: 'BK-01', cruiseId: USER_A, cruiseCode: 'CR-01', cruiseTitle: 'Ha Long',
      cruiseStatus: 'APPROVED', departureAt: null, returnAt: null, actualStartAt: null, actualCompletionAt: null,
      durationDays: 2, scopeCountry: 'VN', shipSummary: null, isBooker: true, isParticipant: true,
      myBookingPassengerId: null, myFullName: null, myPassengerStatus: null, myCheckinStatus: null,
      myCabinCode: null, myCabinTypeName: null, myDeckCode: null, packageName: null, qrMetadata: null,
      itinerary: [], entitlements: [], menus: [], regulations: [], travelCompanions: [], managedCompanions: [],
      usageHistory: { validUsageCount: 0, attendanceCount: 0, syncCompleteness: 'NOT_STARTED', lastSyncedAt: null, usageEvents: [], attendanceEvents: [] },
      shipMapAvailable: false, assetAvailability: null, cacheMetadata: null,
    }), { status: 200 });
  }
  if (String(url).endsWith('/bookings/me')) {
    return new Response(JSON.stringify([]), { status: 200 });
  }
  if (String(url).endsWith(`/bookings/${BOOKING_1}`)) {
    return new Response(JSON.stringify({ id: BOOKING_1, bookingCode: 'BK-01', rooms: [], passengers: [] }), { status: 200 });
  }
  if (String(url).endsWith('/passenger/me/profile') && (init?.method ?? 'GET') === 'PATCH') {
    return new Response(JSON.stringify({ userId: USER_A, username: 'guest.a', revision: 2, fullName: 'Nguyen Van A' }), { status: 200 });
  }
  if (String(url).endsWith('/auth/change-password')) {
    return new Response(null, { status: 204 });
  }
  return new Response(JSON.stringify({ status: 404 }), { status: 404 });
};

const fx = (s) => ({ url: `data:text/javascript,${encodeURIComponent(s)}`, shortCircuit: true });
registerHooks({
  resolve(specifier, ctx, next) {
    if (specifier === 'react-native') return fx("export const Platform = { OS: 'android' };");
    if (specifier === 'expo-secure-store') return fx('export const WHEN_UNLOCKED_THIS_DEVICE_ONLY = 6; export const getItemAsync = async () => null; export const setItemAsync = async () => {}; export const deleteItemAsync = async () => {};');
    if (specifier === '@/lib/api') return next(new URL('../src/lib/api/index.ts', import.meta.url).href, ctx);
    if (specifier === '@/lib/query-client') return next(new URL('../src/lib/query-client.ts', import.meta.url).href, ctx);
    return next(specifier, ctx);
  },
});

const apiMod = await import('../src/features/passenger-clean-core/passenger-clean-core-api.ts');
const storeMod = await import('../src/features/passenger-clean-core/passenger-trip-store.ts');
const { authActions } = await import('../src/features/auth/session-store.ts');

test('MOB02-F01: Clean Core passenger endpoints match contract and reject legacy URLs', async () => {
  calls.length = 0;
  await apiMod.getPassengerHome();
  await apiMod.listPassengerTrips();
  await apiMod.getPassengerTripDetail(BOOKING_1);
  await apiMod.listMyBookings();
  await apiMod.getBookingDetail(BOOKING_1);
  await apiMod.updatePassengerProfile({ revision: 1, fullName: 'Nguyen Van A', dateOfBirth: null, nationality: 'VN', personalEmail: null });
  await apiMod.changePassengerPassword({ currentPassword: 'old', newPassword: 'new' });

  const urls = calls.map(c => c.url);
  assert.ok(urls.some(u => u.endsWith('/passenger/me/home')));
  assert.ok(urls.some(u => u.endsWith('/passenger/me/trips')));
  assert.ok(urls.some(u => u.endsWith(`/passenger/me/trips/${BOOKING_1}`)));
  assert.ok(urls.some(u => u.endsWith('/bookings/me')));
  assert.ok(urls.some(u => u.endsWith(`/bookings/${BOOKING_1}`)));
  assert.ok(urls.some(u => u.endsWith('/passenger/me/profile')));
  assert.ok(urls.some(u => u.endsWith('/auth/change-password')));

  for (const u of urls) {
    assert.ok(!u.includes('/itineraries/mine'));
    assert.ok(!u.includes('/cruise-stops'));
    assert.ok(!u.includes('/notifications/stream'));
    assert.ok(!u.endsWith('/booking'));
  }
});

test('MOB02-F01: invalid bookingId rejected before network request', () => {
  assert.throws(() => apiMod.assertBookingUuid('not-a-uuid'));
  assert.equal(apiMod.assertBookingUuid(` ${BOOKING_1} `), BOOKING_1);
});

test('MOB02-F03: active trip selection is scoped by owner/env/session and cleared on logout', async () => {
  const scopeA = { apiUrl: BACKEND, owner: USER_A, signedInAt: 100 };
  const scopeB = { apiUrl: BACKEND, owner: USER_B, signedInAt: 200 };

  storeMod.setScopedBookingId(scopeA, BOOKING_1);
  assert.equal(storeMod.getScopedBookingId(scopeA), BOOKING_1);
  assert.equal(storeMod.getScopedBookingId(scopeB), null, 'account B must never see account A trip');

  storeMod.setScopedBookingId(scopeA, BOOKING_2);
  assert.equal(storeMod.getScopedBookingId(scopeA), BOOKING_2);

  await authActions.logout();
  assert.equal(storeMod.getScopedBookingId(scopeA), null, 'logout must wipe active trip selection');
});

test('MOB02-F05/F06: status, timing and currency formatters handle null honestly', () => {
  assert.equal(apiMod.formatVnd(null), '—');
  assert.match(apiMod.formatVnd(2541000), /2\.541\.000/);
  assert.equal(apiMod.formatTripDateTime(null), 'Chưa cập nhật');
  assert.equal(apiMod.tripStatusLabel('IN_PROGRESS'), 'Đang diễn ra');
  assert.equal(apiMod.bookingStatusLabel('CONFIRMED'), 'Đã xác nhận');
  assert.equal(apiMod.paymentStatusLabel('PAID'), 'Đã thanh toán');
  assert.equal(apiMod.timingStatusLabel('ACTUAL_DELAYED'), 'Thực tế chậm lịch');
  assert.equal(apiMod.timingStatusLabel('ON_SCHEDULE'), 'Đúng lịch trình');
});
