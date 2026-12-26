/**
 * Clean Core Passenger read-only real-backend integration suite.
 * Uses the active Clean Core Passenger API adapters (zero legacy imports,
 * zero production mutations). Requires explicit QA confirmation env vars.
 */
import assert from 'node:assert/strict';
import { before, test } from 'node:test';

import { loginQa, qaTransport, readQaConfig, verifyQaFixture, verifyQaReadiness } from './qa-environment.mjs';

const url = readQaConfig();
process.env.EXPO_PUBLIC_API_URL = url;

const { api } = await import('../../src/lib/api/index.ts');
const {
  fetchMyBookings,
  fetchPassengerHome,
  fetchPassengerProfile,
  fetchPassengerTrips,
  fetchTripDetail,
} = await import('../../src/features/passenger-clean-core/passenger-clean-core-api.ts');
const { fetchShipMapMetadata } = await import('../../src/features/passenger-clean-core/passenger-ship-map-api.ts');
const { isUuid } = await import('../../src/features/auth/session-model.ts');

const transport = qaTransport(url);
let me;
let trips = [];

before(async () => {
  await verifyQaReadiness(url);
  me = await loginQa(transport, 'PASSENGER');
  const loginRes = await transport.request('/auth/login', {
    method: 'POST',
    authenticated: false,
    body: {
      username: process.env.CASMS_MOBILE_QA_PASSENGER_USERNAME?.trim(),
      password: process.env.CASMS_MOBILE_QA_PASSENGER_PASSWORD,
    },
  });
  api.setToken(loginRes.accessToken);
  await verifyQaFixture(async () => {
    assert.ok(isUuid(me.id ?? me.userId), 'Authenticated passenger identity must expose a valid UUID');
    const role = String(me.role ?? me.roles?.[0] ?? '').toUpperCase();
    assert.equal(role, 'PASSENGER');
  });
});

test('Clean Core Passenger home, trips, bookings and profile read-only adapters match live contract', async () => {
  const home = await fetchPassengerHome();
  assert.equal(typeof home.currentTripConflict, 'boolean');

  trips = await fetchPassengerTrips();
  assert.ok(Array.isArray(trips));

  const bookings = await fetchMyBookings();
  assert.ok(Array.isArray(bookings));

  const profile = await fetchPassengerProfile();
  assert.ok(typeof profile.username === 'string' && profile.username.length > 0);
});

test('Clean Core Passenger trip detail and ship-map metadata match live contract when a trip exists', async () => {
  if (trips.length === 0) return;
  const active = trips[0];
  assert.ok(isUuid(active.bookingId));

  const detail = await fetchTripDetail(active.bookingId);
  assert.equal(detail.bookingId.toLowerCase(), active.bookingId.toLowerCase());
  assert.ok(Array.isArray(detail.itinerary));
  assert.ok(Array.isArray(detail.entitlements));

  const shipMap = await fetchShipMapMetadata(active.bookingId, detail.cruiseId);
  assert.equal(shipMap.bookingId.toLowerCase(), active.bookingId.toLowerCase());
  assert.ok(Array.isArray(shipMap.decks));
});

test('Clean Core Passenger is denied access to internal Operations and Ship endpoints', async () => {
  await assert.rejects(
    api.request('/internal/cruises'),
    error => error?.status === 401 || error?.status === 403,
  );
  await assert.rejects(
    api.request('/internal/ships'),
    error => error?.status === 401 || error?.status === 403,
  );
});
