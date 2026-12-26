import assert from 'node:assert/strict';
import { registerHooks } from 'node:module';
import test from 'node:test';
import './register-typescript.mjs';

const API_URL = 'https://fcraft.io.vn/api';
process.env.EXPO_PUBLIC_API_URL = API_URL;

const fx = src => ({ url: `data:text/javascript,${encodeURIComponent(src)}`, shortCircuit: true });
registerHooks({
  resolve(specifier, ctx, next) {
    if (specifier === 'react-native') {
      return fx("export const Platform = { OS: 'android' }; export const AppState = { addEventListener: () => ({ remove() {} }) };");
    }
    if (specifier === 'expo-secure-store') {
      return fx('export const WHEN_UNLOCKED_THIS_DEVICE_ONLY = 6; export async function getItemAsync() { return null; } export async function setItemAsync() {} export async function deleteItemAsync() {}');
    }
    if (specifier === 'expo-crypto') {
      return fx('import { randomBytes } from "node:crypto"; export const getRandomBytes = (n) => new Uint8Array(randomBytes(n));');
    }
    if (specifier === 'expo-sqlite') {
      return fx('export async function openDatabaseAsync() { throw new Error("native-sqlite-mock"); }');
    }
    if (specifier === 'expo-file-system' || specifier === 'expo-file-system/legacy') {
      return fx('export const documentDirectory = null; export const cacheDirectory = null;');
    }
    return next(specifier, ctx);
  },
});

const { resolveQaTripShipId } = await import('./integration/qa-environment.mjs');
const {
  landingLink,
  loginLink,
  passengerPackagesLink,
  shipExplorerLink,
  workspaceLink,
} = await import('../src/features/auth/workspace-navigation.ts');
const { resolveAuthorizedBookingId } = await import(
  '../src/features/passenger-clean-core/passenger-clean-core-hooks.ts'
);

const USER_A = '11111111-1111-4111-8111-111111111111';
const USER_B = '22222222-2222-4222-8222-222222222222';
const SHIP_1 = '33333333-3333-4333-8333-333333333333';
const SHIP_2 = '44444444-4444-4444-8444-444444444444';
const BOOKING_A = '66666666-6666-4666-8666-666666666666';
const BOOKING_B = '77777777-7777-4777-8777-777777777777';
const FOREIGN_C = '88888888-8888-4888-8888-888888888888';

test('MOB-10.2 R05: resolveQaTripShipId extracts real shipSummary.shipId or verified ship-map shipId and rejects root-only/missing shipId', () => {
  // Real PersonalTripDetailView shape: shipId is nested inside shipSummary
  assert.equal(
    resolveQaTripShipId({ bookingId: BOOKING_A, shipSummary: { shipId: SHIP_1, shipName: 'Sóng Xanh' } }, null),
    SHIP_1,
  );
  // Fallback to verified PassengerShipMapView.shipId when shipSummary is null
  assert.equal(
    resolveQaTripShipId({ bookingId: BOOKING_A, shipSummary: null }, { bookingId: BOOKING_A, shipId: SHIP_2 }),
    SHIP_2,
  );
  // Must NOT rely on nonexistent root detail.shipId
  assert.equal(resolveQaTripShipId({ bookingId: BOOKING_A, shipId: SHIP_1 }, null), null);
  // Missing / malformed shipId returns null so QA test reports BLOCKED_BY_DATABASE instead of silent PASS
  assert.equal(resolveQaTripShipId({ bookingId: BOOKING_A, shipSummary: { shipId: 'not-a-uuid' } }, null), null);
  assert.equal(resolveQaTripShipId(null, null), null);
});

test('MOB-10.2 R06: stored Trip A -> deep-link Services Trip B -> Packages & Ship Explorer preserve Trip B without overwriting Trip A', () => {
  const scopeA = { apiUrl: API_URL, owner: USER_A, signedInAt: 1000 };
  const tripsA = [{ bookingId: BOOKING_A }, { bookingId: BOOKING_B }];
  const persistedSelection = { scope: scopeA, bookingId: BOOKING_A };

  // Step 1: Services opened via deep-link for Trip B while stored selection is Trip A
  const servicesBookingId = resolveAuthorizedBookingId({
    enabled: true,
    scope: scopeA,
    tripsSuccess: true,
    trips: tripsA,
    storedScope: persistedSelection.scope,
    storedBookingId: persistedSelection.bookingId,
    requestedBookingId: BOOKING_B,
  });
  assert.equal(servicesBookingId, BOOKING_B);

  // Step 2: Navigate from Services -> Packages preserving bookingId B
  const pkgHref = passengerPackagesLink(servicesBookingId);
  assert.deepEqual(pkgHref, { pathname: '/passenger-packages', params: { bookingId: BOOKING_B } });
  const packagesBookingId = resolveAuthorizedBookingId({
    enabled: true,
    scope: scopeA,
    tripsSuccess: true,
    trips: tripsA,
    storedScope: persistedSelection.scope,
    storedBookingId: persistedSelection.bookingId,
    requestedBookingId: pkgHref.params.bookingId,
  });
  assert.equal(packagesBookingId, BOOKING_B);

  // Step 3: Navigate from Services -> Ship Explorer preserving bookingId B + deckCode + areaId
  const mapHref = shipExplorerLink({ bookingId: servicesBookingId, deckCode: 'D3', areaId: 'SPA-01' });
  assert.deepEqual(mapHref, {
    pathname: '/ship-explorer',
    params: { bookingId: BOOKING_B, deckCode: 'D3', areaId: 'SPA-01' },
  });
  const shipMapBookingId = resolveAuthorizedBookingId({
    enabled: true,
    scope: scopeA,
    tripsSuccess: true,
    trips: tripsA,
    storedScope: persistedSelection.scope,
    storedBookingId: persistedSelection.bookingId,
    requestedBookingId: mapHref.params.bookingId,
  });
  assert.equal(shipMapBookingId, BOOKING_B);

  // Step 4: Back navigation to Home (no route bookingId) still resolves untouched persisted Trip A
  assert.equal(persistedSelection.bookingId, BOOKING_A);
  const homeBookingId = resolveAuthorizedBookingId({
    enabled: true,
    scope: scopeA,
    tripsSuccess: true,
    trips: tripsA,
    storedScope: persistedSelection.scope,
    storedBookingId: persistedSelection.bookingId,
  });
  assert.equal(homeBookingId, BOOKING_A);
});

test('MOB-10.2 R06: foreign bookingId, account switch, login allowlist, and offline/online Ship Explorer transitions stay isolated', () => {
  const scopeA = { apiUrl: API_URL, owner: USER_A, signedInAt: 1000 };
  const scopeB = { apiUrl: API_URL, owner: USER_B, signedInAt: 2000 };
  const tripsA = [{ bookingId: BOOKING_A }, { bookingId: BOOKING_B }];
  const tripsB = [{ bookingId: FOREIGN_C }];
  const passenger = { role: 'PASSENGER', roles: ['PASSENGER'] };

  // Foreign bookingId in Ship Explorer / Packages is rejected for Account A -> falls back to Account A's Trip A
  assert.equal(
    resolveAuthorizedBookingId({
      enabled: true,
      scope: scopeA,
      tripsSuccess: true,
      trips: tripsA,
      storedScope: scopeA,
      storedBookingId: BOOKING_A,
      requestedBookingId: FOREIGN_C,
    }),
    BOOKING_A,
  );

  // Account switch to Account B: Account A's stored Trip A & deep-link Trip B are both rejected
  assert.equal(
    resolveAuthorizedBookingId({
      enabled: true,
      scope: scopeB,
      tripsSuccess: true,
      trips: tripsB,
      storedScope: scopeA,
      storedBookingId: BOOKING_A,
      requestedBookingId: BOOKING_B,
    }),
    FOREIGN_C,
  );

  // /ship-explorer deep-link allowlist preserves valid UUID across anonymous login -> landingLink
  assert.deepEqual(workspaceLink('/ship-explorer', BOOKING_B), {
    pathname: '/ship-explorer',
    params: { bookingId: BOOKING_B },
  });
  assert.deepEqual(loginLink('anonymous', '/ship-explorer', BOOKING_B), {
    pathname: '/login',
    params: { state: 'default', returnTo: '/ship-explorer', bookingId: BOOKING_B },
  });
  assert.deepEqual(landingLink(passenger, '/ship-explorer', BOOKING_B), {
    pathname: '/ship-explorer',
    params: { bookingId: BOOKING_B },
  });

  // Expired / signed-out sessions strip returnTo/bookingId to prevent cross-account leakage
  assert.deepEqual(loginLink('expired', '/ship-explorer', BOOKING_B), {
    pathname: '/login',
    params: { state: 'expired' },
  });
  assert.deepEqual(loginLink('signed-out', '/ship-explorer', BOOKING_B), {
    pathname: '/login',
    params: { state: 'default' },
  });

  // Offline restore: fails closed before cached trips load, resolves Trip B once cached trips load
  assert.equal(
    resolveAuthorizedBookingId({
      enabled: true,
      scope: scopeA,
      tripsSuccess: false,
      trips: undefined,
      storedScope: scopeA,
      storedBookingId: BOOKING_A,
      requestedBookingId: BOOKING_B,
    }),
    null,
  );
  assert.equal(
    resolveAuthorizedBookingId({
      enabled: true,
      scope: scopeA,
      tripsSuccess: true,
      trips: tripsA,
      storedScope: scopeA,
      storedBookingId: BOOKING_A,
      requestedBookingId: BOOKING_B,
    }),
    BOOKING_B,
  );
});
