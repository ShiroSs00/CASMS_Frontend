import assert from 'node:assert/strict';
import fs from 'node:fs';
import { registerHooks } from 'node:module';
import path from 'node:path';
import test from 'node:test';
import './register-typescript.mjs';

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

const { regulationScopeLabel } = await import('../src/lib/display-labels.ts');
const { sha256Hex } = await import('../src/features/offline-clean-core/crypto-vault.ts');
const { previewVerifiedQrFromSnapshot } = await import('../src/features/offline-clean-core/offline-capture.ts');
const { getPosSelectionBlockReason } = await import('../src/features/pos-clean-core/pos-selection-guard.ts');

const MOBILE_ROOT = path.resolve(import.meta.dirname, '..');

function makeSnapshotBundle({
  qrToken,
  qrIssuedAt = '2026-01-01T00:00:00.000Z',
  qrExpiresAt = '2026-01-02T00:00:00.000Z',
  captureValidUntil = '2026-01-02T00:00:00.000Z',
  eligibleCruiseOfferingIds = ['11111111-1111-4111-8111-111111111111'],
  checkinStatus = 'CHECKED_IN',
}) {
  return {
    apiUrl: 'http://127.0.0.1:8080',
    principalType: 'DEVICE',
    principalId: '22222222-2222-4222-8222-222222222222',
    session: {
      sessionId: '33333333-3333-4333-8333-333333333333',
      snapshotId: '44444444-4444-4444-8444-444444444444',
      snapshotVersion: 7,
      cruiseId: '55555555-5555-4555-8555-555555555555',
      captureValidUntil,
      uploadValidUntil: '2026-01-03T00:00:00.000Z',
    },
    snapshot: {
      apiUrl: 'http://127.0.0.1:8080',
      verifiedAtMs: Date.parse('2026-01-01T08:00:00.000Z'),
      metadata: {
        sessionId: '33333333-3333-4333-8333-333333333333',
        snapshotId: '44444444-4444-4444-8444-444444444444',
        cruiseId: '55555555-5555-4555-8555-555555555555',
        shipId: '66666666-6666-4666-8666-666666666666',
        actorType: 'DEVICE',
        signatureAlgorithm: 'Ed25519',
        payloadChecksum: 'checksum',
        serverSignature: 'sig',
      },
      payload: {
        cruiseId: '55555555-5555-4555-8555-555555555555',
        cruiseCode: 'OV-2026-01',
        shipId: '66666666-6666-4666-8666-666666666666',
        actorType: 'DEVICE',
        deviceId: '22222222-2222-4222-8222-222222222222',
        actorUserId: null,
        posPlacementId: null,
        shipAreaId: '77777777-7777-4777-8777-777777777777',
        departureAt: '2026-01-01T00:00:00.000Z',
        returnAt: '2026-01-05T00:00:00.000Z',
        offerings: [],
        passengers: [
          {
            bookingPassengerId: '88888888-8888-4888-8888-888888888888',
            displayInitials: 'N.V.A.',
            checkinStatus,
            qrTokenHash: sha256Hex(qrToken),
            qrIssuedAt,
            qrExpiresAt,
            eligibleCruiseOfferingIds,
          },
        ],
      },
    },
  };
}

test('V5.0 F06: regulationScopeLabel localizes COMMON and unknown scopes without leaking raw enums', () => {
  assert.equal(regulationScopeLabel('COMMON'), 'Áp dụng chung');
  assert.equal(regulationScopeLabel('SHIP'), 'Áp dụng trên tàu');
  assert.equal(regulationScopeLabel('CRUISE'), 'Áp dụng cho chuyến đi');
  assert.equal(regulationScopeLabel(null), 'Áp dụng chung');
  assert.equal(regulationScopeLabel('UNKNOWN_SCOPE_ENUM'), 'Phạm vi áp dụng');
});

test('V5.0 F02: getPosSelectionBlockReason blocks missing catalog, missing offering, and missing required menu product', () => {
  assert.ok(
    getPosSelectionBlockReason({ offeringsCount: 0, selectedOffering: null, selectedProductId: '' }),
    'must block when verified catalog is empty',
  );
  assert.ok(
    getPosSelectionBlockReason({ offeringsCount: 2, selectedOffering: null, selectedProductId: '' }),
    'must block when no offering is selected',
  );
  const offeringWithMenu = {
    menuId: 'menu-1',
    menuItems: [
      { productId: 'prod-1', enabled: true },
      { productId: 'prod-disabled', enabled: false },
    ],
  };
  assert.ok(
    getPosSelectionBlockReason({ offeringsCount: 1, selectedOffering: offeringWithMenu, selectedProductId: '' }),
    'must block when offering has enabled menu items but none selected',
  );
  assert.ok(
    getPosSelectionBlockReason({
      offeringsCount: 1,
      selectedOffering: offeringWithMenu,
      selectedProductId: 'prod-disabled',
    }),
    'must block when selected menu item is disabled',
  );
  assert.equal(
    getPosSelectionBlockReason({ offeringsCount: 1, selectedOffering: offeringWithMenu, selectedProductId: 'prod-1' }),
    null,
    'must allow when valid enabled product is selected',
  );
  assert.equal(
    getPosSelectionBlockReason({ offeringsCount: 1, selectedOffering: { menuId: null, menuItems: [] }, selectedProductId: '' }),
    null,
    'must allow service without menu items',
  );
});

test('V5.0 F05: previewVerifiedQrFromSnapshot returns read-only non-PII preview and enforces expiry/eligibility', () => {
  const token = 'OCEVIE_QA_TOKEN_1234567890';
  const bundle = makeSnapshotBundle({ qrToken: token });
  const nowMs = Date.parse('2026-01-01T12:00:00.000Z');

  const matched = previewVerifiedQrFromSnapshot({
    bundle,
    qrToken: token,
    cruiseOfferingId: '11111111-1111-4111-8111-111111111111',
    nowMs,
  });
  assert.equal(matched.status, 'MATCHED');
  assert.equal(matched.displayInitials, 'N.V.A.');
  assert.equal(matched.checkinStatus, 'CHECKED_IN');
  assert.equal(matched.offeringEligible, true);
  assert.equal(matched.snapshotVersion, 7);
  assert.equal('qrTokenHash' in matched, false);

  const ineligible = previewVerifiedQrFromSnapshot({
    bundle,
    qrToken: token,
    cruiseOfferingId: '99999999-9999-4999-8999-999999999999',
    nowMs,
  });
  assert.equal(ineligible.status, 'MATCHED');
  assert.equal(ineligible.offeringEligible, false);

  const expired = previewVerifiedQrFromSnapshot({
    bundle: makeSnapshotBundle({ qrToken: token, qrExpiresAt: '2026-01-01T10:00:00.000Z' }),
    qrToken: token,
    nowMs,
  });
  assert.equal(expired.status, 'EXPIRED');

  const snapshotExpired = previewVerifiedQrFromSnapshot({
    bundle: makeSnapshotBundle({ qrToken: token, captureValidUntil: '2026-01-01T10:00:00.000Z' }),
    qrToken: token,
    nowMs,
  });
  assert.equal(snapshotExpired.status, 'SNAPSHOT_EXPIRED');

  const unavailable = previewVerifiedQrFromSnapshot({ bundle: null, qrToken: token, nowMs });
  assert.equal(unavailable.status, 'SNAPSHOT_UNAVAILABLE');
});

test('V5.0 static invariants: no manual POS UUID inputs and high-contrast navy segmented control', () => {
  const posSource = fs.readFileSync(
    path.join(MOBILE_ROOT, 'src/features/pos-clean-core/PosDeviceWorkspace.tsx'),
    'utf8',
  );
  assert.equal(posSource.includes('showManualIds'), false, 'POS must not expose showManualIds manual UUID entry');
  assert.equal(posSource.includes('cruiseIdInput'), false, 'POS must not expose manual cruiseIdInput');
  assert.equal(posSource.includes('NEEDS_REVIEW'), true, 'POS unpair guard must check NEEDS_REVIEW');

  const motionSource = fs.readFileSync(
    path.join(MOBILE_ROOT, 'src/components/motion/MotionPrimitives.tsx'),
    'utf8',
  );
  assert.equal(motionSource.includes("backgroundColor: '#0B2A4A'"), true, 'navy segment track must use solid navy');
});
