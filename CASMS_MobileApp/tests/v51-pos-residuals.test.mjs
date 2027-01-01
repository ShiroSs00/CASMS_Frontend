import assert from 'node:assert/strict';
import fs from 'node:fs';
import { registerHooks } from 'node:module';
import path from 'node:path';
import test from 'node:test';
import './register-typescript.mjs';

const BACKEND = 'http://127.0.0.1:8082/api';
process.env.EXPO_PUBLIC_API_URL = BACKEND;

const fx = src => ({ url: `data:text/javascript,${encodeURIComponent(src)}`, shortCircuit: true });
registerHooks({
  resolve(specifier, ctx, next) {
    if (specifier === 'react-native') return fx("export const Platform = { OS: 'android' };");
    if (specifier === 'expo-secure-store') {
      return fx('export const WHEN_UNLOCKED_THIS_DEVICE_ONLY = 6; export const getItemAsync = async () => null; export const setItemAsync = async () => {}; export const deleteItemAsync = async () => {};');
    }
    if (specifier === 'expo-crypto') {
      return fx('import { randomBytes } from "node:crypto"; export const getRandomBytes = (n) => new Uint8Array(randomBytes(n));');
    }
    if (specifier === 'expo-sqlite') {
      return fx('export async function openDatabaseAsync() { throw new Error("mock"); }');
    }
    if (specifier === '@/lib/api') return next(new URL('../src/lib/api/index.ts', import.meta.url).href, ctx);
    if (specifier === '@/features/auth/session-store') return next(new URL('../src/features/auth/session-store.ts', import.meta.url).href, ctx);
    if (specifier === '@/features/auth/session-model') return next(new URL('../src/features/auth/session-model.ts', import.meta.url).href, ctx);
    return next(specifier, ctx);
  },
});

const MOBILE_ROOT = path.resolve(import.meta.dirname, '..');
const { getPosSelectionBlockReason } = await import('../src/features/pos-clean-core/pos-selection-guard.ts');
const { filterEligibleProvisioningCruises, buildLocalBootstrapTransferJson } = await import('../src/features/pos-clean-core/pos-provisioning-api.ts');
const { describeUsageHistoryState } = await import('../src/features/passenger-clean-core/passenger-services-model.ts');
const {
  __resetCaptureClockHighWaterMarkForTest,
  captureOfflineServiceUsage,
  evaluatePosCatalogReadiness,
  previewVerifiedQrFromSnapshot,
} = await import('../src/features/offline-clean-core/offline-capture.ts');
const { __setVaultKeyStorageForTest, sha256Hex } = await import('../src/features/offline-clean-core/crypto-vault.ts');
const { __setSqliteDriverForTest, createInMemorySqliteDriver } = await import('../src/features/offline-clean-core/encrypted-sqlite-store.ts');
const { listScopedJournalRecords } = await import('../src/features/offline-clean-core/transaction-journal.ts');
const { usePosDeviceStore } = await import('../src/features/pos-clean-core/device-credential-store.ts');
const { persistVerifiedBundle } = await import('./helpers/persist-verified-bundle.mjs');

const DEVICE_ID = '22222222-2222-4222-8222-222222222222';
const SHIP_ID = '66666666-6666-4666-8666-666666666666';
const CRUISE_ID = '55555555-5555-4555-8555-555555555555';
const AREA_ID = '77777777-7777-4777-8777-777777777777';
const OFFERING_ID = '11111111-1111-4111-8111-111111111111';
const MENU_ID = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';

test('V5.1 R01: menuId nonnull requires enabled product even when menuItems is empty or all disabled, and validates quantity', () => {
  const emptyMenuOffering = { menuId: MENU_ID, menuItems: [] };
  const reasonEmpty = getPosSelectionBlockReason({
    offeringsCount: 1,
    selectedOffering: emptyMenuOffering,
    selectedProductId: '',
    catalogReady: true,
  });
  assert.ok(reasonEmpty && reasonEmpty.includes('Thực đơn hiện không có món khả dụng'));

  const disabledMenuOffering = { menuId: MENU_ID, menuItems: [{ productId: 'p1', enabled: false }] };
  const reasonDisabled = getPosSelectionBlockReason({
    offeringsCount: 1,
    selectedOffering: disabledMenuOffering,
    selectedProductId: '',
    catalogReady: true,
  });
  assert.ok(reasonDisabled && reasonDisabled.includes('Thực đơn hiện không có món khả dụng'));

  const validMenuOffering = { menuId: MENU_ID, menuItems: [{ productId: 'p1', enabled: true }] };
  assert.ok(
    getPosSelectionBlockReason({ offeringsCount: 1, selectedOffering: validMenuOffering, selectedProductId: 'p1', quantityInput: '0' }),
    'quantity 0 must block',
  );
  assert.ok(
    getPosSelectionBlockReason({ offeringsCount: 1, selectedOffering: validMenuOffering, selectedProductId: 'p1', quantityInput: '1.5' }),
    'decimal quantity must block',
  );
  assert.ok(
    getPosSelectionBlockReason({ offeringsCount: 1, selectedOffering: validMenuOffering, selectedProductId: 'p1', quantityInput: '101' }),
    'quantity > 100 must block',
  );
  assert.equal(
    getPosSelectionBlockReason({ offeringsCount: 1, selectedOffering: validMenuOffering, selectedProductId: 'p1', quantityInput: '2', catalogReady: true }),
    null,
  );
  assert.ok(
    getPosSelectionBlockReason({ offeringsCount: 1, selectedOffering: validMenuOffering, selectedProductId: 'p1', quantityInput: '1', catalogReady: false }),
    'catalogReady=false must block',
  );
});

test('V5.1 R01-B: captureOfflineServiceUsage rejects menuId nonnull with empty items BEFORE creating any journal record', async () => {
  const memVault = new Map();
  __setVaultKeyStorageForTest({
    getItemAsync: async k => memVault.get(k) ?? null,
    setItemAsync: async (k, v) => { memVault.set(k, v); },
    deleteItemAsync: async k => { memVault.delete(k); },
  });
  const mem = createInMemorySqliteDriver();
  __setSqliteDriverForTest(mem.driver);
  __resetCaptureClockHighWaterMarkForTest();

  const nowMs = Date.parse('2026-06-01T10:00:00.000Z');
  usePosDeviceStore.setState({
    status: 'paired',
    credential: {
      credentialId: 'cccccccc-cccc-4ccc-8ccc-cccccccccccc',
      deviceId: DEVICE_ID,
      shipId: SHIP_ID,
      cruiseId: CRUISE_ID,
      deviceToken: 'tok_qa_v51_test_only',
      expiresAt: '2026-06-05T00:00:00.000Z',
      expiresAtMs: Date.parse('2026-06-05T00:00:00.000Z'),
      status: 'ACTIVE',
      generation: 1,
      apiUrl: BACKEND,
    },
    lastError: null,
    persistenceNotice: null,
  });

  const qrToken = 'OCEVIE_QA_R01_TOKEN_9876543210';
  const bundle = await persistVerifiedBundle({
    apiUrl: BACKEND,
    principalType: 'DEVICE',
    principalId: DEVICE_ID,
    session: {
      sessionId: '33333333-3333-4333-8333-333333333333',
      snapshotId: '44444444-4444-4444-8444-444444444444',
      snapshotVersion: 5,
      cruiseId: CRUISE_ID,
      captureValidUntil: '2026-06-02T00:00:00.000Z',
      uploadValidUntil: '2026-06-03T00:00:00.000Z',
    },
    snapshot: {
      apiUrl: BACKEND,
      verifiedAtMs: Date.parse('2026-06-01T08:00:00.000Z'),
      metadata: {
        sessionId: '33333333-3333-4333-8333-333333333333',
        snapshotId: '44444444-4444-4444-8444-444444444444',
        snapshotVersion: 5,
        cruiseId: CRUISE_ID,
        shipId: SHIP_ID,
        actorType: 'DEVICE',
        deviceId: DEVICE_ID,
        actorUserId: null,
        posPlacementId: 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb',
        issuedAt: '2026-06-01T08:00:00.000Z',
        captureValidFrom: '2026-06-01T00:00:00.000Z',
        captureValidUntil: '2026-06-02T00:00:00.000Z',
        uploadValidUntil: '2026-06-03T00:00:00.000Z',
        signatureAlgorithm: 'Ed25519',
        signingKeyId: 'k-v51',
        payloadChecksum: 'checksum-v51',
        serverSignature: 'sig-v51',
      },
      payload: {
        cruiseId: CRUISE_ID,
        cruiseCode: 'OV-V51-01',
        shipId: SHIP_ID,
        actorType: 'DEVICE',
        deviceId: DEVICE_ID,
        actorUserId: null,
        posPlacementId: 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb',
        shipAreaId: AREA_ID,
        departureAt: '2026-06-01T00:00:00.000Z',
        returnAt: '2026-06-05T00:00:00.000Z',
        offerings: [
          {
            cruiseOfferingId: OFFERING_ID,
            offeringId: '99999999-9999-4999-8999-999999999999',
            offeringName: 'Bar Ocean',
            description: null,
            locationType: 'ONBOARD',
            shipAreaId: AREA_ID,
            menuId: MENU_ID,
            menuItems: [],
            windows: [],
          },
        ],
        passengers: [
          {
            bookingPassengerId: '88888888-8888-4888-8888-888888888888',
            displayInitials: 'T.M.A.',
            checkinStatus: 'CHECKED_IN',
            qrTokenHash: sha256Hex(qrToken),
            qrIssuedAt: '2026-06-01T00:00:00.000Z',
            qrExpiresAt: '2026-06-02T00:00:00.000Z',
            eligibleCruiseOfferingIds: [OFFERING_ID],
          },
        ],
      },
    },
  });

  await assert.rejects(
    () =>
      captureOfflineServiceUsage({
        bundle,
        cruiseOfferingId: OFFERING_ID,
        qrToken,
        items: [],
        nowMs,
      }),
    err => err?.code === 'MENU_ITEM_REQUIRED',
  );

  const records = await listScopedJournalRecords({
    apiUrl: BACKEND,
    principalType: 'DEVICE',
    principalId: DEVICE_ID,
  });
  assert.equal(records.length, 0, 'rejected capture must not create any durable journal record');
});

test('V5.1 R02: filterEligibleProvisioningCruises enforces same shipId and eligible operational statuses', () => {
  const list = [
    { id: 'c1', shipId: SHIP_ID, status: 'IN_PROGRESS' },
    { id: 'c2', shipId: SHIP_ID, status: 'READY' },
    { id: 'c3', shipId: SHIP_ID, status: 'CANCELLED' },
    { id: 'c4', shipId: SHIP_ID, status: 'COMPLETED' },
    { id: 'c5', shipId: SHIP_ID, status: 'DRAFT' },
    { id: 'c6', shipId: 'other-ship', status: 'IN_PROGRESS' },
  ];
  const eligible = filterEligibleProvisioningCruises(list, SHIP_ID);
  assert.deepEqual(eligible.map(c => c.id), ['c1', 'c2']);
  assert.deepEqual(filterEligibleProvisioningCruises(list, null), []);

  const json = buildLocalBootstrapTransferJson(
    {
      credentialId: 'cred-1',
      deviceId: DEVICE_ID,
      shipId: SHIP_ID,
      deviceToken: 'secret-once',
      expiresAt: '2026-06-05T00:00:00.000Z',
      status: 'ACTIVE',
    },
    CRUISE_ID,
  );
  assert.equal(JSON.parse(json).cruiseId, CRUISE_ID);
});

test('V5.1 R04: evaluatePosCatalogReadiness enforces scope match, exact expiry boundary, and empty offerings', () => {
  const baseCred = { deviceId: DEVICE_ID, shipId: SHIP_ID, cruiseId: CRUISE_ID };
  const makeBundle = (overrides = {}) => ({
    apiUrl: overrides.apiUrl ?? BACKEND,
    principalType: 'DEVICE',
    principalId: overrides.principalId ?? DEVICE_ID,
    session: {
      sessionId: 's1',
      snapshotId: 'sn1',
      snapshotVersion: 4,
      cruiseId: overrides.cruiseId ?? CRUISE_ID,
      captureValidUntil: overrides.captureValidUntil ?? '2026-06-02T00:00:00.000Z',
      uploadValidUntil: '2026-06-03T00:00:00.000Z',
    },
    snapshot: {
      verifiedAtMs: Date.parse('2026-06-01T09:00:00.000Z'),
      payload: {
        cruiseId: overrides.cruiseId ?? CRUISE_ID,
        shipId: overrides.shipId ?? SHIP_ID,
        offerings: overrides.offerings ?? [{ cruiseOfferingId: OFFERING_ID }],
        passengers: [],
      },
    },
  });

  const nowMs = Date.parse('2026-06-01T12:00:00.000Z');
  assert.equal(evaluatePosCatalogReadiness({ bundle: null, credential: baseCred, apiUrl: BACKEND, nowMs }).status, 'NO_CATALOG');
  assert.equal(
    evaluatePosCatalogReadiness({ bundle: makeBundle({ apiUrl: 'http://other/api' }), credential: baseCred, apiUrl: BACKEND, nowMs }).status,
    'SCOPE_MISMATCH',
  );
  assert.equal(
    evaluatePosCatalogReadiness({ bundle: makeBundle({ shipId: 'other-ship' }), credential: baseCred, apiUrl: BACKEND, nowMs }).status,
    'SCOPE_MISMATCH',
  );
  assert.equal(
    evaluatePosCatalogReadiness({
      bundle: makeBundle({ captureValidUntil: '2026-06-01T12:00:00.000Z' }),
      credential: baseCred,
      apiUrl: BACKEND,
      nowMs,
    }).status,
    'EXPIRED',
  );
  assert.equal(
    evaluatePosCatalogReadiness({ bundle: makeBundle({ offerings: [] }), credential: baseCred, apiUrl: BACKEND, nowMs }).status,
    'EMPTY_OFFERINGS',
  );
  const ready = evaluatePosCatalogReadiness({ bundle: makeBundle(), credential: baseCred, apiUrl: BACKEND, nowMs });
  assert.equal(ready.status, 'READY');
  assert.equal(ready.usableForNewCapture, true);
});

test('V5.1 R05: describeUsageHistoryState distinguishes missing, PARTIAL, COMPLETE, and unknown sync states', () => {
  const missing = describeUsageHistoryState(null);
  assert.equal(missing.isMissing, true);
  assert.equal(missing.usageCountText, '—');
  assert.equal(missing.usageEmptyText, 'Chưa có dữ liệu đồng bộ.');

  const partial = describeUsageHistoryState({ syncCompleteness: 'PARTIAL', validUsageCount: 0, attendanceCount: 1 });
  assert.equal(partial.isPartial, true);
  assert.equal(partial.usageEmptyText, 'Chưa có sự kiện sử dụng dịch vụ đã đồng bộ.');
  assert.equal(partial.attendanceEmptyText, 'Chưa có sự kiện điểm danh đã đồng bộ.');
  assert.ok(partial.partialBannerText);

  const complete = describeUsageHistoryState({ syncCompleteness: 'COMPLETE', validUsageCount: 0, attendanceCount: 0 });
  assert.equal(complete.isPartial, false);
  assert.equal(complete.usageEmptyText, 'Chưa có sự kiện sử dụng dịch vụ.');
  assert.equal(complete.partialBannerText, null);

  const unknown = describeUsageHistoryState({ syncCompleteness: 'FUTURE_STATE', validUsageCount: null, attendanceCount: undefined });
  assert.equal(unknown.usageCountText, '—');
  assert.equal(unknown.attendanceCountText, '—');
});

test('V5.1 R03 static guard: PosDeviceWorkspace enforces unpairLockRef, opBusyRef, and DeviceUnpairResult.localCleared', () => {
  const src = fs.readFileSync(path.join(MOBILE_ROOT, 'src/features/pos-clean-core/PosDeviceWorkspace.tsx'), 'utf8');
  assert.equal(src.includes('unpairLockRef.current'), true);
  assert.equal(src.includes('opBusyRef.current'), true);
  assert.equal(src.includes('unpairResult.localCleared'), true);
});
