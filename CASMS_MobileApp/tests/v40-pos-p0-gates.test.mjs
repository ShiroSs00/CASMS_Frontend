import test from 'node:test';
import assert from 'node:assert/strict';
import { registerHooks } from 'node:module';
import './register-typescript.mjs';

const API_URL = 'http://127.0.0.1:8082/api';
process.env.EXPO_PUBLIC_API_URL = API_URL;

const memStorage = new Map();
globalThis.__v40Storage = {
  getItemAsync: async (k) => (memStorage.has(k) ? memStorage.get(k) : null),
  setItemAsync: async (k, v) => { memStorage.set(k, v); },
  deleteItemAsync: async (k) => { memStorage.delete(k); },
};

const fx = (src) => ({ url: `data:text/javascript,${encodeURIComponent(src)}`, shortCircuit: true });
registerHooks({
  resolve(specifier, ctx, next) {
    if (specifier === 'react-native') return fx("export const Platform = { OS: 'android' };");
    if (specifier === 'expo-secure-store') {
      return fx('export const WHEN_UNLOCKED_THIS_DEVICE_ONLY = 6; export const { getItemAsync, setItemAsync, deleteItemAsync } = globalThis.__v40Storage;');
    }
    if (specifier === 'expo-crypto') {
      return fx("import { randomBytes } from 'node:crypto'; export const getRandomBytesAsync = async (n) => new Uint8Array(randomBytes(n));");
    }
    if (specifier === '@/lib/api') return next(new URL('../src/lib/api/index.ts', import.meta.url).href, ctx);
    if (specifier === '@/lib/validators') return next(new URL('../src/lib/validators.ts', import.meta.url).href, ctx);
    if (specifier.startsWith('@/')) {
      return next(new URL(`../src/${specifier.slice(2)}.ts`, import.meta.url).href, ctx);
    }
    return next(specifier, ctx);
  },
});

const { useAuth } = await import('../src/features/auth/session-store.ts');
const { listShipPosDevices } = await import('../src/features/pos-clean-core/pos-provisioning-api.ts');
const {
  __setSqliteDriverForTest,
  createInMemorySqliteDriver,
  getEncryptedSqliteDriver,
  getLastSqliteInitDiagnostic,
} = await import('../src/features/offline-clean-core/encrypted-sqlite-store.ts');

const SHIP_ID = 'dca10b35-8203-4f9b-8e99-62fbccec095d';
const OTHER_SHIP_ID = '08a03652-dfd0-45da-97b7-650f15966ba8';
const DEVICE_ID = '91cad242-74b3-4d50-a3f3-c94df2e8a7a4';

function setOpsAuth() {
  useAuth.setState({
    status: 'authenticated',
    mode: 'live',
    session: {
      accessToken: 'test-token',
      apiUrl: API_URL,
      expiresAt: Date.now() + 3_600_000,
      signedInAt: Date.now() - 1000,
      user: {
        id: 'ebbc78db-763e-4dfe-b1a5-6d2cea23e99a',
        username: 'ops_manager',
        role: 'OPERATIONS_MANAGER',
        roles: ['OPERATIONS_MANAGER'],
        effectivePermissions: [],
        shipId: null,
        supplierId: null,
      },
    },
  });
}

test('V4-00 P0-2: listShipPosDevices accepts backend PosDevice DTO without name (uses code/deviceModel)', async () => {
  setOpsAuth();
  const origFetch = globalThis.fetch;
  globalThis.fetch = async () =>
    new Response(
      JSON.stringify({
        items: [
          {
            id: DEVICE_ID,
            shipId: SHIP_ID,
            code: 'POS-SER-01',
            serialNumber: 'SN-POS-SER-001',
            deviceType: 'TABLET_POS',
            deviceModel: 'iPad Pro 11',
            status: 'ACTIVE',
          },
        ],
        total: 1,
      }),
      { status: 200, headers: { 'Content-Type': 'application/json' } },
    );
  try {
    const devices = await listShipPosDevices(SHIP_ID);
    assert.equal(devices.length, 1);
    assert.equal(devices[0].id, DEVICE_ID);
    assert.equal(devices[0].code, 'POS-SER-01');
    assert.equal(devices[0].name, 'POS-SER-01');
    assert.equal(devices[0].deviceModel, 'iPad Pro 11');
    assert.equal(devices[0].status, 'ACTIVE');
  } finally {
    globalThis.fetch = origFetch;
  }
});

test('V4-00 P0-2: listShipPosDevices rejects wrong shipId, invalid id, and distinguishes empty vs malformed', async () => {
  setOpsAuth();
  const origFetch = globalThis.fetch;
  try {
    globalThis.fetch = async () =>
      new Response(JSON.stringify({ items: [], total: 0 }), {
        status: 200,
        headers: { 'Content-Type': 'application/json' },
      });
    assert.deepEqual(await listShipPosDevices(SHIP_ID), []);

    globalThis.fetch = async () =>
      new Response(
        JSON.stringify({
          items: [
            { id: 'not-a-uuid', shipId: SHIP_ID, code: 'BAD' },
            { id: DEVICE_ID, shipId: OTHER_SHIP_ID, code: 'WRONG-SHIP' },
          ],
        }),
        { status: 200, headers: { 'Content-Type': 'application/json' } },
      );
    await assert.rejects(
      () => listShipPosDevices(SHIP_ID),
      err => err && err.code === 'CONTRACT_VIOLATION',
    );
  } finally {
    globalThis.fetch = origFetch;
  }
});

test('V4-00 P0-1: getEncryptedSqliteDriver records sanitized diagnostic on failure and recovers on retry', async () => {
  const { driver, setFault } = createInMemorySqliteDriver();
  __setSqliteDriverForTest(driver);
  setFault('corrupt');
  await assert.rejects(
    () => getEncryptedSqliteDriver(),
    err => err && err.code === 'STORAGE_CORRUPT',
  );
  const diag = getLastSqliteInitDiagnostic();
  assert.ok(diag);
  assert.ok(diag.stage.length > 0);

  setFault('none');
  const recovered = await getEncryptedSqliteDriver();
  assert.ok(recovered);
  assert.equal(getLastSqliteInitDiagnostic(), null);
  __setSqliteDriverForTest(null);
});

const {
  areaTypeLabel,
  cruiseStatusLabel,
  deckDisplayLabel,
  passengerStatusLabel,
  posDeviceStatusLabel,
} = await import('../src/lib/display-labels.ts');

test('V4-01 ISS-01/02: deckDisplayLabel maps D1/D2 cleanly and areaTypeLabel maps ACTIVITY_SPACE', () => {
  assert.equal(deckDisplayLabel('D1'), 'Boong 1');
  assert.equal(deckDisplayLabel('D2'), 'Boong 2');
  assert.equal(deckDisplayLabel('D03'), 'Boong 3');
  assert.equal(deckDisplayLabel('D01_MAIN'), 'Boong chính');
  assert.equal(deckDisplayLabel('D1', 'Ocean Deck'), 'Ocean Deck');
  assert.equal(deckDisplayLabel('UNKNOWN_X'), 'Boong chưa xác định');
  assert.equal(deckDisplayLabel(''), null);
  assert.equal(areaTypeLabel('ACTIVITY_SPACE'), 'Khu vực hoạt động');
  assert.equal(cruiseStatusLabel('IN_PROGRESS'), 'Đang diễn ra');
  assert.equal(passengerStatusLabel('CANCELLED'), 'Đã hủy');
  assert.equal(posDeviceStatusLabel('ACTIVE'), 'Hoạt động');
});
