/**
 * Clean Core Operations & POS Device read-only real-backend integration suite.
 * Uses production authActions.login (hydrating useAuth + api token in a single login)
 * and active Clean Core Operations/POS adapters (zero legacy /staff-pos imports,
 * zero production mutations). Requires explicit QA confirmation env vars.
 */
import assert from 'node:assert/strict';
import { after, before, test } from 'node:test';

import {
  installQaNodeHarness,
  loginQaVerifiedSession,
  readQaConfig,
  verifyQaFixture,
  verifyQaReadiness,
} from './qa-environment.mjs';

installQaNodeHarness();
const url = readQaConfig();
process.env.EXPO_PUBLIC_API_URL = url;

const { authActions, useAuth } = await import('../../src/features/auth/session-store.ts');
const { isUuid } = await import('../../src/features/auth/session-model.ts');
const {
  listCruiseManifestPassengers,
  listOperationalCruises,
  resolveOperationalCapabilities,
} = await import('../../src/features/pos-clean-core/operations-api.ts');
const {
  listOperationalShips,
  listShipPosDevices,
} = await import('../../src/features/pos-clean-core/pos-provisioning-api.ts');
const { parseDeviceBootstrapPayload } = await import('../../src/features/pos-clean-core/device-credential-store.ts');

let session;
let staffRole = '';

before(async () => {
  await verifyQaReadiness(url);
  session = await loginQaVerifiedSession('STAFF', { authActions, useAuth });
  await verifyQaFixture(async () => {
    assert.ok(isUuid(session.user.id));
    staffRole = session.user.role;
    const caps = resolveOperationalCapabilities(staffRole);
    assert.equal(caps.canAccessWorkspace, true, `Expected operational role, received ${staffRole}`);
  });
});

after(async () => {
  await authActions.logout().catch(() => {});
});

test('Clean Core Operations reads assigned cruises and manifest via actual contract', async t => {
  const caps = resolveOperationalCapabilities(staffRole);
  const cruises = await listOperationalCruises();
  assert.ok(Array.isArray(cruises));

  if (!caps.canCheckIn) {
    t.skip(`SKIPPED_BY_ROLE: Vai trò ${staffRole} không có quyền check-in manifest.`);
    return;
  }
  if (cruises.length === 0) {
    t.skip('BLOCKED_BY_DATABASE: Tài khoản STAFF không có chuyến đi nào để kiểm tra manifest.');
    return;
  }
  const manifest = await listCruiseManifestPassengers(cruises[0].id);
  assert.ok(Array.isArray(manifest));
});

test('Clean Core POS device provisioning read-only inventory matches ship/device contract', async t => {
  const caps = resolveOperationalCapabilities(staffRole);
  if (!caps.canProvisionDevice) {
    t.skip(`SKIPPED_BY_ROLE: Vai trò ${staffRole} không có quyền cấp/xem danh sách thiết bị POS.`);
    return;
  }

  const ships = await listOperationalShips();
  assert.ok(Array.isArray(ships));
  if (ships.length === 0) {
    t.skip('BLOCKED_BY_DATABASE: Không có tàu nào được gán để kiểm tra danh sách thiết bị POS.');
    return;
  }
  const devices = await listShipPosDevices(ships[0].id);
  assert.ok(Array.isArray(devices));
});

test('POS device bootstrap parser enforces strict v1 credential contract independently of human auth', () => {
  assert.throws(() => parseDeviceBootstrapPayload('{}'));
  assert.throws(() => parseDeviceBootstrapPayload('not-json'));
});
