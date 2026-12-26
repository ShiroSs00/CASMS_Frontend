/**
 * Clean Core Passenger read-only real-backend integration suite.
 * Uses the actual Clean Core Passenger API adapters & production authActions.login
 * (zero legacy imports, zero duplicate logins, zero production mutations).
 * Requires explicit QA confirmation env vars.
 */
import assert from 'node:assert/strict';
import { after, before, test } from 'node:test';

import {
  installQaNodeHarness,
  loginQaVerifiedSession,
  readQaConfig,
  resolveQaTripShipId,
  verifyQaFixture,
  verifyQaReadiness,
} from './qa-environment.mjs';

installQaNodeHarness();
const url = readQaConfig();
process.env.EXPO_PUBLIC_API_URL = url;

const { api } = await import('../../src/lib/api/index.ts');
const { authActions, useAuth } = await import('../../src/features/auth/session-store.ts');
const { isUuid } = await import('../../src/features/auth/session-model.ts');
const {
  getPassengerHome,
  getPassengerProfile,
  getPassengerTripDetail,
  listMyBookings,
  listPassengerTrips,
} = await import('../../src/features/passenger-clean-core/passenger-clean-core-api.ts');
const { getPassengerShipMap } = await import('../../src/features/passenger-clean-core/passenger-ship-map-api.ts');

let session;
let trips = [];
let firstDetail = null;
let firstShipMap = null;

before(async () => {
  await verifyQaReadiness(url);
  session = await loginQaVerifiedSession('PASSENGER', { authActions, useAuth });
  await verifyQaFixture(async () => {
    assert.ok(isUuid(session.user.id), 'Authenticated passenger identity must expose a valid UUID');
    assert.equal(session.user.role, 'PASSENGER');
  });
});

after(async () => {
  await authActions.logout().catch(() => {});
});

test('Clean Core Passenger home, trips, bookings and profile read-only adapters match live contract', async () => {
  const home = await getPassengerHome(undefined, session.user.id);
  assert.equal(typeof home.currentTripConflict, 'boolean');

  trips = await listPassengerTrips();
  assert.ok(Array.isArray(trips));

  const bookings = await listMyBookings(undefined, session.user.id);
  assert.ok(Array.isArray(bookings));

  const profile = await getPassengerProfile(undefined, session.user.id);
  assert.ok(typeof profile.username === 'string' && profile.username.length > 0);
});

test('Clean Core Passenger trip detail and ship-map metadata match live contract', async t => {
  if (trips.length === 0) {
    t.skip('BLOCKED_BY_DATABASE: Tài khoản QA PASSENGER chưa có chuyến đi được gán để kiểm tra trip detail và ship-map.');
    return;
  }
  const active = trips[0];
  assert.ok(isUuid(active.bookingId));

  firstDetail = await getPassengerTripDetail(active.bookingId);
  assert.equal(firstDetail.bookingId.toLowerCase(), active.bookingId.toLowerCase());
  assert.ok(Array.isArray(firstDetail.itinerary));
  assert.ok(Array.isArray(firstDetail.entitlements));

  firstShipMap = await getPassengerShipMap(active.bookingId, firstDetail.cruiseId);
  assert.equal(firstShipMap.bookingId.toLowerCase(), active.bookingId.toLowerCase());
  assert.ok(Array.isArray(firstShipMap.decks));
});

test('Clean Core Passenger is denied access to real Backend Operations manifest endpoint', async t => {
  if (!firstDetail || !isUuid(firstDetail.cruiseId)) {
    t.skip('BLOCKED_BY_DATABASE: Thiếu cruiseId thực tế từ chuyến đi của hành khách để kiểm tra từ chối quyền manifest.');
    return;
  }
  // Real Backend manifest endpoint used by operations-api.ts: GET /api/internal/cruises/{cruiseId}/bookings
  await assert.rejects(
    api.request(`/internal/cruises/${firstDetail.cruiseId}/bookings`),
    error => error?.status === 401 || error?.status === 403,
  );
});

test('Clean Core Passenger is denied access to real Backend POS devices endpoint', async t => {
  const shipId = resolveQaTripShipId(firstDetail, firstShipMap);
  if (!shipId) {
    t.skip('BLOCKED_BY_DATABASE: Thiếu shipId thực tế từ shipSummary hoặc ship-map để kiểm tra từ chối quyền POS devices.');
    return;
  }
  // Real Backend POS devices endpoint used by pos-provisioning-api.ts: GET /api/ships/{shipId}/pos-devices
  await assert.rejects(
    api.request(`/ships/${shipId}/pos-devices`),
    error => error?.status === 401 || error?.status === 403,
  );
});
